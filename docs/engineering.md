# Engineering Notes

## Purpose
AutoNova — O2O commerce platform for electric vehicles: storefront research →
configure → on-road/finance estimates → quote → test-drive → deposit order →
payment → allocation. A native RAG layer (feature-flagged) grounds the
storefront chatbot and the admin consulting assistant in CMS Live content,
catalog fact sheets and support facts.

## Stack and versions
Node 24, pnpm 11, TypeScript 5.9. API: NestJS 11 + Prisma 6 + PostgreSQL 16
(docker, 127.0.0.1:5434) + Redis 7. Web: Next.js 16 (App Router, Turbopack)
+ antd 6 for admin. Worker: plain PrismaClient outbox poller.

## Commands
- `docker compose up -d db redis` — start PostgreSQL + Redis.
- First run only: `cp -n apps/api/.env.example apps/api/.env` and
  `cp -n apps/web/.env.example apps/web/.env.local`. `-n` keeps an existing
  file untouched — never overwrite a working `.env`.
- `pnpm install`, then `pnpm prisma:generate` (migrate does not generate the
  client), then `pnpm --filter @autonova/api exec prisma migrate deploy`
  then `pnpm db:seed` — migration-backed schema sync + idempotent seed (identities: admin@autonova.local / Admin123!,
  customer@autonova.local / Customer123!, seller@autonova.local / Seller123!,
  manager@autonova.local / Manager123!, plus the demo corpus staff
  demo.seller01-07@autonova.local / Seller123! and
  demo.manager01-03@autonova.local / Manager123!).
  The deterministic demo corpus also fills commerce, marketing, finance,
  operations, reviews, saved vehicles, test-drive/service agendas, inbox,
  chat/assistant usage, audit, and processed outbox history with namespaced
  `seed-demo-*` rows so reseeds converge instead of multiplying data.
  The seed refuses `NODE_ENV=production` or a non-local `DATABASE_URL` unless
  `ALLOW_PRODUCTION_SEED=true` is set for an intentional one-time bootstrap.
- `pnpm dev` — API :4000 + web :3000 (+ worker).
- `pnpm perf:budget` - after `pnpm build`, checks first-load JS gzip budgets from `apps/web/.next` (storefront <=350 KB, admin/seller <=600 KB, shared base <=220 KB, single chunk <=220 KB); exits 2 with NOT_RUN if `.next` is absent. CI runs this step immediately after `pnpm build`.
- Production delivery optimizations: the API applies `compression` (gzip/deflate above 1 KB) and public `Cache-Control` headers (`public, max-age=30, stale-while-revalidate=60`, feature flags 10s) on non-user GETs (`/vehicles`, `/dealers`, `/promotions`, `/marketing/banners`, `/vehicles/reviews/summary`, `/feature-flags`). Vehicle detail pages export `generateStaticParams` from `/vehicles?limit=50` (build failure safe: returns `[]` and stays dynamic) so all published model pages are prerendered with ISR `revalidate=60` on the Vercel CDN. Additive migration `20261231090000_public_catalog_indexes` adds hot-path indexes `VehicleModel(status, createdAt)`, `Dealer(status, name)` and `Promotion(status, startsAt, endsAt)`. Vercel project functions run in `sin1` (co-located with Render Singapore and Vietnam users) and `.github/workflows/keep-api-warm.yml` pings the production health endpoint every 10 minutes during Vietnam daytime (06:00-22:59 ICT, ~527/750 free Render instance-hours) to avoid free-tier cold starts while letting it sleep overnight.
- Round 2 performance: `GET /vehicles?includeReviewSummary=1` returns bounded page-scoped `reviewSummaries` in the same response so `/vehicles` fetches its catalog + review badges in one API request (legacy fallback retained if the field is absent; summary query failure returns `[]`). `/vehicles` is now static/ISR (`revalidate=60`, prerendered HTML contains all showroom cards, form and JSON-LD; no `searchParams` on the server): URL `q`/`category` filtering happens client-side in `VehiclesCatalog`, synced through `useSearchParams` (inside a tiny Suspense child so the static shell keeps every card), with popstate/back-forward, live result announcements and fail-closed badges; query-string screenshots for no-JS/crawlers intentionally show the unfiltered static catalog. Storefront heavy widgets (`PaintStage3D`/3D showcase, financing calculator, reviews section, garage actions) are phase-split with `next/dynamic` plus an error boundary and stable fallbacks; `/` and `/vehicles/[slug]` first-load budgets stay well under limits. Admin analytics dashboard/series/journey/experiments and admin review psychology report use bounded TTL micro-caches (15s/10s and 30s) with validation and the `funnelDashboard` gate executed before any cache/Redis read, generations preventing write-after-invalidate races, and `Cache-Control: private, no-cache` + Express weak ETag / `If-None-Match` conditional 304 after auth/role/gate/handler success (CSV export untouched). With `REDIS_URL` configured, analytics results are shared via namespaced Redis TTL keys (cleared/versioned by `invalidateCache`, falling back to the local map on errors) and review psychology invalidations are broadcast over Redis pub/sub; with Redis unset production falls back to the bounded in-process caches/local invalidation as before. Public CMS page reads and `/accessories` use the success-only `PublicCacheInterceptor` (30-60s, 404/error responses never get a public header). Migration `20261231100000_admin_perf_indexes` adds `VehicleReview(status, createdAt)`, `VehicleReview(createdAt)`, `AuditLog(action, createdAt)` and `MarketingEvent(createdAt)`.
- `pnpm typecheck` / `pnpm test` / `pnpm build` - the exact CI gates;
  `pnpm lint` — ESLint flat-config gate over plain JS/MJS (scripts, configs);
  TS is covered by typecheck. All four run in the CI `quality` job.
- CI also has an `e2e` job: fresh postgres+redis services, `prisma generate` +
  `migrate deploy` + `pnpm db:seed`, API production build started on :4000,
  web in `next dev` on :3000 (dev chunks stay unminified so the chunk-content
  assertions in `e2e-vehicle-color`/`e2e-paint-polish*` hold), `NODE_ENV=test`
  so the disabled-email sender no-ops instead of throwing, then `pnpm test:e2e`.
- `pnpm --filter @autonova/api test` - jest plus two `node --test` files
  (`finance/finance.simulate.test.mjs`, `catalog/storefront-migration.test.mjs`);
  `pnpm --filter @autonova/web test` - Node test runner. Single suite:
  `pnpm --filter @autonova/api exec jest src/rag/rag-index.service.spec.ts`.
- `scripts/e2e-ev-growth.mjs` — isolated EV-growth acceptance fixture. It refuses
  to run unless `NODE_ENV=test` and `DATABASE_URL` is
  `postgresql://evtest:fixture@127.0.0.1:55941/evtest` (no query string), with the
  API on `:45941` and web on `:35941` against that same isolated database. The
  script forces the seven growth flags on, then restores their original values in
  `finally`; start the isolated services, run migrations + seed first, then run
  `node scripts/e2e-ev-growth.mjs [--api-only|--browser-only]`.
  `node scripts/ev-growth-worker-check.mjs --isolated-worker` runs the two-worker
  price-watch/outbox/opt-out check against the same isolated database (it also
  restores its fixture rows in `finally`). Never point either script at a shared
  or deployed database.
- `scripts/e2e-conversion-phase2.mjs` (`pnpm e2e:conversion-phase2`) - isolated
  acceptance fixture for the conversion-phase2 work using the same fixed
  localhost database/ports guard: reviews summary + SSR JSON-LD/card badges,
  notification preferences, consent-gated price-drop email + paused watch/stop,
  24h test-drive reminder, admin paging/funnel/experiments, web_vital allowlist,
  and headless browser checks at 360/1440 (PDP CTA/sticky bar, listing badge,
  inbox pagination, admin analytics/dashboard). It cleans its fixture rows and
  restores flags/preferences in `finally`.
- `GROWTH_SWEEP_MS` - cadence for the shared price-watch observe/deliver,
  24h test-drive reminder sweep, opt-in cart-discount `CART_DISCOUNT_ALERT`
  sweep and 90-day `GrowthSession` retention sweep, default 15 minutes clamped
  60s..24h.
  It runs in the standalone worker and in the API's in-process maintenance loop
  (the production single-service topology), so price alerts still deliver when no
  worker container is deployed.
- `pnpm test:e2e` - live chain of 15 `scripts/e2e-*.mjs` journeys against a running
  seeded API (checkout, presales, rate-limit, chat, chat-cms, rag, marketing,
  owner-finance, seo, vehicle-color, paint-polish, paint-polish2, ops-deep,
  growth-retention, browser). The browser journey uses `playwright-core` with
  the system Chrome/Edge executable (override with
  `PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH`) and requires both API and web running;
  it logs in through the real UI, completes a test-drive booking through the
  admin UI, filters the audit explorer, checks all admin routes, logs in as the
  seller and checks every seller route, crawls the public storefront routes and
  exercises the `/finance` and `/on-road` calculators (54 browser checks,
  zero uncaught `pageerror`). One at a time: `node scripts/e2e-rag.mjs`.
  `e2e-rate-limit.mjs` is the exception — it spawns its own API on :4100 from
  `apps/api/dist/main.js`, so build first and keep :4100 free;
  `e2e-vehicle-color`/`e2e-paint-polish*` also need `WEB_URL`
  (defaults to `http://127.0.0.1:3000`; only set it if the dev web was moved).
  Cart acceptance scripts are separate manual runs (`pnpm e2e:cart`,
  `pnpm e2e:cart:browser`) because they mutate the demo cart and a fixture
  promotion; both refuse non-loopback API/web URLs unless
  `ALLOW_NON_LOCAL_E2E=1` is explicitly set for a dedicated test environment.
  Deep-insights acceptance is separate manual runs too: `pnpm e2e:insights`
  (read-mostly API; `--skip-consults` avoids the admin assistant consult rows;
  non-loopback `API_URL` requires `ALLOW_NON_LOCAL_E2E=1`) and
  `pnpm e2e:insights:browser` (read-only Playwright system browser across
  admin/seller/customer deep pages), with pure helpers in
  `scripts/lib/insights-e2e.mjs` and self-tests in `insights-e2e.test.mjs`.
  The chain does not exercise the Web-Speech mic on `/recommend` or the intro-film
  dialog/poster (and only checks render/runtime errors on `/admin/trade-in` and
  `/recommend`); `/vr/<id>` headers and speech helpers are covered by
  `apps/web/src/lib/speech.test.mjs` + `security-headers.test.mjs`.
- Seeding a **deployed** demo: three idempotent admin HTTP-API scripts, all
  configured from a `SEED_*` env file and none resetting existing rows, plus
  two direct-Prisma demo seeds (`seed:growth`, `seed:community`) documented
  below. `scripts/seed-production-api.mjs`
  (`pnpm seed:api`) adds promotions/coupons/banners/CMS/campaigns/units/slots
  **through the admin HTTP API** (no database credentials); it is keyed by code,
  title, slug, deterministic `LVSEED27…` VIN and
  `(dealer, date, startTime)`, so a second run answers 409 and writes nothing.
  `scripts/seed-production-orders.mjs` (`pnpm seed:orders`) adds demo customers
  and paid orders by driving the real checkout flow
  (`/auth/register` → `/quotes` → `/orders` → `/payments/:id/mock-pay`), so the
  deposit, commission, ledger accrual, inventory reservation and payment event
  are all written by the service layer; customers are fixed emails and orders
  carry `seedorder-c<i>-k<k>` keys, and it plans from real `IN_STOCK` units so
  it cannot oversell. `scripts/seed-production-reviews.mjs`
  (`pnpm seed:reviews`) turns every eligible paid order into a verified
  customer review through `POST /vehicles/:modelId/reviews`, rewrites short
  existing reviews through the owner `PATCH /reviews/:id`, and generates deep
  Vietnamese text from a deterministic persona/vehicle/rating corpus
  (`scripts/lib/review-corpus.mjs`). Those reviews are what the RAG
  customer-psychology digest indexes (see below).
  `scripts/seed-production-growth.mjs` (`pnpm seed:growth [--dry-run|--verify|--scale=N]`)
  is an idempotent direct-Prisma growth demo seed for the new admin dashboards:
  600 sessions/3,674 events across 45 days (funnel + `home_resume`/`pdp_cta`/`voucher_offer`
  arms), 12 garage drafts for existing customers and 15 price watches on priced trims.
  It reads only `DATABASE_URL`/`DATABASE_URL_UNPOOLED` (shell wins; default `.env`),
  deletes/reinserts only deterministic `seed-growth-*` namespaces, never
  overwrites non-seed watches, and attaches drafts/watches only to synthetic
  demo accounts (`demo.customer*@autonova.local` / `seed.customer.*@demo.lacviet.local`),
  never arbitrary real customers.
  `scripts/seed-production-community.mjs` (`pnpm seed:community [--dry-run|--verify|--scale=N]`)
  seeds deterministic `seed-community-waitlist-*` rows across all four waitlist
  statuses (linked demo owners plus guests) and fills official replies on the
  stable first 8 published reviews with body >=60 chars without overwriting any
  existing adminReply; it reads only `DATABASE_URL`/`DATABASE_URL_UNPOOLED` and
  is idempotent.
  `scripts/seed-production-order-details.mjs` (`pnpm seed:order-details [--dry-run|--verify]`) enriches order detail
  demo data through the real HTTP API only for synthetic `seed.detail.*` accounts and
  `seeddetail-*` idempotency keys (15 lifecycle-spread orders with coupon/campaign/referral/trade-in/refund/VIN detail;
  reruns skip existing keys; non-local writes require `ALLOW_NON_LOCAL_SEED=1` and the script never prints secrets).
  Configuration: merges `SEED_*` keys across existing files in precedence order
  `.env.seed`, `.env`, `apps/api/.env` (or `SEED_ENV_FILE` / `--env-file=`;
  earlier files win over later ones, and a value exported in the shell wins over
  all files). **Only `SEED_*` keys are read**, so deploy tokens and database URLs
  in those files never reach the process. Keys:
  `SEED_API_URL` (default local), `SEED_ADMIN_EMAIL`/`SEED_ADMIN_PASSWORD`,
  `SEED_ORDERS_CUSTOMERS`, `SEED_ORDERS_PER_CUSTOMER`,
  `SEED_CUSTOMER_PASSWORD`, `SEED_ORDERS_CUSTOMER_PASSWORD`,
  `SEED_LOGIN_DELAY_MS`, `SEED_SCALE`, `SEED_HTTP_TIMEOUT_MS`, `SEED_HTTP_RETRIES`,
  `SEED_SLOT_DELAY_MS` (pace slot writes under the 600 requests/minute global
  throttle), `SEED_REVIEW_DELAY_MS`, `SEED_REVIEW_MIN_BODY`. Flags:
  `--dry-run` (accurate plan, no writes), `--verify` (read-only totals),
  `--scale=`, `--api=`, `--env-file=`, `--delay=`, `--min-body=`, `--limit=`.
  Requests retry 408/429/502/503/504 with backoff, which covers the free
  instance waking up; a retried POST is safe because every natural key is
  unique. Copy `.env.example` lines or create a gitignored `.env.seed` for a
  deployment. `prisma/seed.ts` itself refuses a non-local database unless
  `ALLOW_PRODUCTION_SEED=true` and resets seed rows, so it is not the tool for
  topping up a live demo.
- `PrismaService` is exported once from the `@Global()` `PrismaModule` and caps
  each process pool at `connection_limit=10` by default (worker: `5`; override
  with `PRISMA_CONNECTION_LIMIT` or an explicit `connection_limit` in
  `DATABASE_URL`). A single shared client keeps Postgres `max_connections`
  predictable during concurrent reports and long E2E chains.
- `node apps/web/scripts/make-intro-poster.mjs [--seek 5]` - regenerates the intro
  film poster (requires ffmpeg on PATH).
- `prettier` is a devDependency but the repo is not prettier-formatted yet, so a
  repo-wide `format:check` gate is a deliberate follow-up — CI enforces `pnpm lint`
  (ESLint) instead of reformatting 602 tracked TS/JS files in one commit.
- `scripts/stop-api.ps1` / `scripts/stop-api.cjs` and `scripts/stop-web.ps1` —
  stop local Windows servers before Prisma generate or `.next` rebuilds.

## Docker & deploy
- Dockerfiles are multi-stage with manifest-first layer caching: dependency
  install is cached until a manifest/lockfile change, source-only rebuilds
  finish in ~95s. `.dockerignore` must keep `**/node_modules` (nested, not just
  root) or the host tree corrupts the container pnpm layout, and must exclude
  every `.env*` variant at any depth.
- `pnpm deploy` corrupts the workspace node_modules state of the stage it runs
  in, so it is isolated in a dedicated `pack` stage — the compose `migrate`
  service runs from the pristine `build` target.
- The generated Prisma client is copied into the `.pnpm` instance only (the
  deploy-root copy is unreachable dead weight; no source imports `.prisma/client`
  directly). rm before cp or the stub shadows the real client.
- Images publish to ghcr.io (`vincar-api`/`vincar-web`/`vincar-worker`) via the
  docker-publish workflow on release; OCI source labels link them to the repo.
- Full production-like local stack: copy `.env.prod.example` to `.env.prod`, fill
  it in, then `docker compose -p autonova-prod -f docker-compose.prod.yml
  --env-file .env.prod up -d --build` (db, redis, migrate, api, worker, web,
  db-backup; strict env guards fail fast on missing secrets — `config` errors
  out naming each missing var). `.env*` at any depth is gitignored; only the
  examples are committed.
- `db-backup` dumps the DB with `pg_dump -Fc` into the `autonova_prod_backups`
  volume every `BACKUP_INTERVAL_SECONDS` (default 86400), keeping the newest
  `BACKUP_KEEP` dumps (integer >= 1, default 7); dumps are written to a `.tmp`
  name and moved into place so a killed dump never survives retention.
  Restore (stop the app first, then run pg_restore from the `db-backup`
  container, which mounts the backups volume and carries PGPASSWORD/DB_USER/
  DB_NAME — the `db` container cannot see /backups):
  `docker compose -p autonova-prod -f docker-compose.prod.yml --env-file .env.prod stop api worker`
  then `docker compose -p autonova-prod -f docker-compose.prod.yml --env-file .env.prod run --rm --no-deps db-backup sh -c 'pg_restore -h db -U "$DB_USER" -d "$DB_NAME" --clean --if-exists /backups/<file>.dump'`
  (drop and recreate the DB empty first for a full restore). Dumps live in a
  Docker volume, never in git — copy them off-host for off-site retention, and
  note `docker compose ... down -v` destroys `autonova_prod_backups` too.
  `PGPASSWORD` in the sidecar env is visible via `docker inspect`, same as the
  `db` service — acceptable for a single-host stack, keep the host locked down.
- `.next/standalone` is only emitted when `VERCEL` is unset (`apps/web/next.config.mjs`
  turns standalone off on Vercel). A checkout that has run the Vercel CLI carries
  `apps/web/.env.local` with `VERCEL=1`, and Next loads it, so a plain local
  `pnpm build` prints `[sync-standalone] … skipping` and still exits 0. The Docker
  build is unaffected (`**/.env*` is dockerignored, so the image build never sees
  it). To reproduce the image build locally, pass an empty value
  (`VERCEL=""` in posix shells, `$env:VERCEL=''` in PowerShell) before building.
- Production: Render runs the API from the repo (build: `pnpm install --frozen-lockfile`
  + package/api builds; start: `prisma migrate deploy && node apps/api/dist/main.js`),
  and Vercel builds the storefront on push to `main`. `render.yaml` documents the
  paid scale-out blueprint, not the free single-service topology that is live.
  The production database is **Neon** (project `gentle-darkness-53130394`, branch
  `production`, Singapore): `DATABASE_URL` and `DATABASE_URL_UNPOOLED` on the
  Render service both hold the direct (unpooled) endpoint, which keeps the
  boot-time `migrate deploy` working; the pre-cutover Render Postgres
  (`lacviet-ev-db`, free tier expiring 2026-12-30) is retained only as a rollback
  backup and no longer receives writes.

## Layout
`apps/api/src/<module>` (auth, catalog, chat, cms, rag, marketing,
settlement, selling, …) — co-located `*.spec.ts`; `apps/web/src/app`
storefront `(storefront)` + `/admin` + `/seller`; `packages/` shared pure TS;
`scripts/e2e-*.mjs` live journeys; `docs/prd.md` + `docs/architecture.md`.
`archive/client` + `archive/server` are the intentionally preserved pre-monorepo
studio sources (see `6628d44`); they are outside the pnpm workspace, Docker
context, and live app.

## Risk tier
T2 — public product; chat stores user messages; money as BigInt VND.

## Invariants
- Server is source of truth for price/stock/status; money never floats.
- Chat is fail-closed: any RAG/flag failure degrades to the deterministic
  rule-based reply, never a 500; flag OFF keeps replies byte-identical.
- RAG citations always point at published sources; the index only ingests
  published CMS revisions, PUBLISHED vehicle models, builtin facts and a
  per-model digest of PUBLISHED verified reviews (`sourceType: "review"`,
  `href: /vehicles/<slug>#reviews`). The review digest is deterministic
  aspect/sentiment analysis (`apps/api/src/rag/rag-review-digest.ts`), the same
  code behind `GET /admin/reviews/psychology`; quotes are redacted and carry no
  reviewer identity.
- Feature flags toggle live via `/admin/feature-flags` (audited, 5s cache);
  env values only bootstrap the seeded default. The seven growth flags
  (`growthEvents`, `guidedFinder`, `costPreview`, `garageDrafts`, `priceAlerts`,
  `homeResume`, `funnelDashboard`) are added by migration with default OFF and are
  toggled live through the same admin screen; the public `/feature-flags` view is
  an allowlist (RAG flags + growth UI flags, never admin-only `funnelDashboard`).
- Growth measurement and personalization are separate opt-ins (defaults OFF).
  The client generates an anonymous UUID kept in `sessionStorage`, expires after
  30 minutes of inactivity, and clears it on logout/login/account switch/account
  change/consent withdrawal; the queue retries at most once with the same event
  IDs and stops on any non-5xx response. Payloads are allowlisted (event kind,
  bounded position/duration/count, enum result/group, model/trim id, sanitized
  utm source/medium and verified campaign code; `web_vital` only adds allowlisted
  metric lcp/inp/cls/fcp/ttfb, integer value 0..120000 (CLS milli-units) and rating
  good/needs_improvement/poor, captured only while consent + growth flag are active
  with `buffered:false`; delayed consent/route changes never replay old entries) -
  never raw URLs, free text, IPs, tokens, voice transcripts, phone numbers or addresses. `POST /growth/events`
  enforces UUIDs, 1..20 events, enum/field bounds, active session within 30 min,
  and 90 requests/min; the API rejects the three commerce kinds
  (`test_drive_booked`, `order_created`, `deposit_paid`) from the browser.
  Commerce writes those server-side events inside the creating transaction or
  via additive DB triggers for deposit/cancel/refund transitions, using unique
  `type:businessId` ids and ignoring missing/expired sessions. `growthEvents` OFF
  rejects ingestion and stops client sends; commerce keeps working. Sessions older
  than 90 days are deleted by the growth sweep (events cascade).
- Garage drafts are owner-scoped and version-optimistic (20-draft cap, selections
  only — no quotes/tokens/prices), and availability is recomputed server-side with
  an explicit reason (`MODEL_UNAVAILABLE`, `TRIM_UNAVAILABLE`, `COLOR_UNAVAILABLE`,
  `OPTION_UNAVAILABLE`, `RENTAL_PLAN_UNAVAILABLE`) instead of silently repairing a
  draft. Price watches are unique per `(ownerId, trimId)`, owner-scoped, idempotent
  PUT while enabled, reset the baseline on disabled→enabled, and are swept in
  bounded keyset batches every `GROWTH_SWEEP_MS`. A drop enqueues a
  `WATCH_PENDING` outbox row keyed `price:<watchId>:<version>` in the same
  transaction as the conditional version update; delivery re-checks enabled +
  version + current published price + owner before one idempotent inbox row.
  Hidden/unpriced models pause the watch (`paused=true`, shown with a reason on
  `/me`, resumable via PUT and stoppable; no catch-up alert); the 100-watch quota
  counts non-stopped rows (enabled or paused) and active/paused list queries are
  bounded separately so paused rows cannot hide active ones; turning `priceAlerts`
  OFF blocks both creation and delivery and drops stale queued events without
  catch-up when re-enabled. `GET/PUT /me/notification-preferences` controls the default-OFF
  `User.priceAlertEmail` opt-in; opted-in drops also enqueue a deterministic
  email-only `PRICE_DROP_ALERT` outbox row while the inbox row stays unchanged;
  dispatch re-checks current opt-out before emailing. Confirmed test drives due
  within 24h (Vietnam local slot time) get one atomic `reminderSentAt` claim,
  one inbox row and one email-only reminder outbox row (dispatch re-checks the
  booking is still CONFIRMED and future; rebooking clears/removes the old row).
- Transactional email supports Resend HTTPS, SMTP via nodemailer (`EMAIL_PROVIDER=smtp`, mandatory TLS/STARTTLS) or an authenticated HTTPS relay (`EMAIL_PROVIDER=relay` to the Vercel Node route `/api/email/relay`, bearer secret timing-safe verified, for hosts like Render free that block outbound SMTP ports; the relay treats payloads as data, ignores client `from`, validates size/format bounds and never logs bodies/recipients). 5xx SMTP replies quarantine as permanent while 4xx/network failures stay retryable; credentials and raw provider errors never enter thrown messages. Local optional overlays load in order `.env.smtp` > `.env.local` > `.env`.
- Email center & engagement: `User.dateOfBirth` (nullable, strict UTC-midnight date via `GET/PUT /me/profile`) powers opt-in birthday promotions (`promo_birthday:<YEAR>:<userId>`, same `PROMOTION_OCCASION` template pipeline). Promotional emails only are wrapped with signed open pixel/click redirects and signed one-click unsubscribe (`/api/v1/emails/*`, HMAC tokens, timing-safe verification, storefront-origin redirect allowlist, no token/no secret logging); password-reset/order links are never wrapped. `EmailEngagementEvent` stores analytics rows only (no IP/user-agent). Admin email center endpoints are class-level ADMIN-guarded, never expose outbox payloads, audit test sends/retries, validate template/status/pagination bounds, and retry only FAILED email-capable events; template previews render server-side sample payloads and the admin iframe is `sandbox=""` with `srcDoc`.
- Customer lifecycle email is outbox-driven and fail-closed. Registration creates the user, the inbox/email `USER_REGISTERED` event and a welcome-offer snapshot in one transaction (welcome coupon must be ACTIVE, public `assignedUserId=null`, within window and under its global usage limit). `TEST_DRIVE_BOOKED`, `SERVICE_BOOKING_BOOKED` (new/rebooked service appointments, inbox + email), orders, refunds, password reset and price-drop events render through the shared branded template engine. Promotional occasion emails require explicit `User.marketingEmail` opt-in (default OFF, registration checkbox or `/me` notification preferences); the Vietnam-calendar sweep queues one deterministic `PROMOTION_OCCASION` outbox row per opted-in customer per occasion with `skipDuplicates`, and dispatch re-checks consent plus coupon status/window before sending. `/unsubscribe` clears both newsletter and account marketing consent; every promotional template includes that link.
- Cart is owner-scoped with a 50-item cap (`CartItem` unique per owner+trim) and
  always resolves live server-side prices/promotions in one batched lookup (no
  per-item N+1); request ids are validated against the strict trim-id pattern
  and guest preview `trimIds` are bounded/deduplicated, with stale ids returned
  in `unavailableIds` and never counted in `items`/`count` or totals.
  Unavailable items (`available: false`, unpublished model or unpriced trim, no
  promotions) stay in the list but are excluded from
  `baseTotalVnd`/`discountTotalVnd`/`finalTotalVnd`; `/cart` shows them with a
  muted reference price and a note that they are not included in the subtotal.
  Cart recommendations are deterministic content-based scoring over PUBLISHED
  models excluding cart items (same segment/body/category/powertrain/seats/price
  band, top 4). Cart discount emails require explicit `User.cartDealEmail`
  opt-in (default OFF); the growth sweep queues deterministic email-only
  `CART_DISCOUNT_ALERT` outbox rows per owner + trim + promotion-id set
  (`skipDuplicates`) with a structured `promotionIds` payload sorted by
  immutable promotion id, and dispatch re-checks consent, cart membership, live
  promotion eligibility/discount/price and display metadata
  (code/name/deadline/model/trim) before sending. A skipped cart-deal event
  (opt-out, removal/unavailability, invalid or stale state) is discarded rather
  than left PROCESSED so its deterministic id is released for a future valid
  re-send, while opt-out/invalid state is still respected and never emailed.
  Guest preview caps the candidate pool at the newest 200 published models
  excluding cart models.
- Every admin-only endpoint is protected declaratively with
  `@UseGuards(AuthGuard, RolesGuard)` + `@Roles(...)` (and keeps handler-level
  `assertRole` checks as defense in depth); `admin-routes-authz.spec.ts` scans
  all controllers and fails if any `/admin` route lacks guard or role metadata.
- System money postings (`COMMISSION_ACCRUAL`, `REVERSAL`, `PAYOUT`) enforce
  idempotency at the database boundary via `LedgerEntry.marker @unique`, and
  `Refund.orderId @unique` guarantees at most one refund row per order.
- Storefront/admin UI keeps these four contracts (two are already pinned by source-grep specs
  — the focus ring by `web-performance.test.mjs` and `role="tablist"` in `seo.test.mjs`;
  the other two are review rules, add a spec when you touch them):
  - Every interactive control keeps a visible keyboard focus ring:
    `focus-visible:ring-2 focus-visible:ring-[#0066CC]` (global
    `globals.css:82-91` baseline). A bare `outline-none` is a bug.
  - Icon-only controls reach 44px (`min-h-11 min-w-11`); never replace a
    `min-h-*` with a second competing `min-h-*` — remove the stale one.
  - Controls never nest: use `<Button href>` (renders one `<a>`), never
    `<Link><Button/></Link>` (two tab stops, duplicate announcement).
  - Selection is exposed, not just coloured: `aria-pressed` on toggle buttons,
    and section switchers carry `role="tablist"/"tab"/"tabpanel"` with
    `aria-selected` + roving `tabIndex`.

## Conventions
Conventional Commits, focused slices; DTOs validated with class-validator at
the trust boundary; audits inside the same transaction; Vietnamese UI copy
with `vi-VN` formatting; antd Table `locale.emptyText` via `TableEmpty`.

## Do not
- Never commit `plans/`, local `AGENTS.md`/`CLAUDE.md`, `.env*`, dumps/logs.
- `pnpm db:push` bypasses migration history: local throwaway prototyping only,
  never against a DB that has been migrated (`db:seed`/`migrate deploy`).
- Never widen `RAG_MIN_HYBRID_SCORE` or lower a threshold to make tests green.
- Never bypass `sanitizeBlocks` when writing CMS content.
- Never move the `/vr/:path*` or `/recommend` header rules above the `/:path*`
  catch-all in `apps/web/next.config.mjs` — later rules win per key and
  `security-headers.test.mjs` fails if the order flips.

## Docs
`README.md` (quick start, demo data, feature tour), `docs/architecture.md` (module
contracts, the RAG section and the env-var table), `docs/prd.md` (scope),
`docs/demo-accounts.md` (production demo URLs + seeded role accounts).
