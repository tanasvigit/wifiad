FROM node:22.16.0-alpine AS base
RUN corepack enable && addgroup -S app && adduser -S app -G app
WORKDIR /app

FROM base AS dependencies
COPY package.json pnpm-lock.yaml pnpm-workspace.yaml ./
COPY apps/admin/package.json apps/admin/package.json
RUN pnpm install --filter @wifi-ad/admin... --frozen-lockfile

FROM dependencies AS build
COPY . .
RUN pnpm --filter @wifi-ad/admin build

FROM base AS runner
ENV NODE_ENV=production
COPY --from=build /app/apps/admin/.next/standalone ./
COPY --from=build /app/apps/admin/.next/static ./apps/admin/.next/static
USER app
EXPOSE 3000
CMD ["node", "apps/admin/server.js"]
