# Ticket 09: Gateway Integration

`Depends on:` `01-healthkit-mcp-server-completion.md`, `02-instacart-bridge-completion.md`, `03-vision-server-completion.md`, `05-companion-app-design.md`, `06-recipe-graph-engine.md`, `07-pantry-state-management.md`, `08-preference-learning-loop.md`  
`External prerequisites:` Smithers Gateway auth/scopes and cron support must be available in the target Smithers version.

## Goal

Expose nutrition-agent through Smithers Gateway so mobile clients can create runs, receive live approval requests, decide approvals with scoped auth, and rely on durable weekly/midweek schedules.

## Files to Create or Modify

- Create `.smithers/gateway.ts`
- Create `.smithers/gateway-auth.ts`
- Create `.smithers/gateway-config.ts`
- Create `.smithers/gateway-contract.ts`
- Create `docs/gateway.md`
- Modify `.smithers/package.json`
- Modify `.smithers/smithers.config.ts`
- Modify `.smithers/workflows/weekly-cycle.tsx`
- Modify `.smithers/workflows/midweek-check.tsx`
- Modify `.smithers/workflows/calorie-estimate.tsx`
- Modify `README.md`
- Create `companion/ios/Gateway/GatewayClient.swift`
- Create `companion/ios/Gateway/GatewayModels.swift`
- Create `companion/ios/Approvals/ApprovalInboxView.swift`

## API Contracts and Interfaces

- Gateway registrations:
  - `weekly-cycle`
  - `midweek-check`
  - `calorie-estimate`
- Method mapping:
  - `runs.create` for manual weekly/midweek/calorie-estimate execution
  - `runs.list`, `runs.get`, `approvals.list`, `approvals.decide` for mobile status + approvals
  - `signals.send` reserved for future photo/manual-event inputs
  - `cron.add`, `cron.list`, `cron.trigger`, `cron.remove` for schedule management
- Auth/scopes:
  - household-member tokens: `read`, `approve`
  - automation/admin tokens: `execute`, `admin`
  - approval nodes must carry metadata indicating eligible approvers and household identity

## Data Flow and State Management

- Gateway boot file registers workflows and their schedules.
- Mobile app connects over WebSocket, performs protocol negotiation, receives snapshot + `stateVersion`, and subscribes to active run IDs.
- Approval requests fan out to all authenticated household clients with `approve` scope.
- Approval decisions flow back through `approvals.decide`, resume the workflow, and broadcast state changes to other clients.
- Cron registration persists to Smithers SQLite so weekly and midweek runs survive restarts.

## Integration Points

- Ticket 05 companion app gains a websocket client and approval inbox here.
- Ticket 10 depends on approval metadata and audit visibility exposed through the gateway.
- The workflow files must expose stable workflow keys and schedule metadata for registration.

## Implementation Tasks

1. Add a Gateway bootstrap that imports the three workflows and registers them under stable keys.
2. Add auth configuration with least-privilege scopes and per-household tokens or JWT claims.
3. Register schedules:
   - weekly-cycle in household timezone
   - midweek-check mid-cycle
   - calorie-estimate remains on-demand only
4. Tag approval nodes with metadata the mobile app can render directly.
5. Build a thin iOS gateway client that handles connect, reconnect, snapshot sync, and approval actions.

## Testing Strategy

- Integration test gateway handshake, auth rejection, and scope enforcement.
- Multi-client test for snapshot sync and `stateVersion` updates.
- Approval flow test from mobile client -> gateway -> workflow resume.
- Cron smoke test proving schedules persist across process restart.

## Done When

- A mobile client can connect, see active runs and pending approvals, and act on them.
- Weekly and midweek executions can be scheduled durably through Gateway/cron.
- Approval scopes prevent unauthorized clients from approving order nodes.
