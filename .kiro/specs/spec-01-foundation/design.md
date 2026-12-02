# Spec 01 — Foundation and Identity: Design

**Status:** Approved (v3 — design amendments D-1 through D-6 applied 2026-12-02)  
**Prerequisites:** `requirements.md` v2 approved  
**Covers:** REQ-1.1 through REQ-9.4 (46 requirements)

---

## Table of contents

1. [Architecture overview](#1-architecture-overview)
2. [Data model](#2-data-model)
3. [Authentication and session design](#3-authentication-and-session-design)
4. [Authorization design](#4-authorization-design)
5. [Bulk import design](#5-bulk-import-design)
6. [Batch promotion design](#6-batch-promotion-design)
7. [Audit log design](#7-audit-log-design)
8. [API catalogue](#8-api-catalogue)
9. [Frontend design](#9-frontend-design)
10. [Observability and configuration](#10-observability-and-configuration)
11. [CI and dependency management](#11-ci-and-dependency-management)
12. [Test strategy](#12-test-strategy)
13. [Dependencies, risks and trade-offs](#13-dependencies-risks-and-trade-offs)
14. [Open questions](#14-open-questions)

---

## 1. Architecture overview

### 1.1 Monorepo layout

```
smvec-assess/
├── apps/
│   ├── api/          NestJS on Fastify — HTTP + WebSocket
│   ├── worker/       pg-boss job processor
│   └── web/          React + Vite SPA
├── packages/
│   └── shared/       Zod schemas, TS types, constants, env schema
├── infra/
│   ├── docker-compose.dev.yml
│   ├── caddy/
│   ├── audit-anchors/
│   └── load-results/
├── pnpm-workspace.yaml
└── .github/workflows/ci.yml
```

### 1.2 Module boundaries (Spec 01 scope)

Five NestJS modules are created in this spec. Each is a self-contained directory under `apps/api/src/modules/`.

| Module     | Responsibilities                                                                                                                       | Exports                                        |
| ---------- | -------------------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------- |
| `identity` | Users, roles, sessions, password, SSO interface, privacy notice                                                                        | `UserService`, `SessionService`, `RoleService` |
| `org`      | Department, programme, batch, section, subject, unit, topic, course, faculty-course mapping, student-section mapping, cohort enrolment | `OrgService`                                   |
| `import`   | CSV parsing, job dispatch, row-result storage, SSE streaming, commit                                                                   | `ImportService`                                |
| `audit`    | Append-only write, chain verification, admin viewer                                                                                    | `AuditService`                                 |
| `admin`    | Email job status, user management UI endpoints, system settings                                                                        | `AdminService`                                 |

A sixth module, `notifications-lite`, holds the email queue adapter and delivery status. It has no routes of its own; `identity` and `import` call it via its exported `NotificationService`.

Cross-module rules:

- `import` calls `OrgService` to resolve batch/section codes.
- `import` calls `AuditService` to record commit events.
- `identity` calls `AuditService` for all auth and role events.
- No module imports from another module's `repository/` directory.

### 1.3 Request lifecycle

```
Client
  │
  ▼
Caddy (TLS termination, reverse proxy)
  │
  ▼
apps/api  Fastify HTTP server
  │  NestJS pipeline:
  │  1. RequestIdMiddleware   (assign / propagate X-Request-Id)
  │  2. PinoLogger            (log incoming request)
  │  3. AuthGuard             (validate __Host- session cookie)
  │  4. PolicyGuard           (check @Policy() / @Public())
  │  5. PrivacyNoticeGuard    (check acknowledgement)
  │  6. CsrfGuard             (validate X-CSRF-Token on mutations)
  │  7. ZodValidationPipe     (validate request body/params)
  │  8. Controller method
  │  9. AuditInterceptor      (append audit row on success)
  │ 10. ExceptionFilter       (map errors to RFC 7807 Problem+JSON)
  ▼
apps/worker  pg-boss workers
  │  - email-send
  │  - import-validate
  │  - import-commit
  │  - audit-anchor-weekly
  │  - retention-cleanup (stub for future specs)
```

---

## 2. Data model

### 2.1 ER diagram

> **UUIDv7 note (OQ-D1):** The pinned database is **PostgreSQL 18** (released September 25, 2025), which ships a native `uuidv7()` function. All tables use `uuid DEFAULT uuidv7()` as the primary-key default. No PL/pgSQL wrapper and no npm package are needed. If a future migration must run against PostgreSQL 17 or earlier, add a compatibility shim — but the initial target is PG 18.

```mermaid
erDiagram
    Department ||--o{ Programme : contains
    Programme ||--o{ Batch : contains
    Batch ||--o{ Section : contains
    Programme ||--o{ Course : offers
    Subject ||--o{ Unit : contains
    Unit ||--o{ Topic : contains
    Course }o--|| Subject : "covers"

    User ||--o{ UserRoleAssignment : has
    User ||--o{ Session : has
    User ||--o{ PasswordResetToken : has
    User ||--o{ PrivacyNoticeAck : acknowledges
    User ||--o{ CohortEnrolment : enrolled_in
    User ||--o{ FacultyCourseMapping : teaches

    CohortEnrolment }o--|| Batch : "in"
    CohortEnrolment }o--|| Section : "current"

    StudentSectionMapping }o--|| User : "student"
    StudentSectionMapping }o--|| Section : "in"

    FacultyCourseMapping }o--|| Course : "for"

    Import ||--o{ ImportRowResult : produces
    PromotionRun ||--o{ PromotionStudentResult : records

    AuditLog ||--|| AuditLog : "prev_hash chain"
    PrivacyNotice ||--o{ PrivacyNoticeAck : "acknowledged_by"
```

### 2.2 Table definitions

All primary keys are UUIDv7 (`gen_random_uuid()` with a UUIDv7 wrapper function until Postgres adds native support). All timestamps are `timestamptz`. Soft-delete columns are `deleted_at timestamptz NULL`.

---

#### `departments`

```sql
CREATE TABLE departments (
  id           uuid PRIMARY KEY DEFAULT uuidv7(),
  code         text NOT NULL UNIQUE,          -- e.g. 'CSE'
  name         text NOT NULL CHECK (char_length(name) BETWEEN 1 AND 200),
  description  text,
  version      integer NOT NULL DEFAULT 1,
  created_at   timestamptz NOT NULL DEFAULT now(),
  updated_at   timestamptz NOT NULL DEFAULT now(),
  deleted_at   timestamptz
);
CREATE INDEX idx_departments_active ON departments (id) WHERE deleted_at IS NULL;
```

#### `programmes`

```sql
CREATE TABLE programmes (
  id              uuid PRIMARY KEY DEFAULT uuidv7(),
  department_id   uuid NOT NULL REFERENCES departments(id),
  code            text NOT NULL,
  name            text NOT NULL CHECK (char_length(name) BETWEEN 1 AND 200),
  duration_years  smallint NOT NULL DEFAULT 4,
  version         integer NOT NULL DEFAULT 1,
  created_at      timestamptz NOT NULL DEFAULT now(),
  updated_at      timestamptz NOT NULL DEFAULT now(),
  deleted_at      timestamptz,
  UNIQUE (department_id, code)
);
CREATE INDEX idx_programmes_dept ON programmes (department_id) WHERE deleted_at IS NULL;
```

#### `batches`

```sql
CREATE TABLE batches (
  id              uuid PRIMARY KEY DEFAULT uuidv7(),
  programme_id    uuid NOT NULL REFERENCES programmes(id),
  department_id   uuid NOT NULL REFERENCES departments(id),  -- denormalised for FK use by cohort_enrolments
  label           text NOT NULL,              -- e.g. '2025-29'
  start_year      smallint NOT NULL,
  end_year        smallint NOT NULL,
  version         integer NOT NULL DEFAULT 1,
  created_at      timestamptz NOT NULL DEFAULT now(),
  updated_at      timestamptz NOT NULL DEFAULT now(),
  deleted_at      timestamptz,
  UNIQUE (programme_id, label),
  UNIQUE (id, department_id)                  -- exposes composite for cohort_enrolments FK
);
```

#### `sections`

```sql
CREATE TABLE sections (
  id          uuid PRIMARY KEY DEFAULT uuidv7(),
  batch_id    uuid NOT NULL REFERENCES batches(id),
  name        text NOT NULL CHECK (char_length(name) BETWEEN 1 AND 50),
  version     integer NOT NULL DEFAULT 1,
  created_at  timestamptz NOT NULL DEFAULT now(),
  updated_at  timestamptz NOT NULL DEFAULT now(),
  deleted_at  timestamptz,
  UNIQUE (batch_id, name)
);
```

#### `subjects`

```sql
CREATE TABLE subjects (
  id          uuid PRIMARY KEY DEFAULT uuidv7(),
  department_id uuid NOT NULL REFERENCES departments(id),
  code        text NOT NULL,
  name        text NOT NULL CHECK (char_length(name) BETWEEN 1 AND 200),
  version     integer NOT NULL DEFAULT 1,
  created_at  timestamptz NOT NULL DEFAULT now(),
  updated_at  timestamptz NOT NULL DEFAULT now(),
  deleted_at  timestamptz,
  UNIQUE (department_id, code)
);
```

#### `units`

```sql
CREATE TABLE units (
  id          uuid PRIMARY KEY DEFAULT uuidv7(),
  subject_id  uuid NOT NULL REFERENCES subjects(id),
  number      smallint NOT NULL,
  name        text NOT NULL CHECK (char_length(name) BETWEEN 1 AND 200),
  version     integer NOT NULL DEFAULT 1,
  created_at  timestamptz NOT NULL DEFAULT now(),
  updated_at  timestamptz NOT NULL DEFAULT now(),
  deleted_at  timestamptz,
  UNIQUE (subject_id, number)
);
```

#### `topics`

```sql
CREATE TABLE topics (
  id          uuid PRIMARY KEY DEFAULT uuidv7(),
  unit_id     uuid NOT NULL REFERENCES units(id),
  name        text NOT NULL CHECK (char_length(name) BETWEEN 1 AND 200),
  version     integer NOT NULL DEFAULT 1,
  created_at  timestamptz NOT NULL DEFAULT now(),
  updated_at  timestamptz NOT NULL DEFAULT now(),
  deleted_at  timestamptz
);
```

#### `courses`

```sql
CREATE TABLE courses (
  id            uuid PRIMARY KEY DEFAULT uuidv7(),
  programme_id  uuid NOT NULL REFERENCES programmes(id),
  subject_id    uuid NOT NULL REFERENCES subjects(id),
  semester      smallint NOT NULL,
  academic_year text NOT NULL,               -- e.g. '2025-26'
  code          text NOT NULL,
  version       integer NOT NULL DEFAULT 1,
  created_at    timestamptz NOT NULL DEFAULT now(),
  updated_at    timestamptz NOT NULL DEFAULT now(),
  deleted_at    timestamptz,
  UNIQUE (programme_id, subject_id, academic_year, semester)
);
```

---

#### `users`

```sql
CREATE TABLE users (
  id                   uuid PRIMARY KEY DEFAULT uuidv7(),
  email                text NOT NULL,
  display_name         text NOT NULL CHECK (char_length(display_name) BETWEEN 1 AND 200),
  password_hash        text NOT NULL,
  status               text NOT NULL DEFAULT 'active'
                           CHECK (status IN ('active', 'suspended')),
  must_change_password boolean NOT NULL DEFAULT false,
  last_login_at        timestamptz,
  version              integer NOT NULL DEFAULT 1,
  created_at           timestamptz NOT NULL DEFAULT now(),
  updated_at           timestamptz NOT NULL DEFAULT now(),
  deleted_at           timestamptz
);

-- Unique on normalised email, excluding hard-deleted + released records.
-- A released record has email set to 'released:<uuid>@deleted' so the
-- original email is freed.
CREATE UNIQUE INDEX idx_users_email_unique
  ON users (lower(email))
  WHERE deleted_at IS NULL
     OR email NOT LIKE 'released:%';
```

#### `user_role_assignments`

```sql
CREATE TABLE user_role_assignments (
  id            uuid PRIMARY KEY DEFAULT uuidv7(),
  user_id       uuid NOT NULL REFERENCES users(id),
  role          text NOT NULL CHECK (role IN ('ADMIN','HOD','FACULTY','INVIGILATOR','STUDENT')),
  scope_type    text NOT NULL CHECK (scope_type IN ('system','department','course','section')),
  scope_id      uuid,                        -- NULL for system scope
  granted_by    uuid NOT NULL REFERENCES users(id),
  granted_at    timestamptz NOT NULL DEFAULT now(),
  revoked_at    timestamptz,
  expires_at    timestamptz,
  UNIQUE (user_id, role, scope_type, scope_id)
    DEFERRABLE INITIALLY DEFERRED
);
CREATE INDEX idx_role_assignments_active
  ON user_role_assignments (user_id, role)
  WHERE revoked_at IS NULL
    AND (expires_at IS NULL OR expires_at > now());
```

#### `sessions`

```sql
CREATE TABLE sessions (
  id              text PRIMARY KEY,           -- SHA-256(raw 32-byte token), hex-encoded
  user_id         uuid NOT NULL REFERENCES users(id),
  device_name     text,
  ip_address      inet,
  created_at      timestamptz NOT NULL DEFAULT now(),
  last_active_at  timestamptz NOT NULL DEFAULT now(),
  expires_at      timestamptz NOT NULL,
  revoked_at      timestamptz,
  exam_extend_until timestamptz              -- set by SessionExtensionPort (Spec 04)
);
CREATE INDEX idx_sessions_user ON sessions (user_id) WHERE revoked_at IS NULL;
CREATE INDEX idx_sessions_expiry ON sessions (expires_at) WHERE revoked_at IS NULL;
```

**Session ID storage note:** the value stored in the `id` column is the SHA-256 hash of the raw 32-byte random token. The raw token is what goes in the cookie. This prevents the database from being used to forge cookies even if read access is compromised.

#### `login_attempts`

```sql
CREATE TABLE login_attempts (
  id          uuid PRIMARY KEY DEFAULT uuidv7(),
  user_id     uuid REFERENCES users(id),    -- NULL for attempts with unknown email
  ip_address  inet NOT NULL,
  success     boolean NOT NULL,
  attempted_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX idx_login_attempts_user_time  ON login_attempts (user_id, attempted_at DESC);
CREATE INDEX idx_login_attempts_ip_time    ON login_attempts (ip_address, attempted_at DESC);
-- Rows older than 24 hours are pruned by the retention worker.
```

#### `password_reset_tokens`

```sql
CREATE TABLE password_reset_tokens (
  id          uuid PRIMARY KEY DEFAULT uuidv7(),
  user_id     uuid NOT NULL REFERENCES users(id),
  token_hash  text NOT NULL UNIQUE,          -- SHA-256 of the raw token
  expires_at  timestamptz NOT NULL,
  used_at     timestamptz,
  created_at  timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX idx_prt_user ON password_reset_tokens (user_id) WHERE used_at IS NULL;
```

---

#### `cohort_enrolments`

```sql
CREATE TABLE cohort_enrolments (
  id                uuid PRIMARY KEY DEFAULT uuidv7(),
  user_id           uuid NOT NULL REFERENCES users(id),
  batch_id          uuid NOT NULL REFERENCES batches(id),
  department_id     uuid NOT NULL REFERENCES departments(id),
  -- Composite FK ensures department_id cannot drift from batch's department_id (OQ-D2).
  CONSTRAINT fk_cohort_batch_dept FOREIGN KEY (batch_id, department_id)
    REFERENCES batches(id, department_id),
  roll_number       text NOT NULL,
  current_year      smallint NOT NULL DEFAULT 1,
  academic_standing text NOT NULL DEFAULT 'active'
                        CHECK (academic_standing IN ('active','held_back','graduated','withdrawn')),
  phone             text,
  version           integer NOT NULL DEFAULT 1,
  created_at        timestamptz NOT NULL DEFAULT now(),
  updated_at        timestamptz NOT NULL DEFAULT now(),
  UNIQUE (batch_id, roll_number)
);
-- Roll number uniqueness is (department_id, batch_id, roll_number).
-- The UNIQUE(batch_id, roll_number) above is the primary DB guard.
-- The import validator also checks across batches of the same department.
CREATE UNIQUE INDEX idx_cohort_dept_batch_roll
  ON cohort_enrolments (department_id, batch_id, roll_number);
```

**Composite FK test:** an integration test verifies that inserting a `cohort_enrolment` with a `department_id` that does not match the batch's `department_id` raises a foreign key violation. _(covers OQ-D2)_

#### `student_section_mappings`

```sql
CREATE TABLE student_section_mappings (
  id             uuid PRIMARY KEY DEFAULT uuidv7(),
  user_id        uuid NOT NULL REFERENCES users(id),
  section_id     uuid NOT NULL REFERENCES sections(id),
  effective_from timestamptz NOT NULL DEFAULT now(),
  effective_until timestamptz
);
CREATE INDEX idx_ssm_current ON student_section_mappings (user_id)
  WHERE effective_until IS NULL;
```

#### `faculty_course_mappings`

```sql
CREATE TABLE faculty_course_mappings (
  id             uuid PRIMARY KEY DEFAULT uuidv7(),
  user_id        uuid NOT NULL REFERENCES users(id),
  course_id      uuid NOT NULL REFERENCES courses(id),
  academic_year  text NOT NULL,
  semester       smallint NOT NULL,
  effective_from timestamptz NOT NULL DEFAULT now(),
  effective_until timestamptz,
  UNIQUE (user_id, course_id, academic_year, semester)
);
```

---

#### `privacy_notices`

```sql
CREATE TABLE privacy_notices (
  id               uuid PRIMARY KEY DEFAULT uuidv7(),
  version          text NOT NULL UNIQUE,     -- e.g. '2026-01'
  content_markdown text NOT NULL,
  effective_from   timestamptz NOT NULL,
  created_by       uuid NOT NULL REFERENCES users(id),
  created_at       timestamptz NOT NULL DEFAULT now()
);
```

#### `privacy_notice_acks`

```sql
CREATE TABLE privacy_notice_acks (
  id             uuid PRIMARY KEY DEFAULT uuidv7(),
  user_id        uuid NOT NULL REFERENCES users(id),
  notice_version text NOT NULL REFERENCES privacy_notices(version),
  acknowledged_at timestamptz NOT NULL DEFAULT now(),
  ip_address     inet,
  UNIQUE (user_id, notice_version)
);
```

---

#### `imports`

```sql
CREATE TABLE imports (
  id              uuid PRIMARY KEY DEFAULT uuidv7(),
  import_type     text NOT NULL CHECK (import_type IN ('students','faculty')),
  uploaded_by     uuid NOT NULL REFERENCES users(id),
  file_hash       text NOT NULL,             -- SHA-256 of file content
  storage_key     text,                      -- path in StorageProvider; NULL after file deleted
  row_count       integer,
  status          text NOT NULL DEFAULT 'pending'
                      CHECK (status IN ('pending','validating','validated',
                                        'committing','committed','failed','cancelled')),
  validated_at    timestamptz,
  committed_at    timestamptz,
  cancelled_at    timestamptz,
  file_delete_at  timestamptz,               -- committed_at/cancelled_at + 7 days
  created_at      timestamptz NOT NULL DEFAULT now()
);
```

**Import file retention (OQ-D3):** Import CSV files contain personal data. Files are stored on the encrypted local `StorageProvider` volume (S3-compatible path when `STORAGE_PROVIDER=s3`). `file_delete_at` is set to `committed_at + 7 days` on commit, or `cancelled_at + 7 days` on cancellation. A retention worker job runs daily, deletes files past their `file_delete_at`, and sets `storage_key = NULL`. Files are never served by path; access is only via `GET /imports/:id` with authorisation. No `GET /storage/:key` route exists.

#### `import_row_results`

```sql
CREATE TABLE import_row_results (
  id          uuid PRIMARY KEY DEFAULT uuidv7(),
  import_id   uuid NOT NULL REFERENCES imports(id),
  row_number  integer NOT NULL,
  outcome     text NOT NULL CHECK (outcome IN ('created','unchanged','updated','error')),
  error_code  text,
  error_detail text,
  row_data    jsonb,
  created_at  timestamptz NOT NULL DEFAULT now(),
  UNIQUE (import_id, row_number)
);
CREATE INDEX idx_irr_import ON import_row_results (import_id, outcome);
```

---

#### `promotion_runs`

```sql
CREATE TABLE promotion_runs (
  id              uuid PRIMARY KEY DEFAULT uuidv7(),
  batch_id        uuid NOT NULL REFERENCES batches(id),
  from_year       smallint NOT NULL,
  to_year         smallint NOT NULL,
  initiated_by    uuid NOT NULL REFERENCES users(id),
  status          text NOT NULL DEFAULT 'preview'
                      CHECK (status IN ('preview','committed','rolled_back')),
  committed_at    timestamptz,
  rollback_deadline timestamptz,
  rolled_back_at  timestamptz,
  created_at      timestamptz NOT NULL DEFAULT now()
);
```

#### `promotion_student_results`

```sql
CREATE TABLE promotion_student_results (
  id              uuid PRIMARY KEY DEFAULT uuidv7(),
  promotion_run_id uuid NOT NULL REFERENCES promotion_runs(id),
  user_id         uuid NOT NULL REFERENCES users(id),
  outcome         text NOT NULL CHECK (outcome IN ('promoted','already_promoted',
                                                   'skipped_held_back','error')),
  old_section_id  uuid REFERENCES sections(id),
  new_section_id  uuid REFERENCES sections(id),
  UNIQUE (promotion_run_id, user_id)
);
```

---

#### `audit_log`

```sql
CREATE TABLE audit_log (
  id           uuid NOT NULL DEFAULT uuidv7(),
  sequence     bigint NOT NULL GENERATED ALWAYS AS IDENTITY,
  actor_id     uuid,                          -- NULL for system actions
  actor_role   text,
  action       text NOT NULL,
  entity_type  text,
  entity_id    uuid,
  payload      jsonb,
  ip_address   inet,
  request_id   text,
  created_at   timestamptz NOT NULL DEFAULT now(),
  prev_hash    text NOT NULL,
  row_hash     text NOT NULL,
  PRIMARY KEY (sequence)
);
-- Application role has INSERT only (via audit_log_append function), no UPDATE/DELETE/TRUNCATE.
-- Enforced by REVOKE after CREATE TABLE.
REVOKE UPDATE, DELETE, TRUNCATE ON audit_log FROM smvec_app;
```

#### `email_jobs`

```sql
CREATE TABLE email_jobs (
  id            uuid PRIMARY KEY DEFAULT uuidv7(),
  idempotency_key text NOT NULL UNIQUE,
  recipient     text NOT NULL,
  subject       text NOT NULL,
  template      text NOT NULL,
  params        jsonb NOT NULL,
  status        text NOT NULL DEFAULT 'pending'
                    CHECK (status IN ('pending','sent','failed')),
  attempts      smallint NOT NULL DEFAULT 0,
  last_error    text,
  sent_at       timestamptz,
  created_at    timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX idx_email_jobs_status ON email_jobs (status) WHERE status != 'sent';
```

---

#### `notifications`

```sql
-- Schema only; delivery logic added in Spec 02.
CREATE TABLE notifications (
  id           uuid PRIMARY KEY DEFAULT uuidv7(),
  user_id      uuid NOT NULL REFERENCES users(id),
  type         text NOT NULL,                -- e.g. 'exam_scheduled', 'promotion_complete'
  title        text NOT NULL,
  body         text NOT NULL,
  link         text,                         -- optional deep link
  read_at      timestamptz,
  created_at   timestamptz NOT NULL DEFAULT now(),
  deleted_at   timestamptz                   -- soft delete
);
CREATE INDEX idx_notifications_user_unread
  ON notifications (user_id, created_at DESC)
  WHERE read_at IS NULL AND deleted_at IS NULL;
```

---

Every entity table uses `deleted_at IS NULL` partial indexes so that queries for active entities use a small, fast index. The application repository layer appends `WHERE deleted_at IS NULL` to all normal queries via a Prisma global `$extends` default. Raw SQL must include the condition explicitly.

### 2.4 Version columns

Every mutable entity table has a `version integer NOT NULL DEFAULT 1`. Every `UPDATE` increments `version` via a trigger and checks the caller's supplied version: if `version != supplied_version`, the update raises `serialization_failure`, translated to `409 VERSION_CONFLICT` by the exception filter.

```sql
CREATE OR REPLACE FUNCTION check_version_and_increment()
RETURNS TRIGGER LANGUAGE plpgsql AS $$
BEGIN
  IF OLD.version != NEW.version - 1 THEN
    RAISE EXCEPTION 'version_conflict' USING ERRCODE = '40001';
  END IF;
  RETURN NEW;
END;
$$;
-- Applied as a BEFORE UPDATE trigger on each versioned table.
```

### 2.5 Database roles (D-1)

Three Postgres roles are used. They are created by the migration runner before any migrations run.

| Role             | Purpose                                                                                                                                  | Privileges                                                                                                                                                                              |
| ---------------- | ---------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `smvec_owner`    | Owns all schema objects; used **only** by the migration runner (`MIGRATION_DATABASE_URL`). Never used by the running application.        | SUPERUSER-equivalent within the database; can CREATE, ALTER, DROP, GRANT.                                                                                                               |
| `smvec_app`      | Runtime role for `apps/api` and `apps/worker` (`DATABASE_URL`). Cannot own objects, cannot GRANT, cannot ALTER or CREATE schema objects. | SELECT, INSERT, UPDATE, DELETE on all tables except `audit_log` (see below). EXECUTE on all functions except `audit_log_append` permissions are granted separately. USAGE on sequences. |
| `smvec_readonly` | Reporting and backup-verification queries.                                                                                               | SELECT on all tables and views. No INSERT/UPDATE/DELETE/EXECUTE.                                                                                                                        |

**`audit_log` special privileges:**

```sql
-- After creating audit_log and audit_log_append:
REVOKE ALL ON audit_log FROM smvec_app;
GRANT SELECT ON audit_log TO smvec_app;
-- smvec_app writes audit rows only through the function:
GRANT EXECUTE ON FUNCTION audit_log_append TO smvec_app;
-- smvec_readonly can read but not call the function:
GRANT SELECT ON audit_log TO smvec_readonly;
```

`smvec_app` has NO `INSERT`, `UPDATE`, `DELETE`, or `TRUNCATE` privilege on `audit_log` directly. All writes go through `audit_log_append`.

**ALTER DEFAULT PRIVILEGES** — applied by the migration runner so any future tables created by `smvec_owner` are automatically accessible to `smvec_app` and `smvec_readonly` without manual grants:

```sql
ALTER DEFAULT PRIVILEGES FOR ROLE smvec_owner
  GRANT SELECT, INSERT, UPDATE, DELETE ON TABLES TO smvec_app;
ALTER DEFAULT PRIVILEGES FOR ROLE smvec_owner
  GRANT USAGE, SELECT ON SEQUENCES TO smvec_app;
ALTER DEFAULT PRIVILEGES FOR ROLE smvec_owner
  GRANT SELECT ON TABLES TO smvec_readonly;
-- audit_log is excluded from the default and re-granted explicitly after each migration.
```

**Environment variables:**

| Variable                 | Role               | Used by                                                     |
| ------------------------ | ------------------ | ----------------------------------------------------------- |
| `MIGRATION_DATABASE_URL` | `smvec_owner`      | `pnpm db:migrate` only                                      |
| `DATABASE_URL`           | `smvec_app`        | `apps/api`, `apps/worker` at runtime                        |
| `READONLY_DATABASE_URL`  | `smvec_readonly`   | `pnpm audit:verify-chain`, reporting scripts                |
| `DATABASE_SUPERUSER_URL` | Postgres superuser | Test-only: tamper tests that need to bypass row-level rules |

**Integration tests for role enforcement** (run as `smvec_app`):

- `UPDATE audit_log SET actor_role = 'ADMIN' WHERE sequence = 1` → Postgres permission denied.
- `DELETE FROM audit_log WHERE sequence = 1` → Postgres permission denied.
- `TRUNCATE audit_log` → Postgres permission denied.
- `INSERT INTO audit_log (...)` directly → Postgres permission denied.
- `GRANT SELECT ON audit_log TO some_role` → Postgres permission denied (no GRANT privilege).
- `SELECT audit_log_append(...)` → succeeds and row appears.

### 2.6 Prisma and uuidv7 (D-6)

**Postgres 18 image with pgvector:** The Docker Compose dev stack uses `pgvector/pgvector:pg18` — the official pgvector image built on PostgreSQL 18. As of December 2026 this tag is available on Docker Hub. If the tag is not available on a given machine, the fallback is `postgres:18` with the `pgvector` extension installed at container startup via an init SQL script.

**Prisma model declaration for uuidv7:**

```prisma
model Department {
  id          String   @id @default(dbgenerated("uuidv7()")) @db.Uuid
  // ... other fields
}
```

`dbgenerated("uuidv7()")` tells Prisma Client that the database generates the value. On `create`, Prisma does NOT send an `id` field; the database fills it. After insert, Prisma reads the generated value back via `RETURNING id`.

**Keeping raw-SQL migrations in sync with schema.prisma:**

- All table DDL lives in Prisma migration files (`.sql` in `prisma/migrations/`).
- `prisma migrate dev` generates the migration from the schema diff.
- For migrations that require non-trivial raw SQL (e.g. the audit function, role grants, trigger definitions), a `-- custom` block is appended to the generated migration SQL file and is never overwritten by Prisma because Prisma only regenerates migrations, it does not alter existing ones.
- A CI check (`pnpm db:migrate:status`) confirms that no pending migrations exist in the migration history (i.e. the schema and migrations are in sync).

---

## 3. Authentication and session design

### 3.1 Argon2id parameters

Per OWASP minimum (2024): `m=65536` (64 MB memory), `t=3` (3 iterations), `p=4` (parallelism 4). This takes approximately 200–400 ms on a modern server CPU.

**Concurrency queue:** a Semaphore with a limit of `Math.max(1, os.cpus().length - 1)` concurrent hashing operations is applied in `PasswordService`. This bounds memory usage to `limit × 64 MB`. On an 8-core server: 7 × 64 MB = 448 MB peak for hashing. All login requests beyond the limit queue; they do not fail, but they do wait. This is the correct trade-off: legitimate users tolerate a brief queue; attackers gain nothing.

### 3.2 Cookie design

| Attribute  | Value                            | Rationale                                                                              |
| ---------- | -------------------------------- | -------------------------------------------------------------------------------------- |
| Name       | `__Host-smvec-sid`               | `__Host-` prefix enforces `Secure`, `Path=/`, no `Domain`; prevents subdomain fixation |
| Value      | 64-char hex (32 raw bytes → hex) | Random, not stored directly (SHA-256 hash stored)                                      |
| `HttpOnly` | true                             | Prevents JS access                                                                     |
| `Secure`   | true (enforced by `__Host-`)     | HTTPS only                                                                             |
| `SameSite` | `Lax`                            | Permits top-level GET navigations from other sites; `Strict` broke SSO redirects       |
| `Path`     | `/`                              | Enforced by `__Host-`                                                                  |
| `Max-Age`  | 86400 (24 h absolute)            | Matches `expires_at` in DB                                                             |

The cookie value is `base64url(randomBytes(32))` — not hex — to stay under cookie size limits.

### 3.3 CSRF design

CSRF token = `HMAC-SHA256(session_id_hash, CSRF_SECRET)` encoded as base64url.  
Verification: recompute the HMAC server-side and compare with `crypto.timingSafeEqual`. This binds the CSRF token to the session, so it rotates when the session rotates, requires no extra storage, and is not reusable across sessions (IDN-05 attack vector closed).  
The token is returned on login in `X-CSRF-Token` response header and on `GET /auth/me`.  
The SPA stores it in memory (not `localStorage`); a page refresh re-fetches it via `GET /auth/me`.

### 3.4 Session idle and absolute timeout

Outside an exam:

- Idle timeout: 30 minutes. `last_active_at` is updated on every authenticated request. A background check on `PolicyGuard` compares `now() - last_active_at > 30 min`.
- Absolute timeout: 24 hours. `expires_at` is set at login.

During an exam (Spec 04 — hook defined now):

- `SessionExtensionPort.extendForExam(sessionId, endsAt)` sets `exam_extend_until` and suspends idle timeout.
- After `exam_extend_until`, normal timeout resumes.
- No-op implementation in Spec 01.

### 3.5 Lockout and throttle storage

The `login_attempts` table serves as the backing store. No Redis, no in-memory state. At login, the `IdentityService` runs a parameterised query:

```sql
SELECT COUNT(*) FROM login_attempts
WHERE user_id = $1
  AND success = false
  AND attempted_at > now() - interval '10 minutes';
```

The result determines delay or lock. Because the query runs inside the same transaction as the login attempt write, no race condition exists on a single-primary Postgres setup.

Delay schedule (per account, applied with a sleep before returning the response — not an HTTP 429 for account delays):

| Failure count | Delay                                     |
| ------------- | ----------------------------------------- |
| ≤ 9           | 0                                         |
| 10–14         | 5 s                                       |
| 15–19         | 20 s                                      |
| ≥ 20          | Account locked; self-service email unlock |

IP throttle (applies globally when > 30 req/min from one IP; trusted CIDRs get 200 req/min): returns `429` immediately with `Retry-After`.

### 3.6 Sequence diagrams

#### Login (normal)

```
Client          API (identity/controller)      DB
  │  POST /auth/login                           │
  │─────────────────────────────────────────►  │
  │              SELECT user by email           │
  │              ◄──────────────────────────── │
  │              check lockout (login_attempts) │
  │              ◄──────────────────────────── │
  │              [queue] argon2.verify(hash)    │
  │              INSERT login_attempts (success)│
  │              ─────────────────────────────►│
  │              INSERT sessions               │
  │              ─────────────────────────────►│
  │              INSERT audit_log (login.success)
  │              ─────────────────────────────►│
  │  Set-Cookie: __Host-smvec-sid              │
  │  X-CSRF-Token: <hmac>                      │
  │◄─────────────────────────────────────────  │
```

#### Forced password change

```
Client          API                            DB
  │  POST /auth/login  (must_change_password=true)
  │─────────────────────────────────────────►  │
  │  200 { code: "PASSWORD_CHANGE_REQUIRED",   │
  │        restricted session cookie }         │
  │◄─────────────────────────────────────────  │
  │  POST /auth/change-password                │
  │─────────────────────────────────────────►  │
  │              validate new password policy  │
  │              argon2.hash(newPassword)       │
  │              UPDATE users SET password_hash, must_change_password=false
  │              REVOKE all existing sessions  │
  │              INSERT audit_log(password.forced_change)
  │              ─────────────────────────────►│
  │  200 { new session cookie, new CSRF token }│
  │◄─────────────────────────────────────────  │
```

#### Password reset by email

```
Client          API             Worker         Email (Mailpit/SMTP)
  │  POST /auth/reset-password  │              │
  │────────────────────────────►│              │
  │  "If an account exists..."  │              │
  │◄────────────────────────────│              │
  │                  enqueue email-send job    │
  │                  ──────────►│              │
  │                             │  SMTP send   │
  │                             │─────────────►│
  │  [user clicks link]         │              │
  │  POST /auth/reset-password/confirm         │
  │  { token, newPassword }                    │
  │────────────────────────────►│              │
  │  verify SHA-256(token) == stored hash      │
  │  check expires_at                          │
  │  mark token used_at = now()                │
  │  argon2.hash(newPassword)                  │
  │  REVOKE all sessions                       │
  │  INSERT audit_log(password.reset)          │
  │  200                        │              │
  │◄────────────────────────────│              │
```

#### Session expires mid-form

```
Client (SPA)               API
  │  user filling form        │
  │  ...30 min idle...        │
  │  PUT /org/departments/:id │
  │──────────────────────────►│
  │  401 Unauthorized         │
  │◄──────────────────────────│
  │  [axios interceptor fires]│
  │  save form state to       │
  │  sessionStorage[route]    │
  │  redirect to /login       │
  │  "Your session expired."  │
  │  POST /auth/login (fresh) │
  │──────────────────────────►│
  │  200 new session          │
  │◄──────────────────────────│
  │  navigate back to route   │
  │  restore form from        │
  │  sessionStorage           │
```

---

## 4. Authorization design

### 4.1 Role and scope model

A user's effective permissions are determined by the union of all their non-expired, non-revoked `user_role_assignments`. Each assignment has a `scope_type` and optional `scope_id`:

| scope_type   | scope_id      | Meaning                             |
| ------------ | ------------- | ----------------------------------- |
| `system`     | null          | Full role across the whole platform |
| `department` | department_id | Role limited to that department     |
| `course`     | course_id     | Role limited to that course         |
| `section`    | section_id    | Role limited to that section        |

The `PolicyGuard` builds an `AuthContext` on each request:

```typescript
interface AuthContext {
  userId: string;
  roles: Array<{ role: Role; scopeType: ScopeType; scopeId: string | null }>;
  sessionId: string;
  mustChangePassword: boolean;
}
```

This is attached to the Fastify request object by `AuthGuard` and consumed by `PolicyGuard` and policy functions.

### 4.2 `@Policy()` decorator and `PolicyGuard`

```typescript
// packages/shared/src/policy.ts
export type PolicyFn = (ctx: AuthContext, resource?: unknown) => boolean;

export const Policy = (fn: PolicyFn) => SetMetadata(POLICY_KEY, fn);

export const Public = () => SetMetadata(PUBLIC_KEY, true);
```

`PolicyGuard`:

1. Check `@Public()` → skip auth entirely.
2. Check session cookie → `AuthGuard` already ran, `request.auth` is populated or `401` was thrown.
3. Check `request.auth.mustChangePassword` → if true and route is not `change-password` or `me`, throw `403 PASSWORD_CHANGE_REQUIRED`.
4. Check `PrivacyNoticeGuard` → if unacknowledged, throw `403 NOTICE_ACKNOWLEDGEMENT_REQUIRED`.
5. Check `CsrfGuard` for mutations.
6. Retrieve `PolicyFn` from metadata. If absent, log `MISSING_POLICY` and throw `403`.
7. Load the target resource (via a `ResourceLoader` registered for the entity type) if the policy needs it.
8. Call `PolicyFn(authContext, resource)` → if false, throw `403`.

### 4.3 Ownership resolvers

A `ResourceLoader` is registered per entity type. It is a NestJS injectable that takes the route params and returns the resource entity (or null). The policy function receives the entity and can check `entity.departmentId === dept` or similar.

Example for courses:

```typescript
@Injectable()
class CourseResourceLoader implements ResourceLoader<Course> {
  async load(params: Record<string, string>): Promise<Course | null> {
    return this.courseRepo.findById(params["courseId"]);
  }
}
```

Policy for Faculty accessing a course:

```typescript
Policy((ctx, course: Course) =>
  ctx.roles.some(
    (r) => r.role === "FACULTY" && r.scopeType === "course" && r.scopeId === course.id,
  ),
);
```

### 4.4 Permission-matrix test generator

`permission-matrix.test.ts` uses NestJS's `DiscoveryService` to enumerate all controllers and routes at startup:

```typescript
const routes = discoveryService
  .getControllers()
  .flatMap((ctrl) => discoveryService.getMethodHandlers(ctrl))
  .map((h) => ({
    path: Reflect.getMetadata(PATH_METADATA, h),
    policy: Reflect.getMetadata(POLICY_KEY, h),
    isPublic: Reflect.getMetadata(PUBLIC_KEY, h),
  }));

// Assert every route has either policy or isPublic:
for (const r of routes) {
  if (!r.policy && !r.isPublic) {
    throw new Error(`Route ${r.path} has no @Policy() or @Public() decorator`);
  }
}
```

The file also contains a `PUBLIC_ROUTES` constant listing every intentionally public route. Any route with `@Public()` not in this list fails the test, requiring a deliberate code review.

### 4.5 HOD department-scope check

The HOD scope check is factored into a reusable `hodInDepartment(departmentId)` policy helper:

```typescript
export const hodInDepartment =
  (departmentId: string): PolicyFn =>
  (ctx) =>
    ctx.roles.some(
      (r) =>
        r.role === "HOD" &&
        (r.scopeType === "system" || (r.scopeType === "department" && r.scopeId === departmentId)),
    );
```

---

## 5. Bulk import design

### 5.1 Worker job flow

```
Client
  │  POST /imports/students   (multipart, file + dry_run=true)
  │─────────────────────────────────────────────────────────►
  │  201 { importId, status: "pending" }
  │◄─────────────────────────────────────────────────────────
  │  GET /imports/:id/events  (SSE stream)
  │─────────────────────────────────────────────────────────►
  │  ...streams ImportRowResultEvent as rows are validated...
  │◄═════════════════════════════════════════════════════════
  │  event: { rowNumber, outcome, errorCode?, errorDetail? }

Worker (import-validate job)
  │  reads file from storage in 100-row batches
  │  for each row: validate + check DB + write import_row_results
  │  on completion: UPDATE imports SET status='validated', validated_at=now()
  │  fires SSE complete event

Client (commit)
  │  POST /imports/:id/commit
  │─────────────────────────────────────────────────────────►
  │  guard: status=validated, age<30min, file_hash matches
  │  enqueue import-commit job
  │  202 { status: "committing" }
  │◄─────────────────────────────────────────────────────────

Worker (import-commit job)
  │  BEGIN TRANSACTION
  │  for each row result with outcome != 'error':
  │    UPSERT user, cohort_enrolment, student_section_mapping
  │  UPDATE imports SET status='committed'
  │  INSERT audit_log(import.committed)
  │  COMMIT
```

### 5.2 Validation rules (students)

| Check                                            | Outcome                               |
| ------------------------------------------------ | ------------------------------------- |
| Missing required column                          | `error: MISSING_FIELD`                |
| Invalid email format                             | `error: INVALID_EMAIL`                |
| Unknown `batch_code`                             | `error: UNKNOWN_BATCH`                |
| Unknown `section_code` within batch              | `error: UNKNOWN_SECTION`              |
| `roll_number` duplicate within file (same batch) | `error: DUPLICATE_ROLL_IN_FILE`       |
| `roll_number` exists in DB, same email           | `unchanged` or `updated` (name/phone) |
| `roll_number` exists in DB, different email      | `error: EMAIL_CHANGE_FORBIDDEN`       |
| `email` exists for different roll_number         | `error: EMAIL_ALREADY_EXISTS`         |
| New row, no conflicts                            | `created`                             |

### 5.3 Memory bounds

The worker reads the uploaded CSV using a `Transform` stream with `csv-parse` in streaming mode (not `readFileSync`). Rows are batched into groups of 100 for database lookups. The DB lookup uses a single parameterised `SELECT ... WHERE roll_number = ANY($1)` query per batch. At 100 rows per batch, the working set is bounded to ~100 rows × ~500 bytes = ~50 KB per batch, well within the 256 MB limit.

### 5.4 SSE vs. polling fallback

The `/imports/:id/events` endpoint sends SSE. If the client's network blocks SSE (some campus proxies do — SYS-05), the client falls back to polling `GET /imports/:id/results?page=N&limit=100` every 2 seconds. The UI detects SSE support by checking `typeof EventSource !== 'undefined'` and whether the connection establishes within 3 seconds.

---

## 6. Batch promotion design

### 6.1 Cohort enrolment model

A student's academic progression is tracked via `cohort_enrolments.current_year` (1–4 for a 4-year programme). The batch label (e.g. `2025-29`) is fixed; `current_year` advances each year.

Section mappings are created per year:

- Year 1 Section: `CSE-2025-A` → mapped at admission.
- Year 2 Section: `CSE-2025-A-Y2` → created by promotion.

The HOD pre-populates section records for the next year before running promotion.

### 6.2 Preview / commit / rollback

**Section assignment algorithm (OQ-D6):**

1. For each student, find the section with the same `name` in the target year (sections belonging to the same batch, next `current_year`'s sections as labelled by the HOD).
2. If a matching-name section exists → assign there.
3. If no matching-name section exists → assign to the section with the fewest students assigned so far in this promotion run (smallest-size balancing).
4. The HOD can override any individual assignment in the preview UI, or upload a CSV `(roll_number, section_code)` with the preview request; overrides supersede the algorithm for those students.

**Preview** (`POST /cohorts/:id/promote/preview`):

- Accepts optional `overrides` body field: `Array<{ rollNumber: string; sectionCode: string }>`.
- Accepts optional `overridesFile` multipart field: a CSV with the same schema.
- Runs the assignment algorithm, applies overrides, and returns a `PromotionPreview` with per-student outcome (computed assignment, source: `algorithm | csv_override | ui_override`, `held_back` students listed separately). No DB writes.

**Commit** (`POST /cohorts/:id/promote/commit { promotionRunId, overrides? }`):

- Verifies the `promotion_run` exists in `preview` state and was created by the same user within the last 2 hours.
- Begins a transaction:
  - For each active student: `UPDATE cohort_enrolments SET current_year = N+1`, close old `student_section_mapping`, open new one.
  - Write `promotion_student_results` with final section assignments.
  - `UPDATE promotion_runs SET status='committed', committed_at=now(), rollback_deadline=now()+48h`.
  - `INSERT audit_log` per student.

**Rollback** (`POST /cohorts/:id/promote/:runId/rollback`):

- Checks `rollback_deadline > now()`. If not: `409 UNDO_WINDOW_EXPIRED`.
- Checks no downstream dependencies (attempts or assessments reference new section mappings). If any: `409 ROLLBACK_BLOCKED_BY_DEPENDENCIES`.
- Transaction: reverse all section-mapping closures and new mappings; reset `current_year`; set `status='rolled_back'`.

---

## 7. Audit log design

### 7.1 Append-only SQL function (D-2, D-3, D-4)

**D-2 — SECURITY DEFINER hardening:** Every `SECURITY DEFINER` function pins `search_path` to prevent search-path injection attacks. All object references are schema-qualified (`public.audit_log`, `pg_catalog.sha256`, etc.).

**D-3 — Unambiguous canonical hash:** The old pipe-delimited `concat_ws` encoding is replaced with `jsonb_build_array(...)::text`. JSONB array serialisation in PostgreSQL is fully defined and stable — element order is fixed by position, every value is JSON-typed (nulls are `null`, not empty strings), and the delimiter is never ambiguous. `sequence` and `created_at` are included in the hash. The verifier CLI recomputes the hash using the **same SQL expression** (the `audit_log_recompute_hash` SQL function below), not a TypeScript re-implementation of Postgres JSON formatting.

**D-4 — Batch function and lock_timeout:** The single-row function is supplemented by `audit_log_append_batch` for bulk writes (import commit, batch promotion). Both functions set `lock_timeout = '500ms'` so a stuck transaction does not block audit writes indefinitely — if the lock cannot be acquired, the write fails with `lock_not_available` and the caller logs the failure without crashing the business operation. High-volume security events (failed login attempts) are **aggregated**: at most one `login.failure_burst` row per `(user_id, ip_address)` per minute, with a `count` field in the payload.

```sql
-- ============================================================
-- Hash recomputation function (used by both append and verifier)
-- ============================================================
CREATE OR REPLACE FUNCTION audit_log_recompute_hash(
  p_sequence    bigint,
  p_id          uuid,
  p_actor_id    uuid,
  p_actor_role  text,
  p_action      text,
  p_entity_type text,
  p_entity_id   uuid,
  p_payload     jsonb,
  p_ip_address  inet,
  p_request_id  text,
  p_created_at  timestamptz,
  p_prev_hash   text
) RETURNS text
  LANGUAGE sql
  STABLE
  SECURITY DEFINER
  SET search_path = pg_catalog, pg_temp
AS $$
  SELECT encode(
    sha256(
      convert_to(
        jsonb_build_array(
          p_sequence,
          p_id,
          p_actor_id,
          p_actor_role,
          p_action,
          p_entity_type,
          p_entity_id,
          p_payload,
          p_ip_address::text,
          p_request_id,
          extract(epoch FROM p_created_at),
          p_prev_hash
        )::text,
        'UTF8'
      )
    ),
    'hex'
  )
$$;

-- ============================================================
-- Single-row append (used for most audit events)
-- ============================================================
CREATE OR REPLACE FUNCTION public.audit_log_append(
  p_actor_id    uuid,
  p_actor_role  text,
  p_action      text,
  p_entity_type text,
  p_entity_id   uuid,
  p_payload     jsonb,
  p_ip_address  inet,
  p_request_id  text
) RETURNS void
  LANGUAGE plpgsql
  SECURITY DEFINER
  SET search_path = public, pg_catalog, pg_temp
AS $$
DECLARE
  v_prev_hash      text;
  v_payload_capped jsonb;
  v_row_hash       text;
  v_id             uuid;
  v_now            timestamptz;
  v_seq            bigint;
BEGIN
  -- D-4: set lock_timeout so a stuck transaction does not block indefinitely.
  SET LOCAL lock_timeout = '500ms';

  -- Acquire advisory lock to serialise chain writes.
  PERFORM pg_advisory_xact_lock(hashtext('smvec_audit_chain'));

  -- Cap payload at 64 KB.
  IF octet_length(p_payload::text) > 65536 THEN
    v_payload_capped := jsonb_build_object(
      'truncated', true,
      'original_size', octet_length(p_payload::text)
    );
  ELSE
    v_payload_capped := p_payload;
  END IF;

  -- Get previous row hash. Rows with rolled-back sequences are absent;
  -- use the highest committed sequence, not (MAX(sequence) - 1).
  SELECT row_hash INTO v_prev_hash
    FROM public.audit_log
   ORDER BY sequence DESC
   LIMIT 1;

  IF v_prev_hash IS NULL THEN
    v_prev_hash := 'GENESIS';
  END IF;

  v_id  := uuidv7();
  v_now := clock_timestamp();

  INSERT INTO public.audit_log
    (id, actor_id, actor_role, action, entity_type, entity_id,
     payload, ip_address, request_id, created_at, prev_hash, row_hash)
  VALUES
    (v_id, p_actor_id, p_actor_role, p_action, p_entity_type, p_entity_id,
     v_payload_capped, p_ip_address, p_request_id, v_now, v_prev_hash,
     -- row_hash computed inline using the shared function
     public.audit_log_recompute_hash(
       currval('public.audit_log_sequence_seq'),
       v_id, p_actor_id, p_actor_role, p_action, p_entity_type, p_entity_id,
       v_payload_capped, p_ip_address, p_request_id, v_now, v_prev_hash
     )
    );
END;
$$;

-- ============================================================
-- Batch append (used by import commit, batch promotion)
-- D-4: called as the LAST statement of the transaction so the
--      advisory lock is held for milliseconds only.
-- ============================================================
CREATE OR REPLACE FUNCTION public.audit_log_append_batch(
  p_rows jsonb   -- array of audit row objects with same fields as above
) RETURNS void
  LANGUAGE plpgsql
  SECURITY DEFINER
  SET search_path = public, pg_catalog, pg_temp
AS $$
DECLARE
  v_row        jsonb;
  v_prev_hash  text;
  v_payload_capped jsonb;
  v_row_hash   text;
  v_id         uuid;
  v_now        timestamptz;
BEGIN
  SET LOCAL lock_timeout = '500ms';
  PERFORM pg_advisory_xact_lock(hashtext('smvec_audit_chain'));

  SELECT row_hash INTO v_prev_hash
    FROM public.audit_log ORDER BY sequence DESC LIMIT 1;
  IF v_prev_hash IS NULL THEN v_prev_hash := 'GENESIS'; END IF;

  FOR v_row IN SELECT jsonb_array_elements(p_rows) LOOP
    IF octet_length((v_row->>'payload')::text) > 65536 THEN
      v_payload_capped := jsonb_build_object('truncated', true,
        'original_size', octet_length((v_row->>'payload')::text));
    ELSE
      v_payload_capped := (v_row->'payload');
    END IF;

    v_id  := uuidv7();
    v_now := clock_timestamp();

    INSERT INTO public.audit_log
      (id, actor_id, actor_role, action, entity_type, entity_id,
       payload, ip_address, request_id, created_at, prev_hash, row_hash)
    VALUES (
      v_id,
      (v_row->>'actor_id')::uuid,
      v_row->>'actor_role',
      v_row->>'action',
      v_row->>'entity_type',
      (v_row->>'entity_id')::uuid,
      v_payload_capped,
      (v_row->>'ip_address')::inet,
      v_row->>'request_id',
      v_now,
      v_prev_hash,
      public.audit_log_recompute_hash(
        currval('public.audit_log_sequence_seq'),
        v_id,
        (v_row->>'actor_id')::uuid,
        v_row->>'actor_role',
        v_row->>'action',
        v_row->>'entity_type',
        (v_row->>'entity_id')::uuid,
        v_payload_capped,
        (v_row->>'ip_address'),
        v_row->>'request_id',
        v_now,
        v_prev_hash
      )
    );

    SELECT row_hash INTO v_prev_hash
      FROM public.audit_log ORDER BY sequence DESC LIMIT 1;
  END LOOP;
END;
$$;

REVOKE ALL ON FUNCTION public.audit_log_append FROM PUBLIC;
REVOKE ALL ON FUNCTION public.audit_log_append_batch FROM PUBLIC;
REVOKE ALL ON FUNCTION public.audit_log_recompute_hash FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.audit_log_append TO smvec_app;
GRANT EXECUTE ON FUNCTION public.audit_log_append_batch TO smvec_app;
-- recompute_hash granted to smvec_readonly for the verifier CLI:
GRANT EXECUTE ON FUNCTION public.audit_log_recompute_hash TO smvec_app, smvec_readonly;
```

### 7.2 Canonical field serialisation (D-3)

The canonical encoding is `jsonb_build_array(sequence, id, actor_id, actor_role, action, entity_type, entity_id, payload, ip_address::text, request_id, extract(epoch FROM created_at), prev_hash)::text`. Characteristics:

- **Fixed-position array**: no ambiguity about which field is which.
- **JSON-typed nulls**: a null `actor_id` becomes JSON `null`, not an empty string; changing it to a UUID does not collide with any other null-to-UUID mapping.
- **`created_at` as epoch float**: avoids timezone formatting differences.
- **`sequence` included**: tampering with the sequence breaks the hash.
- **No delimiter character to confuse**: JSONB array serialisation uses `,` and `[` `]` as structure; a field containing `|` does not cause a collision.

The verifier CLI does **not** re-implement this in TypeScript. Instead it runs:

```sql
SELECT
  sequence,
  row_hash,
  public.audit_log_recompute_hash(
    sequence, id, actor_id, actor_role, action, entity_type, entity_id,
    payload, ip_address::text, request_id, created_at, prev_hash
  ) AS computed_hash,
  prev_hash,
  lag(row_hash) OVER (ORDER BY sequence) AS expected_prev_hash
FROM public.audit_log
ORDER BY sequence;
```

A row is broken if `row_hash != computed_hash` OR `prev_hash != expected_prev_hash` (treating `'GENESIS'` for sequence 1). **Sequence gaps** (from rolled-back transactions) are not errors; the verifier uses `prev_hash` linkage in sequence order and skips any gap in sequence numbers.

### 7.3 Concurrency throughput (D-4)

The advisory lock is held from `PERFORM pg_advisory_xact_lock(...)` to the end of the calling transaction. `SET LOCAL lock_timeout = '500ms'` limits the wait to 500 ms; if the lock cannot be acquired in time, the INSERT raises `lock_not_available`. The caller (`AuditService`) catches this, logs `audit_write_failed` (not an exception that breaks the business operation), and increments a counter. This is acceptable: a lost audit row during extreme contention is logged as a gap; it does not crash the user's request.

**D-4 — High-volume event aggregation:** `login.failure` events are aggregated to at most one `login.failure_burst` row per `(user_id, ip_address)` per minute. The `LoginAuditAggregator` in `identity` module tracks counts in memory (acceptable because login-failure counts are not critical business state) and flushes once per minute or when the minute boundary is crossed.

**D-4 — Concurrency test:** a 5,000-row import commit (using `audit_log_append_batch`) running concurrently with 50 login audit writes; p95 audit write latency for the logins must stay under 200 ms (measured with a Vitest integration test using `Promise.all`).

### 7.4 `SECURITY DEFINER` scan test (D-2)

A test in `apps/api/src/tests/security-definer-scan.integration.test.ts` runs:

```sql
SELECT proname, prosecdef, proconfig
FROM pg_proc
WHERE prosecdef = true
  AND pronamespace = (SELECT oid FROM pg_namespace WHERE nspname = 'public');
```

For each `SECURITY DEFINER` function, it asserts that `proconfig` contains `search_path=pg_catalog,pg_temp` or `search_path=public,pg_catalog,pg_temp`. The test fails if any SECURITY DEFINER function lacks a pinned `search_path`.

### 7.5 Chain verifier CLI (`pnpm audit:verify-chain`)

Runs the SQL query from §7.2 via `READONLY_DATABASE_URL`. Streams rows in batches of 1,000. Tolerates sequence gaps (they are logged as informational, not errors). Exits zero if all `row_hash` and `prev_hash` linkages are correct; exits non-zero at the first broken row, printing its sequence number.

### 7.6 Weekly anchor job

A `pg-boss` cron job runs at 03:00 every Monday. It queries the highest committed sequence and `row_hash`, writes `infra/audit-anchors/YYYY-WW.json`, and emails the HOD address.

---

## 8. API catalogue

### 8.1 Error code table

All errors are returned as `application/problem+json` (RFC 7807).

| HTTP | Code                               | Meaning                                              |
| ---- | ---------------------------------- | ---------------------------------------------------- |
| 400  | `VALIDATION_ERROR`                 | Zod schema failure; `details` array has field errors |
| 401  | `UNAUTHENTICATED`                  | No valid session                                     |
| 403  | `FORBIDDEN`                        | Valid session, insufficient permission               |
| 403  | `PASSWORD_CHANGE_REQUIRED`         | `must_change_password = true`                        |
| 403  | `NOTICE_ACKNOWLEDGEMENT_REQUIRED`  | Privacy notice not acknowledged                      |
| 403  | `CSRF_INVALID`                     | CSRF token missing or wrong                          |
| 403  | `MISSING_POLICY`                   | Route has no policy (developer error)                |
| 404  | `NOT_FOUND`                        | Entity does not exist or is not visible to caller    |
| 409  | `VERSION_CONFLICT`                 | Optimistic concurrency failure                       |
| 409  | `UNDO_WINDOW_EXPIRED`              | Rollback deadline passed                             |
| 409  | `ROLLBACK_BLOCKED_BY_DEPENDENCIES` | Downstream data prevents rollback                    |
| 409  | `VALIDATION_EXPIRED`               | Import validation older than 30 min                  |
| 409  | `EMAIL_ALREADY_EXISTS`             | Email taken                                          |
| 409  | `DUPLICATE_ROLL_NUMBER`            | Roll number taken in this batch                      |
| 422  | `UNPROCESSABLE`                    | Semantic validation failure (e.g. deleted parent)    |
| 422  | `PASSWORD_TOO_COMMON`              | Password on common list                              |
| 422  | `PASSWORD_TOO_SHORT`               | Below 10 chars                                       |
| 422  | `PASSWORD_TOO_LONG`                | Above 128 chars                                      |
| 429  | `RATE_LIMITED`                     | IP or account throttled                              |
| 501  | `SSO_DISABLED`                     | SSO not enabled                                      |
| 500  | `INTERNAL_ERROR`                   | Unexpected; includes `requestId`                     |

### 8.2 Endpoint list

#### Public (no auth)

| Method | Path                           | Description                      |
| ------ | ------------------------------ | -------------------------------- |
| GET    | `/health`                      | Liveness check                   |
| GET    | `/ready`                       | Readiness check                  |
| POST   | `/auth/login`                  | Login                            |
| POST   | `/auth/logout`                 | Logout (cookie cleared)          |
| POST   | `/auth/reset-password`         | Request reset email              |
| POST   | `/auth/reset-password/confirm` | Consume token, set new password  |
| GET    | `/auth/sso/callback`           | SSO callback (501 when disabled) |

#### Authenticated (all roles)

| Method | Path                           | Policy            | Description                         |
| ------ | ------------------------------ | ----------------- | ----------------------------------- |
| GET    | `/auth/me`                     | own session       | Current user + roles + CSRF token   |
| POST   | `/auth/change-password`        | own session       | Forced or voluntary password change |
| GET    | `/auth/sessions`               | own session       | List own sessions                   |
| DELETE | `/auth/sessions/:id`           | own session       | Revoke own session                  |
| GET    | `/privacy-notices/current`     | any authenticated | Get current notice text             |
| POST   | `/privacy-notices/acknowledge` | any authenticated | Record acknowledgement              |

#### Admin / HOD

| Method | Path                               | Policy                        | Description                     |
| ------ | ---------------------------------- | ----------------------------- | ------------------------------- |
| GET    | `/users`                           | ADMIN or HOD(dept)            | List users with filter          |
| POST   | `/users`                           | ADMIN                         | Create single user              |
| GET    | `/users/:id`                       | ADMIN or HOD(dept)            | Get user                        |
| PATCH  | `/users/:id`                       | ADMIN                         | Update user (version required)  |
| DELETE | `/users/:id`                       | ADMIN                         | Soft-delete user                |
| POST   | `/users/:id/release-email`         | ADMIN                         | Release email after soft-delete |
| POST   | `/users/:id/roles`                 | ADMIN or HOD(scoped)          | Grant role                      |
| DELETE | `/users/:id/roles/:roleId`         | ADMIN or HOD(scoped)          | Revoke role                     |
| POST   | `/users/:id/force-password-change` | ADMIN                         | Set must_change_password        |
| GET    | `/admin/sessions`                  | ADMIN                         | List all sessions               |
| DELETE | `/admin/sessions/:id`              | ADMIN                         | Revoke any session              |
| GET    | `/admin/email-jobs`                | ADMIN                         | List email job statuses         |
| GET    | `/audit-log`                       | ADMIN or HOD(dept, read-only) | Query audit log                 |
| POST   | `/privacy-notices`                 | ADMIN                         | Publish new notice version      |

#### Org management (Admin / HOD)

| Method           | Path                              | Policy             | Description                |
| ---------------- | --------------------------------- | ------------------ | -------------------------- |
| GET/POST         | `/departments`                    | ADMIN              | List / create departments  |
| GET/PATCH/DELETE | `/departments/:id`                | ADMIN              | Get / update / soft-delete |
| GET/POST         | `/departments/:deptId/programmes` | ADMIN or HOD(dept) | Programmes                 |
| GET/PATCH/DELETE | `/programmes/:id`                 | ADMIN or HOD(dept) | Programme CRUD             |
| GET/POST         | `/programmes/:progId/batches`     | ADMIN or HOD(dept) | Batches                    |
| GET/PATCH/DELETE | `/batches/:id`                    | ADMIN or HOD(dept) | Batch CRUD                 |
| GET/POST         | `/batches/:batchId/sections`      | ADMIN or HOD(dept) | Sections                   |
| GET/PATCH/DELETE | `/sections/:id`                   | ADMIN or HOD(dept) | Section CRUD               |
| GET/POST         | `/subjects`                       | ADMIN or HOD(dept) | Subjects                   |
| GET/POST         | `/subjects/:subId/units`          | ADMIN or HOD(dept) | Units                      |
| GET/POST         | `/units/:unitId/topics`           | ADMIN or HOD(dept) | Topics                     |
| GET/POST         | `/courses`                        | ADMIN or HOD(dept) | Courses                    |
| GET/POST         | `/courses/:courseId/faculty`      | ADMIN or HOD(dept) | Assign faculty             |
| GET/POST         | `/sections/:sectionId/students`   | ADMIN or HOD(dept) | Student section moves      |

#### Import

| Method | Path                                     | Policy             | Description                        |
| ------ | ---------------------------------------- | ------------------ | ---------------------------------- |
| POST   | `/imports/students`                      | ADMIN or HOD(dept) | Upload student CSV                 |
| POST   | `/imports/faculty`                       | ADMIN              | Upload faculty CSV                 |
| GET    | `/imports/:id`                           | ADMIN or HOD(dept) | Get import status                  |
| GET    | `/imports/:id/events`                    | ADMIN or HOD(dept) | SSE stream of row results          |
| GET    | `/imports/:id/results`                   | ADMIN or HOD(dept) | Paginated results (polling)        |
| POST   | `/imports/:id/commit`                    | ADMIN or HOD(dept) | Commit validated import            |
| POST   | `/imports/students/:id/credential-sheet` | ADMIN              | Generate one-time credential sheet |

#### Promotion

| Method | Path                                   | Policy             | Description         |
| ------ | -------------------------------------- | ------------------ | ------------------- |
| POST   | `/cohorts/:id/promote/preview`         | ADMIN or HOD(dept) | Preview promotion   |
| POST   | `/cohorts/:id/promote/commit`          | ADMIN or HOD(dept) | Commit promotion    |
| POST   | `/cohorts/:id/promote/:runId/rollback` | ADMIN or HOD(dept) | Roll back promotion |

---

## 9. Frontend design

### 9.1 Route map

```
/                     → redirect to /portal (student) or /dashboard (staff)
/login                → LoginPage           (@Public)
/auth/change-password → ChangePasswordPage  (restricted session)
/auth/reset-password  → ResetRequestPage    (@Public)
/auth/reset-password/confirm → ResetConfirmPage (@Public)
/privacy-notice       → PrivacyNoticePage   (any auth, unacknowledged)

/portal               → StudentPortalPage   (STUDENT)

/dashboard            → StaffDashboardPage  (FACULTY | INVIGILATOR | HOD | ADMIN)
/users                → UserListPage        (ADMIN | HOD)
/users/:id            → UserDetailPage      (ADMIN | HOD)
/users/:id/roles      → RoleManagementPage  (ADMIN | HOD)
/org                  → OrgTreePage         (ADMIN | HOD)
/org/import           → ImportPage          (ADMIN | HOD)
/org/promote          → PromotionPage       (ADMIN | HOD)
/audit-log            → AuditLogPage        (ADMIN | HOD)
/settings             → SystemSettingsPage  (ADMIN)

/dev/design           → DesignGallery       (DEV only)
```

TanStack Router is used. Each route is a lazy-loaded module. Route-level code splitting is applied by default; `Monaco` and `MediaPipe` (Spec 03/06) are additionally lazy-loaded within their routes.

### 9.2 Shell layout

```
┌──────────────────────────────────────────────┐
│ [Logo] SMVEC Assess    [Role: Faculty ▾]  [👤]│  ← 48px header
├─────────────┬────────────────────────────────┤
│             │                                │
│  Nav        │  <Outlet />                    │
│  (200px)    │  Content area                  │
│  collapsible│  max-width 1200px, centred     │
│             │                                │
└─────────────┴────────────────────────────────┘
```

The role switcher (`[Role: Faculty ▾]`) is a Radix `DropdownMenu`. Selecting a role sets `activeRole` in a context store (`zustand`) and triggers a re-render of the `NavTree` and route guards. No page reload, no new login.

### 9.3 Form state restore mechanism

A custom TanStack Query mutation wrapper intercepts `401` responses:

```typescript
// apps/web/src/lib/session-restore.ts
export function withSessionRestore<T>(mutationFn: (data: T) => Promise<unknown>) {
  return async (data: T) => {
    try {
      return await mutationFn(data);
    } catch (err) {
      if (isUnauthorizedError(err)) {
        const route = router.state.location.pathname;
        // Serialise form data (excluding password / file fields)
        sessionStorage.setItem(
          `form-restore:${route}`,
          JSON.stringify({ data, savedAt: Date.now() }),
        );
        sessionStorage.setItem("post-login-redirect", route);
        router.navigate("/login", {
          state: { reason: "session_expired" },
        });
      }
      throw err;
    }
  };
}
```

On login success, `LoginPage` checks `sessionStorage['post-login-redirect']`, navigates there, and the target page's `useEffect` calls `restoreFormState()` which reads and clears the saved data.

### 9.4 Error boundary strategy

A `RootErrorBoundary` wraps the entire app. Each route segment has a local `RouteErrorBoundary`. Errors bubble up to the nearest boundary. All boundaries display:

- The error message (safe, user-readable; stack traces only in development).
- The `requestId` from the API response (for support escalation).
- A "Try again" button that calls `reset()`.
- A "Go home" link.

No `null` renders in error state. `React.Suspense` boundaries are co-located with lazy imports.

### 9.5 Token file structure

```css
/* apps/web/src/styles/tokens.css */

:root {
  /* Accent — single variable, overridable */
  --color-accent: #1e4d6b;
  --color-accent-hover: #17405a;

  /* Semantic */
  --color-success: #2f6b4f;
  --color-warning: #9a6700;
  --color-danger: #a33a3a;

  /* Neutral surfaces */
  --color-surface-0: #ffffff;
  --color-surface-1: #f5f4f2;
  --color-surface-2: #eceae7;
  --color-border: #d6d3ce;
  --color-ink: #1a1917;
  --color-ink-muted: #6b6866;

  /* Type scale */
  --text-xs: 12px;
  --text-sm: 13px;
  --text-base: 14px;
  --text-md: 16px;
  --text-lg: 20px;
  --text-xl: 24px;
  --text-2xl: 32px;

  /* Spacing (4px grid) */
  --space-1: 4px;
  --space-2: 8px;
  --space-3: 12px;
  --space-4: 16px;
  --space-5: 20px;
  --space-6: 24px;
  --space-8: 32px;
  --space-10: 40px;
  --space-12: 48px;

  /* Radii */
  --radius-sm: 4px;
  --radius-md: 6px;

  /* Motion */
  --duration-fast: 120ms;
  --duration-normal: 180ms;
  --easing-out: cubic-bezier(0, 0, 0.2, 1);

  /* Font families */
  --font-ui: "IBM Plex Sans", system-ui, sans-serif;
  --font-mono: "IBM Plex Mono", "Courier New", monospace;
}

[data-theme="dark"] {
  --color-surface-0: #17171a;
  --color-surface-1: #1e1e22;
  --color-surface-2: #26262b;
  --color-border: #3a3a42;
  --color-ink: #edeae6;
  --color-ink-muted: #9b9896;
  /* Accent and semantic colours remain; adjust only if contrast fails. */
}
```

### 9.6 `/dev/design` gallery plan

Sections:

1. Tokens — colour swatches, type scale, spacing scale, motion demo.
2. Primitives — Button (all variants and states), Input, Textarea, Select, Checkbox, Radio, Switch, Badge, Tag.
3. Overlay — Dialog, Sheet, Popover, Tooltip, DropdownMenu.
4. Data display — Table (sortable, paginated), Card, EmptyState, Skeleton.
5. Feedback — Alert, Toast, ErrorBoundary, LoadingSpinner.
6. Navigation — NavTree, Breadcrumb, Tabs, RoleSwitcher.
7. Forms — form with Zod resolver, field-level error display, session-restore demo.

Each section includes a keyboard-navigation guide and an accessible-name audit note.

---

## 10. Observability and configuration

### 10.1 Environment variables

| Variable                 | Required | Default         | Description                                   |
| ------------------------ | -------- | --------------- | --------------------------------------------- |
| `DATABASE_URL`           | Yes      | —               | Postgres connection string                    |
| `SESSION_SECRET`         | Yes      | —               | 64+ char random string for session ID salting |
| `CSRF_SECRET`            | Yes      | —               | 64+ char random string for CSRF HMAC          |
| `ARGON2_MEMORY_KB`       | No       | `65536`         | Argon2id memory parameter                     |
| `ARGON2_ITERATIONS`      | No       | `3`             | Argon2id iterations                           |
| `ARGON2_PARALLELISM`     | No       | `4`             | Argon2id parallelism                          |
| `HASH_CONCURRENCY`       | No       | `cpu_count - 1` | Argon2id queue concurrency                    |
| `SMTP_HOST`              | Yes      | —               | SMTP server hostname                          |
| `SMTP_PORT`              | No       | `587`           | SMTP port                                     |
| `SMTP_USER`              | No       | —               | SMTP username                                 |
| `SMTP_PASS`              | No       | —               | SMTP password                                 |
| `SMTP_FROM`              | Yes      | —               | Sender address                                |
| `SMTP_SECURE`            | No       | `false`         | Use SMTPS (port 465)                          |
| `SSO_ENABLED`            | No       | `false`         | Enable SSO routes                             |
| `SSO_JIT_PROVISIONING`   | No       | `false`         | Allow JIT account creation                    |
| `TRUSTED_CIDR_RANGES`    | No       | —               | Comma-separated CIDRs for IP throttle uplift  |
| `AUDIT_ANCHOR_RECIPIENT` | No       | —               | Email address for weekly audit anchor         |
| `ALLOW_SEED`             | No       | `false`         | Allow `db:seed` to run                        |
| `NODE_ENV`               | Yes      | —               | `development`, `test`, or `production`        |
| `LOG_LEVEL`              | No       | `info`          | pino log level                                |
| `PORT`                   | No       | `3000`          | API listen port                               |
| `WORKER_CONCURRENCY`     | No       | `5`             | pg-boss worker concurrency                    |
| `STORAGE_PROVIDER`       | No       | `local`         | `local` or `s3`                               |
| `STORAGE_LOCAL_PATH`     | No       | `/data/storage` | Local storage root                            |

Zod schema in `packages/shared/src/env.ts` validates all of the above at startup.

### 10.2 Structured log fields

Every log line includes:

```json
{
  "level": "info",
  "time": "2026-12-02T05:30:00.000Z",
  "requestId": "01932...",
  "userId": "01933...",
  "action": "login.success",
  "module": "identity",
  "msg": "User logged in"
}
```

Sensitive fields are redacted: `password`, `token`, `secret`, `authorization`, `cookie`, `csrf`, `hash`.

### 10.3 Health and readiness

`GET /health`: no DB query; returns `{ status: "ok", version: pkg.version, uptime: process.uptime() }`.

`GET /ready`: runs:

1. `SELECT 1` on the primary DB connection.
2. `SELECT COUNT(*) FROM pg_boss.job LIMIT 1` to verify pg-boss schema.
3. For each registered `ReadinessCheck` (StorageProvider, etc.).

Returns `200 { checks: { db: "ok", queue: "ok" } }` or `503 { checks: { db: "fail", ... } }`.

---

## 11. CI and dependency management

### 11.0 Runtime and toolchain version pins

| Tool       | Pinned version                                             | Rationale                                                                                                                                                                                                                                                                                                                                                                                                                                                       |
| ---------- | ---------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Node.js    | `26.13.0` (Active LTS, codename Lithium, since 2026-10-28) | Current Active LTS; maintained until 2029-04-30                                                                                                                                                                                                                                                                                                                                                                                                                 |
| pnpm       | `12.24.0` (current as of 2026-12-02)                       | Rust rewrite; `minimumReleaseAge` defaults to 1440 min in pnpm 11+; pnpm 12 inherits this                                                                                                                                                                                                                                                                                                                                                                       |
| PostgreSQL | `18` (current stable major, released 2026-09-25)           | Native `uuidv7()`                                                                                                                                                                                                                                                                                                                                                                                                                                               |
| TypeScript | `6.0.3`                                                    | TypeScript 7.0 (the Go-native compiler) has no stable programmatic API — `typescript-eslint`, `ts-jest`, and all tools using the TypeScript compiler API (`LanguageService`, `TypeChecker`) cannot support it. TypeScript 7.1 is when Microsoft plans to restore the API. **Revisit:** upgrade to TypeScript 7.x once `typescript-eslint` publishes a release that supports the TS 7 API (track https://github.com/typescript-eslint/typescript-eslint/issues). |

Node version pinned in `.nvmrc` (`26`), `package.json` (`engines: { node: ">=26.13.0 <27" }`), and the GitHub Actions workflow reads `.nvmrc`. pnpm version pinned in `package.json` (`packageManager: "pnpm@12.24.0"`).

### 11.1 `minimumReleaseAge` configuration (D-5 / REQ-1.2)

pnpm 12 supports `minimumReleaseAge` natively in `pnpm-workspace.yaml`. The requirement is 14 days = 20160 minutes. The `check-dep-age.mjs` script from the original design is **still kept** as a secondary enforcement and audit log, but `minimumReleaseAge: 20160` in `pnpm-workspace.yaml` is the primary enforcement. Exceptions are documented in `infra/dep-age-exceptions.json`.

```yaml
# pnpm-workspace.yaml (relevant section)
minimumReleaseAge: 20160 # 14 days in minutes
```

### 11.2 ESLint flat config (D-5)

**ESLint version: 9.x** with flat config (`eslint.config.mjs`). The old `.eslintrc.cjs` format is not used; ESLint 9 removed cascading config support.

```javascript
// eslint.config.mjs (outline — full content implemented in TASK-01)
import tseslint from "typescript-eslint";
import { FlatCompat } from "@eslint/eslintrc";

export default tseslint.config(tseslint.configs.strictTypeChecked, {
  rules: {
    "@typescript-eslint/no-explicit-any": "error",
    "@typescript-eslint/no-unused-vars": "error",
    // Hex literal ban in component files outside tokens.css:
    "no-restricted-syntax": [
      "error",
      {
        selector: "Literal[value=/^#[0-9a-fA-F]{3,8}$/]",
        message: "Use design tokens from tokens.css instead of hardcoded hex values.",
      },
    ],
  },
  // The hex rule applies only to web source, not to tokens.css itself:
  files: ["apps/web/src/**/*.{ts,tsx}"],
  ignores: ["apps/web/src/styles/tokens.css"],
});
```

### 11.3 GitHub Actions workflow

```yaml
# .github/workflows/ci.yml
jobs:
  lint:
    runs-on: ubuntu-latest
    steps: [checkout, setup-pnpm, pnpm install --frozen-lockfile, pnpm lint, pnpm format:check]

  typecheck:
    runs-on: ubuntu-latest
    needs: lint
    steps: [checkout, setup-pnpm, pnpm install --frozen-lockfile, pnpm tsc --noEmit]

  unit:
    needs: typecheck
    steps: [..., pnpm test:unit]

  integration:
    needs: unit
    services: { postgres: { image: pgvector/pgvector:pg18, options: ... } }
    steps: [..., pnpm test:integration]

  e2e:
    needs: integration
    steps:
      [
        ...,
        docker compose -f infra/docker-compose.dev.yml up -d,
        pnpm test:e2e,
        docker compose down,
      ]

  dep-audit:
    needs: [unit] # Can run in parallel with integration
    steps:
      - pnpm audit --audit-level=high
      - node infra/scripts/check-dep-age.mjs # secondary enforcement
      - pnpm spec:check # added in TASK-18
```

### 11.4 Dependency age enforcement

pnpm `minimumReleaseAge: 20160` is the primary guard. `check-dep-age.mjs` provides an audit log of all installed package ages and flags exceptions. See §11.1.

---

## 12. Test strategy

### 12.1 Test types and locations

| Type          | Tool                    | Location                                | Runs in CI                |
| ------------- | ----------------------- | --------------------------------------- | ------------------------- |
| Unit          | Vitest                  | `*.unit.test.ts` co-located with source | `unit` job                |
| Integration   | Vitest + Testcontainers | `*.integration.test.ts`                 | `integration` job         |
| E2E           | Playwright              | `apps/web/e2e/**/*.spec.ts`             | `e2e` job                 |
| Load          | k6                      | `infra/k6/**/*.js`                      | Manual + `dep-audit` gate |
| Accessibility | Playwright + axe-core   | `apps/web/e2e/a11y/**`                  | `e2e` job                 |

### 12.2 Permission matrix test

`apps/api/src/tests/permission-matrix.integration.test.ts`:

- Spins up the full NestJS application with Testcontainers Postgres.
- Calls `DiscoveryService` to enumerate routes.
- Asserts every route has `@Policy()` or is in `PUBLIC_ROUTES`.
- For each row in the matrix table, calls the endpoint as the specified role and asserts the expected HTTP status.

The matrix is a data file `apps/api/src/tests/permission-matrix-data.ts` with rows of `{ method, path, role, scopeOverride?, expectedStatus }`.

### 12.3 Chain tamper test

`apps/api/src/tests/audit-chain-tamper.integration.test.ts`:

1. Performs several audited operations.
2. Opens a superuser connection (`DATABASE_SUPERUSER_URL` in test env).
3. Updates a field on a mid-chain row.
4. Runs `verifyAuditChain()` (the same function used by the CLI) and expects it to throw with the broken sequence number.

### 12.4 Concurrency test

`apps/api/src/tests/concurrent-patch.integration.test.ts`:

- Two concurrent `PATCH /departments/:id` requests with the same `version` number.
- Asserts exactly one `200` and one `409 VERSION_CONFLICT`.
- Asserts the winning update is fully applied; the losing update's fields are not partially applied.

### 12.5 Login storm test

`infra/k6/login-storm.js`:

- 600 virtual users, each log in with their own seeded credentials over 60 seconds.
- Thresholds: `http_req_failed < 0.01` (< 1% failure), `http_req_duration{p(95)} < 2000`.
- Run with `pnpm test:load:login-storm` against the Docker Compose stack.

### 12.6 Accessibility checks

`apps/web/e2e/a11y/`:

- Each screen test loads the page as the appropriate role, waits for content, runs `checkA11y()` from `axe-playwright`.
- Screens covered in Spec 01: login, change-password, privacy-notice, shell (nav), user-list, audit-log, /dev/design.
- Lighthouse CI run via `@lhci/cli` on the same pages, with `accessibility >= 95` assertion.

### 12.7 Coverage targets

Vitest coverage via `@vitest/coverage-v8`. Minimum thresholds enforced in `vitest.config.ts`:

| Module     | Line coverage |
| ---------- | ------------- |
| `identity` | 85%           |
| `org`      | 80%           |
| `import`   | 85%           |
| `audit`    | 90%           |
| `admin`    | 75%           |

100% of edge-case IDs (IDN-01 through IDN-12, plus SYS-01, SYS-07–09) must have at least one test with an explicit comment citing the ID, enforced by a custom Vitest reporter that scans test files.

---

## 13. Dependencies, risks and trade-offs

### 13.1 Proposed dependencies

| Package                                     | Version pin strategy | Justification                                                         |
| ------------------------------------------- | -------------------- | --------------------------------------------------------------------- |
| `@nestjs/core`, `@nestjs/platform-fastify`  | Exact (NestJS 10.x)  | Framework; well-maintained; Fastify gives ~2× throughput vs Express   |
| `fastify`                                   | Exact                | HTTP server; needed explicitly for Fastify adapter config             |
| `prisma`, `@prisma/client`                  | Exact                | Schema management; forward-only migrations; well-maintained           |
| `zod`                                       | Exact                | Schema validation at every boundary; shared between server and client |
| `argon2`                                    | Exact                | Password hashing; native Node.js bindings; OWASP-recommended          |
| `pino`, `pino-http`                         | Exact                | Structured logging; Fastify's default logger                          |
| `pg-boss`                                   | Exact                | Job queue on Postgres; avoids Redis dependency                        |
| `csv-parse`                                 | Exact                | Streaming CSV parser; well-maintained; no exec/eval                   |
| `nodemailer`                                | Exact                | SMTP; standard; no exotic dependencies                                |
| `@tanstack/router`, `@tanstack/react-query` | Exact                | Type-safe routing + data fetching; active maintenance                 |
| `react-hook-form`                           | Exact                | Form state; pairs with Zod via `@hookform/resolvers`                  |
| `@radix-ui/react-*`                         | Exact                | Accessible UI primitives; unstyled; no visual opinions                |
| `tailwindcss`                               | Exact                | Utility CSS; pairs with design tokens                                 |
| `zxcvbn-ts`                                 | Exact                | Password strength hint; offline; no network call                      |
| `testcontainers`                            | Exact                | Real Postgres in tests; no DB mocks                                   |
| `@playwright/test`                          | Exact                | E2E tests                                                             |
| `axe-playwright`                            | Exact                | Accessibility assertions in Playwright                                |
| `k6`                                        | Pinned Docker image  | Load tests; not a Node.js dep                                         |

No package installed before 14 days after its publish date. All choices are packages with > 2 years of release history and active maintenance.

### 13.2 Risks

| Risk                                                         | Likelihood | Impact | Mitigation                                                                    |
| ------------------------------------------------------------ | ---------- | ------ | ----------------------------------------------------------------------------- |
| Argon2id hashing causes memory exhaustion under login storm  | Medium     | High   | Concurrency queue (§3.1); login storm load test validates this                |
| Audit advisory lock becomes a bottleneck at high write rates | Low        | Medium | Acceptable for < 100 audit events/s; partition strategy documented for future |
| pnpm `minimumReleaseAge` not yet supported                   | High       | Low    | `check-dep-age.mjs` CI script is the fallback; confirm at implementation      |
| SSE blocked by campus proxy (SYS-05)                         | High       | Low    | Polling fallback implemented; UI auto-detects and switches                    |
| SHA-256 hash collisions invalidating chain                   | Near-zero  | High   | SHA-256 is currently collision-resistant; noted for future review             |
| Import of 5,000 rows times out at 30 s                       | Medium     | Low    | Streaming batch design; benchmarked in load test                              |

### 13.3 Trade-offs

**Optimistic concurrency vs. row-level locks.** Optimistic concurrency (`version` field) is chosen because admin-on-admin conflicts on org records are rare and the UI recovers cleanly. Pessimistic locks would simplify the code slightly but create deadlock risk and lock contention.

**Advisory lock for audit chain vs. application-level serialisation.** The advisory lock is in the database function, so it works even if multiple API instances are running. An application-level queue (e.g. a singleton `AsyncMutex`) would not work with multiple API replicas.

**Session token hashed in DB vs. stored plain.** Storing `SHA-256(token)` means the DB cannot directly forge a session, but adds one SHA-256 on every request. SHA-256 is fast (< 1 µs); the trade-off strongly favours hashing.

**`SameSite=Lax` vs. `Strict`.** `Strict` broke SSO redirect flows and certain campus portal integrations where the final redirect to the app arrives as a top-level navigation from an external origin. `Lax` with the `__Host-` prefix and HMAC-bound CSRF provides equivalent protection for state-changing operations.

---

## 14. Open questions

**OQ-D1 — UUIDv7 generation strategy — RESOLVED**
PostgreSQL 18 (released September 25, 2025, the pinned major version for this project) ships a native `uuidv7()` function. All tables use `DEFAULT uuidv7()` as the primary-key default. No PL/pgSQL wrapper and no npm `uuidv7` package are needed. The audit function also calls `uuidv7()` directly. If a migration must ever run against PostgreSQL 17 or earlier, a compatibility shim must be added at that time — but the initial target is PG 18 and no fallback is included in this spec.
Option (b) is simpler and avoids a Postgres-extension risk. Option (a) keeps UUIDs database-generated, consistent with sequences.
_Recommendation: option (b) — generate in TypeScript, pass to Postgres. This avoids a custom PL/pgSQL function that is hard to audit._

**OQ-D2 — Roll number uniqueness across departments — RESOLVED**
`department_id` is denormalised onto `cohort_enrolments` with a composite foreign key `(batch_id, department_id) REFERENCES batches(id, department_id)` enforcing consistency. This enables a database-level unique index on `(department_id, batch_id, roll_number)`. An integration test verifies that inserting a cohort enrolment with a mismatched `department_id` raises a FK violation.

**OQ-D3 — Import file storage — RESOLVED**
StorageProvider (local encrypted volume by default, S3-compatible optional). Import files are deleted 7 days after commit or cancellation via a retention worker job. Files are never served by direct path. See §2.2 `imports` table for the retention column design.

**OQ-D4 — Credential sheet format — RESOLVED**
HTML print view. The `POST /imports/students/:id/credential-sheet` endpoint returns an HTML document with `Cache-Control: no-store`. One-time passwords appear only in this response, are never stored in plaintext (only the Argon2id hash is stored), expire after 7 days, and Admin can regenerate. The generate action is audit-logged without the password values. The browser's `window.print()` / "Save as PDF" handles PDF conversion.

**OQ-D5 — Notifications table in Spec 01 — RESOLVED**
The `notifications` table schema is defined in Spec 01 (see §2.2 below). No delivery logic.

**OQ-D6 — Section assignment during promotion — RESOLVED**
Default: same section code in target year if it exists; otherwise assigned to the smallest-size target-year section. The preview shows computed assignments. The HOD can override any individual student's section in the preview UI. An optional CSV of explicit assignments can be uploaded with the preview request to override the defaults for listed students. See §6.2 for the updated promotion design.

---

_Design v1 — Foundation and Identity. Awaiting your review before tasks.md is written._
