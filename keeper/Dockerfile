# 只装 Chromium：官方 playwright 镜像自带 Chromium/Firefox/WebKit，体积约 3.4GB。
FROM node:22-bookworm-slim

# playwright-core 不在安装时下载浏览器，运行时从这里找 Chromium。
ENV PLAYWRIGHT_BROWSERS_PATH=/ms-playwright \
    PLAYWRIGHT_DOWNLOAD_CONNECTION_TIMEOUT=120000
RUN npm install -g playwright@1.49.1 \
    && (playwright install --with-deps chromium \
        || (echo "Chromium 下载失败，重试（1/2）" >&2 && sleep 5 && playwright install --with-deps chromium) \
        || (echo "Chromium 下载失败，重试（2/2）" >&2 && sleep 15 && playwright install --with-deps chromium)) \
    && npm uninstall -g playwright \
    && rm -rf /root/.cache /var/lib/apt/lists/*

WORKDIR /app
COPY package.json ./
RUN npm install --omit=dev --no-audit --no-fund
COPY desktop-session.js ./

ENV NODE_ENV=production \
    TA_BASE=http://teleagent-pdc:8590 \
    HOLD_SEC=2700 \
    GAP_SEC=30 \
    MAX_CONCURRENCY=4

CMD ["node", "desktop-session.js"]
