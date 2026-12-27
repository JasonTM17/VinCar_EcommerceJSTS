# syntax=docker/dockerfile:1
# Layered so dependency installation is cached until a manifest or the
# lockfile changes — source-only rebuilds skip the full pnpm install.
FROM node:24-alpine AS deps
WORKDIR /app
ENV NEXT_TELEMETRY_DISABLED=1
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
# NEXT_PUBLIC_* values are inlined into the client bundle at build time.
# Localhost defaults make a bare `docker build` usable for local self-hosting;
# compose and real deployments must pass their public URLs as build args.
ARG NEXT_PUBLIC_API_URL=http://localhost:4000/api/v1
ENV NEXT_PUBLIC_API_URL=$NEXT_PUBLIC_API_URL
ARG NEXT_PUBLIC_SITE_URL=http://localhost:3000
ENV NEXT_PUBLIC_SITE_URL=$NEXT_PUBLIC_SITE_URL
# node_modules is dockerignored, so this copy never clobbers the installed
# dependencies from the previous stage.
COPY . .
RUN pnpm --filter @autonova/web build

FROM node:24-alpine AS runtime
LABEL org.opencontainers.image.source="https://github.com/JasonTM17/VinCar_EcommerceJSTS"
LABEL org.opencontainers.image.description="Lac Viet EV storefront — Next.js customer-facing web"
WORKDIR /app
ENV NODE_ENV=production
ENV PORT=3000
ENV HOSTNAME=0.0.0.0
RUN addgroup -S app && adduser -S app -G app
# Next.js standalone output already carries its own minimal production
# node_modules — no workspace tree ships in this image. The build's
# sync-standalone.mjs step also copies .next/static and public/ into the
# standalone tree, so those must NOT be copied again here: Docker layers
# keep both copies even though the files overlap, doubling ~80MB of assets.
COPY --from=build --chown=app:app /app/apps/web/.next/standalone ./
USER app
EXPOSE 3000
HEALTHCHECK --interval=30s --timeout=5s --start-period=20s \
  CMD wget -qO /dev/null http://127.0.0.1:3000/ || exit 1
CMD ["node", "apps/web/server.js"]
