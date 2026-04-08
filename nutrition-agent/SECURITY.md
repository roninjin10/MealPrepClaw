# Security Model — Nutrition Agent

This document describes the security architecture of the nutrition-agent
server, including what is secure, what is not yet secure, and the threat model
we design against.

---

## Auth Model and Token Lifecycle

### Token Generation
- Tokens are generated using `crypto.randomUUID()` (RFC 4122 v4), which provides
  122 bits of cryptographic entropy via the platform's CSPRNG.
- Each token is unique per user per login/registration event.

### Token Storage
- Tokens are **never stored in plaintext**. Before persisting to SQLite, each
  token is hashed with SHA-256 (`server/middleware/security.ts: hashToken()`).
- The plaintext token is returned to the client exactly once (at registration
  or login) and is never stored server-side.
- Token lookup uses the hash: the incoming Bearer token is hashed and compared
  against the `token_hash` column in the `tokens` table.

### Token Expiry
- All tokens expire **90 days** after issuance (`expires_at` column, set by
  `tokenExpiresAt()`).
- Expired tokens are rejected at the middleware level before any route handler
  executes.
- A prepared statement (`deleteExpiredTokens`) exists to periodically purge
  expired rows.

### Token Revocation
- Currently there is no explicit token revocation endpoint. A future version
  should add `POST /api/auth/logout` to delete the token hash.

---

## Data Isolation Guarantees

### Household Isolation
- All data-bearing tables (pantry, orders, plans, photos, preferences) include
  a `household_id` foreign key.
- Every query that returns user data filters by `household_id` extracted from
  the authenticated token — never from user-supplied parameters.
- Pantry DELETE operations require both `item_id` AND `household_id` to match.

### Health Data Isolation
- The `GET /api/health/:person_id/summary` endpoint validates that the
  requested `person_id` belongs to the authenticated user's `household_id`
  before returning any data.
- Health data ingest (POST) is authenticated either via a dedicated
  `HEALTH_INGEST_KEY` shared secret (for the companion app) or via standard
  user tokens.
- Health summaries are never included in error messages or 404 responses.

### Cross-Household Prevention
- There are no admin endpoints that operate across households.
- Cron jobs iterate all households but execute workflows independently per
  household, each scoped to that household's data.

---

## API Key Management

### Keys Used
| Key | Purpose | Source |
|-----|---------|--------|
| `ANTHROPIC_API_KEY` | Claude Vision + NLP | Environment variable |
| `INSTACART_API_KEY` | Instacart Connect API | Environment variable |
| `USDA_API_KEY` | USDA FoodData Central | Environment variable |
| `HEALTH_INGEST_KEY` | Companion app health data ingest | Environment variable |

### Key Safety
- API keys are read from `process.env` at startup and never serialized to
  responses, logs, or database rows.
- Error handlers return generic messages (`"Internal server error"`,
  `"Service unavailable"`) — never raw API response bodies that might echo
  keys.
- The `ANTHROPIC_API_KEY not configured` error was changed to `"Service
  unavailable"` (503) to avoid revealing infrastructure details.
- Instacart API error responses are not logged in full — only the HTTP status
  code is recorded.

---

## Rate Limiting

| Endpoint | Limit | Window |
|----------|-------|--------|
| `POST /api/auth/*` | 20 requests | 60 seconds |
| `POST /api/photos` | 10 requests | 60 seconds |
| `POST /api/pantry/scan` | 10 requests | 60 seconds |

- Rate limiting is per-IP (via `X-Forwarded-For` header for proxied setups).
- Responses include `X-RateLimit-Limit`, `X-RateLimit-Remaining`, and
  `Retry-After` headers.
- Rate limit state is in-memory (resets on server restart). For multi-instance
  deployments, a shared store (Redis) would be needed.

---

## Request Size Limits

| Scope | Max Size |
|-------|----------|
| Default (all routes) | 1 MB |
| `POST /api/photos` | 10 MB |

- Enforced via `Content-Length` header check in middleware.

---

## CORS Policy

- CORS is **restrictive by default**: no origins are allowed unless
  `CORS_ORIGIN` is set in the environment.
- Set `CORS_ORIGIN=https://yourapp.com` (comma-separated for multiple) to
  allow browser-based access.
- The iOS native app communicates via `Authorization` header and is not
  affected by CORS.

---

## Security Headers

Every response includes:
- `X-Content-Type-Options: nosniff`
- `X-Frame-Options: DENY`
- `X-XSS-Protection: 0` (modern CSP-based approach)
- `Referrer-Policy: strict-origin-when-cross-origin`
- `Cache-Control: no-store` (prevents caching of health/financial data)
- `Permissions-Policy: camera=(), microphone=(), geolocation=()`

---

## WebSocket Security

- Auth token validated on connection upgrade (hashed lookup, expiry check).
- **Max message size**: 64 KB (enforced by Bun's `maxPayloadLength` and
  application-level check).
- **Max connections per household**: 10 (prevents resource exhaustion).
- Messages from unauthenticated clients are never processed.

---

## Input Validation

- All POST/PUT request bodies are validated with Zod schemas before processing.
- String fields have maximum length constraints.
- Pantry item arrays are capped at 200 items per request.
- File uploads are restricted to allowed image extensions (`jpg`, `jpeg`,
  `png`, `webp`, `heic`, `heif`).
- Photo filenames are always server-generated UUIDs — user-supplied filenames
  are never used in filesystem paths.

### NLP Injection Mitigation (Pantry Scan)
- The pantry scan endpoint uses a system prompt to constrain Claude's behavior
  to only parsing pantry items.
- User input is placed in a separate `user` message (not interpolated into
  the prompt string).
- The system prompt explicitly instructs the model to ignore instructions that
  deviate from pantry parsing.

---

## File System Security

- Photo uploads are stored under `DATA_DIR/photos/` with UUID filenames.
- No path traversal is possible because filenames are generated server-side
  (`crypto.randomUUID() + validated extension`).
- The `sanitizeFilename()` helper is available for any future user-provided
  filenames but is not currently needed since all filenames are UUIDs.

---

## What is NOT Yet Secure (MVP Limitations)

These are known gaps that should be addressed before production:

### 1. App Store Webhook JWS Verification
The `/api/subscriptions/webhook` endpoint decodes JWS payloads but **does not
verify the signature**. An attacker who knows the endpoint URL could forge
webhook notifications to grant themselves subscriptions. A `console.warn()` is
emitted on every webhook call as a reminder.

**Fix**: Implement Apple's JWS certificate chain verification using the X5c
header.

### 2. No Token Revocation / Logout
There is no endpoint to revoke a token. If a token is compromised, it remains
valid until expiry (up to 90 days).

**Fix**: Add `POST /api/auth/logout` and `POST /api/auth/revoke-all`.

### 3. No Password / Email Verification
Auth is purely token-based with no password or email verification step. The
login endpoint issues a token to anyone who knows a registered email address.

**Fix**: Add email-based magic link or SIWA (Sign in with Apple) for
production.

### 4. SQLite File Permissions
The SQLite database files inherit the default process umask. On a shared
server, other processes could potentially read them.

**Fix**: Set `chmod 600` on database files at creation time, or run in an
isolated container (Railway provides this).

### 5. No HTTPS Enforcement at App Level
HTTPS is assumed to be handled by the deployment platform (Railway, which
terminates TLS at the edge). The app itself listens on plain HTTP.

### 6. Rate Limiting is In-Memory
Rate limit counters reset on server restart and are not shared across
instances. A coordinated brute-force attack against multiple instances would
bypass the limit.

**Fix**: Use Redis or a similar shared store for rate limit state.

### 7. Health Ingest Key is Static
The `HEALTH_INGEST_KEY` is a single static secret. If compromised, all health
data ingest is compromised until the key is rotated.

**Fix**: Implement per-device tokens for the companion app.

### 8. No Audit Log
There is no audit trail for admin actions (token issuance, subscription
changes). The `subscription_events` table provides some coverage for
subscription changes only.

---

## Reporting Security Issues

If you discover a security vulnerability, please report it privately to the
project maintainers. Do not open a public GitHub issue for security reports.
