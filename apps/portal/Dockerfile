FROM node:22.16.0-alpine AS base
RUN corepack enable && addgroup -S app && adduser -S app -G app
WORKDIR /app

FROM base AS dependencies
COPY package.json pnpm-lock.yaml pnpm-workspace.yaml ./
COPY apps/portal/package.json apps/portal/package.json
RUN pnpm install --filter @wifi-ad/portal... --frozen-lockfile

FROM dependencies AS build
COPY . .
RUN pnpm --filter @wifi-ad/portal build

FROM base AS runner
ENV NODE_ENV=production
COPY --from=build /app/apps/portal/.next/standalone ./
COPY --from=build /app/apps/portal/.next/static ./apps/portal/.next/static
COPY --from=build /app/apps/portal/public ./apps/portal/public
USER app
EXPOSE 3002
CMD ["node", "apps/portal/server.js"]
