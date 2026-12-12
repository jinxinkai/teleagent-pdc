# TeleAgent PDC

多账号 TeleAgent 云电脑控制台：**并行保活 / 每日积分 / 电源计划 / 实例服务 / 实时日志**。

本项目基于 [`2836048681/xingchenbaohuo-pdc`](https://github.com/2836048681/xingchenbaohuo-pdc) 二次开发，保留原有业务能力并完成多账号改造与 UI 重构。技术栈：Node.js + Koa + TypeScript + Vue 3 + Vite + Tailwind CSS + ECharts。

> 仅用于管理你自己有权访问的账号与实例。请遵守 TeleAgent 平台服务条款。凭据保存在本机，不会上传到任何第三方。

---

## 功能

| 模块 | 能力 |
| --- | --- |
| 多账号 | 新增 / 重命名 / 启停 / 删除 / 默认账号切换；账号级目录隔离；全部账号并行运行 |
| 账号登录 | 账号密码登录、记住密码（AES-256-GCM）、自动续期、手动续期、退出登录、粘贴 `operationToken` |
| 保活 | 自动换票、心跳、掉线自愈、实例状态分类、保活间隔、暂停 / 恢复、立即保活 |
| 云电脑 | 一键打开官方云电脑页面（实时换票 `connectURL`）、实例列表选择、服务状态查询、桌面会话缩略图预览 |
| 积分 | 余额刷新、每日自动领取、启动补跑、手动领取、领取历史、余额趋势、dayTask / welfare 接口诊断 |
| 电源 | 每日 / 每周定时重启；平台重启、重置（RESET 二次确认）、取消排队；积分任务进行中自动跳过 |
| 观测 | 账号级日志、首页运行日志面板、JSONL 持久化、请求指标采样 |
| 通知 | 企业微信 / 钉钉（支持加签与自定义关键词）/ 飞书机器人 Webhook、事件冷却、测试推送 |
| 面板安全 | 面板密码 / Cookie 会话 / Basic Auth、登录失败限流、SameSite Cookie、Origin 校验 |
| 部署 | GitHub Actions CI、GHCR 多架构镜像（amd64 + arm64）、Docker Compose、Windows 守护脚本 |

原项目 API 保持兼容：`/api/status`、`/api/auth/*`、`/api/keepalive/*`、`/api/points/*`、`/api/power/*`、`/api/welfare/*`、`/api/config`、`/api/notify*`、`/api/logs` 等默认操作「默认账号」，可通过 `?account=<id>` 指定账号。新前端使用 `/api/accounts/:id/*` 账号级 API。

## 快速开始

### 本地开发

要求 Node.js **20.19+**（推荐 22）。

```bash
npm ci
cp .env.example .env
# 编辑 .env，至少修改 TA_PANEL_PASSWORD

# 终端 A：Koa API（默认 8590）
npm run dev:server

# 终端 B：Vite 前端（默认 5173，自动代理 /api 到 8590）
npm run dev:web
```

打开 `http://127.0.0.1:5173`。生产构建：

```bash
npm run build
npm start
# 打开 http://127.0.0.1:8590
```

### Docker Compose

```bash
cp .env.example .env
# 必须修改 TA_PANEL_PASSWORD；不要提交 .env

# 方式 A：拉取 CI 产出的多架构镜像
docker compose pull
docker compose up -d

# 方式 B：本地构建
docker compose up -d --build
```

访问 `http://<主机>:8590`，数据持久化在 `./data`。

镜像地址：`ghcr.io/jinxinkai/teleagent-pdc:latest`（面板）与 `ghcr.io/jinxinkai/teleagent-desktop-session:latest`（桌面保活），均支持 `linux/amd64` 与 `linux/arm64`；`docker compose pull` 会同时拉取两者。

`desktop-session` 服务会周期性把云电脑画面截图上传到面板（默认 60 秒一张），在总览卡片和账号详情页显示。可用 `KEEPER_THUMBNAIL_SEC=0` 关闭上传，或用 `KEEPER_THUMBNAIL_QUALITY`（20–90）调整画质。

### Windows 守护

```powershell
npm ci
npm run build
powershell -ExecutionPolicy Bypass -File scripts\start-dashboard.ps1
```

脚本会检查端口占用、前台守护 `node dist/server/index.js`、崩溃自动重启、快速失败退避（最多 6 次）。可把快捷方式放入 `shell:startup` 实现开机自启。

## 配置

复制 `.env.example` 为 `.env`。常用变量：

| 变量 | 默认 | 说明 |
| --- | --- | --- |
| `TA_PANEL_USER` | `admin` | 面板用户名 |
| `TA_PANEL_PASSWORD` | 空 | 面板密码；为空时面板开放访问，生产务必设置 |
| `TA_PANEL_PASSWORD_HASH` | 空 | `sha256(user:password)`，优先级高于明文密码 |
| `TA_PANEL_HINT` | 空 | 设为 `1` 时登录页显示用户名提示 |
| `PORT` | `8590` | 服务端口；Compose 中用于宿主机映射，容器内固定 8590 |
| `TA_HOST` | `127.0.0.1` | 监听地址；容器内必须是 `0.0.0.0` |
| `TA_DATA_DIR` | `./data` | 数据目录（账号、JWT、日志、指标） |
| `TA_TRUST_PROXY` | `1` | 反向代理后信任 `X-Forwarded-*` |
| `TA_TRUSTED_ORIGINS` | 空 | 额外可信 Origin，逗号分隔 |
| `TA_TASK_CONCURRENCY` | `2` | 全局领取 / 重启类任务并发上限（1-8） |
| `TA_HTTP_TIMEOUT_MS` | `20000` | 平台 HTTP 请求超时（毫秒，3000-120000）；海外/高波动网络建议 35000-60000 |
| `TA_HTTP_RETRIES` | `2` | 瞬态网络错误/超时自动重试次数（0-5） |
| `TA_HTTP_RETRY_DELAY_MS` | `1000` | 重试基础退避延迟（毫秒，100-15000，指数退避） |
| `TA_OFFLINE` | 空 | 设为 `1` 进入离线自检：禁用所有平台接口，仅演示 UI |

账号级配置（领取时间、保活间隔、重启计划、自动续期等）在账号详情页修改，保存在 `data/accounts/<id>/config.json`。

## 多账号与数据一致性

```
data/
├── app.json                     # 全局设置（通知、默认参数、面板哈希）
├── .secret                      # 主密钥，0600，勿备份到公开位置
├── accounts.json                # 账号注册表 + 默认账号
├── logs/dashboard-YYYY-MM-DD.jsonl
├── metrics/system-YYYY-MM-DD.jsonl
└── accounts/<12位id>/
    ├── config.json              # 账号配置（密码密文）
    ├── jwt.txt                  # operationToken
    ├── state.json               # 领取状态 / 上次计划日
    ├── claims.jsonl             # 领取历史
    ├── desktop-thumb.jpg        # desktop-session 上传的云电脑缩略图
    └── metrics-YYYY-MM-DD.jsonl # 账号指标采样
```

- **目录隔离**：账号运行时只读写自己的目录，互不共享状态。
- **原子写**：所有 JSON 写入使用 `tmp -> fsync -> rename`，避免断电/崩溃产生半文件；损坏文件自动备份并回退默认值。
- **写锁 + 单飞**：同一文件的读改写串行化；同一账号的领取 / 保活轮次 / 电源操作不会并发重入。
- **全局并发队列**：多账号同时领取、重启时限制平台请求并发，避免触发风控或限流。
- **密码加密**：主密钥 `data/.secret`，按账号 ID 使用 HKDF 派生 AES-256-GCM 密钥；格式 `v2:iv:ciphertext:tag`，AAD 为账号 ID。
- **旧数据**：不自动迁移旧版 `data/config.json` / `jwt.txt` / `state.json`；旧面板密码哈希仅作为只读安全回退。请在新面板重新添加账号。

## 安全建议

- 公网 / 隧道暴露前必须设置强 `TA_PANEL_PASSWORD`，并建议放在 HTTPS 反向代理后。
- 不要提交 `.env`、`data/`（已在 `.gitignore` 中忽略）。
- `data/` 包含可登录凭据，备份时请加密；迁移后建议重新登录。
- 重置云电脑（`instance/rebuild`）会清除系统盘数据，前端要求输入 `RESET` 二次确认。
- 面板默认 Cookie 为 `HttpOnly`、`SameSite=Strict`、7 天；Basic Auth 仅建议用于脚本调用。

## 开发与验证

```bash
npm run lint
npm run typecheck
npm test
npm run build
```

测试覆盖：原子存储并发、损坏恢复、KeyedLock / SingleFlight / TaskQueue、面板密码与 Cookie、多账号创建隔离、默认账号切换、兼容 `/api/status`、配置互不影响、删除回退。

## 目录

```
server/src/
├── accounts/        # 注册表、运行时、账号状态
├── platform/        # 登录、API、保活、电源、调度、通知
├── store/           # 原子 JSON / 锁 / 路径
├── panel/           # 面板鉴权
├── routes/          # public / accounts / 兼容 API
├── http/            # 中间件与上下文
├── app.ts           # Koa 应用
└── index.ts         # 启动与优雅退出
web/src/
├── views/           # 登录 / 总览 / 账号详情 / 设置
├── components/      # AppShell / 卡片 / 表单 / 弹窗 / ECharts / 日志
├── stores/          # 会话 / 账号列表
├── api/             # 类型化 API client
├── lib/             # 状态文案与格式化
└── styles/          # Calendly 风格设计令牌与 Tailwind 组件
shared/              # 前后端共享类型与常量
docs/                # 架构 / API / 部署 / 逆向 / UI 文档
```

## 文档

- [架构与一致性](docs/ARCHITECTURE.md)
- [HTTP API](docs/API.md)
- [部署与运维](docs/DEPLOYMENT.md)
- [登录链路逆向记录](docs/REVERSE-ENGINEERING.md)
- [UI 设计说明](docs/UI.md)

## CI / 镜像

- `.github/workflows/ci.yml`：Lint、类型检查、测试、Web/Server 构建、Docker 冒烟（健康检查 + 面板 401/200）。
- `.github/workflows/docker.yml`：main 分支 / `v*` 标签 / 手动触发，Buildx + QEMU 构建 `linux/amd64,linux/arm64` 并推送面板与 `desktop-session` 两个镜像到 GHCR。
- 首次推送后请在仓库 **Settings → Actions → General** 允许 Actions；**Packages** 写权限由 workflow `packages: write` 申请。若 GHCR 包为私有，服务器拉取前执行 `docker login ghcr.io`。

## 原项目与许可

原始项目：[2836048681/xingchenbaohuo-pdc](https://github.com/2836048681/xingchenbaohuo-pdc)。本仓库为其二次开发版本；原项目版权归原作者，使用前请遵守原仓库许可与平台条款。
