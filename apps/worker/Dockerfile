FROM node:22-slim AS base
WORKDIR /app
COPY package*.json ./
COPY apps/api/package.json apps/api/
COPY apps/web/package.json apps/web/
COPY apps/worker/package.json apps/worker/
COPY functions/validate/package.json functions/validate/
COPY infra/cdk/package.json infra/cdk/
COPY packages/shared/package.json packages/shared/

FROM base AS build
RUN --mount=type=cache,target=/root/.npm npm ci --include-workspace-root -w @fileproc/api -w @fileproc/worker -w @fileproc/shared --no-audit --no-fund
COPY tsconfig.base.json ./
COPY packages/shared/ packages/shared/
COPY apps/worker/ apps/worker/
RUN node node_modules/typescript/bin/tsc -b apps/worker

FROM base AS runtime
RUN --mount=type=cache,target=/root/.npm npm ci --omit=dev -w @fileproc/worker -w @fileproc/shared --no-audit --no-fund
COPY --from=build /app/packages/shared/dist packages/shared/dist
COPY --from=build /app/apps/worker/dist apps/worker/dist
WORKDIR /app/apps/worker
USER node
CMD ["node", "dist/index.js"]
