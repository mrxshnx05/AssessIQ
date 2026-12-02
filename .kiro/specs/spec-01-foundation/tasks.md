# Spec 01 — Foundation and Identity: Tasks

**Status:** Draft — awaiting review  
**Prerequisites:** `requirements.md` v2 and `design.md` v3 approved  
**Total tasks:** 23 (after splits: TASK-07 → 07a/07b/07c; TASK-11 → 11a/11b/11c)

Each task is roughly half a day or less. Every task ends with the repository green: the exact commands in its "done when" section all pass. Tasks are ordered so each one builds on a stable, tested foundation.

---

## Ordering rationale

1. **Scaffolding first** (TASK-01–02): monorepo, CI, Docker stack — reproducible environment for all later tasks.
2. **Database with roles** (TASK-03): Postgres 18, three DB roles, Testcontainers harness, `uuidv7()` confirmed. Roles must exist before audit function grants work.
3. **Audit log fourth** (TASK-04): every subsequent task that creates data must be able to audit it. Building audit before org/users avoids retrofitting.
4. **Org before users** (TASK-05 before 06): users belong to departments; org schema must exist first.
5. **Auth in three steps** (TASK-07a → 07b → 07c): password infrastructure first, then session+login+CSRF, then lockout+throttle. Each is independently testable.
6. **Policy layer after controllers** (TASK-09): PolicyGuard enumerates registered routes; controllers must exist first.
7. **Import in three steps** (TASK-11a → 11b → 11c): storage+validation first, then streaming, then commit+retention.
8. **Frontend after API** (TASK-13–15).
9. **QA and documentation last** (TASK-16–18).

---

## Tasks

### TASK-01 — Monorepo scaffold, TypeScript, ESLint flat config, Prettier, Husky, CI skeleton

**Goal:** Create the monorepo structure with pnpm workspaces, Node.js and pnpm version pins, TypeScript strict configuration, ESLint 9 flat config, Prettier, Husky pre-commit with lint-staged, and a GitHub Actions CI workflow with all six jobs. Every job that has no tests yet runs a placeholder that passes.

**Files and modules touched:**

- `pnpm-workspace.yaml` (workspace packages + `minimumReleaseAge: 20160`)
- `package.json` (root: `"packageManager": "pnpm@12.24.0"`, `"engines": { "node": "26.13.0" }`)
- `.nvmrc` (`26.13.0`)
- `apps/api/package.json`, `apps/worker/package.json`, `apps/web/package.json` (skeleton)
- `packages/shared/package.json` + `src/index.ts` (empty export)
- `infra/` (directory, `README.md` stub)
- `tsconfig.base.json` (`strict: true`, `noUncheckedIndexedAccess: true`)
- `tsconfig.json` (root references), each app's `tsconfig.json`
- `eslint.config.mjs` (ESLint 9 flat config with typescript-eslint strict, unused-vars, no-explicit-any, hex-literal ban for web source)
- `.prettierrc`
- `.husky/pre-commit` (runs lint-staged)
- `.lintstagedrc.mjs`
- `.editorconfig`
- `.gitignore`
- `.gitattributes`
- `LICENSE` (placeholder MIT)
- `README.md` (root, minimal: project name, one-command start, CI badge placeholder)
- `.github/workflows/ci.yml` (all six jobs: lint, typecheck, unit, integration, e2e, dep-audit)
- `infra/scripts/check-dep-age.mjs` (secondary enforcement)
- `infra/dep-age-exceptions.json` (empty array `[]`)
- `.env.example` (skeleton — full content added in TASK-02)

**REQ IDs satisfied:** REQ-1.1, REQ-1.2, REQ-1.3, REQ-1.5

**Edge-case IDs covered:** SYS-09

**Tests added:**

- `packages/shared/src/tests/workspace-structure.unit.test.ts`: reads `pnpm-workspace.yaml` and asserts exactly five packages are listed; reads root `tsconfig.base.json` and asserts `strict: true` and `noUncheckedIndexedAccess: true`.
- `infra/scripts/tests/dep-age.unit.test.ts`: unit test of `check-dep-age.mjs` logic — given a mock lockfile with one package published 10 days ago and one published 20 days ago, the script flags only the first.

**Done when — exact commands:**

```
pnpm install --frozen-lockfile
# Expected: exits 0, no peer-dep warnings about unsafe versions

pnpm lint
# Expected: exits 0, no warnings

pnpm tsc --noEmit
# Expected: exits 0

pnpm test:unit -- --reporter=verbose packages/shared
# Expected: 2 tests pass (workspace-structure)

pnpm format:check
# Expected: exits 0

# Verify ESLint flat config is active (not .eslintrc.cjs):
ls eslint.config.mjs
# Expected: file exists

# Verify pre-commit hook runs lint-staged:
cat .husky/pre-commit
# Expected: contains "npx lint-staged" or equivalent

# Verify import cross-boundary fails:
# (temporary: add `import {} from '../../apps/api/src/main'` to packages/shared/src/index.ts,
#  then run tsc --noEmit and confirm it errors; revert)
```

---

### TASK-02 — Docker Compose dev stack, env validation, pino logging, health/ready

**Goal:** `docker-compose.dev.yml` starts all five services. Env config validated at startup. Structured pino logging with request IDs. `/health` and `/ready` endpoints are live. Mailpit wired.

**Files and modules touched:**

- `infra/docker-compose.dev.yml` (postgres:pgvector/pgvector:pg18, api, worker, web, mailpit)
- `packages/shared/src/env.ts` (Zod schema skeleton — full variable list in TASK-02)
- `apps/api/src/main.ts` (Fastify bootstrap, pino logger, RequestIdMiddleware)
- `apps/api/src/app.module.ts`
- `apps/api/src/modules/health/health.controller.ts` (`GET /health`, `GET /ready`)
- `apps/worker/src/main.ts` (pg-boss bootstrap stub)
- `.env.example` (complete)

**REQ IDs satisfied:** REQ-1.6, REQ-1.7, REQ-1.8, REQ-1.9

**Edge-case IDs covered:** SYS-01

**Tests added:**

- `apps/api/src/modules/health/health.integration.test.ts`: `GET /health` returns 200 within 100 ms; `GET /ready` returns 200 with running Testcontainers Postgres; `GET /ready` returns 503 when no DB available.
- `packages/shared/src/tests/env-validation.unit.test.ts`: removing `DATABASE_URL` from env causes Zod schema to throw listing the missing variable.
- `apps/api/src/tests/logging.unit.test.ts`: two parallel requests produce lines with different `requestId`; password field is redacted.

**Done when — exact commands:**

```
docker compose -f infra/docker-compose.dev.yml up -d
# Expected: all five containers start (postgres, api, worker, web, mailpit)

curl http://localhost:3000/health
# Expected: {"status":"ok","version":"0.0.1","uptime":<number>}

curl http://localhost:3000/ready
# Expected: {"checks":{"db":"ok","queue":"ok"}} with HTTP 200

curl http://localhost:8025
# Expected: Mailpit HTML UI

pnpm test:integration -- health
# Expected: 3 tests pass

pnpm test:unit -- env-validation logging
# Expected: tests pass

docker compose -f infra/docker-compose.dev.yml down
```

---

### TASK-03 — Database setup: roles, migrations, Testcontainers harness, uuidv7 and pgvector

**Goal:** Three Postgres roles (`smvec_owner`, `smvec_app`, `smvec_readonly`) are created by a migration-runner bootstrap script. First migration creates `departments` as a proof-of-concept. Testcontainers harness wired. `uuidv7()` and `pgvector` both confirmed. Database role permissions tested.

**Files and modules touched:**

- `apps/api/prisma/schema.prisma` (`departments` model only, `@default(dbgenerated("uuidv7()")) @db.Uuid`)
- `apps/api/prisma/migrations/0001_bootstrap_roles/migration.sql` (CREATE ROLE, ALTER DEFAULT PRIVILEGES)
- `apps/api/prisma/migrations/0002_departments/migration.sql` (`departments` table, pgvector extension)
- `apps/api/src/database/prisma.service.ts`
- `apps/api/src/tests/setup/testcontainers.setup.ts`
- `vitest.config.integration.ts`
- `infra/scripts/bootstrap-roles.sql` (idempotent role setup run before migrations)
- `packages/shared/src/env.ts` (add `MIGRATION_DATABASE_URL`, `READONLY_DATABASE_URL`, `DATABASE_SUPERUSER_URL`)

**REQ IDs satisfied:** REQ-1.4 (Testcontainers harness)

**Edge-case IDs covered:** SYS-01

**Tests added:**

- `apps/api/src/tests/database-setup.integration.test.ts`:
  - Confirms `pgvector` extension present (`SELECT extname FROM pg_extension WHERE extname = 'vector'`).
  - Confirms `uuidv7()` function exists and returns a valid UUID pattern.
  - Confirms 100 inserts produce UUIDs sortable by creation time.
  - Confirms `smvec_app` role exists and cannot `UPDATE audit_log` (once that table exists — this assertion is re-run in TASK-04; placeholder assertion here tests that the role exists).
- `apps/api/src/tests/db-roles.integration.test.ts` (expanded fully in TASK-04, skeleton here):
  - `smvec_app` can `SELECT` from `departments`.
  - `smvec_app` cannot `GRANT` any privilege.
  - `smvec_readonly` can `SELECT` from `departments`.
  - `smvec_readonly` cannot `INSERT` into `departments`.

**Done when — exact commands:**

```
pnpm db:migrate
# Expected: migrations 0001 and 0002 run successfully

pnpm test:integration -- database-setup db-roles
# Expected: all role and uuidv7 tests pass

# Manual check in psql (dev Docker):
docker exec -it smvec-postgres psql -U smvec_owner -d smvec_dev -c "SELECT uuidv7();"
# Expected: a UUID in format 018xxxxx-xxxx-7xxx-xxxx-xxxxxxxxxxxx

docker exec -it smvec-postgres psql -U smvec_owner -d smvec_dev -c "\du"
# Expected: smvec_owner, smvec_app, smvec_readonly all listed
```

> **⚠ CHECKPOINT A:** After this task, run the two psql commands above against the dev Docker stack. Verify: (1) `uuidv7()` returns a valid v7 UUID. (2) All three roles are listed. (3) `GET /ready` returns 200.

---

### TASK-04 — Audit log: functions (D-2, D-3, D-4), hash chain, role permissions, verifier CLI, tamper test

**Goal:** `audit_log` table, `audit_log_recompute_hash`, `audit_log_append`, `audit_log_append_batch` SQL functions with SECURITY DEFINER + search_path pins, role permission grants, `AuditService`, chain verifier CLI, SECURITY DEFINER scan test, tamper test, concurrency test.

**Files and modules touched:**

- `apps/api/prisma/migrations/0003_audit_log/migration.sql` (table, REVOKE, three functions, grants)
- `apps/api/src/modules/audit/audit.service.ts` (single-row and batch methods, aggregator stub)
- `apps/api/src/modules/audit/audit.repository.ts`
- `apps/api/src/modules/audit/audit.module.ts`
- `apps/api/src/modules/audit/audit-actions.enum.ts`
- `apps/api/src/modules/audit/login-audit-aggregator.service.ts` (D-4 aggregator)
- `apps/api/src/cli/verify-audit-chain.ts`
- `packages/shared/src/audit-actions.ts`

**REQ IDs satisfied:** REQ-7.1, REQ-7.3

**Edge-case IDs covered:** SYS-08

**Tests added:**

- `apps/api/src/tests/audit-append.integration.test.ts` (run as `smvec_app`):
  - 5 rows via `AuditService.log()`; each `row_hash` matches `audit_log_recompute_hash(...)` SQL result. // covers SYS-08
  - `prev_hash` linkage correct across all 5 rows.
  - `UPDATE audit_log` → Postgres permission denied. // covers SYS-08
  - `DELETE FROM audit_log` → Postgres permission denied.
  - `TRUNCATE audit_log` → Postgres permission denied.
  - `INSERT INTO audit_log (...)` directly → Postgres permission denied.
  - `GRANT SELECT ON audit_log TO smvec_readonly` as `smvec_app` → permission denied.
  - `SELECT audit_log_append(...)` as `smvec_app` → succeeds.
- `apps/api/src/tests/audit-chain-tamper.integration.test.ts`:
  - Insert 10 rows; alter row 5 via `DATABASE_SUPERUSER_URL`; run `verifyAuditChain()` → throws naming sequence 5. // covers SYS-08
  - Tamper with each of: `actor_id`, `action`, `created_at`, `sequence` (via superuser UPDATE); each is detected.
  - Insert a row with `|` characters in `action`; confirm hash is still unique (no collision).
- `apps/api/src/tests/audit-payload-cap.unit.test.ts`:
  - Payload > 64 KB → stored with `{ truncated: true }`.
- `apps/api/src/tests/security-definer-scan.integration.test.ts` (D-2):
  - Queries `pg_proc` for SECURITY DEFINER functions; asserts each has `search_path` pinned.
- `apps/api/src/tests/audit-sequence-gap.integration.test.ts` (D-3):
  - Insert rows; simulate a sequence gap by rolling back a transaction mid-chain; confirm verifier tolerates the gap and still detects tampering in remaining rows.
- `apps/api/src/tests/audit-concurrency.integration.test.ts` (D-4):
  - 5,000-row import commit (via `audit_log_append_batch`) concurrent with 50 login audit writes; p95 write latency for logins ≤ 200 ms.

**Done when — exact commands:**

```
pnpm db:migrate
# Expected: migration 0003 runs

pnpm test:integration -- audit
# Expected: all audit tests pass (tamper, role permissions, SECURITY DEFINER scan, gap tolerance)

pnpm audit:verify-chain
# Expected: "Audit chain intact. N rows verified." (N = rows from seed/tests)

# Verify SECURITY DEFINER search_path manually:
docker exec -it smvec-postgres psql -U smvec_owner -d smvec_dev \
  -c "SELECT proname, proconfig FROM pg_proc WHERE prosecdef = true AND pronamespace = 'public'::regnamespace;"
# Expected: audit_log_append, audit_log_append_batch, audit_log_recompute_hash each show search_path in proconfig
```

---

### TASK-05 — Organisation model: all org-hierarchy tables, OrgService CRUD

**Goal:** All org tables (departments → programmes → batches → sections, subjects → units → topics, courses, faculty-course mappings, student-section mappings, cohort enrolments with composite FK) migrated. OrgService CRUD implemented and tested.

**Files and modules touched:**

- `apps/api/prisma/migrations/0004_org_model/`
- `apps/api/src/modules/org/` (controller, service, repository, dto, module)
- `packages/shared/src/schemas/org.schemas.ts`

**REQ IDs satisfied:** REQ-2.1, REQ-2.2, REQ-2.3, REQ-9.4

**Edge-case IDs covered:** SYS-08, IDN-03, IDN-06

**Tests added:**

- `org-crud.integration.test.ts`: create hierarchy; soft-delete; create under soft-deleted parent → 422; name max-length.
- `composite-fk.integration.test.ts`: cohort enrolment with mismatched `department_id` → FK violation. // covers OQ-D2
- `section-mapping.integration.test.ts`: move student A→B; check at past timestamp; audit entry has both IDs. // covers IDN-03
- `optimistic-concurrency.integration.test.ts`: concurrent PATCHes same `version` → one 200, one 409. // covers IDN-06

**Done when — exact commands:**

```
pnpm db:migrate
# Expected: migration 0004 runs

pnpm test:integration -- org-crud composite-fk section-mapping optimistic-concurrency
# Expected: all pass

pnpm tsc --noEmit
# Expected: exits 0
```

---

### TASK-06 — Users, roles, scopes, cohort enrolments, optimistic concurrency

**Goal:** `users`, `user_role_assignments`, `sessions` (skeleton), `privacy_notices`, `privacy_notice_acks`, `notifications` (schema only), `login_attempts`, `password_reset_tokens` tables migrated. `UserService` and `RoleService` CRUD implemented.

**Files and modules touched:**

- `apps/api/prisma/migrations/0005_identity/`
- `apps/api/src/modules/identity/user.service.ts`
- `apps/api/src/modules/identity/role.service.ts`
- `apps/api/src/modules/identity/user.repository.ts`
- `apps/api/src/modules/identity/identity.module.ts`
- `packages/shared/src/schemas/identity.schemas.ts`

**REQ IDs satisfied:** REQ-3.1, REQ-3.2, REQ-3.3, REQ-9.4

**Edge-case IDs covered:** IDN-02, IDN-04, IDN-06, IDN-09, IDN-11

**Tests added:**

- `user-email-unique.integration.test.ts` // covers IDN-02
- `user-soft-delete.integration.test.ts` // covers IDN-09
- `role-multi.integration.test.ts` // covers IDN-04
- `role-scope-constraints.integration.test.ts` // covers IDN-11
- `user-concurrency.integration.test.ts` // covers IDN-06

**Done when — exact commands:**

```
pnpm db:migrate
# Expected: migration 0005 runs

pnpm test:integration -- user-email-unique user-soft-delete role-multi role-scope-constraints user-concurrency
# Expected: all pass

pnpm tsc --noEmit
# Expected: exits 0
```

---

### TASK-07a — Password hashing queue, password policy, breached-password list

**Goal:** Argon2id with Semaphore concurrency queue, NIST 800-63B password policy (min 10, max 128, common-password list check, strength hint), `PasswordService`.

**Files and modules touched:**

- `apps/api/src/modules/identity/password.service.ts`
- `apps/api/src/modules/identity/common-passwords/` (bundled list, compressed)
- `packages/shared/src/schemas/password.schemas.ts`

**REQ IDs satisfied:** REQ-3.4

**Tests added:**

- `password-policy.unit.test.ts`: common-password → `PASSWORD_TOO_COMMON`; 9 chars → `PASSWORD_TOO_SHORT`; 129 chars → `PASSWORD_TOO_LONG`; strength hints correct.
- `argon2-queue.integration.test.ts`: 20 simultaneous hash operations, memory stays under 512 MB.

**Done when — exact commands:**

```
pnpm test:unit -- password-policy
# Expected: all policy tests pass

pnpm test:integration -- argon2-queue
# Expected: passes without memory error

pnpm tsc --noEmit
# Expected: exits 0
```

---

### TASK-07b — Sessions, login, logout, rotation, idle/absolute timeouts, CSRF

**Goal:** Full login flow: `__Host-` cookie, session DB row, HMAC-bound CSRF token, idle/absolute timeouts, session list, session revocation, `SessionExtensionPort` no-op, SSO interface + disabled provider.

**Files and modules touched:**

- `apps/api/src/modules/identity/session.service.ts`
- `apps/api/src/modules/identity/auth.controller.ts` (`/auth/login`, `/auth/logout`, `/auth/me`, `/auth/sessions`, `/auth/sessions/:id`)
- `apps/api/src/guards/auth.guard.ts`
- `apps/api/src/guards/csrf.guard.ts`
- `apps/api/src/modules/identity/sso.interface.ts` + `disabled-sso.provider.ts`
- `packages/shared/src/session-extension.port.ts`

**REQ IDs satisfied:** REQ-4.1, REQ-4.3, REQ-4.6, REQ-4.7

**Edge-case IDs covered:** IDN-13

**Tests added:**

- `login-flow.integration.test.ts`: success → `__Host-smvec-sid` cookie, roles, session in DB; wrong password → 401; `must_change_password` → 403.
- `csrf.integration.test.ts`: POST without `X-CSRF-Token` → 403; session A's token rejected on session B.
- `session-idle.integration.test.ts`: idle 31 min → 401; revocation from device list immediately invalidates cookie. // covers IDN-13
- `sso-disabled.integration.test.ts`: `/auth/sso/callback` → 501.
- `session-extension-port.unit.test.ts`: interface compiles; no-op returns without error.

**Permission-matrix update:** auth routes added to `PUBLIC_ROUTES`; authenticated-any-role routes added to matrix.

**Done when — exact commands:**

```
pnpm test:integration -- login-flow csrf session-idle sso-disabled
# Expected: all pass

pnpm test:unit -- session-extension-port
# Expected: passes

curl -X POST http://localhost:3000/auth/login \
  -H "Content-Type: application/json" \
  -d '{"email":"admin@example.com","password":"wrong"}'
# Expected: HTTP 401, no mention of whether email exists

pnpm tsc --noEmit
# Expected: exits 0
```

---

### TASK-07c — Lockout, throttle, trusted CIDR allowlist, 60-student same-IP test

**Goal:** Per-`(account, IP)` failure tracking, exponential delay, full account lock at 20 failures with self-service email unlock, IP throttle (30 req/min; 200 for trusted CIDRs), all backed by DB.

**Files and modules touched:**

- `apps/api/src/modules/identity/lockout.service.ts`
- `apps/api/src/modules/identity/auth.controller.ts` (integrate lockout into login flow)
- `packages/shared/src/env.ts` (add `TRUSTED_CIDR_RANGES`)

**REQ IDs satisfied:** REQ-4.2

**Edge-case IDs covered:** SYS-07

**Tests added:**

- `lockout.integration.test.ts`: 10 failures → delay applied; 20 failures → account locked; self-service email unlock; process restart → counters persist. // covers SYS-07
- `ip-throttle.integration.test.ts`: 60 distinct valid students from one trusted-CIDR IP within 60 s → all succeed. // covers SYS-07

**Done when — exact commands:**

```
pnpm test:integration -- lockout ip-throttle
# Expected: all pass

pnpm tsc --noEmit
# Expected: exits 0
```

> **⚠ CHECKPOINT B:** After TASK-07c, manually test: (1) POST /auth/login with correct admin credentials → `__Host-smvec-sid` cookie set, `X-CSRF-Token` header present. (2) 10 rapid wrong-password attempts → responses progressively delayed. (3) `GET /auth/sso/callback` → HTTP 501.

---

### TASK-08 — Password reset, forced change, credential generation, email queue, Mailpit

**Goal:** Password reset by email (hashed token, single-use, 1 h expiry), admin-initiated forced change, one-time credential generation, email queue with Mailpit in dev, delivery-status Admin endpoint.

**Files and modules touched:**

- `apps/api/src/modules/identity/password-reset.service.ts`
- `apps/api/src/modules/identity/auth.controller.ts` (add reset routes)
- `apps/api/src/modules/notifications-lite/email.service.ts`
- `apps/api/src/modules/notifications-lite/email-job.worker.ts`
- `apps/api/src/modules/notifications-lite/notifications-lite.module.ts`
- `apps/api/src/modules/admin/admin.controller.ts` (`GET /admin/email-jobs`)
- `apps/api/src/modules/import/credential-sheet.service.ts` (stub)

**REQ IDs satisfied:** REQ-3.4 (credential generation), REQ-4.5, REQ-1.11

**Edge-case IDs covered:** IDN-07, SCH-10

**Tests added:**

- `password-reset.integration.test.ts` // covers IDN-07
- `password-reset-blindness.integration.test.ts`
- `token-storage.integration.test.ts`: confirms token stored as SHA-256 hash.
- `email-queue.integration.test.ts` // covers SCH-10
- `email-idempotency.integration.test.ts` // covers SCH-10
- `forced-change.integration.test.ts`

**Done when — exact commands:**

```
pnpm test:integration -- password-reset password-reset-blindness token-storage email-queue email-idempotency forced-change
# Expected: all pass

# Check Mailpit received an email:
curl http://localhost:8025/api/v1/messages
# Expected: JSON with at least one message

pnpm tsc --noEmit
# Expected: exits 0
```

---

### TASK-09 — PolicyGuard, `@Policy()`, `@Public()`, permission-matrix integration test

**Goal:** `PolicyGuard` registered globally. Every existing route gets `@Policy()` or `@Public()`. Permission-matrix test enumerates all routes and fails if any lacks a policy. All matrix rows pass.

**Files and modules touched:**

- `apps/api/src/guards/policy.guard.ts`
- `apps/api/src/guards/privacy-notice.guard.ts` (stub)
- `apps/api/src/decorators/policy.decorator.ts`
- `apps/api/src/decorators/public.decorator.ts`
- `apps/api/src/modules/*/policies/*.policies.ts`
- `apps/api/src/tests/permission-matrix.integration.test.ts`
- `apps/api/src/tests/permission-matrix-data.ts`

**REQ IDs satisfied:** REQ-5.1, REQ-5.2, REQ-5.3

**Tests added:**

- `permission-matrix.integration.test.ts`: enumerates all routes; fails naming the route if `@Policy()` or `@Public()` absent; runs all matrix rows.
- `missing-policy.unit.test.ts`: route without decorator → `MISSING_POLICY` log + 403.

**Done when — exact commands:**

```
pnpm test:integration -- permission-matrix
# Expected: all matrix rows pass, zero routes without policy

pnpm test:unit -- missing-policy
# Expected: passes

# Demonstrate the test fails on a bare route:
# (Temporarily add an undecorated route to any controller, run the test,
#  confirm it fails naming the route path, then revert)
pnpm tsc --noEmit
# Expected: exits 0
```

> **⚠ CHECKPOINT C:** After TASK-09: (1) `GET /departments` as a Student → 403. (2) `GET /health` without any auth → 200. (3) `GET /auth/me` without session → 401. (4) Permission-matrix test passes in `pnpm test:integration`.

---

### TASK-10 — Privacy notice acknowledgement

**Goal:** Versioned privacy notice, acknowledgement flow, `PrivacyNoticeGuard` enforcing on every protected route after first login.

**Files and modules touched:**

- `apps/api/src/modules/identity/privacy-notice.service.ts`
- `apps/api/src/modules/identity/auth.controller.ts` (add notice routes)
- `apps/api/src/modules/admin/admin.controller.ts` (`POST /privacy-notices`)
- `apps/api/src/guards/privacy-notice.guard.ts` (complete implementation)

**REQ IDs satisfied:** REQ-4.8

**Tests added:**

- `privacy-notice.integration.test.ts`: current version acked → access; outdated → 403; new version published → all users prompted.

**Done when — exact commands:**

```
pnpm test:integration -- privacy-notice
# Expected: all pass

pnpm tsc --noEmit
# Expected: exits 0
```

---

### TASK-11a — Import: storage provider, upload endpoint, worker job, validation engine

**Goal:** `StorageProvider` (local encrypted volume), upload via `POST /imports/students` and `/imports/faculty`, `pg-boss` worker picks up and validates rows, `import_row_results` written, file-retention column set.

**Files and modules touched:**

- `apps/api/src/modules/import/import.controller.ts` (upload endpoints only)
- `apps/api/src/modules/import/import.service.ts`
- `apps/api/src/modules/import/storage.provider.ts` + `local-storage.provider.ts`
- `apps/api/src/modules/import/import-validate.worker.ts`
- `packages/shared/src/schemas/import.schemas.ts`

**REQ IDs satisfied:** REQ-6.1 (partial), REQ-6.2 (partial), REQ-6.3 (partial)

**Edge-case IDs covered:** IDN-01, IDN-02

**Tests added:**

- `import-student-dry-run.integration.test.ts` // covers IDN-01, IDN-02
- `import-student-outcomes.integration.test.ts`
- `import-faculty.integration.test.ts`
- `import-no-direct-path.integration.test.ts`

**Done when — exact commands:**

```
pnpm test:integration -- import-student-dry-run import-student-outcomes import-faculty import-no-direct-path
# Expected: all pass

pnpm tsc --noEmit
# Expected: exits 0
```

---

### TASK-11b — Import: SSE streaming, polling fallback, paginated results

**Goal:** `GET /imports/:id/events` SSE stream; `GET /imports/:id/results` paginated polling fallback; client auto-detects SSE availability.

**Files and modules touched:**

- `apps/api/src/modules/import/import.controller.ts` (add SSE and polling endpoints)
- `apps/api/src/modules/import/import-sse.service.ts`

**REQ IDs satisfied:** REQ-6.3

**Edge-case IDs covered:** IDN-08, SYS-05

**Tests added:**

- `import-streaming.integration.test.ts` // covers IDN-08: 5,000-row file, first 100 SSE events within 5 s, memory < 256 MB

**Done when — exact commands:**

```
pnpm test:integration -- import-streaming
# Expected: passes (memory and latency assertions)

# Manual check: upload a 5,000-row CSV via curl, then:
curl -N http://localhost:3000/imports/<id>/events
# Expected: SSE stream of row results starts immediately

pnpm tsc --noEmit
# Expected: exits 0
```

---

### TASK-11c — Import: commit by hash/window, file retention job, credential sheet

**Goal:** `POST /imports/:id/commit` with hash and 30-min window guard; file deletion 7 days after commit/cancel; daily retention worker; credential sheet endpoint.

**Files and modules touched:**

- `apps/api/src/modules/import/import-commit.worker.ts`
- `apps/api/src/modules/import/import-retention.worker.ts`
- `apps/api/src/modules/import/credential-sheet.service.ts` (complete)
- `apps/api/src/modules/import/import.controller.ts` (add commit, credential-sheet endpoints)

**REQ IDs satisfied:** REQ-6.1, REQ-6.2, REQ-6.3 (complete), REQ-3.4 (credential sheet)

**Tests added:**

- `import-commit-guard.integration.test.ts`
- `import-file-retention.integration.test.ts`
- `credential-sheet.integration.test.ts`

**Done when — exact commands:**

```
pnpm test:integration -- import-commit-guard import-file-retention credential-sheet
# Expected: all pass

pnpm tsc --noEmit
# Expected: exits 0
```

> **⚠ CHECKPOINT D:** After TASK-11c, manually: (1) Upload a 5-student CSV with one bad row; dry-run shows error. (2) Fix and commit; students appear in `GET /users`. (3) Check Mailpit — each student received an OTP email. (4) Log in as one new student; forced password change required.

---

### TASK-12 — Batch promotion: algorithm, overrides, commit, rollback, dependency guard

_(Same as before — no changes from task amendments.)_

**REQ IDs satisfied:** REQ-6.4 | **Edge-case IDs:** IDN-12

**Tests added:** `promotion-algorithm.unit.test.ts`, `promotion-idempotency.integration.test.ts`, `promotion-override.integration.test.ts`, `promotion-rollback.integration.test.ts`, `promotion-dependency-block.integration.test.ts`, `promotion-audit.integration.test.ts`

**Done when — exact commands:**

```
pnpm test:unit -- promotion-algorithm
# Expected: same-code match and smallest-size fallback assertions pass

pnpm test:integration -- promotion-idempotency promotion-override promotion-rollback promotion-dependency-block promotion-audit
# Expected: all pass

pnpm tsc --noEmit
# Expected: exits 0
```

---

### TASK-13 — Design tokens, fonts, app shell, role switcher, theme

**REQ IDs satisfied:** REQ-8.1, REQ-8.2, REQ-8.4

**Tests added:** `tokens.e2e.spec.ts`, `theme.e2e.spec.ts`, `role-switcher.e2e.spec.ts`, `eslint-hex.unit.test.ts`

**Done when — exact commands:**

```
pnpm test:unit -- eslint-hex
# Expected: passes

pnpm test:e2e -- tokens theme role-switcher
# Expected: all Playwright tests pass

pnpm build
# Expected: dist directory has no reference to third-party font CDN (grep -r "fonts.googleapis\|fonts.gstatic" dist/ → 0 results)

pnpm tsc --noEmit
# Expected: exits 0
```

---

### TASK-14 — Frontend auth flows, session-restore, user management, audit log viewer

**REQ IDs satisfied:** REQ-4.4, REQ-7.2, REQ-8.3 | **Edge-case IDs:** IDN-05

**Tests added:** `session-restore.e2e.spec.ts`, `error-boundary.e2e.spec.ts`, `skeleton-loader.e2e.spec.ts`, `empty-state.e2e.spec.ts`, `audit-log-viewer.e2e.spec.ts`, `import-ui.e2e.spec.ts`

**Done when — exact commands:**

```
pnpm test:e2e -- session-restore error-boundary skeleton-loader empty-state audit-log-viewer import-ui
# Expected: all Playwright tests pass

pnpm tsc --noEmit
# Expected: exits 0
```

---

### TASK-15 — `/dev/design` gallery

**REQ IDs satisfied:** REQ-8.5

**Tests added:** `design-gallery.e2e.spec.ts`

**Done when — exact commands:**

```
pnpm test:e2e -- design-gallery
# Expected: gallery renders, axe passes, production build has no /dev/design reference

pnpm build
grep -r "dev/design" dist/
# Expected: 0 results
```

---

### TASK-16 — Accessibility, k6 baseline and login-storm, OpenAPI, dep-age CI

**REQ IDs satisfied:** REQ-9.1, REQ-9.2, REQ-9.3, REQ-1.2, REQ-1.5 | **Edge-case IDs:** SYS-07, SYS-09, ATT-15

**Tests added:** `a11y-*.e2e.spec.ts`, `openapi-completeness.test.ts`, k6 scripts

**Done when — exact commands:**

```
pnpm test:a11y
# Expected: exits 0, Lighthouse ≥ 95 on all pages

pnpm openapi:generate
# Expected: exits 0, schema written to infra/openapi.json with zero {} empty schemas

pnpm test:load:baseline
# Expected: p95 < 300 ms (results in infra/load-results/spec-01-baseline.json)

pnpm test:load:login-storm
# Expected: p95 < 2 s, < 1% failure (600 logins in 60 s)

node infra/scripts/check-dep-age.mjs
# Expected: exits 0 (no packages newer than 14 days)

pnpm tsc --noEmit
# Expected: exits 0
```

> **⚠ CHECKPOINT E:** Review `infra/load-results/spec-01-baseline.json`. Confirm p95 meets targets before proceeding.

---

### TASK-17 — Seed script with production guard

**REQ IDs satisfied:** REQ-1.10, REQ-1.12

**Tests added:** `seed-idempotency.integration.test.ts`, `seed-safety.integration.test.ts`, `seed-login.integration.test.ts`

**Done when — exact commands:**

```
pnpm db:seed && pnpm db:seed
# Expected: exits 0 both times, no unique-constraint errors

NODE_ENV=production pnpm db:seed
# Expected: exits non-zero with message "Seed refused: NODE_ENV is production"

pnpm test:integration -- seed-idempotency seed-safety seed-login
# Expected: all pass

curl http://localhost:3000/ready
# Expected: {"checks":{"db":"ok","queue":"ok"}}
```

> **⚠ CHECKPOINT F — Full smoke test:** (1) Log in as admin → audit log shows login event. (2) Log in as student → no staff nav links. (3) Log in as faculty → switch to invigilator role → nav changes. (4) Admin imports 3-student CSV → dry-run, then commit. (5) Password reset → Mailpit receives email. (6) `pnpm audit:verify-chain` → "intact". (7) Trigger weekly anchor job manually.

---

### TASK-18 — Documentation, traceability check script

**REQ IDs satisfied:** REQ-7.3 (CLI docs), REQ-1.5

**Tests added:** `pnpm spec:check` script (the checker itself is the deliverable)

**Done when — exact commands:**

```
pnpm spec:check
# Expected: exits 0 — every REQ ID in requirements.md mapped to a task; every cited edge-case ID has a test comment "// covers <ID>"

# Review:
cat infra/README.md        # branch protection, audit CLI, dep-age exceptions documented
cat docs/onboarding.md     # new developer → running tests with one command
cat docs/runbooks/audit-verify.md
cat docs/runbooks/weekly-anchor.md
```

---

## Coverage tables

### REQ ID → Task(s)

| REQ ID   | Task(s)                                                                              |
| -------- | ------------------------------------------------------------------------------------ |
| REQ-1.1  | TASK-01                                                                              |
| REQ-1.2  | TASK-01, TASK-16                                                                     |
| REQ-1.3  | TASK-01                                                                              |
| REQ-1.4  | TASK-03                                                                              |
| REQ-1.5  | TASK-01, TASK-16, TASK-18                                                            |
| REQ-1.6  | TASK-02                                                                              |
| REQ-1.7  | TASK-02                                                                              |
| REQ-1.8  | TASK-02                                                                              |
| REQ-1.9  | TASK-02                                                                              |
| REQ-1.10 | TASK-17                                                                              |
| REQ-1.11 | TASK-08                                                                              |
| REQ-1.12 | TASK-17                                                                              |
| REQ-2.1  | TASK-05                                                                              |
| REQ-2.2  | TASK-05                                                                              |
| REQ-2.3  | TASK-05                                                                              |
| REQ-3.1  | TASK-06                                                                              |
| REQ-3.2  | TASK-06                                                                              |
| REQ-3.3  | TASK-06                                                                              |
| REQ-3.4  | TASK-07a (policy + list), TASK-08 (credential generation), TASK-11c (sheet endpoint) |
| REQ-4.1  | TASK-07b                                                                             |
| REQ-4.2  | TASK-07c                                                                             |
| REQ-4.3  | TASK-07b                                                                             |
| REQ-4.4  | TASK-14                                                                              |
| REQ-4.5  | TASK-08                                                                              |
| REQ-4.6  | TASK-07b                                                                             |
| REQ-4.7  | TASK-07b                                                                             |
| REQ-4.8  | TASK-10                                                                              |
| REQ-5.1  | TASK-09                                                                              |
| REQ-5.2  | TASK-09                                                                              |
| REQ-5.3  | TASK-09                                                                              |
| REQ-6.1  | TASK-11a, TASK-11c                                                                   |
| REQ-6.2  | TASK-11a, TASK-11c                                                                   |
| REQ-6.3  | TASK-11a, TASK-11b, TASK-11c                                                         |
| REQ-6.4  | TASK-12                                                                              |
| REQ-7.1  | TASK-04                                                                              |
| REQ-7.2  | TASK-14                                                                              |
| REQ-7.3  | TASK-04, TASK-18                                                                     |
| REQ-8.1  | TASK-13                                                                              |
| REQ-8.2  | TASK-13                                                                              |
| REQ-8.3  | TASK-14                                                                              |
| REQ-8.4  | TASK-13                                                                              |
| REQ-8.5  | TASK-15                                                                              |
| REQ-9.1  | TASK-16                                                                              |
| REQ-9.2  | TASK-16                                                                              |
| REQ-9.3  | TASK-16                                                                              |
| REQ-9.4  | TASK-05, TASK-06                                                                     |

### Edge-case ID → Test name(s)

| Edge-case ID | Test name                                                                                                                  | Task              |
| ------------ | -------------------------------------------------------------------------------------------------------------------------- | ----------------- |
| SYS-01       | `health.integration.test.ts` → 503 when Postgres stopped                                                                   | TASK-02, TASK-03  |
| SYS-05       | `import-streaming.integration.test.ts` → polling fallback detected                                                         | TASK-11b          |
| SYS-07       | `lockout.integration.test.ts`, `ip-throttle.integration.test.ts`, `login-storm.js` k6                                      | TASK-07c, TASK-16 |
| SYS-08       | `org-crud.integration.test.ts` → soft-delete; `audit-append.integration.test.ts` → no UPDATE/TRUNCATE/DELETE/INSERT direct | TASK-04, TASK-05  |
| SYS-09       | `dep-age.unit.test.ts`; `dep-audit` CI job; `check-dep-age.mjs`                                                            | TASK-01, TASK-16  |
| ATT-15       | `login-storm.js` k6                                                                                                        | TASK-16           |
| IDN-01       | `import-student-dry-run.integration.test.ts` → duplicate roll number                                                       | TASK-11a          |
| IDN-02       | `user-email-unique.integration.test.ts`; `import-student-outcomes.integration.test.ts` → email change                      | TASK-06, TASK-11a |
| IDN-03       | `section-mapping.integration.test.ts` → move student, timestamp query, audit entry                                         | TASK-05           |
| IDN-04       | `role-multi.integration.test.ts`                                                                                           | TASK-06           |
| IDN-05       | `session-restore.e2e.spec.ts`                                                                                              | TASK-14           |
| IDN-06       | `optimistic-concurrency.integration.test.ts`; `user-concurrency.integration.test.ts`                                       | TASK-05, TASK-06  |
| IDN-07       | `password-reset.integration.test.ts` → token reuse, expiry                                                                 | TASK-08           |
| IDN-08       | `import-streaming.integration.test.ts` → 5,000 rows, memory < 256 MB, first 100 within 5 s                                 | TASK-11b          |
| IDN-09       | `user-soft-delete.integration.test.ts` → email blocked; release email frees it                                             | TASK-06           |
| IDN-10       | `sso-disabled.integration.test.ts` → 501; account not provisioned error                                                    | TASK-07b          |
| IDN-11       | `role-scope-constraints.integration.test.ts`                                                                               | TASK-06           |
| IDN-12       | `promotion-idempotency.integration.test.ts`; `promotion-rollback.integration.test.ts`                                      | TASK-12           |
| IDN-13       | `session-idle.integration.test.ts` → `SessionExtensionPort` no-op                                                          | TASK-07b          |
| SCH-10       | `email-queue.integration.test.ts`; `email-idempotency.integration.test.ts`                                                 | TASK-08           |

---

_Tasks v2 — 23 tasks after splits. All REQ IDs and cited edge-case IDs mapped._
