# Architecture (C003)

Modular monolith: Next.js (apps/web) → NestJS REST API (apps/api) → PostgreSQL (Prisma) + Redis; BullMQ worker later. Shared pure-TS logic in packages/pricing + shared-js (JS/ESM with JSDoc).

Modules in api (see `apps/api/src/app.module.ts`): health, auth, audit, catalog, recommendations, pricing, promotions, battery-rental, notifications, inventory, analytics, finance, quotes, orders, payments, dealers, test-drives, chat, cms, rag, marketing, settlement, selling, service-booking, trade-in, my-finance, referral, reviews, admin. `docs/engineering.md` is the authoritative invariant list; this document describes the contracts behind them.

## Priced options and insurance

`TrimOption` is the single trim-scoped add-on engine. Its `category` is `ACCESSORY` by default or `INSURANCE` for optional insurance packages ("bảo hiểm"); callers must never infer type from Vietnamese display names. Accessory compatibility is intentionally the existing ownership relation: an option is compatible exactly with the trim that owns the row, with the model reached through that trim — there is no separate compatibility join table. Accessory rows may carry nullable storefront `description` and `imageUrl`; `GET /accessories` is a read-only aggregate of ACCESSORY rows on PUBLISHED models, grouped by model and trim with decimal-string `priceVnd`, and performs no pricing calculation of its own. The on-road breakdown carries every selected option as an explicit `options[]` line (`id`, `name`, `category`, decimal-string `priceVnd`) plus `optionsTotalVnd`; the sum is produced with server-side BigInt integer math and is one input to the vehicle total. Quotes persist that breakdown in `snapshot`, so later catalog edits or option deletion cannot rewrite the price or labels the customer saw. Orders never re-price: `amountVnd` is the quote's exact BigInt `totalVnd`, the deposit is integer-derived from the coupon-adjusted amount, and the detailed quote remains available through the order's quote relation. Admin catalog reads expose options with their vehicle trims; create/update/delete mutations are ADMIN-only and audited.

## Web design system

`apps/web` mixes a bespoke Tailwind storefront (hero posters, campaign art) with an Ant Design v6 tooling layer: admin (`AdminShell` antd Layout + Sider/Menu) and the seller portal run on antd components (Table, Statistic, Modal+Form, Segmented, Tag, Skeleton, Empty, Alert, Popconfirm) via `AntdRegistry` + `ConfigProvider` (locale vi_VN, colorPrimary `#003F87`). All data logic, fetch calls and payloads stay framework-agnostic; only presentation differs. Status colors are centralized: green ok/gold pending/blue approved/slate inactive/red failure.

## Storefront SEO

Root metadata (metadataBase from `NEXT_PUBLIC_SITE_URL`, title template `%s | Lạc Việt EV`, OpenGraph/Twitter) plus per-route server `layout.tsx` files supply Vietnamese titles/descriptions and canonicals; dynamic detail routes (`/vehicles/[slug]`, `/cms/[slug]`) override with self-canonicals in their own `generateMetadata` — segment layouts must never canonicalize detail pages onto a listing or non-existent URL. `/me`, `/checkout`, `/login`, `/admin`, `/seller` are noindex. JSON-LD: Organization + WebSite (SearchAction `?q=`) site-wide, Product + BreadcrumbList per vehicle detail, Article per published CMS page, all server-rendered. A `(storefront)/opengraph-image` (next/og, 1200×630, also used as twitter-image) gives every storefront route a default share image; vehicle details override it with the hero image. `app/robots.ts` disallows private/API paths and points at `app/sitemap.ts` (static storefront routes, showroom vehicle details and `GET /cms/pages` published articles — the API exposes only slugs/titles/publishedAt, never block content).

## Marketing toolchain

`MarketingCampaign` rows carry a `code` that doubles as the `utm_campaign` value; `POST /orders` accepts an optional `campaignCode` and writes a CONVERTED `MarketingEvent` with the net order value inside the order transaction, so attribution cannot drift from the sale. Campaign funnel events (SENT/OPENED/CLICKED/SUBSCRIBED) are ingested in batches: counts ≤ 50 become real rows, larger blasts collapse into one row with `metadata.batchCount` (stats multiply by it; SPEND and CONVERTED always carry money in `valueVnd`, never a count). Coupons are validated server-side at order creation (`MarketingService.validateCoupon` inside the order transaction) — the client only names a code; percentage coupons use basis points capped by `maxDiscountVnd`, redemptions are unique per order and limited per user and globally. The deposit is 10% of the net (post-coupon) amount. Banners (`HOME_STRIP` etc.), newsletter subscriptions, and public OPENED/CLICKED tracking complete the storefront surface: the banner strip fires a fire-and-forget `POST /marketing/track` CLICKED (campaign code parsed from the banner's `utm_campaign`/`campaign` link param, silently dropped for non-running campaigns) and newsletter signups forward the Header-stored `autonova_utm_campaign` as `campaignCode` so subscriptions attribute to the campaign that earned them. `GET /admin/marketing/overview` aggregates coupon/campaign/newsletter KPIs for the admin hub.

## Commerce economics (settlement)

When an order's deposit succeeds (the only PENDING_DEPOSIT → DEPOSIT_PAID transition, claimed atomically), `SettlementService.accrueForOrder` snapshots the commission on the order and credits a `LedgerEntry` (CREDIT `COMMISSION_ACCRUAL`, amount = net − commission, i.e. the dealer earning). The rate comes from the most specific ACTIVE `CommissionRule`: dealer+category > dealer+ALL > global category > global ALL, else 0. Cancelling an accrued order writes an idempotent DEBIT `ADJUSTMENT` reversal, releases the coupon slot and deletes the campaign's CONVERTED event, so a dealer balance (sum CREDIT − sum DEBIT) can never keep value from a cancelled sale. Payouts drain `balance − Σ(PENDING/APPROVED payouts)`; every payout mutation takes a row lock on the Dealer and PENDING → APPROVED → PAID transitions re-validate the available balance at each step, so a reversal between create and pay can never pay out money the dealer no longer has. `GET /admin/settlement/revenue` reports GMV/net revenue/coupon discounts/deposits/refunds plus platform commission derived from the order snapshots (never from the ledger, whose accrual rows store dealer earnings) and per-month/per-dealer tables.

## Financial statistics

`GET /admin/settlement/stats` derives windowed economics for the finance hub: DAILY (≤ 92 days) or MONTHLY zero-filled series, an equal-length previous-window comparison with deltas, derived ratios (take rate, discount burden, refund rate, cancel rate, AOV), a status funnel in money and a top-10 dealer leaderboard — all from bounded queries. `GET /admin/reports/finance.csv` exports the monthly aggregation; `GET /admin/reports/orders.csv` exports orders. Sellers get `GET /selling/stats` (monthly series, MoM growth, commission/discount burden, payouts received, top models) and buyers get `GET /me/finance` (own deposits paid, coupon savings, pending refunds, recent payments) — every figure scoped to the caller's own rows.

## Refund lifecycle

Cancellations of paid orders (and provider captures arriving after cancellation, which flip the payment to REFUND_PENDING instead of SUCCEEDED) produce `Refund` rows in REQUESTED. Staff resolves them via `GET /admin/refunds`, `POST /admin/refunds/:id/approve` (REQUESTED → PROCESSED; the held payment becomes REFUNDED; buyer notified via the outbox) or `POST /admin/refunds/:id/reject` (the deposit returns to SUCCEEDED). Both are audited.

## Verified-purchase vehicle reviews

`VehicleReview` holds one rating/text review per `(userId, vehicleModelId)`. There is intentionally no `OrderItem` table in this schema, so review eligibility never trusts a client-supplied vehicle id: PostgreSQL proves the buyer has an `Order` whose `Quote.config.trimId` joins to a `VehicleTrim` of that model, with current order status `DEPOSIT_PAID`, `ALLOCATED`, or `DELIVERED` (`PENDING_DEPOSIT` and `CANCELLED` never qualify). Public review reads are limited to `PUBLISHED` reviews on `PUBLISHED` models, paginate the list, aggregate all visible ratings into count/average/per-star distribution, and expose only the referral-style masked reviewer name — never email or user id. Owners can edit text/rating without changing moderation state or hard-delete their own row; only ADMIN can transition `PUBLISHED ↔ HIDDEN`, and each moderation edge is conditional and audited in the same transaction.

## Seller role and portal

Users with role SELLER bind to one dealer (`User.dealerId`, managed via `POST/GET /admin/sellers`). The `/selling/*` endpoints are dealer-scoped reads resolved by `apps/api/src/common/dealer-scope.ts`: a SELLER sees only their own dealer's orders, revenue series, inventory, upcoming test drives, payouts, and ledger balance; a DEALER_MANAGER is pinned to the `User.dealerId` bound on their record exactly like a seller (an absent `dealerId` query defaults to it, a foreign one is 403, and staff cancellation of an order is limited to that dealer's orders); only ADMIN stays platform-wide and must pass an explicit `dealerId` query. The Next.js `/seller` portal renders these endpoints behind a client guard (Tổng quan · Đơn hàng · Hiệu suất · Tồn kho · Thanh toán).

`POST /selling/orders/:id/deliver` is the single staff handover edge (ALLOCATED → DELIVERED) shared by the seller portal and the admin hub — the same dealer-scope rules apply, so an ADMIN names `?dealerId=` while sellers and managers are pinned. The transition is claimed with one atomic conditional `updateMany` inside a transaction that also writes the `ORDER_DELIVERED` audit row (including the optional handover note) and the buyer's notification; it touches no payment, settlement, reservation, or vehicle-unit rows — delivery is a state transition only and the unit intentionally stays ALLOCATED rather than flipping to SOLD.

The admin hub (`/admin`) is shared by ADMIN and DEALER_MANAGER, so every mixed-role endpoint resolves a dealer scope: ADMIN stays platform-wide while a DEALER_MANAGER is pinned to their own `User.dealerId` (looked up server-side, never from the JWT) for `GET /admin/orders`, `GET /admin/refunds` (through `order.dealerId`), `GET/POST /admin/sellers` and `POST /admin/test-drive-slots`; refund approve/reject re-checks the order owner before claiming. An unbound manager resolves to a non-existent dealer id, so reads fail closed instead of leaking. Platform-wide surfaces such as `GET /admin/audit-logs` stay ADMIN-only.

## One-shot vehicle recommendations

The storefront posts one need (up to 600 characters) to `POST /api/v1/recommendations`. A per-IP limit of 6 requests per minute protects the public endpoint. NestJS calls LongCat server-side with an 8-second timeout and a small token limit; the provider key is never sent to the browser. LongCat returns plain text, which the API parses as a strict allowlisted preference object. Category and powertrain values are validated against currently published catalog values.

The current throttle uses Nest's default in-memory storage per API process and Express `req.ip`. Behind a reverse proxy, configure Express trusted-proxy handling so `req.ip` identifies the client. For multiple API replicas, configure shared throttle storage; the default store does not coordinate limits across processes.

Prisma then filters only `VehicleModel.status = PUBLISHED` and related trims. Budget applies to `VehicleTrim.basePriceVnd`; minimum range applies to `rangeKm`; seating, category, and powertrain apply to model fields. The API returns at most three distinct models with one eligible trim each. Vehicle facts and reason codes are derived from database rows and comparisons, not provider-authored names/specifications. No chat history or raw need/provider content is persisted or logged. A published catalog record does not guarantee dealer stock; displayed price is trim base price, excluding on-road fees/options/discounts/financing.

## Native RAG AI (chatbot + admin assistant)

The `rag` module owns a fully in-repo retrieval pipeline: no external vector store, no embedding API. Text is folded (diacritic-insensitive, shared with the chat NLU), featurized into word unigrams/bigrams plus char n-grams, hashed with FNV-1a into 384-dim L2-normalized vectors and stored as `RagChunk.embedding` JSON — deterministic, so a restart never invalidates the index. Retrieval is hybrid: `0.65 × cosine + 0.35 × IDF-weighted lexical overlap`, per-document chunk cap, and a confidence threshold below which the chatbot keeps its deterministic rule-based reply.

Knowledge sources are reconciled idempotently by `contentHash`: published CMS revisions (never drafts), published vehicle fact sheets, and the builtin support facts. **CMS Live**: `CmsEventsService.lifecycle` fires on publish/unpublish/restore/archive and re-indexes that page immediately — publishing a page makes it answerable without a redeploy; a TTL pass (`RAG_REINDEX_TTL_MS`) reconciles catalog drift, and `POST /admin/rag/reindex` is the manual safety lever.

The chatbot path is gated by the `RAG_CHAT_ENABLED` feature flag (`FeatureFlag` row, admin-toggleable at `PATCH /admin/feature-flags/:key`, 5s read cache, audited). Flag on: the reply text comes from retrieval (LLM generation via DeepSeek's OpenAI-compatible endpoint when `DEEPSEEK_API_KEY` is set, the legacy LongCat key as fallback, deterministic extractive synthesis otherwise), while the rule engine still supplies suggestions/actions/vehicle cards; citations (`[{sourceType, sourceKey, title, href}]`) ride on the response and persist in `ChatMessage.metadata`. Flag off: the exact legacy reply, byte for byte.

`POST /admin/assistant/consult` (ADMIN only, 10/min) is the deep-consulting surface: it retrieves knowledge for the question, attaches a bounded 30-day business snapshot (order counts/values, inventory by status, out-of-stock models, refunds requested, coupons/campaigns, marketing spend vs attributed value, test drives, chat volume — aggregates only, no row-level customer data), answers via the LLM with an offline extractive fallback, and persists + audits every consult as `AssistantConsult`. It is gated by `RAG_ADMIN_ASSISTANT_ENABLED`.

The chunk cache, CMS lifecycle hub and flag cache are in-process state per replica (like the throttler): with multiple API replicas, publish events reindex only the replica that served the CMS write — run `POST /admin/rag/reindex` per replica or rely on the TTL pass to converge them.

## Production environment variables

- `DATABASE_URL` — required (PostgreSQL connection string); the API and worker refuse to start without it.
- `JWT_SECRET` and `PAYMENT_WEBHOOK_SECRET` — the development fallbacks (`dev-secret` / `mock-secret`) are accepted only when `NODE_ENV` is exactly `development` or `test`; `assertRequiredEnv` rejects them for `production`, any other spelling, and an unset `NODE_ENV` alike, so a misconfigured deployment fails fast instead of minting forgeable tokens. Local dev opts in with `NODE_ENV=development` in `apps/api/.env`.
- `MOCK_PAYMENTS_ENABLED` — production-only demo/sandbox payment toggle: the mock completion endpoint (`completeMockPayment`) 404s in production unless this is explicitly `'true'`; outside production the endpoint is always available (`apps/api/src/payments/payments.service.ts`). Leave it unset in production unless the deployment intentionally runs the sandbox provider.
- `WEB_ORIGIN` — comma-separated allowed storefront origins for CORS (default `http://localhost:3000`).
- `API_INTERNAL_URL` — optional server-only Next.js API base URL for server-side fetches and the sitemap; it overrides `NEXT_PUBLIC_API_URL` on the server when the private/internal route differs from the public URL. Browser code still uses only `NEXT_PUBLIC_API_URL`.
- `REDIS_URL` — reserved/infra-only today: `render.yaml` can provide it in the Redis topology, but no API, worker, or web code reads it yet, so changing it has no runtime effect.
- `TRUST_PROXY` — Express trusted-proxy setting; defaults to `1` in production, off otherwise.
- `SWAGGER_ENABLED` — production `/docs` is disabled unless this is explicitly `true`.
- `MAINTENANCE_ENABLED` / `MAINTENANCE_INTERVAL_MS` — embedded production maintenance loop (default on in production, 60s cadence clamped 15s–5min) releasing expired holds and dispatching outbox rows atomically; disable it only when a dedicated worker fleet owns that duty.
- `PORT` — API listen port (default `4000`).
- `OUTBOX_POLL_MS` — outbox worker poll interval in ms (default `15000`, plus a small random jitter per tick).
- `DEEPSEEK_API_KEY` — optional; primary LLM provider for both RAG surfaces (chatbot + admin assistant), OpenAI-compatible. `DEEPSEEK_MODEL` (default `deepseek-chat`), `DEEPSEEK_BASE_URL` and `DEEPSEEK_TIMEOUT_MS` (clamped 3–15s, default 12s) tune it.
- `LONGCAT_API_KEY` — optional; enables LLM generation for recommendations and acts as the RAG fallback when DeepSeek is not configured. Without any key the RAG answers fall back to deterministic extractive synthesis with the same citations.
- `RAG_CHAT_ENABLED` / `RAG_ADMIN_ASSISTANT_ENABLED` — optional; bootstrap the seeded default for the two RAG feature flags (`true`/`false`). Runtime toggling happens through the admin console, not env changes.
- `RAG_ROLE_CONSULT_ENABLED` — optional; bootstrap seed value for the buyer/seller consult feature flag (`POST /consult/buyer`, `/consult/seller`). Runtime state is owned by the admin feature-flag console.
- `RAG_CHAT_OVERRIDE_SCORE` — stricter hybrid-score bar required before RAG text may replace a rule-based catalog/greeting reply, clamped 0.15–0.9 (default 0.30). Support/policy questions outside those strict intents use the fixed 0.15 base bar.
- `RAG_TOP_K` — retrieved chunks per answer, clamped to 1–8 (default 4).
- `RAG_REINDEX_TTL_MS` — full index reconciliation interval, clamped 5s–10min (default 60s); CMS publishes re-index immediately regardless.
- `AUTH_RATE_LIMIT` — register/login requests per IP per minute (default 60).
- `CHAT_RATE_LIMIT` — chat messages per IP per minute (default 20; non-positive or non-integer input falls back to 20).
- `ASSISTANT_RATE_LIMIT` — consult requests per IP per minute across the admin assistant and buyer/seller consult endpoints, clamped 1–60 (default 10).

## Security

Every API response passes the `securityHeaders` middleware (`X-Content-Type-Options: nosniff`, `X-Frame-Options: DENY`, `Referrer-Policy`, `Permissions-Policy`, and a CSP; `Strict-Transport-Security` is added when `NODE_ENV=production`). Payment webhooks are authenticated with an HMAC-SHA256 signature over the raw body (`x-signature` header, verified against `PAYMENT_WEBHOOK_SECRET`). Rate limiting is applied globally (default 600 requests/minute per IP, stricter on auth/chat endpoints) using in-memory storage per process. Production enables `trust proxy` by default so Render/reverse-proxy client IPs are used; set `TRUST_PROXY=false` for direct deployments, and use shared throttle storage for multiple API replicas.

## Database indexes

The Prisma schema ships `@@index` entries on the hot FK/query paths (e.g. `OutboxEvent(status, createdAt)`, `Notification(userId, readAt)` and `Notification(userId, createdAt)` for the customer inbox, order/payment `status` + `createdAt` lookups, dealer-scoped slots and inventory), so the common list queries avoid sequential scans.

## Outbox worker

`apps/worker` polls `dispatchOutbox` every `OUTBOX_POLL_MS` with a small random jitter and an in-flight guard so ticks never overlap; the pending poll timer is cleared on SIGTERM/SIGINT. `dispatchOutbox` claims each event atomically (a single `updateMany` flips PENDING → PROCESSING only while the row is still PENDING), so concurrent workers or admin-triggered dispatches cannot double-dispatch; abandoned claims are reclaimed to PENDING after a lease (default 5 minutes).

