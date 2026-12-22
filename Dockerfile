# Build Stage
FROM node:24-slim AS builder
WORKDIR /app

COPY server/package*.json ./server/
RUN npm install --prefix server

COPY client/package*.json ./client/
RUN npm install --prefix client

COPY server ./server
COPY client ./client

RUN npm run build --prefix client
RUN npm run build --prefix server

# Production Stage
FROM node:24-slim AS runner
WORKDIR /app

ENV NODE_ENV=production
ENV PORT=3001
ENV DATA_DIR=/app/data
ENV CODEX_HOME=/app/data/codex
ENV AGY_HOME=/app/data/agy
ENV PATH="/root/.local/bin:${PATH}"

RUN apt-get update \
    && apt-get install -y --no-install-recommends ca-certificates curl tar gzip \
    && rm -rf /var/lib/apt/lists/* \
    && npm install -g @openai/codex \
    && (curl -fsSL https://antigravity.google/cli/install.sh | bash \
        && ([ -f /root/.local/bin/agy ] && ln -sf /root/.local/bin/agy /usr/local/bin/agy || true) \
        && agy --version)

COPY --from=builder /app/server/package*.json ./server/
COPY --from=builder /app/server/node_modules ./server/node_modules
COPY --from=builder /app/server/dist ./server/dist
COPY --from=builder /app/client/dist ./client/dist

RUN mkdir -p /app/data/uploads /app/data/codex /app/data/agy

EXPOSE 3001

CMD ["node", "server/dist/index.js"]
