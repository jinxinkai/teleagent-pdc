#!/bin/sh
set -eu

DATA_DIR="${TA_DATA_DIR:-/app/data}"
mkdir -p "$DATA_DIR"

if [ "$(id -u)" = "0" ]; then
  # 绑定挂载的 ./data 通常属于宿主机用户，交给容器内 app 用户写入
  chown -R app:app "$DATA_DIR" 2>/dev/null || true
  exec su-exec app:app "$@"
fi

exec "$@"
