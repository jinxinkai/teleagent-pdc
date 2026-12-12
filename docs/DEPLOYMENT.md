# 部署与运维

## 1. 环境要求

- Node.js 20.19+（建议 22）；或 Docker 24+ / Compose v2。
- 内存：最低 256MB；建议 512MB+（多账号 + 日志）。
- 数据目录需要对运行用户可写；容器内使用 UID/GID `10001`。
- 平台与部署机网络需能访问 `ta.teleai.com.cn`、`master-auth`、`agent.teleai.com.cn`（未使用 `TA_OFFLINE` 时）。

## 2. Docker Compose（推荐）

```bash
cp .env.example .env
# 必须修改 TA_PANEL_PASSWORD；建议同时修改 TA_PANEL_USER
docker compose up -d
docker compose ps
docker compose logs -f --tail=100
```

拉取 GHCR 镜像：

```bash
echo "$GHCR_TOKEN" | docker login ghcr.io -u <github-user> --password-stdin
docker compose pull
docker compose up -d
```

本地构建：

```bash
docker compose up -d --build
```

健康检查：

```bash
curl -fsS http://127.0.0.1:8590/api/health | jq
```

数据在 `./data`。首次启动会自动创建目录、`.secret` 和默认配置。

### 端口 / 反向代理

Compose 默认映射 `${PORT:-8590}:8590`。如果放在 Nginx 后：

```nginx
server {
  listen 443 ssl http2;
  server_name pdc.example.com;

  client_max_body_size 2m;

  location / {
    proxy_pass http://127.0.0.1:8590;
    proxy_http_version 1.1;
    proxy_set_header Host $host;
    proxy_set_header X-Real-IP $remote_addr;
    proxy_set_header X-Forwarded-For $proxy_add_x_forwarded_for;
    proxy_set_header X-Forwarded-Proto $scheme;
    proxy_read_timeout 120s;
  }
}
```

`TA_TRUST_PROXY=1`（默认）会让 Koa 读取 `X-Forwarded-Proto`，用于 `Secure` Cookie 判断。若代理不设置这些头，请改为 `TA_TRUST_PROXY=0`。

Cloudflare Tunnel 同样可以；确保 WebSocket 不需要（本项目使用普通 HTTP 轮询）。

### 非 root 与卷权限

镜像以 root 启动 entrypoint，修正 `/app/data` 权限后通过 `su-exec app:app` 降权。若你使用只读根文件系统，请至少保留 `/app/data` 可写，并给 `/tmp` 挂 tmpfs。

如果宿主机 `./data` 属于其他用户，entrypoint 会尝试 `chown`；若使用 rootless Docker / NFS，可能需要在宿主机预先：

```bash
sudo chown -R 10001:10001 ./data
```

### ARM64

镜像已发布 `linux/amd64` 与 `linux/arm64`（面板 `ghcr.io/jinxinkai/teleagent-pdc`、桌面保活 `ghcr.io/jinxinkai/teleagent-desktop-session`）。在 ARM 主机（如树莓派 / 香橙派）上：

```bash
uname -m   # aarch64
docker compose pull
docker compose up -d
docker inspect --format '{{.Architecture}}' ghcr.io/jinxinkai/teleagent-pdc:latest
```

本地构建 ARM：

```bash
docker buildx build --platform linux/arm64 -t teleagent-pdc:arm64 --load .
```

### desktop-session（天翼云桌面会话保活）

`docker-compose.yml` 里还有一个 `desktop-session` 服务，用来真正打开云电脑并保持 CLINK 连接。天翼云按“是否还有客户端连着桌面”判定活跃，只换票不会阻止休眠。

- 镜像：`ghcr.io/jinxinkai/teleagent-desktop-session:latest`（多架构），或本地构建 `node:22-bookworm-slim` + `keeper/`；构建时只安装 Chromium（`playwright install --with-deps chromium`），浏览器放在 `PLAYWRIGHT_BROWSERS_PATH=/ms-playwright`。不要换回 `mcr.microsoft.com/playwright` 基础镜像，它自带三套浏览器，体积约 3.4GB；按当前做法约 1GB 级。
- 依赖 `teleagent-pdc` 健康后启动，通过 `POST /api/accounts/:id/desktop/open` 每轮取新的一次性 fullview 链接。
- 需要能访问 `pc.ctyun.cn`、`desk.ctyun.cn:8810`、`*-deskmgr.ctyun.cn:9011`。
- 资源：4 个账号约 1.2 核 CPU、1.3 GiB 内存；账号更多时调 `KEEPER_CONCURRENCY`。

可调环境变量：

| 变量 | 默认 | 说明 |
| --- | --- | --- |
| `KEEPER_HOLD_SEC` | `2700` | 每次连接保持时长（秒），应小于平台的 1 小时空闲阈值 |
| `KEEPER_GAP_SEC` | `30` | 断开后重新连接的间隔 |
| `KEEPER_CONCURRENCY` | `4` | 同时保持的桌面会话数 |
| `ONLY_ACCOUNTS` | 空 | 逗号分隔的账号名/ID，仅保活这些账号 |

> 同一天翼云桌面同时只建议保留一个客户端。若某个账号平时有人手动使用，请用 `ONLY_ACCOUNTS` 排除，避免互相顶替。

```bash
docker compose logs -f --tail=50 desktop-session
curl -s -u admin:pass http://127.0.0.1:8590/api/accounts | jq '.accounts[].keepalive | {relay_state,hibernation}'
```

`scripts/observe-status.sh` 可做长周期观察（每分钟写入 `data/observe/status-YYYYMMDD.csv`）：

```bash
nohup scripts/observe-status.sh >/dev/null 2>&1 &
tail -f data/observe/status-$(date +%Y%m%d).csv
```

## 3. 裸机 / Windows

```bash
npm ci
npm run build
npm start
```

Windows 守护：

```powershell
$env:TA_PANEL_PASSWORD = "your-strong-password"
powershell -ExecutionPolicy Bypass -File scripts\start-dashboard.ps1
```

将快捷方式放入 `shell:startup` 可开机自启。`scripts/start-dashboard.ps1` 是 ASCII-only，兼容 PowerShell 5.1。

## 4. 升级

```bash
docker compose pull
docker compose up -d
```

- 数据布局向后兼容新增文件；不会自动迁移旧版的 `data/config.json`。
- 升级前备份 `data/`（尤其 `.secret` 与账号目录）。
- 如果从原项目迁移：请在新面板重新添加账号，旧 JWT / 密码密文格式不同。

## 5. 备份与恢复

```bash
# 停止写入
docker compose stop

tar -czf teleagent-pdc-data-$(date +%F).tgz data/

docker compose start
```

恢复时解压到同一路径并保持权限：

```bash
tar -xzf teleagent-pdc-data-YYYY-MM-DD.tgz
sudo chown -R 10001:10001 data
docker compose up -d
```

`.secret` 丢失会导致已保存密码无法解密，需要重新登录所有账号。

## 6. 多账号容量与并发

- `TA_TASK_CONCURRENCY` 默认 2；账号很多且平台限流明显时可保持 1-2。
- 每账号保活循环独立；默认 300 秒一轮，最小 60 秒。
- 指标按天文件；默认保留 30 天；日志保留 14 天。
- 单进程设计。不要对同一 `data/` 同时启动两个容器/进程，否则调度会重复。

## 7. 排障

| 现象 | 排查 |
| --- | --- |
| 面板 401 | 检查 `TA_PANEL_PASSWORD` / `TA_PANEL_PASSWORD_HASH`；哈希格式为 `sha256(user:password)` |
| 登录页打不开 | 检查 `TA_HOST=0.0.0.0`、端口映射、防火墙、反代 |
| 登录失败 | 查看 `data/logs/dashboard-*.jsonl`；平台可能要求滑块，使用详情页粘贴 `operationToken` |
| 登录超时 / 网络波动 | 海外或高丢包服务器可在 `.env` 调大 `TA_HTTP_TIMEOUT_MS`（如 `45000`）与 `TA_HTTP_RETRIES`（如 `3`） |
| 保活不动 | 确认账号已登录、`keepalive.enabled`、`TA_OFFLINE` 未开启；查看 `keepalive.last_error` |
| 积分不领取 | 检查账号时区（容器 `TZ`）、`claim_time`、`last_claim_date`、平台接口返回 |
| 打开云电脑 502 | 平台 `instance/connect` 失败或 Token 过期；先刷新/续期 |
| 容器 unhealthy | `docker logs teleagent-pdc`；`curl /api/health`；确认 8590 未被占用 |
| 数据目录权限 | `docker compose exec teleagent-pdc id`；宿主机 `chown -R 10001:10001 data` |

## 8. CI / GHCR

- `.github/workflows/ci.yml`：lint、typecheck、单测、构建、Docker 冒烟。
- `.github/workflows/docker.yml`：推送到 `main` 或 `v*` 标签时构建并推送多架构镜像。
- 首次使用请在仓库 Settings → Actions 允许 workflow；GHCR 包默认继承仓库可见性。
- 如需服务器拉取私有包，创建 PAT（`read:packages`）并 `docker login ghcr.io`。
