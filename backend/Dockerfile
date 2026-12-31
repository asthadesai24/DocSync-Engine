# syntax=docker/dockerfile:1

FROM node:24-bookworm-slim

WORKDIR /app

ENV NODE_ENV=production \
    PORT=5000

# Keep the dependency layer reusable when only source files change.
COPY package.json package-lock.json ./
RUN --mount=type=cache,target=/root/.npm npm ci --omit=dev --no-audit --no-fund

COPY src/ ./src/

USER node
EXPOSE 5000

# The endpoint can return HTTP 200 even when MongoDB is disconnected.
HEALTHCHECK --interval=30s --timeout=5s --start-period=15s --retries=3 \
  CMD ["node", "-e", "fetch('http://127.0.0.1:' + process.env.PORT + '/api/v1/health', { signal: AbortSignal.timeout(4000) }).then(async r => { if (!r.ok) throw new Error(); const body = await r.json(); if (body.status !== 'ok' || body.database?.connected !== true) throw new Error(); }).catch(() => process.exit(1))"]

CMD ["node", "src/server.js"]
