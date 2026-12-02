# ---- Build stage: compile shared + api ---------------------------------------
FROM node:26.13.0 AS build
WORKDIR /repo
RUN npm install -g pnpm@12.24.0
COPY pnpm-workspace.yaml pnpm-lock.yaml package.json tsconfig.base.json .npmrc ./
COPY packages/shared/package.json packages/shared/
COPY apps/api/package.json apps/api/
RUN pnpm install --frozen-lockfile --filter @smvec/api --filter @smvec/shared
COPY packages/shared/ packages/shared/
COPY apps/api/ apps/api/
RUN pnpm --filter @smvec/shared build && pnpm --filter @smvec/api build

# ---- Runtime stage: production deps + compiled output --------------------------
FROM node:26.13.0 AS runtime
ENV NODE_ENV=production
WORKDIR /repo
RUN npm install -g pnpm@12.24.0
COPY pnpm-workspace.yaml pnpm-lock.yaml package.json tsconfig.base.json .npmrc ./
COPY packages/shared/package.json packages/shared/
COPY apps/api/package.json apps/api/
RUN pnpm install --frozen-lockfile --prod --filter @smvec/api --filter @smvec/shared
COPY --from=build /repo/packages/shared/dist/ packages/shared/dist/
COPY --from=build /repo/apps/api/dist/ apps/api/dist/
WORKDIR /repo/apps/api
EXPOSE 3000
USER node
CMD ["node", "dist/main.js"]
