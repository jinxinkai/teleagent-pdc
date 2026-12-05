FROM mcr.microsoft.com/playwright:v1.49.1-noble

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
