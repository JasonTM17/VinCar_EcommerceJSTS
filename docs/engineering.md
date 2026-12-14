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
- `pnpm install` then `pnpm --filter @autonova/api exec prisma migrate deploy`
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
- `pnpm typecheck` / `pnpm test` / `pnpm build` — the exact CI gates.
- `pnpm --filter @autonova/api test` — jest; `pnpm --filter @autonova/web test`
  — Node test runner. Single suite: `pnpm --filter @autonova/api exec jest
  src/rag/rag-index.service.spec.ts`.
- `pnpm test:e2e` — live chain against a running seeded API; single script:
  `node scripts/e2e-rag.mjs`.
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
- Full production-like local stack: `docker compose -f docker-compose.prod.yml
  up -d --build` (db, redis, migrate, api, worker, web; strict env guards fail
  fast on missing secrets).
- Production: Render builds the api Dockerfile and Vercel builds the storefront
  natively on push to `main`; migrations run externally against the production
  database, not in the boot path.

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
  published CMS revisions, PUBLISHED vehicle models and builtin facts.
- Feature flags toggle live via `/admin/feature-flags` (audited, 5s cache);
  env values only bootstrap the seeded default.
- Every admin-only endpoint checks `role === 'ADMIN'` fail-closed and is
  covered by 403 negative specs.

## Conventions
Conventional Commits, focused slices; DTOs validated with class-validator at
the trust boundary; audits inside the same transaction; Vietnamese UI copy
with `vi-VN` formatting; antd Table `locale.emptyText` via `TableEmpty`.

## Do not
- Never commit `plans/`, local `AGENTS.md`/`CLAUDE.md`, `.env*`, dumps/logs.
- Never widen `RAG_MIN_HYBRID_SCORE` or lower a threshold to make tests green.
- Never bypass `sanitizeBlocks` when writing CMS content.

## Docs
`README.md` (quick start, demo data, feature tour), `docs/architecture.md` (module
contracts, the RAG section and the env-var table), `docs/prd.md` (scope),
`docs/demo-accounts.md` (production demo URLs + seeded role accounts).
