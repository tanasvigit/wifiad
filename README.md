# WiFi Advertisement & Internet Monetization Platform

Multi-tenant SaaS foundations for captive WiFi access, verified guest identities, advertisement monetization, and router-managed sessions.

## Phase 1 delivered

- pnpm/Turborepo monorepo with NestJS API and independent Next.js Admin and guest Portal applications.
- Docker Compose stack for PostgreSQL, Redis, MinIO, application services, and NGINX.
- Prisma schema and deterministic RBAC seed data.
- Mobile OTP request/verification APIs with E.164 validation, hashed OTPs, expiry, cooldowns, maximum attempts, and audit-ready data structures.
- Versioned API, OpenAPI documentation, validation, CORS allowlists, cookies, Helmet, request throttling, structured logging, and JWT foundations.

## Local startup

1. Install Node 22.16+ and enable Corepack.
2. Copy `.env.example` to `.env`; replace every placeholder secret using a cryptographically secure generator.
3. Run `corepack pnpm install`.
4. Run `corepack pnpm --filter @wifi-ad/api prisma:generate`.
5. Start PostgreSQL and Redis: `docker compose --env-file .env -f infra/docker/docker-compose.yml up -d postgres redis`.
6. Set `DATABASE_URL` to `postgresql://wifi_ad:<password>@localhost:5432/wifi_ad?schema=public` when running the API outside Docker.
7. Apply database migrations: `corepack pnpm --filter @wifi-ad/api prisma:migrate`.
8. Seed system roles and permissions: `corepack pnpm --filter @wifi-ad/api prisma:seed`.
9. Run all services: `corepack pnpm dev`.

The API is documented at `http://localhost:3001/api/docs` when running locally. The Compose NGINX entrypoint exposes Admin at `/`, guest Portal at `/portal/`, and API at `/api/v1/`. API liveness is available at `/api/health`; `/api/ready` verifies PostgreSQL and Redis.

## Security requirements

Do not use the console SMS provider, placeholder secrets, Swagger, or HTTP-only deployment in production. The production Compose overlay terminates TLS at NGINX, requires HTTPS `WEB_ORIGIN` values and trusted proxy headers, and uses Redis-backed API throttling. See `docs/deployment/self-hosted.md` for deployment, backup, and restore procedures.

Further architecture and operations guidance is in `docs/`.
