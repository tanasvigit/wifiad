# Self-hosted Deployment

## Preparation

1. Provision an isolated Linux host with Docker Engine, Docker Compose, a firewall, and encrypted volumes.
2. Generate unique production values for every secret in `.env`; manage its distribution and rotation outside this repository and never commit it.
3. Configure DNS and a trusted TLS certificate. Set `TLS_CERTS_DIR` to a directory containing `fullchain.pem` and `privkey.pem`; this directory is mounted read-only by NGINX.
4. Set `NODE_ENV=production`, `TRUST_PROXY=true`, `ENABLE_SWAGGER=false`, HTTPS-only `WEB_ORIGIN` values, and a non-console `SMS_PROVIDER`. Production startup rejects unsafe values.

## Deploy

```bash
docker compose --env-file .env -f infra/docker/docker-compose.yml -f infra/docker/docker-compose.production.yml build
docker compose --env-file .env -f infra/docker/docker-compose.yml -f infra/docker/docker-compose.production.yml run --rm api node ./node_modules/prisma/build/index.js migrate deploy
docker compose --env-file .env -f infra/docker/docker-compose.yml -f infra/docker/docker-compose.production.yml up -d
```

Run the seed only for a new database or when a reviewed seed change is released. Apply migrations before replacing API containers. The API starts only after PostgreSQL and Redis are healthy; `/api/health` is a liveness endpoint and `/api/ready` verifies PostgreSQL and Redis. The public NGINX `/health` endpoint proxies to readiness.

## Backup and recovery

Back up PostgreSQL with point-in-time recovery, test restore quarterly, and version MinIO objects. Preserve audit logs per the applicable retention policy. Rotate JWT, OTP-pepper, cookie, database, and object-store credentials through a planned incident-tested procedure.

### PostgreSQL backup

Run from the repository root on the deployment host. Store the resulting file off the host and encrypt it using the operator's approved process.

```bash
mkdir -p backups
docker compose --env-file .env -f infra/docker/docker-compose.yml exec -T postgres \
  sh -ec 'pg_dump -U "$POSTGRES_USER" -d "$POSTGRES_DB" --format=custom' \
  > "backups/wifi-ad-$(date -u +%Y%m%dT%H%M%SZ).dump"
```

### PostgreSQL restore drill

Restoring overwrites the target database. Stop API writers first, restore into an isolated database when testing, and run migrations only after checking the restored schema version.

```bash
docker compose --env-file .env -f infra/docker/docker-compose.yml stop api
docker compose --env-file .env -f infra/docker/docker-compose.yml exec -T postgres \
  sh -ec 'dropdb -U "$POSTGRES_USER" --if-exists "$POSTGRES_DB" && createdb -U "$POSTGRES_USER" "$POSTGRES_DB"'
docker compose --env-file .env -f infra/docker/docker-compose.yml exec -T postgres \
  pg_restore -U "$POSTGRES_USER" -d "$POSTGRES_DB" --clean --if-exists < backups/verified.dump
docker compose --env-file .env -f infra/docker/docker-compose.yml up -d api
```

This repository supplies health endpoints and structured application logs only. Configure monitoring, alert routing, backup retention, object-store replication, and secret storage in the deployment environment; no external monitoring or secret-manager integration is configured here.
