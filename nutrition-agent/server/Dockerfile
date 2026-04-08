FROM oven/bun:1 AS deps

WORKDIR /app

# Railway builds from repo root; dockerfilePath = "server/Dockerfile"
# so COPY paths are relative to the repo root (nutrition-agent/).
COPY package.json bun.lock ./
COPY server/package.json ./server/
RUN cd server && bun install --production

FROM oven/bun:1

WORKDIR /app

COPY --from=deps /app/server/node_modules ./server/node_modules
COPY --from=deps /app/node_modules ./node_modules

# Copy source directories that the server imports
COPY server/ ./server/
COPY lib/ ./lib/
COPY schemas/ ./schemas/

RUN mkdir -p /data/photos

ENV DATA_DIR=/data
ENV PORT=3000
ENV NODE_ENV=production

EXPOSE 3000

WORKDIR /app/server
CMD ["bun", "run", "index.ts"]
