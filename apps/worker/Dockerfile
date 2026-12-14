# syntax=docker/dockerfile:1
# Layered so dependency installation is cached until a manifest or the
# lockfile changes (Render caches intermediate layers between deploys).
FROM node:24-alpine AS deps
WORKDIR /app
RUN corepack enable
# Workspace manifests first: this layer invalidates only when dependencies
# change. Every workspace package.json must be present because pnpm resolves
# the whole workspace at install time — add new packages here when created.
COPY package.json pnpm-lock.yaml pnpm-workspace.yaml ./
COPY apps/api/package.json apps/api/
COPY apps/web/package.json apps/web/
COPY apps/worker/package.json apps/worker/
COPY packages/outbox/package.json packages/outbox/
COPY packages/pricing/package.json packages/pricing/
COPY packages/shared-js/package.json packages/shared-js/
# @prisma/client's postinstall generates into node_modules, which needs the
# schema present even in this sourceless layer.
COPY apps/api/prisma apps/api/prisma
RUN pnpm install --frozen-lockfile

FROM deps AS build
# node_modules is dockerignored, so this copy never clobbers the installed
# dependencies from the previous stage.
COPY . .
RUN pnpm --filter @autonova/api exec prisma generate
RUN pnpm --filter @autonova/outbox build && pnpm --filter @autonova/worker build

FROM build AS pack
# pnpm deploy corrupts the workspace node_modules state it runs in
# (subsequent pnpm exec/run demand a reinstall), so it must live in its
# own stage — docker-compose.prod.yml runs prisma migrate from the
# pristine "build" stage.
# Production-only standalone deploy tree: worker + its runtime dependencies,
# no devDependencies, sources or test tooling. The generated Prisma client
# lives outside the deploy output, so it is copied alongside explicitly.
# rm first: the deploy output already carries a stub .prisma from the client
# postinstall, and cp -r into an existing directory would nest .prisma/.prisma
# — the stub then shadows the real generated client and boot fails closed.
# Only the instance-nested copy is needed: every import goes through
# @prisma/client, whose symlink Node realpaths into the .pnpm instance
# before resolving .prisma upward, and no source imports .prisma/client
# directly — so the deploy root copy would be dead weight.
RUN pnpm --filter @autonova/worker deploy --legacy --prod /prod/worker \
  && rm -rf /prod/worker/node_modules/.pnpm/@prisma+client*/node_modules/.prisma \
  && cp -r node_modules/.pnpm/@prisma+client*/node_modules/.prisma /prod/worker/node_modules/.pnpm/@prisma+client*/node_modules/

FROM node:24-alpine AS runtime
LABEL org.opencontainers.image.source="https://github.com/JasonTM17/VinCar_EcommerceJSTS"
LABEL org.opencontainers.image.description="Lac Viet EV worker — outbox/notification dispatcher"
WORKDIR /app
ENV NODE_ENV=production
RUN addgroup -S app && adduser -S app -G app
COPY --from=pack /prod/worker ./
USER app
# No HEALTHCHECK by design: the worker exposes no port, and its only honest
# liveness signal is the poller process itself — a dead or hung PID 1 already
# ends the container, so a probe would re-check what Docker already guarantees.
CMD ["node", "dist/main.js"]
