# HTTP API

基础路径：`/api`。面板鉴权支持：

```http
Authorization: Basic base64(admin:password)
```

或先调用 `POST /api/panel/login` 获取 `ta_panel` Cookie（HttpOnly、SameSite=Strict、7 天）。

除以下公开端点外，所有 `/api/*` 都需要面板凭据：

- `GET /api/health`
- `GET /api/meta`
- `GET /api/panel/status`
- `POST /api/panel/login`
- `POST /api/panel/logout`

错误响应统一为：

```json
{ "ok": false, "error": "人类可读错误", "code": "machine_code" }
```

校验失败（Zod）额外返回 `issues: [{ path, message }]`。

## 1. 公开端点

| 方法 | 路径 | 说明 |
| --- | --- | --- |
| GET | `/api/health` | 健康检查：`{ok,status,version,uptime_sec,accounts,offline,now}` |
| GET | `/api/meta` | 版本、离线状态、面板鉴权信息、启动时间 |
| GET | `/api/panel/status` | `{authenticated,auth_enabled,user,hint,offline,version}` |
| POST | `/api/panel/login` | body `{user,password}`；成功设置 Cookie |
| POST | `/api/panel/logout` | 清除 Cookie |

## 2. 新前端：账号级 API

所有响应为 `{ok:true,...}`。

### 账号管理

| 方法 | 路径 | 说明 |
| --- | --- | --- |
| GET | `/api/accounts` | `{accounts: AccountSummary[], default_account_id, total}` |
| POST | `/api/accounts` | body `{name?,account,password,remember?,enabled?}`；创建并登录 |
| GET | `/api/accounts/:id` | `{account}` |
| PATCH | `/api/accounts/:id` | body `{name?,enabled?,default?}` |
| DELETE | `/api/accounts/:id` | 停止任务并删除目录 |
| POST | `/api/accounts/:id/default` | 设为默认账号 |

创建账号示例：

```bash
curl -u admin:password \
  -H 'Content-Type: application/json' \
  -d '{"name":"主账号","account":"13800000000","password":"***","remember":true}' \
  http://127.0.0.1:8590/api/accounts
```

响应：

```json
{
  "ok": true,
  "account": { "id": "08ddf562ce93", "name": "主账号", "is_default": true, "...": "..." },
  "login_ok": true
}
```

如果账号创建成功但登录失败，返回 `201`、`login_ok:false` 和 `login_error`；账号保留，可在详情页重试登录或粘贴 Token。

### 登录与凭据

| 方法 | 路径 | body |
| --- | --- | --- |
| POST | `/api/accounts/:id/login` | `{account,password,remember?}` |
| POST | `/api/accounts/:id/token` | `{token}` |
| POST | `/api/accounts/:id/relogin` | 使用保存密码续期 |
| POST | `/api/accounts/:id/logout` | 清除 JWT、密码、token 文件 |

### 配置

| 方法 | 路径 | 说明 |
| --- | --- | --- |
| GET | `/api/accounts/:id/config` | `{config, settings}`；`config` 不含明文/密文密码 |
| PATCH | `/api/accounts/:id/config` | 深层合并配置 |

可写字段：

```json
{
  "auth": { "autoRelogin": true, "reloginDays": 7, "tokenFile": "" },
  "keepalive": {
    "enabled": true,
    "refreshSec": 300,
    "relay": true,
    "relayPingSec": 30
  },
  "points": { "claim_time": "08:05", "catchup_on_start": true, "poll_minutes": 10 },
  "power": {
    "restart_plan": { "enabled": false, "mode": "daily", "time": "04:30", "weekday": 0 }
  },
  "instance_id": ""
}
```

`keepalive` 新增字段：

| 字段 | 默认 | 说明 |
| --- | --- | --- |
| `relay` | `true` | 保持 TeleAgent 云端中继 WebSocket 绑定（`wss://agent.teleai.com.cn/superCowork/sapi/ws`）；与网页版共用会话通道，同时使用网页版 TeleAgent 时应关闭 |
| `relayPingSec` | `30` | 中继 WS ping 间隔，10–600 秒 |

> 关闭保活（`keepalive.enabled=false`）或 `relay=false` 后会立即断开云端中继；重新登录/刷新实例也不会在后台重新绑定。

`auth.account/passwordEnc` 只能通过登录接口写入，不可通过此接口修改。

### 积分 / 福利

| 方法 | 路径 | 说明 |
| --- | --- | --- |
| GET | `/api/accounts/:id/points` | 当前积分快照 |
| POST | `/api/accounts/:id/points/refresh` | 刷新余额 |
| POST | `/api/accounts/:id/points/claim` | 手动触发领取（带幂等） |
| GET | `/api/accounts/:id/welfare/daytask` | 原始 dayTask |
| GET | `/api/accounts/:id/welfare/probe` | 探测福利接口 |
| POST | `/api/accounts/:id/welfare/claim-daily` | 直接调用领取接口（原逻辑） |

### 保活 / 云电脑 / 服务

| 方法 | 路径 | 说明 |
| --- | --- | --- |
| POST | `/api/accounts/:id/keepalive/toggle` | 切换启停，返回 `{enabled,account}` |
| POST | `/api/accounts/:id/keepalive/reconnect` | 立即保活一轮 |
| POST | `/api/accounts/:id/keepalive/interval` | body `{refreshSec}` |
| POST | `/api/accounts/:id/desktop/open` | 返回 `{url}` 官方 connectURL（一次性 fullview 链接，`desktop-session` 服务用它保持真实桌面连接） |
| POST | `/api/accounts/:id/desktop/thumbnail` | body `{image}`（base64/data URL 的 JPEG，≤512KB）；`desktop-session` 上传画面缩略图，返回 `{at}` |
| GET | `/api/accounts/:id/desktop/thumbnail` | 返回 `image/jpeg`；未上传过时 404 `thumbnail_missing` |
| GET | `/api/accounts/:id/instances` | 实例列表 |
| POST | `/api/accounts/:id/instance` | body `{instance_id}`，空字符串为自动选择 |
| GET | `/api/accounts/:id/service-status` | 平台服务状态 |
| GET | `/api/accounts/:id/metrics?range=24h\|7d` | 账号指标 + 领取历史 |

### 电源

| 方法 | 路径 | 说明 |
| --- | --- | --- |
| POST | `/api/accounts/:id/power/restart` | `instance/restart` |
| POST | `/api/accounts/:id/power/rebuild?confirm=RESET` | `instance/rebuild`，必须 `RESET` |
| POST | `/api/accounts/:id/power/cancel` | `instance/cancel` |

## 3. 兼容原项目 API（默认账号 / `?account=`）

| 方法 | 路径 | 响应 |
| --- | --- | --- |
| GET | `/api/status` | 原顶层字段 + `accounts/default_account_id/account_id/offline` |
| GET | `/api/logs?limit=200&level=all&search=&account=` | 日志数组（原形状） |
| POST | `/api/auth/login` | body `{account,password,remember?}` → AuthStatus |
| POST | `/api/auth/relogin` | AuthStatus |
| POST | `/api/auth/logout` | `{ok:true}` |
| POST | `/api/token` | body `{token}` → AuthStatus |
| GET | `/api/config` | 公开配置 + `notify/settings` |
| POST | `/api/config` | 原配置 patch |
| GET | `/api/points` | 积分快照 |
| POST | `/api/points/refresh` | 刷新结果 |
| POST | `/api/points/claim` | 领取结果 |
| POST | `/api/keepalive/toggle` | `{enabled}` |
| POST | `/api/keepalive/reconnect` | `{ok,state,error?}` |
| POST | `/api/desktop/open` | `{ok,url}` |
| GET | `/api/platform/service-status` | 服务状态快照 |
| GET | `/api/welfare/probe` | `{ok,results}` |
| GET | `/api/welfare/daytask` | 原始 dayTask |
| POST | `/api/welfare/claim-daily` | 原始领取结果 |
| POST | `/api/power/platform-restart` | 平台重启 |
| POST | `/api/power/platform-rebuild?confirm=RESET` | 平台重置 |
| POST | `/api/power/platform-cancel` | 取消排队 |
| GET | `/api/settings` | `{settings,panel}` |
| PATCH | `/api/settings` | 全局设置（notify/defaults/default_account_id） |
| POST | `/api/notify` | 更新通知设置 |
| POST | `/api/notify/test` | 发送测试通知 |
| GET | `/api/diagnostics?account=` | 账号状态 + dayTask |

兼容端点通过 `?account=<12位id>` 指定账号；不传时使用默认账号。未添加账号时 `/api/status` 返回空状态而不是 500。

## 4. 数据结构

完整 TypeScript 定义见 [`shared/types.ts`](../shared/types.ts)。

- `AccountSummary`：`id/name/enabled/is_default/runtime/auth/keepalive/points/power/scheduler/desktop_thumbnail_at/last_error`。
- `AuthStatus`：`ok/expires_at/expires_text/days_left/source/account_masked/has_password/auto_relogin/relogin_days/relogin_check_text/error/token_file`。
- `KeepAliveStatus`：`enabled/mode/state/refresh_sec/instance_id/instance_status/instance_status_text/instance_status_reason/hibernation/relay_state/relay_bound_at/relay_peer_online/relay_error/cycles/healed/heartbeats/service_status/next_at/...`。
- `PointsSnapshot`：`balance/plan/updated_at/error`。
- `SchedulerStatus`：`claim_time/poll_minutes/next_claim_at/next_claim_text/last_result/last_claim_date/claiming/catchup_on_start`。

## 5. 状态码

| 状态 | 场景 |
| --- | --- |
| 400 | 参数校验失败、缺少确认参数、未登录平台 |
| 401 | 面板未认证、平台会话失效 |
| 404 | 账号/接口不存在 |
| 409 | 重复账号、同一操作进行中（BusyError） |
| 422 | 保留（Zod 前端错误使用 400） |
| 502 | 平台接口错误/不可达 |
| 500 | 未预期异常（日志记录详细原因） |
