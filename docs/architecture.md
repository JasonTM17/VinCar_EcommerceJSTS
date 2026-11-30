# Architecture (C003)

Modular monolith: Next.js (apps/web) → NestJS REST API (apps/api) → PostgreSQL (Prisma) + Redis; BullMQ worker later. Shared pure-TS logic in packages/pricing + shared-js (JS/ESM with JSDoc).

Modules in api: health, auth, users, catalog, recommendations, dealers, test-drives, quotes, orders, payments, notifications, admin.

## One-shot vehicle recommendations

The storefront posts one need (up to 600 characters) to `POST /api/v1/recommendations`. A per-IP limit of 6 requests per minute protects the public endpoint. NestJS calls LongCat server-side with an 8-second timeout and a small token limit; the provider key is never sent to the browser. LongCat returns plain text, which the API parses as a strict allowlisted preference object. Category and powertrain values are validated against currently published catalog values.

The current throttle uses Nest's default in-memory storage per API process and Express `req.ip`. Behind a reverse proxy, configure Express trusted-proxy handling so `req.ip` identifies the client. For multiple API replicas, configure shared throttle storage; the default store does not coordinate limits across processes.

Prisma then filters only `VehicleModel.status = PUBLISHED` and related trims. Budget applies to `VehicleTrim.basePriceVnd`; minimum range applies to `rangeKm`; seating, category, and powertrain apply to model fields. The API returns at most three distinct models with one eligible trim each. Vehicle facts and reason codes are derived from database rows and comparisons, not provider-authored names/specifications. No chat history or raw need/provider content is persisted or logged. A published catalog record does not guarantee dealer stock; displayed price is trim base price, excluding on-road fees/options/discounts/financing.

## Production environment variables

- `DATABASE_URL` — required (PostgreSQL connection string); the API and worker refuse to start without it.
- `JWT_SECRET` and `PAYMENT_WEBHOOK_SECRET` — in production (`NODE_ENV=production`) both must be set to non-default values; `assertRequiredEnv` rejects the development fallbacks (`dev-secret` / `mock-secret`) so a misconfigured deployment fails fast.
- `MOCK_PAYMENTS_ENABLED` — only honored outside production; leave unset/`false` in production so mock payments stay disabled.
- `WEB_ORIGIN` — allowed storefront origin for CORS (default `http://localhost:3000`).
- `PORT` — API listen port (default `4000`).
- `OUTBOX_POLL_MS` — outbox worker poll interval in ms (default `15000`, plus a small random jitter per tick).

## Security

Every API response passes the `securityHeaders` middleware (`X-Content-Type-Options: nosniff`, `X-Frame-Options: DENY`, `Referrer-Policy`, `Permissions-Policy`, and a CSP; `Strict-Transport-Security` is added when `NODE_ENV=production`). Payment webhooks are authenticated with an HMAC-SHA256 signature over the raw body (`x-signature` header, verified against `PAYMENT_WEBHOOK_SECRET`). Rate limiting is applied globally (default 600 requests/minute per IP, stricter on auth/chat endpoints) using in-memory storage per process — behind a reverse proxy configure trusted-proxy handling, and for multiple API replicas use shared throttle storage.

## Database indexes

The Prisma schema ships `@@index` entries on the hot FK/query paths (e.g. `OutboxEvent(status, createdAt)`, `Notification(userId, read, createdAt)`, order/payment `status` + `createdAt` lookups, dealer-scoped slots and inventory), so the common list queries avoid sequential scans.

## Outbox worker

`apps/worker` polls `dispatchOutbox` every `OUTBOX_POLL_MS` with a small random jitter and an in-flight guard so ticks never overlap; the pending poll timer is cleared on SIGTERM/SIGINT. `dispatchOutbox` claims each event atomically (a single `updateMany` flips PENDING → PROCESSING only while the row is still PENDING), so concurrent workers or admin-triggered dispatches cannot double-dispatch; abandoned claims are reclaimed to PENDING after a lease (default 5 minutes).

