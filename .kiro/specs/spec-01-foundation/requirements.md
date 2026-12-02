# Spec 01 — Foundation and Identity: Requirements

**Status:** Approved (v2 — amendments applied 2026-12-02)  
**Steering files:** `.kiro/steering/product.md`, `tech.md`, `structure.md`, `security.md`, `design-system.md`  
**Edge-case register:** `docs/edge-cases.md`  
**Notation:** EARS — "WHEN … THE SYSTEM SHALL …" / "THE SYSTEM SHALL … [ubiquitous]"

---

## Traceability table

| REQ ID   | Title                                   | Edge-case IDs covered  |
| -------- | --------------------------------------- | ---------------------- |
| REQ-1.1  | Monorepo structure                      | —                      |
| REQ-1.2  | TypeScript configuration                | SYS-09                 |
| REQ-1.3  | Code quality tooling                    | SYS-09                 |
| REQ-1.4  | Test framework                          | —                      |
| REQ-1.5  | CI pipeline                             | SYS-09                 |
| REQ-1.6  | Docker Compose                          | SYS-01                 |
| REQ-1.7  | Environment configuration               | SYS-01                 |
| REQ-1.8  | Structured logging                      | —                      |
| REQ-1.9  | Health and readiness endpoints          | SYS-01                 |
| REQ-1.10 | Seed scripts                            | —                      |
| REQ-1.11 | Email infrastructure                    | SCH-10, IDN-07         |
| REQ-1.12 | Seed safety                             | —                      |
| REQ-2.1  | Department hierarchy                    | SYS-08                 |
| REQ-2.2  | Faculty-to-course mapping               | —                      |
| REQ-2.3  | Student-to-section mapping              | IDN-03                 |
| REQ-3.1  | User account model                      | IDN-02, IDN-05, IDN-09 |
| REQ-3.2  | Role model                              | IDN-04                 |
| REQ-3.3  | Role scope constraints                  | IDN-11                 |
| REQ-3.4  | Initial credentials and password policy | IDN-01, IDN-02         |
| REQ-4.1  | Login                                   | SYS-07                 |
| REQ-4.2  | Account lockout and rate limiting       | SYS-07                 |
| REQ-4.3  | Session management                      | IDN-13                 |
| REQ-4.4  | Expired session during form input       | IDN-05                 |
| REQ-4.5  | Password reset                          | IDN-07                 |
| REQ-4.6  | CSRF protection                         | —                      |
| REQ-4.7  | SSO provider interface                  | IDN-10                 |
| REQ-4.8  | Privacy notice acknowledgement          | —                      |
| REQ-5.1  | Deny-by-default policy layer            | —                      |
| REQ-5.2  | Permission matrix test                  | —                      |
| REQ-5.3  | Resource ownership                      | —                      |
| REQ-6.1  | Student CSV import                      | IDN-01, IDN-02, IDN-08 |
| REQ-6.2  | Faculty CSV import                      | IDN-02, IDN-08         |
| REQ-6.3  | Import worker and streaming             | IDN-08                 |
| REQ-6.4  | Batch promotion                         | IDN-12                 |
| REQ-7.1  | Append-only hash-chained audit log      | SYS-08                 |
| REQ-7.2  | Audit log admin viewer                  | —                      |
| REQ-7.3  | Chain verification CLI                  | —                      |
| REQ-8.1  | Design tokens                           | —                      |
| REQ-8.2  | Role-based navigation and layout        | —                      |
| REQ-8.3  | Loading, error and empty states         | —                      |
| REQ-8.4  | Theme support                           | —                      |
| REQ-8.5  | /dev/design gallery                     | —                      |
| REQ-9.1  | Accessibility                           | —                      |
| REQ-9.2  | API performance baseline                | SYS-07, ATT-15         |
| REQ-9.3  | OpenAPI schema completeness             | —                      |
| REQ-9.4  | Concurrency safety                      | IDN-06                 |

**Total: 46 requirements across 9 areas.**

---

## Table of contents

1. [Repository and tooling](#1-repository-and-tooling)
2. [Organisation model](#2-organisation-model)
3. [Users and roles](#3-users-and-roles)
4. [Authentication and sessions](#4-authentication-and-sessions)
5. [Authorization](#5-authorization)
6. [Bulk import](#6-bulk-import)
7. [Audit log](#7-audit-log)
8. [App shell and design system](#8-app-shell-and-design-system)
9. [Non-functional requirements](#9-non-functional-requirements)
10. [Out of scope for this spec](#10-out-of-scope-for-this-spec)

---

## 1. Repository and tooling

### REQ-1.1 — Monorepo structure

THE SYSTEM SHALL be organised as a pnpm workspace monorepo containing exactly the following workspace packages:
`apps/web`, `apps/api`, `apps/worker`, `packages/shared`, `infra/`.
No application code outside these packages may import across package boundaries without an explicit workspace dependency declared in `package.json`.

**Acceptance criteria:**

- `pnpm install` from the root installs all packages.
- An import from `apps/web` to `apps/api` source (not the shared package) causes the TypeScript build to fail.
- `packages/shared` exports all Zod schemas, TypeScript types and constants used by both `apps/api` and `apps/web`.

---

### REQ-1.2 — TypeScript configuration

THE SYSTEM SHALL compile all packages with TypeScript `strict: true` and `noUncheckedIndexedAccess: true`.
THE SYSTEM SHALL pin every direct and transitive dependency to an exact version in `pnpm-lock.yaml`.
THE SYSTEM SHALL NOT install any package version that was published to npm fewer than 14 days before the date of installation. Where pnpm supports `minimumReleaseAge` natively in the pinned version, that setting SHALL be used; otherwise a CI script SHALL check the publish date of every new dependency against the installation date and fail the pipeline if any package is too recent. Documented exceptions for urgent security patches are permitted, each requiring a comment in `pnpm-workspace.yaml` naming the CVE and the approving engineer.

_Edge cases: SYS-09_

**Acceptance criteria:**

- `pnpm tsc --noEmit` exits zero across all packages.
- A deliberate `tsconfig.json` with `strict: false` causes CI to fail the typecheck step.
- The lock file is committed and `pnpm install --frozen-lockfile` exits zero on a clean clone.
- A CI script verifies that no installed package version has a publish date fewer than 14 days before the installation date (exceptions annotated).

---

### REQ-1.3 — Code quality tooling

THE SYSTEM SHALL enforce a single ESLint configuration at the root that covers all packages, with rules that catch unused variables, unsafe `any` usage, import order, and hardcoded hex colour values outside `tokens.css`.
THE SYSTEM SHALL enforce Prettier formatting via a pre-commit hook and in CI.

**Acceptance criteria:**

- An intentional unused variable and an explicit `any` annotation each fail `pnpm lint`.
- A file with incorrect formatting fails `pnpm format:check` in CI.
- A hardcoded hex value in a component CSS file (outside `tokens.css`) fails `pnpm lint`.

---

### REQ-1.4 — Test framework

THE SYSTEM SHALL use Vitest for unit and integration tests across all packages.
THE SYSTEM SHALL use Testcontainers to spin up a real PostgreSQL instance for every integration test suite; no test may mock the database layer.
THE SYSTEM SHALL use Playwright for end-to-end tests in `apps/web`.

**Acceptance criteria:**

- `pnpm test:unit` runs all unit tests with no network or database access.
- `pnpm test:integration` spins up a real Postgres container, runs migrations, runs tests and tears down the container.
- `pnpm test:e2e` starts the full stack against a test database and runs Playwright scenarios.
- An integration test that attempts to import a repository mock causes CI to fail.

---

### REQ-1.5 — CI pipeline

THE SYSTEM SHALL provide a GitHub Actions workflow that runs the following jobs in order on every pull request and on pushes to `main`:
`lint` → `typecheck` → `unit` → `integration` → `e2e` → `dep-audit`.

The `dep-audit` job SHALL run `pnpm audit --audit-level=high` and fail the pipeline on any High or Critical finding. It SHALL also run the dependency-age check from REQ-1.2.
No job SHALL be skipped when triggered by a pull request to `main`.

_Edge cases: SYS-09_

**Acceptance criteria:**

- A PR that introduces a High-severity vulnerability fails CI at the `dep-audit` step.
- Removing a required job from the workflow file causes the CI configuration check to fail (enforced by a required status check in the branch protection rule — documented in `infra/README.md`).
- All six jobs are present and pass on the initial commit of this spec.

---

### REQ-1.6 — Docker Compose for local development

THE SYSTEM SHALL provide a `docker-compose.dev.yml` that starts the following services with a single command (`pnpm dev` or `docker compose -f docker-compose.dev.yml up`):
PostgreSQL (current stable major, with the `pgvector` extension installed), `apps/api` with hot reload, `apps/worker` with hot reload, `apps/web` with Vite HMR, and Mailpit (local SMTP catch-all for development email).

The Compose file SHALL mount source directories as volumes so code changes apply without rebuilding the image.
PostgreSQL data SHALL be stored in a named volume so it persists across restarts.

_Edge cases: SYS-01_

**Acceptance criteria:**

- A fresh clone with Docker and pnpm installed is fully running after executing one documented command.
- Stopping and restarting the Compose stack does not lose seed data.
- The `pgvector` extension is confirmed present by a startup check in `apps/api`.
- The Mailpit UI is reachable at `http://localhost:8025` and captures all outbound email from the API in development.

---

### REQ-1.7 — Environment configuration

THE SYSTEM SHALL define all required environment variables in a Zod schema inside `packages/shared/src/env.ts`.
WHEN `apps/api` or `apps/worker` starts with any required variable missing or of the wrong type, THE SYSTEM SHALL log a human-readable error listing every failing variable and exit with a non-zero code before accepting any request.
An `.env.example` file at the root SHALL contain every required variable with a safe placeholder value and a one-line comment explaining each one.

_Edge cases: SYS-01_

**Acceptance criteria:**

- Removing a required variable and starting the API produces a log line naming the missing variable and exits non-zero.
- Starting with a complete and valid `.env` exits zero and the API accepts requests.
- `.env.example` is kept in sync with the Zod schema by a CI check that fails if they diverge.

---

### REQ-1.8 — Structured logging and request IDs

THE SYSTEM SHALL emit all log lines as newline-delimited JSON using `pino`.
WHEN a request enters the API, THE SYSTEM SHALL assign a UUID request ID (generating one if the client does not supply `X-Request-Id`) and include it in every log line produced during that request.
THE SYSTEM SHALL NOT log passwords, session tokens, PII beyond user ID, or any secret value at any log level, enforced via a pino `redact` configuration covering at minimum: `password`, `token`, `secret`, `authorization`, `cookie`, `csrf`.

**Acceptance criteria:**

- Every log line in an integration test run is valid JSON parseable by `JSON.parse`.
- Two requests in parallel produce log lines with different `requestId` values.
- An attempt to log a password field is redacted to `[Redacted]` (confirmed by a unit test against the logger configuration).

---

### REQ-1.9 — Health and readiness endpoints

THE SYSTEM SHALL expose `GET /health` returning `200 OK` with `{ status: "ok", version: string, uptime: number }` as long as the process is running.
THE SYSTEM SHALL expose `GET /ready` that checks the database connection and each required external dependency (pg-boss queue schema present), returning `200` if all are reachable and `503` with a JSON body naming the failing checks if any are not.
Both endpoints are `@Public()` and require no authentication or CSRF token.

_Edge cases: SYS-01_

**Acceptance criteria:**

- `GET /health` returns 200 within 100 ms with no database involved.
- `GET /ready` returns 503 when the database container is stopped.
- Both endpoints are covered by OpenAPI schema.

---

### REQ-1.10 — Seed scripts

THE SYSTEM SHALL provide a seed script (`pnpm db:seed`) that creates deterministic, realistic demo data:
one department (CSE), two programmes (B.E. CSE and B.E. AI&DS), four batches (2023-27 through 2026-30), two sections per batch, one Admin, one HOD, four Faculty members (each assigned to at least one course), one Invigilator, and twenty Students across sections.
The seed script SHALL be idempotent: running it twice produces the same data, not duplicates.

**Acceptance criteria:**

- `pnpm db:seed && pnpm db:seed` exits zero both times with no unique-constraint errors.
- After seeding, `GET /ready` returns 200.
- All seeded users can log in with the documented demo credentials.

---

### REQ-1.11 — Email infrastructure

THE SYSTEM SHALL send transactional email through an SMTP adapter configured entirely via environment variables (`SMTP_HOST`, `SMTP_PORT`, `SMTP_USER`, `SMTP_PASS`, `SMTP_FROM`, `SMTP_SECURE`).
All outbound email SHALL be enqueued as `pg-boss` jobs in `apps/worker`, with per-recipient retry (up to 3 attempts, exponential backoff) and a delivery status record visible to Admin.
WHEN email delivery fails after all retries, THE SYSTEM SHALL mark the job `failed`, record the error, and surface the failure in the Admin email status view; it SHALL NOT fail the originating operation (account creation, password reset request, notification).

In `docker-compose.dev.yml`, Mailpit SHALL serve as the SMTP target so all outbound email is captured locally.

_Edge cases: SCH-10, IDN-07_

**Acceptance criteria:**

- An account created while SMTP is misconfigured still succeeds; the email job is marked `failed` and visible in the Admin view.
- A password reset request with a valid email enqueues a job; the email appears in Mailpit during development.
- Retried jobs do not send duplicate emails to the same recipient for the same event (idempotency key per event).
- Delivery status is visible at `GET /admin/email-jobs` (Admin only).

---

### REQ-1.12 — Seed safety

THE SYSTEM SHALL refuse to run `pnpm db:seed` when the environment variable `NODE_ENV` is set to `production` or when `ALLOW_SEED=true` is not explicitly set.
Demo user credentials SHALL exist only in the seed script and SHALL NOT appear in any production configuration file, Dockerfile, or environment template.

**Acceptance criteria:**

- Running `NODE_ENV=production pnpm db:seed` exits with a non-zero code and a clear message.
- The seed script file contains no production database URLs or real credentials.
- CI runs the seed only in the integration test environment where `NODE_ENV=test`.

---

## 2. Organisation model

### REQ-2.1 — Department hierarchy

THE SYSTEM SHALL store the following organisational entities and their relationships:
`Department` → `Programme` → `Batch` (e.g. 2025-29) → `Section`.
`Subject` → `Unit` → `Topic` (the academic content hierarchy).
`Course` (a subject offered to a programme in a semester) linked to both the subject hierarchy and to a programme.

All entity names, codes and descriptions SHALL be validated (non-empty, max length enforced) before persistence.
All entities SHALL support soft deletion via a `deleted_at` timestamp; deleted entities are excluded from normal queries but remain in the database for audit and foreign-key integrity. _(covers SYS-08)_

_Edge cases: SYS-08_

**Acceptance criteria:**

- Creating a department, then a programme under it, then a batch under the programme succeeds.
- Soft-deleting a department hides it from list endpoints but the row remains in the database.
- Attempting to create a batch under a soft-deleted programme returns `422 Unprocessable Entity`.
- All entity names have a maximum length enforced at the database level (check constraint) and at the API validation layer.

---

### REQ-2.2 — Faculty-to-course mapping

THE SYSTEM SHALL record which faculty member teaches which course in which academic year and semester, with an `effective_from` and optional `effective_until` date.
A course MAY have more than one faculty member (co-teaching).
WHEN a faculty member is assigned to a course, THE SYSTEM SHALL create an audit log entry.

**Acceptance criteria:**

- Assigning two faculty members to the same course creates two mapping records and two audit entries.
- A mapping with `effective_until` in the past is excluded from the "current assignments" query but present in historical queries.
- A faculty member can be listed with all current and historical course assignments.

---

### REQ-2.3 — Student-to-section mapping

THE SYSTEM SHALL record which student belongs to which section with `effective_from` and optional `effective_until` dates, so a student's section can change mid-term without destroying historical records. _(covers IDN-03)_

WHEN a student is moved to a new section, THE SYSTEM SHALL:
(a) set `effective_until = now()` on the current mapping,
(b) create a new mapping for the new section,
(c) create an audit log entry recording the previous and new section IDs.

_Edge cases: IDN-03_

**Acceptance criteria:**

- Moving a student from Section A to Section B creates a new mapping and closes the old one; both rows are present in the database.
- Querying the student's section at a past timestamp returns the old section.
- The audit log entry for a section change includes both old and new section IDs.

---

## 3. Users and roles

### REQ-3.1 — User account model

THE SYSTEM SHALL store each user with: `id` (UUIDv7), `email` (unique across the system), `display_name`, `password_hash`, `status` (`active | suspended`), `must_change_password` (boolean, default false), `last_login_at`, `created_at`, `updated_at`, `deleted_at`.
Email addresses SHALL be normalised to lowercase before storage and uniqueness checking.

WHEN a user account is soft-deleted, THE SYSTEM SHALL keep their email reserved; a new account cannot be created with that email until an Admin performs an explicit "release email" action that anonymises the deleted record. _(covers IDN-09)_

_Edge cases: IDN-02, IDN-05, IDN-09_

**Acceptance criteria:**

- Two users with the same email (varying only in case) cannot be created; the second attempt returns `409 Conflict`. _(covers IDN-02)_
- A soft-deleted user's email is still considered taken (a new user cannot reuse it without admin intervention).
- After Admin performs "release email", the same email can be used for a new account.
- `last_login_at` is updated on every successful login.

---

### REQ-3.2 — Role model

THE SYSTEM SHALL support the following roles: `ADMIN`, `HOD`, `FACULTY`, `INVIGILATOR`, `STUDENT`.
A user MAY hold multiple roles simultaneously. _(covers IDN-04)_
Role assignments SHALL record `granted_at`, `granted_by`, `scope` (system-wide, department-scoped, course-scoped, or section-scoped), and optional `expires_at`.
WHEN a role assignment expires or is revoked, THE SYSTEM SHALL create an audit log entry and the user's next request SHALL reflect the reduced permissions without requiring logout.

_Edge cases: IDN-04_

**Acceptance criteria:**

- A user granted both `FACULTY` and `INVIGILATOR` roles can call endpoints requiring either role.
- Revoking `FACULTY` from a dual-role user immediately (on next request) prevents access to faculty-only endpoints while `INVIGILATOR` endpoints remain accessible.
- An expired role assignment (past `expires_at`) is treated identically to a revoked one.
- Role assignment and revocation both produce audit log entries.

---

### REQ-3.3 — Role scope constraints

WHEN an Admin assigns a role, THE SYSTEM SHALL verify that the assigning Admin has authority over the target scope. _(covers IDN-11)_
An HOD-scoped admin SHALL NOT be able to grant `ADMIN` (system-wide) roles.
A Faculty member SHALL NOT be able to assign any role.

_Edge cases: IDN-11_

**Acceptance criteria:**

- An HOD attempting to grant system-wide `ADMIN` to another user receives `403 Forbidden`.
- A Faculty member calling the role-assignment endpoint receives `403 Forbidden`.
- A system Admin can grant any role at any scope.

---

### REQ-3.4 — Initial credentials and password policy

THE SYSTEM SHALL never derive any default password from a user's roll number, date of birth, employee ID or any other predictable attribute.
WHEN an account is created by Admin or via import, THE SYSTEM SHALL generate a cryptographically random one-time password, set `must_change_password = true`, and enqueue an email job delivering the credentials.
Admin SHALL be able to generate a printable one-time credential sheet for a batch of newly imported students; the sheet SHALL be generated once, displayed once in the UI, and never stored in plaintext in the database or logs.
THE SYSTEM SHALL enforce the following password policy on every password-set operation (new, reset, forced change):

- Minimum length: 10 characters.
- Checked against an offline list of common and breached passwords (minimum 100,000 entries, bundled with the application).
- No composition rules (no forced uppercase/number/symbol requirements).
- No forced periodic rotation.
- A strength hint (weak / fair / strong) shown in the UI, computed client-side.
- Maximum length: 128 characters (to bound Argon2id input size).

**Acceptance criteria:**

- Attempting to set a password from the common-passwords list returns `422` with `{ code: "PASSWORD_TOO_COMMON" }`.
- A password of 9 characters returns `422` with `{ code: "PASSWORD_TOO_SHORT" }`.
- A password of 129 characters returns `422` with `{ code: "PASSWORD_TOO_LONG" }`.
- A newly imported student account has `must_change_password = true` and cannot access any page except the forced-change screen.
- The printable credential sheet endpoint is Admin-only, POST (to avoid URL logging), and the response body is never cached (`Cache-Control: no-store`).

---

## 4. Authentication and sessions

### REQ-4.1 — Login

WHEN a user submits valid credentials (email and password), THE SYSTEM SHALL:
(a) verify the password against the Argon2id hash through a bounded-concurrency hashing queue so simultaneous logins cannot exhaust process memory,
(b) create a session record with a cryptographically random 32-byte session ID, `user_id`, `device_name` (from User-Agent, truncated to 200 characters), `created_at`, `last_active_at`, `ip_address`, and `expires_at` (24 hours absolute for normal sessions),
(c) set a `__Host-` prefixed cookie that is `httpOnly`, `Secure`, `SameSite=Lax`,
(d) return the user's display name, active roles, an HMAC-bound CSRF token and an `expiresAt` timestamp.

WHEN a user with `must_change_password = true` logs in, THE SYSTEM SHALL issue a restricted session token that permits only `POST /auth/change-password` and `GET /auth/me`, returning `{ code: "PASSWORD_CHANGE_REQUIRED" }` on all other routes.

_Edge cases: SYS-07_

**Acceptance criteria:**

- Successful login sets a `__Host-` cookie, returns roles, and the session row is present in the database.
- Login with a wrong password returns `401` with no information about whether the email exists.
- A `must_change_password` user who calls any other endpoint receives `403` with `{ code: "PASSWORD_CHANGE_REQUIRED" }`.
- Argon2id hashing is performed inside a concurrency-limited queue; 20 simultaneous login requests do not cause memory to exceed 512 MB.

---

### REQ-4.2 — Account lockout and rate limiting

THE SYSTEM SHALL track failed login attempts per `(account_id, ip_address)` pair in the database with a sliding 10-minute window.
WHEN a single account accumulates 10 failed attempts from any IP within 10 minutes, THE SYSTEM SHALL apply an exponential delay (not a hard lock) to that account: response delays of 5 s, 10 s, 20 s, 40 s…, capped at 5 minutes per attempt. Full account lock SHALL apply only after 20 failures across all IPs, with self-service unlock via email (the same password-reset flow) — never an "admin reset required" state for Student accounts.
WHEN a single IP address makes more than 30 login attempts in 1 minute across any accounts, THE SYSTEM SHALL throttle responses with `429 Too Many Requests` and a `Retry-After` header. This IP throttle SHALL NOT lock individual accounts.
Trusted campus CIDR ranges (configurable via `TRUSTED_CIDR_RANGES` environment variable) SHALL use a higher IP threshold of 200 requests per minute.

_Edge cases: SYS-07_

**Acceptance criteria:**

- 60 distinct valid students logging in from one IP within 60 seconds all succeed (IP threshold not exceeded for the trusted CIDR).
- An attacker guessing one account's password from the same IP is throttled (delay applied) without blocking other accounts from that IP.
- After 20 failures on one account from various IPs, that account is locked and self-service email unlock is available.
- All failure counters and lock state are stored in the database; a process restart does not reset them.
- A `Retry-After` header is included in every `429` response.

---

### REQ-4.3 — Session management

THE SYSTEM SHALL maintain a device/session list per user showing: session ID suffix (last 8 characters only), device name, IP, created at, last active at.
A user SHALL be able to revoke any of their own sessions from the device list.
An Admin SHALL be able to revoke any session of any user (with an audit log entry).
Session tokens SHALL be rotated on every authentication event (login, password change, role grant/revoke).

WHEN a session that has been idle for more than 30 minutes (outside of an active exam attempt) receives a request, THE SYSTEM SHALL invalidate it and return `401`.
WHEN an active exam heartbeat is in progress (Spec 04), THE SYSTEM SHALL suspend the idle timeout and renew the session's `expires_at` to `exam_ends_at + grace_seconds`. The hook for this behaviour SHALL be defined in Spec 01 as a `SessionExtensionPort` interface in `packages/shared`, with a no-op implementation used until Spec 04.

_Edge cases: IDN-13_

**Acceptance criteria:**

- After login, the session appears in the device list.
- Revoking a session makes the session's cookie invalid on the next request.
- A session idle for 31 minutes returns 401 and is removed from the device list.
- An Admin revoking another user's session creates an audit entry with the target user ID.
- The `SessionExtensionPort` interface compiles and is exported from `packages/shared`.

---

### REQ-4.4 — Expired session during form input

WHEN a session expires while a user has an in-progress form in the browser, THE SYSTEM SHALL:
(a) detect the `401` response from any API call,
(b) save the current form state to `sessionStorage` keyed by route path,
(c) redirect to the login page with the message "Your session expired. Log in to continue.",
(d) restore the saved form state after successful re-authentication if the user returns to the same route within 10 minutes.

Form state restoration SHALL NOT apply to password fields or file inputs.
Saved state SHALL be cleared from `sessionStorage` after restoration or after 10 minutes, whichever comes first.

_Edge cases: IDN-05_

**Acceptance criteria:**

- A Playwright test that lets a session expire mid-form, re-authenticates, and navigates back verifies the form is pre-populated.
- Password and file input fields are empty after restoration.
- The saved state is absent from `sessionStorage` 11 minutes after saving.

---

### REQ-4.5 — Password reset

WHEN a user requests a password reset by email, THE SYSTEM SHALL:
(a) return the same response regardless of whether the email exists ("If an account exists, a reset link has been sent."),
(b) generate a cryptographically random 32-byte token, store its SHA-256 hash (never the token itself) with a 1-hour expiry,
(c) enqueue an email job through `apps/worker`,
(d) invalidate all active sessions for that user upon successful password change.

WHEN a password reset token is used or has expired, THE SYSTEM SHALL return `{ code: "TOKEN_INVALID_OR_EXPIRED" }` and render a prompt to request a new one. _(covers IDN-07)_

WHEN an Admin initiates a forced password change for a user, THE SYSTEM SHALL set `must_change_password = true` and create an audit log entry; no email token is generated in this admin flow.

_Edge cases: IDN-07_

**Acceptance criteria:**

- Using a valid token once succeeds; using it a second time returns `TOKEN_INVALID_OR_EXPIRED`.
- A token used after its 1-hour window returns the same error.
- After password reset, all previously issued session cookies for that user return 401.
- The reset endpoint returns the same message whether or not the email exists.
- The token is stored as a SHA-256 hash; the plaintext token does not appear in the database.

---

### REQ-4.6 — CSRF protection

THE SYSTEM SHALL require a valid CSRF token on every state-changing request (`POST`, `PUT`, `PATCH`, `DELETE`).
The CSRF token SHALL be HMAC-bound to the session ID using a server-side secret (`CSRF_SECRET` environment variable), computed as `HMAC-SHA256(session_id, CSRF_SECRET)`, and sent as a response header `X-CSRF-Token` on login and on `GET /auth/me`.
The client SHALL include the CSRF token in a request header `X-CSRF-Token` on every mutating request.
Requests without a matching CSRF token SHALL return `403 Forbidden` with `{ code: "CSRF_INVALID" }`.

**Acceptance criteria:**

- A `POST` request with the correct session cookie but no `X-CSRF-Token` header returns `403`.
- `GET /health` and `GET /ready` do not require a CSRF token.
- The login endpoint is exempt (it establishes the session and issues the CSRF token).
- The CSRF token for session A is rejected when sent with session B's cookie.

---

### REQ-4.7 — SSO provider interface

THE SYSTEM SHALL define an `SsoProvider` interface in `packages/shared` with methods `getAuthorizationUrl()`, `handleCallback()` and `getUserInfo()`.
THE SYSTEM SHALL provide a `DisabledSsoProvider` implementation that is active by default and returns `501 Not Implemented` on every method.
SSO routes SHALL NOT be registered unless `SSO_ENABLED=true` is set.
WHEN SSO is enabled and a user authenticates via SSO but has no matching local account, THE SYSTEM SHALL return `{ code: "ACCOUNT_NOT_PROVISIONED" }` and not create an account silently. JIT provisioning is only available when `SSO_JIT_PROVISIONING=true` is also set.

_Edge cases: IDN-10_

**Acceptance criteria:**

- With `SSO_ENABLED` unset or false, `/auth/sso/callback` returns `501 Not Implemented`.
- With `SSO_ENABLED=true` and no matching account, the callback returns `ACCOUNT_NOT_PROVISIONED`.
- The `SsoProvider` interface is fully documented with JSDoc and exported from `packages/shared`.

---

### REQ-4.8 — Privacy notice acknowledgement

THE SYSTEM SHALL store a versioned privacy notice in the database (`privacy_notice` table: `version` string, `content_markdown`, `effective_from`, `created_by`).
WHEN a user logs in and their last acknowledged version differs from the current notice version, THE SYSTEM SHALL require them to read and acknowledge the new notice before accessing any other route.
Acknowledgements SHALL be stored with `user_id`, `notice_version`, `acknowledged_at`, and `ip_address`.
Admin SHALL be able to publish a new notice version; publication creates an audit log entry.

**Acceptance criteria:**

- A user who has acknowledged the current version proceeds to the portal without interruption.
- A user whose last acknowledged version is older than the current one is shown the notice and cannot proceed until they accept.
- Attempting to call any non-public, non-auth route without acknowledgement returns `403` with `{ code: "NOTICE_ACKNOWLEDGEMENT_REQUIRED" }`.
- Publishing a new notice version causes all users to be prompted on next login (confirmed by integration test).

---

## 5. Authorization

### REQ-5.1 — Deny-by-default policy layer

THE SYSTEM SHALL implement a NestJS guard (`PolicyGuard`) that runs on every registered route.
Routes decorated with `@Public()` are excluded from authentication and policy checks.
WHEN a route has no `@Policy()` and no `@Public()` decorator, `PolicyGuard` SHALL deny the request with `403 Forbidden` and emit a `MISSING_POLICY` warning log line including the route path.
WHEN a route has a `@Policy()` decorator, `PolicyGuard` SHALL evaluate the policy against the authenticated user's current roles and the target resource, and deny access if the check fails.

**Acceptance criteria:**

- A new route added without `@Policy()` or `@Public()` causes the permission-matrix integration test to fail with the route path in the error message.
- Calling any non-public route as an unauthenticated user returns `401 Unauthorized`.
- Calling a staff-only route as a Student returns `403 Forbidden`.

---

### REQ-5.2 — Permission matrix test

THE SYSTEM SHALL include an integration test suite (`permission-matrix.test.ts`) that:
(a) enumerates every registered route in the NestJS application at test start,
(b) asserts that each route has either `@Policy()` or `@Public()`,
(c) for a representative set of role/resource combinations, asserts the expected allow or deny result.

The matrix SHALL cover at minimum:

- `@Public()` routes (health, ready, login, password-reset): accessible without auth.
- Student calling every staff endpoint → 403.
- Faculty calling an Admin endpoint → 403.
- Faculty calling their own course endpoint → 200.
- Faculty calling another faculty member's course endpoint → 403.
- Admin calling any endpoint → 200 (for endpoints with no resource ownership check).

**Acceptance criteria:**

- Adding a route without `@Policy()` or `@Public()` causes the test to fail naming the route.
- All public routes are listed in a `PUBLIC_ROUTES` constant; a new public route that does not appear there fails the test.
- The test file is updated as part of every task that adds a new route.

---

### REQ-5.3 — Resource ownership

WHEN a Faculty member accesses or modifies a course, subject, question or assessment, THE SYSTEM SHALL verify they are assigned to that resource (current mapping exists) in addition to holding the `FACULTY` role.
WHEN an HOD accesses resources within their department, THE SYSTEM SHALL verify their `HOD` role is scoped to that department.

**Acceptance criteria:**

- A Faculty member with no assignment to Course A cannot read or modify Course A's resources (returns 403).
- A Faculty member assigned to Course A can read and modify Course A's resources.
- An HOD for Department A cannot access Department B's resources (returns 403).

---

## 6. Bulk import

### REQ-6.1 — Student CSV import

WHEN an Admin or HOD uploads a student CSV file, THE SYSTEM SHALL accept it via `POST /imports/students` and immediately return an `import_id`.
The import job SHALL be processed in `apps/worker` via a `pg-boss` job.
Per-row outcomes SHALL be one of: `created`, `unchanged`, `updated` (display name or phone changed), or `error`.
Required CSV columns: `roll_number`, `email`, `display_name`, `batch_code`, `section_code`.
Optional column: `phone`.
WHEN any row contains a duplicate `roll_number` within `(department_id, batch_id)` — in the file or in the database — and the email also differs, THE SYSTEM SHALL report it as `error`. _(covers IDN-01)_
WHEN any row contains a `roll_number` matching an existing record and the email is unchanged, the row is `unchanged` or `updated`.
WHEN any row contains an email that exists in the system under a different roll number, THE SYSTEM SHALL report it as `error`. _(covers IDN-02)_

_Edge cases: IDN-01, IDN-02, IDN-08_

**Acceptance criteria:**

- A dry-run upload with 10 valid rows and 2 invalid rows produces a report with 10 non-error outcomes and 2 errors, and writes nothing to the database.
- Committing a file with any error row returns `422` and leaves the database unchanged (transaction rolled back).
- Re-importing an identical file produces all `unchanged` outcomes, zero errors, zero writes.
- A changed `display_name` for an existing roll number produces an `updated` outcome.
- A changed `email` for an existing roll number produces an `error` outcome.

---

### REQ-6.2 — Faculty CSV import

WHEN an Admin uploads a faculty CSV file via `POST /imports/faculty`, THE SYSTEM SHALL apply the same worker-based import flow as REQ-6.1.
Required CSV columns: `employee_id`, `email`, `display_name`, `department_code`.
Optional column: `phone`.
Per-row outcomes: `created`, `unchanged`, `updated` (display name, phone, designation), or `error`.
Duplicate `employee_id` within the department combined with a different email SHALL be an `error`. _(covers IDN-02)_

_Edge cases: IDN-02, IDN-08_

**Acceptance criteria:** identical acceptance pattern to REQ-6.1 applied to faculty rows.

---

### REQ-6.3 — Import worker and streaming

THE SYSTEM SHALL process import jobs in `apps/worker` with the following flow:

1. Worker picks up the job and begins row-by-row validation.
2. Each validated row result is written to an `import_row_results` table immediately.
3. The client reads progress via `GET /imports/:id/events` as a Server-Sent Events stream; a polling fallback endpoint `GET /imports/:id/results?page=N` is also provided.
4. Commit mode: triggered by `POST /imports/:id/commit`. SHALL be rejected if the import is not in `validated` state, if more than 30 minutes have elapsed since validation completed, or if the file hash stored at upload time does not match the hash of the file content in storage.

The worker SHALL process rows in streaming batches of 100, keeping memory usage bounded regardless of file size.

_Edge cases: IDN-08_

**Acceptance criteria:**

- A 5,000-row dry-run returns the first 100 results via SSE within 5 seconds.
- Worker memory stays below 256 MB during a 5,000-row validation (measured in a load test).
- Committing an import older than 30 minutes returns `409` with `{ code: "VALIDATION_EXPIRED" }`.
- A modified file (hash mismatch) cannot be committed.

---

### REQ-6.4 — Batch promotion

THE SYSTEM SHALL provide a batch promotion tool (`POST /cohorts/:cohort_id/promote/preview` and `POST /cohorts/:cohort_id/promote/commit`) available to Admin and HOD.
Promotion advances `current_year` on each student's cohort enrolment record and creates new section mappings for the next year.
`academic_standing` (`active | held_back | graduated | withdrawn`) and `current_year` SHALL be stored on the cohort enrolment record (not on the section mapping).
Students with `academic_standing = held_back` are excluded from promotion and listed separately in the preview.
Promotion is idempotent: a student already at the target `current_year` is reported as `already_promoted` and skipped. _(covers IDN-12)_

**Default section assignment during promotion:** THE SYSTEM SHALL assign each student to the section with the same code in the target year if that section exists (e.g. a student in `CSE-2025-A` moves to the `CSE-2025-A` section of year 2 if it exists). If no matching section code exists for the target year, the student is assigned to the smallest section of the target year to balance sizes. The preview SHALL show every student's computed assignment before commit.

**Manual overrides:** In the preview step, the HOD SHALL be able to override any individual student's section assignment. The HOD SHALL also be able to upload an optional CSV of explicit assignments (`roll_number, section_code`) that overrides the defaults for the listed students. The preview re-runs with overrides applied and shows final assignments before commit.

An undo window of 48 hours is supported: `POST /cohorts/:cohort_id/promote/:promotion_id/rollback`. After 48 hours, rollback returns `409` with `{ code: "UNDO_WINDOW_EXPIRED" }`.
WHEN any attempt or assessment created after the promotion depends on the new section mapping, the rollback SHALL be refused with `{ code: "ROLLBACK_BLOCKED_BY_DEPENDENCIES" }` and a list of blocking entity IDs.

_Edge cases: IDN-12_

**Acceptance criteria:**

- Running promotion twice for the same cohort produces no duplicate mappings; the second run reports all as `already_promoted`.
- A student in a section whose code exists in the target year is assigned there by default.
- A student in a section with no matching target-year code is assigned to the smallest-size target section.
- A HOD override in the preview is reflected in the commit.
- A CSV override file for 5 students overrides exactly those 5; others use defaults.
- Rollback within 48 hours restores all section mappings to their pre-promotion state.
- Attempting rollback after 48 hours returns `UNDO_WINDOW_EXPIRED`.
- Each promotion produces one audit log entry per student.
- Rollback is refused when downstream dependencies exist.

---

## 7. Audit log

### REQ-7.1 — Append-only, hash-chained audit log

THE SYSTEM SHALL record every state-changing staff action and every security event in an `audit_log` table with the following fields:
`id` (UUIDv7), `sequence` (monotonic integer, generated by sequence), `actor_id`, `actor_role`, `action` (string constant from an enum), `entity_type`, `entity_id`, `payload` (JSONB), `ip_address`, `request_id`, `created_at`, `prev_hash` (SHA-256), `row_hash` (SHA-256).

Security events that MUST be audited: login (success and failure), account lockout, session revocation, password change, password reset request, role grant, role revoke, import start and commit, batch promotion, email release, privacy notice publication.

Payload rules:

- Org and role changes: full before/after values, user IDs only (no names, emails or other PII).
- Password events: action name and timestamp only; no hash, token or password value.
- Maximum payload size: 64 KB; payloads exceeding this limit are truncated with a `truncated: true` marker.
- Tokens and secrets MUST NEVER appear in any payload.

The append-only database function (`audit_log_append`) SHALL acquire an advisory lock before computing `prev_hash` and inserting, to prevent sequence gaps or hash breaks under concurrent writes.
The application role SHALL have no `UPDATE`, `DELETE`, or `TRUNCATE` privilege on `audit_log`; writes go only through `audit_log_append`.
A scheduled `pg-boss` job SHALL run weekly and write the current chain head (sequence number and row_hash) to a file at `infra/audit-anchors/YYYY-WW.json` and email it to the HOD address configured in settings.

_Edge cases: SYS-08_

**Acceptance criteria:**

- Attempting `UPDATE` or `TRUNCATE` on `audit_log` via the application role returns a Postgres permission error.
- Every row's `row_hash` is verified to match a recomputation of its canonical fields in the chain verification test.
- Manually altering any field on a row causes `pnpm audit:verify-chain` to report the first broken row's `sequence` number.
- The weekly anchor job produces a file and an email (captured in Mailpit during integration tests).
- A login success and a login failure both appear in the audit log with the correct `action` values.

---

### REQ-7.2 — Audit log admin viewer

THE SYSTEM SHALL provide a UI page (Admin only, with a read-only HOD view scoped to their department's actions) that displays the audit log with filters: actor, action type, entity type, entity ID, and date range (IST). Results are paginated at 50 rows per page and show timestamp (IST), actor name, action, entity type and ID, with an expandable "View details" section showing the full payload.

**Acceptance criteria:**

- Filtering by actor returns only rows for that actor.
- Filtering by date range excludes rows outside the range.
- A Student or Faculty calling the audit log endpoint returns 403.
- The HOD view excludes cross-department actions.

---

### REQ-7.3 — Chain verification CLI

THE SYSTEM SHALL provide a CLI command `pnpm audit:verify-chain` that reads all rows ordered by `sequence`, recomputes hashes, verifies the chain, prints "Audit chain intact. N rows verified." on success (exit 0), or "Chain broken at sequence M. Expected X, found Y." on failure (exit non-zero).

**Acceptance criteria:**

- The command exits zero on a clean seed database.
- Manually altering a row via a superuser connection causes the command to exit non-zero naming the broken row.
- The command is documented in `infra/README.md`.

---

## 8. App shell and design system

### REQ-8.1 — Design tokens

THE SYSTEM SHALL define all design-system values as CSS custom properties in `apps/web/src/styles/tokens.css` imported globally: primary accent `--color-accent: #1E4D6B`, semantic colours (success `#2F6B4F`, warning `#9A6700`, danger `#A33A3A`), type scale (12–32 px), 4 px spacing grid, 4/6 px border radii, 120/180 ms motion tokens.
Both light and dark theme token sets SHALL be defined and SHALL meet WCAG 2.2 AA contrast ratios.
Fonts IBM Plex Sans and IBM Plex Mono SHALL be loaded from self-hosted files in `apps/web/public/fonts/` with `font-display: swap`; no external font CDN request SHALL be made at runtime.
Hardcoded hex colour values in component files outside `tokens.css` SHALL fail the ESLint `no-restricted-syntax` rule.

**Acceptance criteria:**

- A Playwright test verifies no network request during page load targets a third-party font CDN.
- Changing `--color-accent` changes the accent on every component using it (visual snapshot test).
- A hardcoded hex value in a component file fails `pnpm lint`.

---

### REQ-8.2 — Role-based navigation and layout

THE SYSTEM SHALL render a persistent navigation shell appropriate to the authenticated user's active role context, with a role switcher for multi-role users that changes navigation without requiring logout.
Navigation items per role: Student (portal, upcoming exams, results, notifications); Faculty (courses, assessments, question bank, notifications); Invigilator (live sessions, review queue, notifications); HOD (faculty view + department overview, reports); Admin (all items + system settings, user management, audit log).

**Acceptance criteria:**

- A Student user does not see the Assessments management link.
- A dual-role (Faculty + Invigilator) user can switch context and the navigation updates immediately.
- Navigation is fully keyboard-operable.

---

### REQ-8.3 — Loading, error and empty states

THE SYSTEM SHALL define and use consistent, reusable components for: skeleton loaders (not spinners) for list and detail views; spinners only for action buttons; a full-page error boundary with error message, "Try again" action, and request ID; per-entity empty states with a human-readable explanation and primary action.
No component SHALL render `null` silently when in an error state.

**Acceptance criteria:**

- Playwright tests verify the loading skeleton is present before data loads and absent after.
- Simulating a 500 error from the API shows the error boundary with the request ID.
- Every list page has a distinct empty-state message.

---

### REQ-8.4 — Theme support

THE SYSTEM SHALL support light (default) and dark themes, toggled in the navigation shell, persisted to `localStorage`, and respecting the OS `prefers-color-scheme` on first visit.

**Acceptance criteria:**

- A Playwright test with `colorScheme: 'dark'` verifies correct theme tokens on first visit.
- The toggle persists across page refreshes.
- Axe checks pass in both themes.

---

### REQ-8.5 — /dev/design gallery

THE SYSTEM SHALL provide a `/dev/design` route excluded from the production build (`import.meta.env.DEV`), rendering every Radix UI primitive in every meaningful state, all token values, and being fully keyboard-navigable.

**Acceptance criteria:**

- `vite build` produces no reference to `/dev/design` in the output bundle.
- All interactive components receive visible focus rings.
- Axe check on the page passes with zero violations.

---

## 9. Non-functional requirements

### REQ-9.1 — Accessibility

THE SYSTEM SHALL meet WCAG 2.2 AA for all shell and authentication screens. Automated axe checks SHALL run in Playwright CI against: login, navigation shell, user management, audit log. Lighthouse accessibility score SHALL be at least 95 on these pages.

**Acceptance criteria:**

- `pnpm test:a11y` exits zero.
- A missing `aria-label` on a navigation icon fails the axe check and CI.

---

### REQ-9.2 — API performance baseline

WHEN 100 concurrent users each make a read request (GET user list, GET audit log), THE SYSTEM SHALL respond with p95 latency under 300 ms.
WHEN 600 users log in within 60 seconds (login storm), THE SYSTEM SHALL respond with p95 latency under 2 seconds with zero failures.
Both scenarios are measured by a k6 script against the Docker Compose stack.

_Edge cases: SYS-07, ATT-15_

**Acceptance criteria:**

- `pnpm test:load:baseline` exits non-zero if either p95 target is exceeded.
- Results are written to `infra/load-results/spec-01-baseline.json`.

---

### REQ-9.3 — OpenAPI schema completeness

THE SYSTEM SHALL generate an OpenAPI 3.1 schema from the NestJS route definitions. Every route SHALL have a summary, description, all request/response schemas, all applicable response codes, and security requirements.

**Acceptance criteria:**

- `pnpm openapi:generate` produces zero `{}` empty schema definitions.
- A route added without response schemas causes a schema validation test to fail.

---

### REQ-9.4 — Concurrency safety

WHEN two Admin users attempt to modify the same user or org record simultaneously, THE SYSTEM SHALL use optimistic concurrency (a `version` integer column) to detect the conflict. The second writer SHALL receive `409 Conflict` with `{ code: "VERSION_CONFLICT", currentVersion: N }`. _(covers IDN-06)_

_Edge cases: IDN-06_

**Acceptance criteria:**

- An integration test fires two concurrent `PATCH /users/:id` requests with the same `version` number and verifies exactly one succeeds and one receives 409.
- No partial writes occur.

---

## 10. Out of scope for this spec

- Exam scheduling, attempt engine, paper generation, grading.
- Question bank, AI question studio.
- Proctoring (camera, SEB, event telemetry).
- Coding judge integration.
- In-app notification delivery (model defined here; delivery in Spec 02).
- Analytics and reporting dashboards.
- Prometheus/Grafana stack (health endpoints only).

---

_Requirements v2 — Foundation and Identity. All 16 amendments applied. Ready for design.md._
