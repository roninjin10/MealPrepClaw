# Ticket 01: HealthKit MCP Server Completion

`Depends on:` none  
`External prerequisites:` none

## Goal

Turn `mcp/healthkit-server/index.ts` into a production-ready sidecar with real MCP transport wiring, a hardened companion-app HTTP API, shared schema alignment, and deterministic weekly aggregation for `HealthCollection`.

## Files to Create or Modify

- Modify `mcp/healthkit-server/index.ts`
- Create `mcp/healthkit-server/src/main.ts`
- Create `mcp/healthkit-server/src/mcp.ts`
- Create `mcp/healthkit-server/src/http.ts`
- Create `mcp/healthkit-server/src/storage.ts`
- Create `mcp/healthkit-server/src/contracts.ts`
- Create `mcp/healthkit-server/src/errors.ts`
- Create `mcp/healthkit-server/src/main.test.ts`
- Create `mcp/healthkit-server/src/storage.test.ts`
- Modify `schemas/health-summary.ts`
- Modify `.smithers/components/HealthCollection.tsx`
- Modify `.smithers/prompts/collect-health.mdx`
- Modify `.smithers/workflows/weekly-cycle.tsx`
- Modify `README.md`

## API Contracts and Interfaces

- MCP transport:
  - Support `stdio` for local Smithers sidecar execution.
  - Support Streamable HTTP for remote debugging and contract tests behind `MCP_TRANSPORT=http`.
- MCP tools:
  - `health.receive_daily({ summary, source }) -> { stored: true, checksum, person_id, date }`
  - `health.get_daily({ person_id, date }) -> DailyHealth`
  - `health.get_weekly_summary({ person_id, period_start, period_end }) -> WeeklyHealthSummary`
  - `health.list_persons() -> { persons: [{ person_id, earliest_date, latest_date, day_count, devices[] }] }`
- Companion app HTTP:
  - `POST /v1/daily-summaries`
  - `POST /v1/daily-summaries:batch`
  - `GET /health`
  - Require `Authorization: Bearer <device-token>` and `Idempotency-Key`.
- Shared payload shape:
  - Extend `schemas/health-summary.ts` to include source metadata needed by the app contract: `device_id`, `timezone`, `generated_at`, optional `source_window`.
  - `HealthCollection` must consume `weeklyHealthSummarySchema`, not the current component-local approximation.

## Data Flow and State Management

- Swift companion app collects HealthKit summaries on-device and POSTs normalized daily payloads.
- HTTP layer validates auth, body size, host header, and schema before touching SQLite.
- Storage layer UPSERTs by `(person_id, date)` and stores device metadata for audit/debug.
- `health.get_weekly_summary` performs deterministic aggregation from persisted daily rows and returns the shared weekly schema used by `.smithers/components/HealthCollection.tsx`.
- Weekly workflow reads MCP data only; it never reads HealthKit directly.

## Integration Points

- `.smithers/components/HealthCollection.tsx` must pass explicit `period_start` and `period_end`; the current prompt requires them but the component does not supply them.
- `.smithers/prompts/collect-health.mdx` must be updated to the final tool signature and final output shape.
- `.smithers/workflows/weekly-cycle.tsx` must stop using the ad hoc `computeTargetsSchema` input assumptions and consume the shared health summary shape.
- Ticket 05 builds against this HTTP contract.
- Ticket 04 uses this server in the weekly-cycle mock/integration harness.

## Implementation Tasks

1. Replace the single-file server with a split bootstrap:
   - `main.ts` starts MCP transport and optional HTTP listener.
   - `mcp.ts` registers tools with `registerTool()` and `structuredContent`.
   - `http.ts` handles companion requests.
2. Harden the HTTP endpoint:
   - Reject requests without bearer auth.
   - Enforce host-header validation and localhost allowlist by default.
   - Add request size limits, JSON parse guards, and consistent error envelopes.
   - Persist idempotency keys and short-circuit duplicate POSTs.
3. Align schemas:
   - Remove the local `healthSummarySchema` drift in `HealthCollection`.
   - Use `weeklyHealthSummarySchema` everywhere.
4. Make weekly aggregation deterministic:
   - Average calories/steps/exercise from stored rows.
   - Compute weight trend from persisted weight samples, not the latest raw value only.
5. Document companion payload and auth requirements in `README.md`.

## Testing Strategy

- Unit test SQLite upsert behavior, duplicate idempotency-key handling, and weekly aggregation.
- Integration test HTTP POST -> SQLite -> MCP query round-trip against a temp database.
- Contract test malformed dates, missing auth, partial batch failure, and empty-range weekly summary.
- Add a smoke test that `HealthCollection` can consume the returned schema without local transforms.

## Done When

- The server can be started as an MCP sidecar and as a hardened HTTP ingestion service.
- `HealthCollection` reads the shared weekly schema directly.
- Duplicate companion-app uploads are idempotent.
- Weekly summaries are deterministic and validated end-to-end.
