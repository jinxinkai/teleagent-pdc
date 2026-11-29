# 架构与数据一致性

## 1. 总览

```
Browser (Vue 3 SPA)
   │  /api/*（Cookie / Basic）
   ▼
Koa app
   ├── 中间件：错误处理 / Origin 校验 / BodyParser / Compress / 面板鉴权 / SPA fallback
   ├── routes/public.ts     健康检查、元信息、面板登录
   ├── routes/accounts.ts   账号级 API（新前端）
   └── routes/compat.ts     原项目兼容 API（默认账号 + ?account=）
          │
          ▼
AccountManager
   ├── AccountRegistry     accounts.json / 默认账号
   └── AccountRuntime[]    每账号独立实例
          ├── Login        加密、滑块、code 交换、Token 校验
          ├── Auth         JWT 生命周期、自动续期、文件轮询
          ├── Api          积分 / 日任务 / 领取 / 诊断
          ├── KeepAlive    换票 / 心跳 / 自愈 / 实例电源
          ├── Scheduler    每日领取调度
          └── Power        定时重启计划
```

启动顺序：

1. 创建数据目录，初始化 `Logger`、`SettingsService`、`SysMon`、`MetricsService`、`Notifier`、`TaskQueue`、`PanelAuth`。
2. `AccountManager.init()` 读取注册表，逐个创建 `AccountRuntime`（间隔 250ms，避免启动风暴）。
3. 每个 runtime 读取 `config.json` / `state.json`，初始化子模块，加载 `jwt.txt`，触发 token 回调。
4. 有 token 时启动保活、积分刷新、领取调度；无 token 时保持 `stopped`，等待登录。
5. 启动 Koa HTTP 服务；SIGINT/SIGTERM 时关闭 HTTP、停止 runtime、刷新日志后退出。

## 2. 多账号隔离

- **ID**：12 位 `[a-z0-9]`，由 `crypto.randomBytes(6)` 生成；目录只允许该格式，防止路径穿越。
- **目录**：`data/accounts/<id>/`。所有账号配置、JWT、状态、领取历史、指标均在自己的目录内。
- **运行时**：每个账号持有独立的 `Auth` / `Api` / `KeepAlive` / `Scheduler` / `Power` 实例，不共享可变状态。
- **注册表**：`data/accounts.json` 保存账号元信息与默认账号；账号删除时同步移除目录。
- **全局资源**：共享 `TaskQueue`（平台请求并发上限）、`Notifier`（按 `accountId:event` 冷却）、`SysMon`、`MetricsService`、`Logger`。
- **默认账号**：兼容 API 未指定 `?account=` 时使用；删除默认账号后自动回退到注册表第一个账号。

## 3. 一致性机制

### 3.1 原子写

`store/atomic.ts` 的 `writeJson` / `writeTextAtomic`：

```
open(tmp, 'w', 0600) -> write -> fsync -> close -> rename(tmp, file)
```

- 同一目录下唯一临时文件名（pid + 随机）。
- rename 在 POSIX 上原子；Windows 上 Node rename 覆盖目标通常原子。
- 失败会删除临时文件。
- 读取损坏 JSON 时重命名为 `.corrupt-<timestamp>` 并回退默认值。

### 3.2 写锁

`JsonStore.update()` 用 `KeyedLock` 按文件路径串行化「读-改-写」，保证并发更新不丢数据。测试中 40 个并发自增全部落盘。

### 3.3 单飞与队列

- `SingleFlight`：同一账号的领取、重启、重置、取消等操作同时只允许一个在途，重复请求抛 `BusyError`（HTTP 409）。
- `TaskQueue`：限制跨账号平台请求并发（默认 2，可配置 1-8），避免多账号同时领取造成平台限流。
- 保活循环在自己的 `SingleFlight('round')` 内执行，手动 reconnect 与自动轮次不会叠加。

### 3.4 配置更新

`AccountRuntime.updateConfig(patch)`：

1. `accountConfigPatchSchema` 校验 patch；
2. 与当前配置深合并；
3. `accountConfigSchema` 校验完整配置；
4. 原子写入 `config.json`；
5. 更新内存配置；
6. `applyConfig(prev)` 通知各子模块（间隔、计划、token 文件等）。

`runtime.replaceConfig(next)` 供登录流程写入 `auth.account/passwordEnc`，避免外部 API 直接写敏感字段。

### 3.5 领取幂等

- `claims.jsonl` 追加领取记录；`state.json.last_claim_date` 记录最后一次成功/已领取日期。
- 启动补跑仅在 `last_claim_date < today` 时触发。
- 平台返回「已完成」或 `already_claimed` 都视为今日已领取，避免重复调用。
- 手动领取不重置每日计划，只更新状态并重排下一次。

### 3.6 电源计划幂等

- `state.json.last_plan_day` 记录计划执行日（本地日期）。
- 每 30 秒检查一次；同一天最多执行一次。
- 若积分领取正在执行（`scheduler.isBusy()`），跳过本轮并记录日志，不消耗当天机会。
- 领取失败不影响电源计划；重启失败会推送通知但不回滚计划标记（避免重复重启）。

## 4. 登录与凭据

详见 [REVERSE-ENGINEERING.md](./REVERSE-ENGINEERING.md)。

- 密码不明文落盘。`Login.encryptPassword`：
  - 主密钥 `data/.secret`（随机 32 字节，权限 0600，首次创建）。
  - `HKDF-SHA256(master, salt=accountId, info="ta-password-v1")` 派生 32 字节 key。
  - `AES-256-GCM`，随机 12 字节 IV，AAD = accountId；存储 `v2:iv:ct:tag`（base64）。
- `Auth` 只保存 JWT 于内存 + `jwt.txt`（0600）。
- 自动续期：每 60 秒检查一次，距过期小于 `reloginDays` 且 12 小时内未检查时，使用保存密码重新登录。
- 外部 `tokenFile` 支持被其他程序轮换：轮询 mtime，变化后自动重载。

## 5. 保活状态机

```
off ──start──> starting ──成功换票──> online
                  │                     │
                  ├──实例排队/启动中──> starting
                  ├──实例异常/掉线──> healing ──start 成功──> online
                  └──异常/401──────> error
```

- 每轮先调用 `instance/refresh` + `instance/heartbeat`（失败不阻断换票）。
- 实例状态为运行中才换票；排队、启动、重启、重置状态等待平台完成。
- 掉线时最多 3 次 `instance/start`，每次等待最多 90 秒；成功后推送「已自动拉起」。
- 手动重启/重置后会设置 `restartingUntil`，期间不重复拉起。
- `TA_OFFLINE=1` 时保活循环不启动，平台接口统一抛错。

## 6. 日志与指标

- 日志：内存 ring（1000 条）+ 按天 JSONL，保留 14 天；写入前脱敏 JWT、Cookie、password、operationToken、connectURL。
- 指标：每 60 秒采样账号（余额、换票、心跳、状态、实例状态）；每 60 秒采样系统（CPU/内存/磁盘）；按天 JSONL，保留 30 天。
- 读取时按范围聚合、降采样（24h：5 分钟桶；7d：30 分钟桶），避免前端渲染过多点。
- 日志 API 默认返回最近 200 条，支持 `account`、`level`、`search`。

## 7. 兼容层

`routes/compat.ts` 保持原项目端点与响应形状：

- `/api/status` 顶层保留 `time/auth/keepalive/points/power/system/scheduler`，新增 `accounts/default_account_id/account_id/offline`。
- `/api/logs` 直接返回数组（不是 `{ok}` 包装）。
- `/api/config` POST 返回 `{ok, points, keepalive, ...}`。
- 所有操作端点默认使用默认账号，可通过 `?account=<id>` 覆盖。

新前端使用 `/api/accounts/:id/*`，避免兼容层的隐式默认账号歧义。

## 8. 前端

- Vue 3 `<script setup>` + Vue Router；无全局状态库，`stores/session.ts`、`stores/accounts.ts` 使用模块级 `reactive` 单例。
- API client 统一处理 JSON、`ApiError`、401 事件（跳转登录）。
- 详情页 6 个 tab：总览 / 积分 / 保活 / 电源 / 配置 / 日志；5 秒轮询账号摘要，按 tab 懒加载指标/日志/服务状态。
- ECharts 按需引入（Line/Bar/Pie + Grid/Tooltip/Legend/Canvas），封装 `EChart.vue` 自动 resize。
- 设计令牌见 [UI.md](./UI.md)。

## 9. 已知边界

- 平台接口无官方文档，字段与状态码可能变化；登录发现逻辑带动态回退，但仍需真实账号验证。
- 滑块验证使用图像缺口识别，平台改版后可能失效；保留 `operationToken` 粘贴兜底。
- 单进程 Node 运行；多副本部署会各自维护调度，需使用同一数据目录时请勿同时启动多个实例。
- `data/` 是唯一持久化来源；容器升级/重建不会丢失，但请自行备份。
