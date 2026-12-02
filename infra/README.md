# Infra

## Branch protection

The `main` branch requires all six CI status checks to pass before merge. The job names (as they appear in GitHub Actions) are:

| Job name in CI          | Description                                        |
| ----------------------- | -------------------------------------------------- |
| `Lint and format check` | ESLint + Prettier                                  |
| `TypeScript type check` | `tsc --noEmit` across all packages                 |
| `Unit tests`            | Vitest unit tests (no DB)                          |
| `Integration tests`     | Vitest integration tests with real Postgres        |
| `End-to-end tests`      | Playwright (placeholder until TASK-13)             |
| `Dependency audit`      | `pnpm audit --audit-level=high` + `deps:check-age` |

**How to configure in GitHub:**

1. Go to the repository → Settings → Branches → Add rule.
2. Branch name pattern: `main`.
3. Enable "Require status checks to pass before merging".
4. Search for and add each of the six job names listed above.
5. Enable "Require branches to be up to date before merging".
6. Enable "Do not allow bypassing the above settings".

## Dependency age exceptions

If a package must be installed before the 14-day minimum release age (e.g. an urgent security patch), document it in `infra/dep-age-exceptions.json`:

```json
[
  {
    "package": "example-pkg",
    "version": "1.2.3",
    "reason": "CVE-2026-XXXX critical security patch",
    "approvedBy": "engineer-name",
    "approvedAt": "2026-12-01"
  }
]
```

The `check-dep-age.mjs` script will not flag packages listed here.

## Audit chain verification

```bash
pnpm audit:verify-chain
```

Expected output on a healthy chain: `Audit chain intact. N rows verified.`

If the chain is broken: `Chain broken at sequence M. Expected <hash>, found <hash>.`

Run this after any database restore to confirm integrity.

## Load results

k6 load test results are stored in `infra/load-results/`. JSON files are committed; CSV files are gitignored.

## Dev stack (docker-compose)

Five services: Postgres 18 (pgvector), API, Worker, Web, Mailpit.

```bash
# 1. Create .env from the example and generate secrets:
cp .env.example .env
# PowerShell: -join ((1..64) | % { [char]((97..122) | Get-Random) })   # or use openssl
# openssl rand -hex 32   (SESSION_SECRET and CSRF_SECRET)

# 2. Start the stack (run from the repository root)
docker compose --project-directory . --env-file .env -f infra/docker-compose.dev.yml up -d

# 3. Verify
curl http://localhost:3000/health   # {"status":"ok","version":"0.0.1",...}
curl http://localhost:3000/ready     # {"checks":{"db":"ok","queue":"ok"}}
# Mailpit UI: http://localhost:8025

# 4. Stop
docker compose -f infra/docker-compose.dev.yml down
```

Notes:

- The API's `/ready` returns 200 only after the worker has started at least
  once (it creates the `pg_boss` schema on start).
- Postgres data persists in the `smvec-pgdata` volume; remove it with
  `docker compose -f infra/docker-compose.dev.yml down -v` when you want a
  clean database.
- Postgres is exposed on `localhost:5432` (postgres/postgres, db
  `smvec_dev`) for migrations and psql access. Role separation
  (`smvec_owner` / `smvec_app` / `smvec_readonly`) arrives with TASK-03.
