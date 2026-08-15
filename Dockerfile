# Multi-stage build for Reflow.
# Build stage: full install + vite build (dist/public) + esbuild server (dist/index.js).
# Runtime stage: production deps only + prebuilt dist.
# Note: the pnpm install steps must copy patches/ alongside package.json and
# pnpm-lock.yaml because package.json declares patchedDependencies (wouter).

# --- Build stage ---
FROM node:24-slim AS build
RUN corepack enable
WORKDIR /app
COPY package.json pnpm-lock.yaml patches/ ./
RUN pnpm install --frozen-lockfile
COPY . .
RUN pnpm build

# --- Runtime stage ---
FROM node:24-slim AS runtime
RUN corepack enable
WORKDIR /app
ENV NODE_ENV=production
COPY package.json pnpm-lock.yaml patches/ ./
RUN pnpm install --frozen-lockfile --prod
COPY --from=build /app/dist ./dist
EXPOSE 3000
USER node
CMD ["node", "dist/index.js"]
