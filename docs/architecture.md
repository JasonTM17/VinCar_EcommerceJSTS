# Architecture (C003)

Modular monolith: Next.js (apps/web) → NestJS REST API (apps/api) → PostgreSQL (Prisma) + Redis; BullMQ worker later. Shared pure-TS logic in packages/pricing + shared-js (JS/ESM with JSDoc).

Modules in api: health, auth, users, catalog, recommendations, dealers, test-drives, quotes, orders, payments, notifications, admin, promotions, marketing, settlement, selling, inventory, analytics, finance, cms, chat.

## Web design system

`apps/web` mixes a bespoke Tailwind storefront (hero posters, campaign art) with an Ant Design v6 tooling layer: admin (`AdminShell` antd Layout + Sider/Menu) and the seller portal run on antd components (Table, Statistic, Modal+Form, Segmented, Tag, Skeleton, Empty, Alert, Popconfirm) via `AntdRegistry` + `ConfigProvider` (locale vi_VN, colorPrimary `#003F87`). All data logic, fetch calls and payloads stay framework-agnostic; only presentation differs. Status colors are centralized: green ok/gold pending/blue approved/slate inactive/red failure.

## Storefront SEO

Root metadata (metadataBase from `NEXT_PUBLIC_SITE_URL`, title template `%s | AutoNova`, OpenGraph/Twitter) plus per-route server `layout.tsx` files supply Vietnamese titles/descriptions and canonicals; `/me`, `/checkout`, `/login`, `/admin`, `/seller` are noindex. JSON-LD: Organization + WebSite (SearchAction `?q=`) site-wide and Product/Offer per vehicle detail, server-rendered. `app/robots.ts` disallows private/API paths and points at `app/sitemap.ts` (static storefront routes only; `/cms` is excluded because only `/cms/[slug]` exists).

## Marketing toolchain

`MarketingCampaign` rows carry a `code` that doubles as the `utm_campaign` value; `POST /orders` accepts an optional `campaignCode` and writes a CONVERTED `MarketingEvent` with the net order value inside the order transaction, so attribution cannot drift from the sale. Campaign funnel events (SENT/OPENED/CLICKED/SUBSCRIBED) are ingested in batches: counts ≤ 50 become real rows, larger blasts collapse into one row with `metadata.batchCount` (stats multiply by it; SPEND and CONVERTED always carry money in `valueVnd`, never a count). Coupons are validated server-side at order creation (`MarketingService.validateCoupon` inside the order transaction) — the client only names a code; percentage coupons use basis points capped by `maxDiscountVnd`, redemptions are unique per order and limited per user and globally. The deposit is 10% of the net (post-coupon) amount. Banners (`HOME_STRIP` etc.), newsletter subscriptions, and public OPENED/CLICKED tracking complete the storefront surface; `GET /admin/marketing/overview` aggregates coupon/campaign/newsletter KPIs for the admin hub.

## Commerce economics (settlement)

When an order's deposit succeeds (the only PENDING_DEPOSIT → DEPOSIT_PAID transition, claimed atomically), `SettlementService.accrueForOrder` snapshots the commission on the order and credits a `LedgerEntry` (CREDIT `COMMISSION_ACCRUAL`, amount = net − commission, i.e. the dealer earning). The rate comes from the most specific ACTIVE `CommissionRule`: dealer+category > dealer+ALL > global category > global ALL, else 0. Cancelling an accrued order writes an idempotent DEBIT `ADJUSTMENT` reversal, releases the coupon slot and deletes the campaign's CONVERTED event, so a dealer balance (sum CREDIT − sum DEBIT) can never keep value from a cancelled sale. Payouts drain `balance − Σ(PENDING/APPROVED payouts)`; every payout mutation takes a row lock on the Dealer and PENDING → APPROVED → PAID transitions re-validate the available balance at each step, so a reversal between create and pay can never pay out money the dealer no longer has. `GET /admin/settlement/revenue` reports GMV/net revenue/coupon discounts/deposits/refunds plus platform commission derived from the order snapshots (never from the ledger, whose accrual rows store dealer earnings) and per-month/per-dealer tables.

## Financial statistics

`GET /admin/settlement/stats` derives windowed economics for the finance hub: DAILY (≤ 92 days) or MONTHLY zero-filled series, an equal-length previous-window comparison with deltas, derived ratios (take rate, discount burden, refund rate, cancel rate, AOV), a status funnel in money and a top-10 dealer leaderboard — all from bounded queries. `GET /admin/reports/finance.csv` exports the monthly aggregation; `GET /admin/reports/orders.csv` exports orders. Sellers get `GET /selling/stats` (monthly series, MoM growth, commission/discount burden, payouts received, top models) and buyers get `GET /me/finance` (own deposits paid, coupon savings, pending refunds, recent payments) — every figure scoped to the caller's own rows.

## Refund lifecycle

Cancellations of paid orders (and provider captures arriving after cancellation, which flip the payment to REFUND_PENDING instead of SUCCEEDED) produce `Refund` rows in REQUESTED. Staff resolves them via `GET /admin/refunds`, `POST /admin/refunds/:id/approve` (REQUESTED → PROCESSED; the held payment becomes REFUNDED; buyer notified via the outbox) or `POST /admin/refunds/:id/reject` (the deposit returns to SUCCEEDED). Both are audited.

## Seller role and portal

Users with role SELLER bind to one dealer (`User.dealerId`, managed via `POST/GET /admin/sellers`). The `/selling/*` endpoints are dealer-scoped reads: sellers see only their own dealer's orders, revenue series, inventory, upcoming test drives, payouts, and ledger balance; ADMIN/DEALER_MANAGER must pass an explicit `dealerId` query. The Next.js `/seller` portal renders these endpoints behind a client guard.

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

