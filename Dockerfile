# syntax=docker/dockerfile:1.7

# ---------- build ----------
FROM node:22-alpine AS build
WORKDIR /app
ENV npm_config_update_notifier=false
COPY package.json package-lock.json ./
RUN npm ci
COPY tsconfig.base.json tsup.config.ts ./
COPY shared ./shared
COPY server ./server
COPY web ./web
RUN npm run build

# ---------- runtime ----------
FROM node:22-alpine AS runtime
RUN apk add --no-cache su-exec tzdata
WORKDIR /app
ENV NODE_ENV=production \
    TA_HOST=0.0.0.0 \
    TA_DATA_DIR=/app/data \
    PORT=8590 \
    TZ=Asia/Shanghai

COPY package.json package-lock.json ./
RUN npm ci --omit=dev && npm cache clean --force

COPY --from=build /app/dist ./dist
COPY docker-entrypoint.sh /usr/local/bin/docker-entrypoint.sh
RUN chmod 0755 /usr/local/bin/docker-entrypoint.sh \
    && addgroup -S app -g 10001 \
    && adduser -S app -u 10001 -G app \
    && mkdir -p /app/data \
    && chown -R app:app /app

EXPOSE 8590
VOLUME ["/app/data"]
HEALTHCHECK --interval=30s --timeout=5s --start-period=20s --retries=3 \
  CMD wget -qO- "http://127.0.0.1:${PORT}/api/health" >/dev/null || exit 1

ENTRYPOINT ["docker-entrypoint.sh"]
CMD ["node", "dist/server/index.js"]
