.PHONY: dev test test-all build typecheck lint deploy

dev:
	bun run --watch server/index.ts

test:
	bun test lib/ tests/

test-all:
	bun test lib/ tests/
	cd mcp/healthkit-server && bun test
	cd mcp/vision-server && bun test
	cd mcp/instacart-bridge && bun test

build:
	bun build --target=bun server/index.ts --outdir dist/

typecheck:
	cd server && bunx tsc --noEmit

lint:
	bunx biome check .

deploy:
	railway up
