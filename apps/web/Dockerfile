FROM node:22-slim AS dependencies
WORKDIR /app
COPY package*.json ./
COPY apps/api/package.json apps/api/
COPY apps/web/package.json apps/web/
COPY apps/worker/package.json apps/worker/
COPY functions/validate/package.json functions/validate/
COPY infra/cdk/package.json infra/cdk/
COPY packages/shared/package.json packages/shared/
RUN npm ci --workspace @fileproc/web --no-audit --no-fund

FROM node:22-slim
WORKDIR /app
COPY --from=dependencies --chown=node:node /app/ ./
COPY tsconfig.base.json ./
COPY packages/shared/tsconfig.json packages/shared/
COPY --chown=node:node apps/web/ apps/web/
WORKDIR /app/apps/web
USER node
EXPOSE 5173
CMD ["npm", "run", "dev"]
