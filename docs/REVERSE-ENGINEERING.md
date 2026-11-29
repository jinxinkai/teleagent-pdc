# 登录链路逆向与复核

> 本文记录二次开发时对 `https://ta.teleai.com.cn/` 前端 bundle 的静态分析结论，以及 `server/src/platform/login.ts` 的实现依据。平台没有公开 API 文档，字段和流程可能随时变化；**不要**把账号、密码、Cookie、operationToken 写入仓库或聊天。

## 1. 复核方法

1. 用可见 Chrome 打开 `https://ta.teleai.com.cn/`，由账号所有者手动完成登录（需要时人工处理滑块/验证码）。
2. DevTools → Network，保留日志，过滤：
   - `master-auth`
   - `auth/session`
   - `teleagent-manager/v1`
   - `companyStore`
3. 对比 `web` bundle 中的请求构造（`client_id`、`redirect_uri`、加密参数、`X-Client-Platform`）。
4. 或使用 VS Code 的 `rea` MCP：
   - `open_browser_page` 打开登录页；
   - 用户手动登录后 `list_browser_targets`；
   - `inspect_web_page` / `analyze_web_bundle` 读取网络与脚本；
   - 只在本地分析，不执行平台写操作。
5. 修改 `server/src/platform/login.ts` 后，用真实账号做**只读**验证（状态/积分/实例列表），再进行保活测试。

## 2. 登录主链路（当前实现）

```
GET  https://ta.teleai.com.cn/cowork/auth?source=3
  └─ 302/前端跳转 master-auth
       ?client_id=<动态发现>
       &redirect_uri=<动态发现>
       &response_type=code
       &scope=...
POST master-auth .../accountNameLogin
  body: 账号、加密后的密码、滑块参数
  └─ 返回 code（或 Set-Cookie）
GET  https://agent.teleai.com.cn/superCowork/sapi/api/v1/auth/session?code=<code>
  └─ 返回 operationToken（实测会 401，需回落到回跳）
GET  <login.data.redirectUri>（agent 域，带 code）
  └─ 302 链 → Set-Cookie: operationToken=...（当前可用路径）
```

实现要点：

- **动态发现**：`Login.discover()` 请求登录页 / bundle，提取 `client_id`、`redirect_uri`、master-auth 域名；发现失败时使用内置回退值。平台改版时优先修发现逻辑，而不是硬编码。
- **密码加密**：
  - 从登录页 bundle 获取 RSA 公钥；
  - 生成随机 AES-128 密钥 + GCM IV，加密密码；
  - 使用 RSA-OAEP(SHA-256) 加密 AES 密钥；
  - 按平台字段拼接请求。
- **滑块**：下载滑块背景/缺口 PNG，解码像素，按白色缺口定位；计算滑动轨迹与时间参数。该策略依赖平台当前渲染，平台改版后可能失效。
- **code 交换**：先尝试 `auth/session?code=`；失败（实测 401）则跟随 `redirectUri` 跳转链读取 `Set-Cookie: operationToken`，即原项目验证过的路径。
- **Token 校验**：解析 JWT payload 的 `exp`，拒绝过短/格式不合法 token；导入时先调用只读接口校验。
- **兜底**：滑块无法通过时，用户在平台登录后从 DevTools 复制 `operationToken`，在面板「粘贴 Token」导入。

## 3. 会话调用约定

平台 API 请求需要：

```http
Cookie: operationToken=<token>
Origin: https://agent.teleai.com.cn
Referer: https://agent.teleai.com.cn/teleagent
X-Client-Platform: web
Accept: application/json, text/plain, */*
```

浏览器侧使用 `credentials: include`。本项目服务端直接设置 `Cookie` 头，不依赖浏览器跨域。

发现的基础地址：

| 用途 | Base |
| --- | --- |
| 业务 API | `https://agent.teleai.com.cn/superCowork/sapi` |
| 实例管理 | `https://agent.teleai.com.cn/teleagent-manager/v1` |
| 登录 | `master-auth`（动态发现） |
| 门户 | `https://ta.teleai.com.cn` |

`TA_API_BASE` 可覆盖业务 API（一般不需要）。

## 4. 实例与保活

| 方法 | 路径 | 说明 |
| --- | --- | --- |
| GET | `/instance/list` | 实例列表；`id`、`status`、`name` |
| POST | `/instance/connect` | 返回 `data.connectURL`，打开官方云电脑 |
| POST | `/instance/start` | 启动/拉起；可能返回空 body |
| POST | `/instance/restart` | 平台重启 |
| POST | `/instance/rebuild` | 重置系统盘（高危） |
| POST | `/instance/cancel` | 取消启动/排队 |
| POST | `/instance/refresh` | 刷新实例状态（保活每轮先调用） |
| POST | `/instance/heartbeat` | 心跳 |
| GET | `/service/status` | 云电脑服务状态 |

实例状态（`shared/constants.ts`）：

| 状态码 | 含义 | 保活行为 |
| --- | --- | --- |
| 1 / 2 | 启动中 | 等待 |
| 3 | 休眠/关机 | 掉线处理 |
| 4 | 运行中 | 换票 |
| 5 | 排队中 | 等待 |
| 6 | 重启中 | 等待 |
| 7 | 重置中 | 等待 |
| 8 / 9 | 关机/停止 | 掉线处理 |
| >100 | 异常 | 尝试 start |

## 5. 积分/福利接口

| 方法 | 路径 | 说明 |
| --- | --- | --- |
| GET | `/user/portal/companyStore/userCenter` | 余额、套餐 |
| GET | `/user/portal/companyStore/checkDayTask?theme=light` | 日任务 |
| GET | `/user/portal/companyStore/v3/checkDayTask?theme=light` | v3 日任务（失败回退 v2） |
| POST | `/user/portal/companyStore/...claim...` | 领取（`Api.claimDailyLogin`） |

`Scheduler.claimViaApi()` 先查 dayTask：

- 若活动 `action_status === 'completed'` → `already_claimed`，不重复调用领取；
- 否则调用领取接口；
- 返回成功后再查一次 dayTask 兜底；
- 结果写入 `state.json` 与 `claims.jsonl`。

## 6. 变化与风险

- 平台是 SPA，bundle 文件名带 hash；本项目不锁定 bundle，而是运行时发现关键参数。
- 滑块/风控策略可能变化：优先使用「粘贴 Token」兜底，不要在 UI 里反复重试导致账号风控。
- 实例状态码、字段名可能新增；未知状态按「非运行」处理，保活会尝试 start（有次数上限）。
- `/instance/start` 可能返回空 body，客户端按 `allowEmpty` 处理。
- 所有平台写操作（restart/rebuild/cancel）都需要登录态；未登录时返回 400/401，不盲目重试。
- 本项目不会在日志中输出 token/cookie/password；`Logger.redact` 会脱敏 `operationToken`、`password`、Cookie、`connectURL`。

## 7. 本地复核清单

```bash
# 1. 离线模式只验证 UI / 多账号隔离
TA_OFFLINE=1 TA_DATA_DIR=./.tmp-data npm run dev

# 2. 真实账号：先用只读接口
curl -u admin:pass http://127.0.0.1:8590/api/accounts
curl -u admin:pass http://127.0.0.1:8590/api/accounts/<id>/points
curl -u admin:pass http://127.0.0.1:8590/api/accounts/<id>/instances

# 3. 再验证保活一轮（会调用 connect/heartbeat）
curl -u admin:pass -X POST http://127.0.0.1:8590/api/accounts/<id>/keepalive/reconnect

# 4. 最后才测试 restart/rebuild；rebuild 必须 confirm=RESET
```

真实账号联调时建议先暂停其他客户端/脚本，避免同一账号多端争抢实例状态。
