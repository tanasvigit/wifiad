FROM node:22.16.0-alpine AS base
RUN corepack enable && addgroup -S app && adduser -S app -G app
WORKDIR /app

FROM base AS dependencies
COPY package.json pnpm-lock.yaml pnpm-workspace.yaml ./
COPY apps/api/package.json apps/api/package.json
RUN pnpm install --filter @wifi-ad/api... --frozen-lockfile

FROM dependencies AS build
COPY . .
# prisma generate can fail on transient CDN resets (ECONNRESET). Retry a few times.
ENV PRISMA_CLI_BINARY_TARGETS=linux-musl-openssl-3.0.x
RUN set -eu; \
  success=0; \
  for i in 1 2 3 4 5; do \
    if pnpm --filter @wifi-ad/api prisma:generate; then \
      success=1; \
      break; \
    fi; \
    echo "prisma generate failed (attempt $i/5), retrying..."; \
    sleep $((i * 3)); \
  done; \
  if [ "$success" -ne 1 ]; then \
    echo "prisma generate failed after 5 attempts"; \
    exit 1; \
  fi; \
  pnpm --filter @wifi-ad/api build

FROM base AS runner
ENV NODE_ENV=production
COPY --from=build /app/node_modules ./node_modules
COPY --from=build /app/apps/api ./apps/api
USER app
EXPOSE 3001
CMD ["sh", "-c", "cd apps/api && npx prisma migrate deploy && node dist/src/main"]
