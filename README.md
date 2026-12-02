# AssessIQ

An examination and coding-contest platform for Sri Manakula Vinayagar Engineering College (SMVEC).

## Status

> Spec 01 — Foundation and Identity — in progress.

## Quick start (development)

**Prerequisites:** Docker Desktop, Node.js 26.13.0 (use `.nvmrc`), pnpm 12.24.0.

```bash
# Install dependencies
pnpm install

# Start the full dev stack (Postgres 18, API, Worker, Web, Mailpit)
docker compose --project-directory . --env-file .env -f infra/docker-compose.dev.yml up -d --build

# Run database migrations
pnpm db:migrate

# Seed demo data
pnpm db:seed

# Open the web app
open http://localhost:5173

# View captured dev emails
open http://localhost:8025
```

## CI

All six jobs run on every pull request to `main`: lint → typecheck → unit → integration → e2e → dep-audit.

## Documentation

- Architecture and design: `.kiro/specs/spec-01-foundation/design.md`
- Requirements: `.kiro/specs/spec-01-foundation/requirements.md`
- Edge-case register: `docs/edge-cases.md`
- Infra runbooks: `infra/README.md`
