# MCP Server Proof-of-Concept

Demonstrates the MCP server pattern used across the nutrition-agent project (healthkit, instacart, vision servers).

## What it proves

- Creating an MCP server with `@modelcontextprotocol/sdk`
- Registering tools with Zod-typed input schemas
- Communicating over stdio transport (server spawned as subprocess)
- Backing tools with `bun:sqlite` for persistent storage

## Tools

| Tool | Description |
|------|-------------|
| `store_value` | Store a key-value pair (upsert) |
| `get_value` | Retrieve the value for a key |
| `list_keys` | List all stored keys |

## Run

```bash
# Start the server (connects via stdio)
bun run server.ts

# Run tests (spawns the server as a subprocess via MCP client)
bun test
```

## Environment

| Variable | Default | Description |
|----------|---------|-------------|
| `MCP_DB_PATH` | `:memory:` | SQLite database path |
