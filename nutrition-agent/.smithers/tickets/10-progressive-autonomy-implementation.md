# Ticket 10: Progressive Autonomy Implementation

`Depends on:` `02-instacart-bridge-completion.md`, `08-preference-learning-loop.md`, `09-gateway-integration.md`  
`External prerequisites:` Smithers `<Approval mode="select">` and `autoApprove` support must be available in the target Smithers version.

## Goal

Use Smithers’ new approval features to turn manual approvals into progressive autonomy: selection-mode plan choice, history-based auto-approval on both gates, guardrail-triggered fallback, and auditable auto-approved orders.

## Files to Create or Modify

- Modify `.smithers/workflows/weekly-cycle.tsx`
- Modify `.smithers/prompts/narrow-plans.mdx`
- Modify `.smithers/prompts/build-cart.mdx`
- Modify `.smithers/prompts/reserve-window.mdx`
- Modify `schemas/preferences.ts`
- Modify `schemas/grocery-order.ts`
- Modify `.smithers/components/CartBuilder.tsx`
- Create `.smithers/lib/autonomy/guardrails.ts`
- Create `.smithers/lib/autonomy/approval-policy.ts`
- Create `.smithers/lib/autonomy/audit.ts`
- Create `.smithers/lib/autonomy/guardrails.test.ts`
- Create `.smithers/lib/autonomy/approval-policy.test.ts`
- Modify `README.md`

## API Contracts and Interfaces

- Plan selection:
  - Replace the custom `narrowingSchema` approval with `<Approval mode="select">`.
  - Options are the three generated plans plus a `regenerate` option if needed.
- Checkout:
  - Use `autoApprove` with a household-specific policy key and the current autonomy readiness state.
  - Persist the approval source: `human`, `auto`, `forced_manual`.
- Audit output:
  - `autonomy_audit` records include `run_id`, `node_id`, `decision_source`, `guardrail_snapshot`, `order_id`, `idempotency_key`, `reverted_mode`, `reason`.

## Data Flow and State Management

- Ticket 08 computes readiness and guardrail history.
- Weekly-cycle reads readiness before each approval gate.
- Smithers auto-approval history handles the consecutive-approval counting.
- Project guardrails decide whether the gate is eligible for auto-approval on this cycle.
- Any guardrail violation forces the cycle back to manual approval and records an audit event.

## Integration Points

- Ticket 02 supplies checkout facts required for guardrails:
  - final total
  - substitutions
  - delivery-window drift
  - idempotency key
- Ticket 09 delivers approval and audit state to mobile clients.
- Ticket 04 needs deterministic tests for approval streaks, fallbacks, and auto-approved checkouts.

## Guardrails That Must Trigger Manual Fallback

- Order total exceeds budget cap.
- Any explicit allergen or forbidden food appears in the final cart.
- Delivery window drifts more than 4 hours from preference.
- Instacart substitutes into an explicit or high-confidence inferred aversion.
- Calorie/photo confidence is too low for the cycle and materially changes targets.
- Pantry forecast or midweek shortage indicates the plan is unstable.
- Checkout page fingerprint does not match the stored idempotent pre-click state.

## Implementation Tasks

1. Convert plan selection to selection-mode approval.
2. Introduce project-level guardrail evaluation before both approval nodes.
3. Configure `autoApprove` separately for:
   - plan selection
   - checkout
4. Record audit rows and emit gateway-visible events for every auto-approved decision.
5. If any guardrail fails, downgrade the cycle to manual approval and update autonomy state via Ticket 08 reducers.

## Testing Strategy

- Approval streak tests proving auto-approval only activates after the required clean history.
- Guardrail tests for budget, allergen, delivery-window drift, and substitution failures.
- Duplicate-order test proving auto-approved checkout still respects idempotency.
- Audit test confirming every auto-approved checkout creates a persisted audit record.

## Done When

- Plan selection uses selection-mode approval instead of custom narrowing payloads.
- Checkout can auto-approve only when readiness and guardrails both pass.
- Any unsafe condition reverts the cycle to manual approval and leaves an audit trail.
