# Ticket 04: Workflow Integration Testing

`Depends on:` `01-healthkit-mcp-server-completion.md`, `02-instacart-bridge-completion.md`, `03-vision-server-completion.md`, `06-recipe-graph-engine.md`, `07-pantry-state-management.md`, `08-preference-learning-loop.md`, `10-progressive-autonomy-implementation.md`  
`External prerequisites:` none

## Goal

Create a deterministic integration harness that can run the weekly cycle, midweek check, and calorie-estimate workflows end-to-end with mocked MCP servers, mocked agents, approval decisions, crash/resume, and side-effect assertions.

## Files to Create or Modify

- Create `.smithers/tests/weekly-cycle.integration.test.tsx`
- Create `.smithers/tests/midweek-check.integration.test.tsx`
- Create `.smithers/tests/calorie-estimate.integration.test.tsx`
- Create `.smithers/tests/helpers/mock-agents.ts`
- Create `.smithers/tests/helpers/mock-mcp.ts`
- Create `.smithers/tests/helpers/workflow-factory.ts`
- Create `.smithers/tests/fixtures/health/*.json`
- Create `.smithers/tests/fixtures/vision/*.json`
- Create `.smithers/tests/fixtures/instacart/*.json`
- Modify `.smithers/package.json`
- Modify `.smithers/workflows/weekly-cycle.tsx`
- Modify `.smithers/workflows/midweek-check.tsx`
- Modify `.smithers/workflows/calorie-estimate.tsx`
- Modify `.smithers/agents.ts`
- Modify `.smithers/smithers.config.ts`

## API Contracts and Interfaces

- Add workflow factory functions so tests can inject:
  - agent implementations
  - MCP tool registry or sidecar endpoints
  - clock/date provider
  - workflow input defaults
- Standardize a mock tool contract layer matching the production MCP tool names exactly.
- Approval-driving helper:
  - `approve(runId, nodeId, payload)`
  - `deny(runId, nodeId, payload)`
  - Must support selection-mode approvals once Ticket 10 lands.

## Data Flow and State Management

- Tests run workflows against temp SQLite databases and fixture-backed MCP server stubs.
- Fake agents emit schema-valid outputs keyed by node ID so tests do not call Anthropic.
- Approval decisions are persisted exactly the way production approvals are persisted.
- Crash/resume tests reuse the same `runId` and verify idempotent side effects after restart.

## Integration Points

- Weekly-cycle coverage must include the full business path:
  - collect health
  - refresh pantry
  - ingest photos
  - compute targets
  - generate plans
  - plan selection approval
  - build cart
  - reserve/select window
  - checkout approval / order placement
  - remember / preference update
- Midweek-check must exercise both `critical` reorder and `on_track` branches.
- Calorie-estimate must exercise both the direct high-confidence path and the clarification path.

## Implementation Tasks

1. Add dependency-injection seams to workflow entrypoints without changing production exports.
2. Build in-process mock MCP servers or tool shims that use the real production tool names and schemas.
3. Create deterministic agent fixtures for planner, vision, shopper, dialog, and fast roles.
4. Write crash/replay tests around the Instacart cart link generation boundary.
5. Add assertions on persisted outputs, node states, approval records, and emitted events.

## Testing Strategy

- Happy-path weekly-cycle integration test.
- Approval-denied test for plan selection and checkout.
- Crash-after-cart-built test followed by resume.
- Duplicate order prevention test with same task idempotency key.
- Midweek critical shortage test that builds a supplemental cart.
- Snapshot-style assertions on final outputs to catch schema drift.

## Done When

- The three workflows can run in CI without real external services.
- Approval gates, resume behavior, and checkout idempotency are all covered.
- Contract drift between prompts, components, workflows, and shared schemas is surfaced by tests instead of production failures.
