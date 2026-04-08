FROM oven/bun:latest

WORKDIR /app

# Copy package files first for better caching
COPY package.json bun.lock ./
COPY server/package.json server/bun.lock* server/
COPY schemas/ schemas/

# Install root dependencies
RUN bun install --production --frozen-lockfile

# Install server dependencies
WORKDIR /app/server
RUN bun install --production --frozen-lockfile

# Copy only server source and lib (skip ios/, poc/, tests/, mcp/, companion/)
WORKDIR /app
COPY server/ server/
COPY lib/ lib/

# Create persistent data directory for SQLite
RUN mkdir -p /data/photos

# Environment defaults
ENV DATA_DIR=/data
ENV PORT=3000
ENV NODE_ENV=production
ENV LOG_LEVEL=info

EXPOSE 3000

# Health check — hit the /health endpoint every 30s
HEALTHCHECK --interval=30s --timeout=5s --start-period=10s --retries=3 \
  CMD bun -e "fetch('http://localhost:3000/health').then(r => { if (!r.ok) process.exit(1) }).catch(() => process.exit(1))"

CMD ["bun", "run", "server/index.ts"]
