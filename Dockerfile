# syntax=docker/dockerfile:1

FROM node:22-bookworm-slim AS build
WORKDIR /app
RUN apt-get update \
  && apt-get install -y --no-install-recommends openssl ca-certificates \
  && rm -rf /var/lib/apt/lists/*
COPY package.json package-lock.json tsconfig.base.json ./
COPY apps/web/package.json apps/web/package.json
COPY packages/ui/package.json packages/ui/package.json
COPY packages/api-client/package.json packages/api-client/package.json
COPY packages/mcp/package.json packages/mcp/package.json
RUN npm ci
COPY apps apps
COPY packages packages
COPY scripts scripts
ENV DATABASE_URL=postgresql://pulse:pulse@localhost:5432/pulse
ENV APP_SECRET=build-only-not-a-real-secret
RUN npm run build
# The entrypoint runs prisma migrate deploy, and the Prisma CLI is not
# part of the traced standalone server. Collect the CLI and its
# dependency closure from the install above into its own folder, so
# the runtime image carries that and nothing else from dev tooling.
RUN node scripts/collect-prisma-cli.mjs /migrate/node_modules
# Compile the seed to plain JavaScript so the runtime image can run it
# with node alone. The TypeScript source needs tsx, a devDependency the
# runtime stage does not carry.
RUN node node_modules/typescript/bin/tsc apps/web/prisma/seed.ts \
  --outDir /seed --module commonjs --target es2022 \
  --moduleResolution node --esModuleInterop --skipLibCheck

FROM node:22-bookworm-slim AS runtime
WORKDIR /app
ENV NODE_ENV=production
ENV PORT=3000
ENV HOSTNAME=0.0.0.0
RUN apt-get update \
  && apt-get install -y --no-install-recommends openssl ca-certificates \
  && rm -rf /var/lib/apt/lists/*
# Standalone output only: the traced server and the node_modules it
# actually loads. No webpack cache, no devDependencies, no sources.
COPY --from=build --chown=node:node /app/apps/web/.next/standalone ./
COPY --from=build --chown=node:node /app/apps/web/.next/static ./apps/web/.next/static
COPY --from=build --chown=node:node /app/apps/web/public ./apps/web/public
COPY --from=build --chown=node:node /app/apps/web/prisma ./apps/web/prisma
COPY --from=build --chown=node:node /app/apps/web/src/server/fonts ./apps/web/src/server/fonts
COPY --from=build --chown=node:node /seed/seed.js ./apps/web/prisma/seed.js
COPY --from=build --chown=node:node /migrate/node_modules ./migrate/node_modules
COPY --chown=node:node docker-entrypoint.sh ./
RUN chmod +x docker-entrypoint.sh
USER node
EXPOSE 3000
ENTRYPOINT ["./docker-entrypoint.sh"]
