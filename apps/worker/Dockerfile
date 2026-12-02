# ---- Build stage: compile shared + worker --------------------------------------
FROM node:26.13.0 AS build
WORKDIR /repo
RUN npm install -g pnpm@12.24.0
COPY pnpm-workspace.yaml pnpm-lock.yaml package.json tsconfig.base.json .npmrc ./
COPY packages/shared/package.json packages/shared/
COPY apps/worker/package.json apps/worker/
RUN pnpm install --frozen-lockfile --filter @smvec/worker --filter @smvec/shared
COPY packages/shared/ packages/shared/
COPY apps/worker/ apps/worker/
RUN pnpm --filter @smvec/shared build && pnpm --filter @smvec/worker build

# ---- Runtime stage -------------------------------------------------------------
FROM node:26.13.0 AS runtime
ENV NODE_ENV=production
WORKDIR /repo
RUN npm install -g pnpm@12.24.0
COPY pnpm-workspace.yaml pnpm-lock.yaml package.json tsconfig.base.json .npmrc ./
COPY packages/shared/package.json packages/shared/
COPY apps/worker/package.json apps/worker/
RUN pnpm install --frozen-lockfile --prod --filter @smvec/worker --filter @smvec/shared
COPY --from=build /repo/packages/shared/dist/ packages/shared/dist/
COPY --from=build /repo/apps/worker/dist/ apps/worker/dist/
WORKDIR /repo/apps/worker
USER node
CMD ["node", "dist/main.js"]
