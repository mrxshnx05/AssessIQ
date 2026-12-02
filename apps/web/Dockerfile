# ---- Build stage: Vite production build ----------------------------------------
FROM node:26.13.0 AS build
WORKDIR /repo
RUN npm install -g pnpm@12.24.0
COPY pnpm-workspace.yaml pnpm-lock.yaml package.json tsconfig.base.json .npmrc ./
COPY packages/shared/package.json packages/shared/
COPY apps/web/package.json apps/web/
RUN pnpm install --frozen-lockfile --filter @smvec/web...
COPY packages/shared/ packages/shared/
COPY apps/web/ apps/web/
RUN pnpm --filter @smvec/web exec vite build

# ---- Runtime stage: static bundle behind a tiny server --------------------------
FROM node:26.13.0 AS runtime
WORKDIR /srv
RUN npm install -g serve@14.2.3
COPY --from=build /repo/apps/web/dist/ ./dist/
EXPOSE 5173
USER node
CMD ["serve", "--single", "--listen", "tcp://0.0.0.0:5173", "dist"]
