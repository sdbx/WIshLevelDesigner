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

COPY --from=builder /app/server/package*.json ./server/
COPY --from=builder /app/server/node_modules ./server/node_modules
COPY --from=builder /app/server/dist ./server/dist
COPY --from=builder /app/client/dist ./client/dist

RUN mkdir -p /app/data/uploads

EXPOSE 3001

CMD ["node", "server/dist/index.js"]
