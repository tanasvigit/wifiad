# Architecture

The platform is a modular TypeScript monorepo. Deployable applications remain independent to isolate captive-portal traffic from administrative operations.

## Runtime components

- `apps/api`: NestJS/Fastify API. It owns business rules, authentication, RBAC, audit events, REST/OpenAPI contracts, and integration boundaries.
- `apps/admin`: Next.js administrative shell. Feature workflows are added in Phase 2.
- `apps/portal`: Next.js captive portal shell. The access lifecycle is added in Phase 3.
- PostgreSQL: system of record, with UUID identifiers and tenant-scoped foreign keys.
- Redis: rate limiting, queues, ephemeral state, and future session coordination.
- MinIO: S3-compatible private object storage for advertisement media.
- NGINX: the public reverse proxy and coarse request-rate boundary.

## Tenant isolation

Organizations own locations. Locations own routers and branding. Guest users are unique only inside an organization; employee access is granted through organization or location-scoped memberships. All tenant-facing query methods must require the current organization ID and must never accept it unverified from a client token.

## Module boundaries

Controllers validate and translate HTTP input. Services own business transactions. Prisma is used behind module-local repository/query services as domains grow. Router, SMS, email, storage, and reporting integrations use provider interfaces; no provider SDK is permitted in business services.

## Data protection

OTP values and refresh tokens are one-way hashes. Router credentials are encrypted before persistence with a key held outside the database. Logs redact authorization and cookie values. Audit logs are append-only application records and should be exported to immutable storage in production.
