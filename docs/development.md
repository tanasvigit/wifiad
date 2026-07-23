# Developer Guide

## Prerequisites

- Node.js 22.16 or newer
- Docker Desktop with Compose
- Corepack-enabled pnpm 10

## Commands

```bash
corepack pnpm install
corepack pnpm dev
corepack pnpm lint
corepack pnpm typecheck
corepack pnpm test
corepack pnpm build
```

Database commands run through the API workspace:

```bash
corepack pnpm --filter @wifi-ad/api prisma:generate
corepack pnpm --filter @wifi-ad/api prisma:migrate
corepack pnpm --filter @wifi-ad/api prisma:seed
```

## Database workflow

Never use `prisma db push` outside disposable local experimentation. Every schema update requires a reviewed migration, tenant-isolation review, indexes for expected access paths, and an idempotent seed update when new system permissions or roles are introduced.

## API conventions

Routes use `/api/v1`; controllers validate DTOs through Nest's global whitelist pipe. Return non-sensitive validation failures only. Add OpenAPI annotations to public endpoints, require authentication by default, and declare `@Public()` narrowly.
