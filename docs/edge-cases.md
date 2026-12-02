git push -u origin main# Edge-Case Register

Every requirement in every spec must cite the IDs it covers. Every ID must map to at least one automated test or a documented manual test.

---

## Scheduling and portal (SCH)

- **SCH-01** Exam scheduled for a past time: reject with a clear message.
- **SCH-02** Daylight or timezone confusion: all storage in UTC, all display in IST, tests around midnight.
- **SCH-03** Faculty reschedules after release: students notified once; open attempts follow the new end only if policy allows.
- **SCH-04** Two exams overlap for a section: warn, allow with a reason.
- **SCH-05** Student added to the batch after scheduling: sees the exam if eligible, respecting the late-entry window.
- **SCH-06** Student removed or on leave: exam disappears, existing attempt policy applies.
- **SCH-07** Scheduler job missed or server down at release time: visibility still correct because it is computed from timestamps.
- **SCH-08** Exam cancelled during a live window: attempts safely closed with a defined result policy.
- **SCH-09** Student opens the portal with a wrong device clock: all countdowns use the server offset.
- **SCH-10** Notification delivery fails: queue retries, in-app notification still present.

---

## Attempt, paper and grading (ATT)

- **ATT-01** Double click or double tab on Start: one attempt.
- **ATT-02** Refresh, browser crash, laptop restart: same paper, same timer, answers restored.
- **ATT-03** Network drop: offline queue, banner, resume, late-sync flagging.
- **ATT-04** Network flapping with duplicate and out-of-order requests: idempotency and revisions keep the last intended answer.
- **ATT-05** Submit at the exact deadline from multiple tabs: one final submission.
- **ATT-06** Request after `ends_at + grace`: rejected and finalises the attempt.
- **ATT-07** Server restart mid-exam: attempts, timers and queued auto-submits recover.
- **ATT-08** Database failover or write failure: the UI never claims "Saved" without an ack; user told to stay on page.
- **ATT-09** Pool too small or blueprint impossible: publish blocked in pre-flight; never discovered at exam time.
- **ATT-10** Question retired or corrected after publication: correction policy applied, results recomputed, audit recorded.
- **ATT-11** Two students receive near-identical papers: overlap cap enforced when pool allows, reported when not.
- **ATT-12** Student with extra-time accommodation: individual `ends_at` respected everywhere including auto-submit.
- **ATT-13** Second device login: rejected or approved takeover with log.
- **ATT-14** Invigilator pauses a student: timer extension equals the paused duration exactly.
- **ATT-15** Start storm at exam start: staggered entry and lazy paper generation keep latency within target.
- **ATT-16** Student tries to read keys or other papers via API: forbidden, tested.
- **ATT-17** Rounding and negative marking: integer marks in hundredths, deterministic.
- **ATT-18** Result published with unreviewed flags: blocked by policy until review completes.

---

## Proctoring and integrity (PRC)

- **PRC-01** Camera missing, blocked, in use by another app: documented recovery path, invigilator notified, exam not silently unmonitored.
- **PRC-02** Camera lighting or hardware causes false "no face": low confidence events grouped, never auto-penalised.
- **PRC-03** Students with accessibility needs (assistive technology, extra time): accommodation profile adjusts rules.
- **PRC-04** Screen-share stopped: event, grace period to resume, policy action.
- **PRC-05** Notification popup causes a brief blur: short blurs below a threshold are recorded but not counted.
- **PRC-06** Tampered client sends fake or missing events: signed events, server-side heartbeat gaps are themselves events.
- **PRC-07** Spoofed SEB user agent: rejected by Config Key validation.
- **PRC-08** Unsupported device (for example Android in Lab Strict): supervised alternative flow, not a silent bypass.
- **PRC-09** Evidence access by unauthorised staff: forbidden and logged.
- **PRC-10** Retention expiry during an open appeal: legal hold flag prevents deletion.
- **PRC-11** Student contests a flag: appeal workflow with timeline and decision record.
- **PRC-12** Webcam snapshot storage fills disk: quotas, alerts, graceful reduction of sampling.

---

## Coding (COD)

- **COD-01** Infinite loop, fork bomb, memory bomb, huge output, deep recursion: contained, correct verdict.
- **COD-02** Program attempts file read, network access or system calls: blocked, verdict Runtime Error.
- **COD-03** Judge down or overloaded: submissions queue, status shown, no false verdict.
- **COD-04** Compiler crash or toolchain error: `system_error`, retried, staff alerted.
- **COD-05** Hidden test leakage through error messages or timing: output sanitised, per-group counts only.
- **COD-06** Hard-coded outputs: hidden groups, randomised variants.
- **COD-07** Test data error found mid-contest: rejudge with diff and audit.
- **COD-08** Duplicate submission clicks: idempotent.
- **COD-09** Large submissions or spam: size and rate limits.
- **COD-10** Different language performance fairness: per-language limits and multipliers.
- **COD-11** Student loses editor content on refresh: server draft restored.
- **COD-12** Plagiarism false positives (common boilerplate): template code excluded from similarity, results are evidence only.

---

## LLM and question bank (LLM)

- **LLM-01** Model returns invalid JSON: bounded repair, then discard; never reaches faculty.
- **LLM-02** Hallucinated or wrong answer key: solver mismatch and grounding checks flag it.
- **LLM-03** Ambiguous or multi-correct options: validators flag; faculty decision required.
- **LLM-04** Near-duplicate questions: duplicate detection against the whole bank.
- **LLM-05** Malicious text inside uploaded notes tries to instruct the model: treated as data, output validated.
- **LLM-06** LLM unavailable or slow: manual authoring unaffected, job resumable.
- **LLM-07** Model or prompt changed: version recorded per question, regression test set re-run before switching.
- **LLM-08** Coding problem with wrong reference solution: executed in Judge0 against independent solution; mismatches flagged.
- **LLM-09** Copyrighted material in uploads: faculty confirms rights on upload; no external transmission when using Ollama.

---

## System and operations (SYS)

- **SYS-01** Power cut or unexpected shutdown: all state in Postgres; recovery tested.
- **SYS-02** Disk full: alerts at thresholds, graceful refusal of evidence uploads before core data is at risk.
- **SYS-03** Backup corrupted: monthly restore test catches it.
- **SYS-04** Expired TLS certificate or DNS change: automated renewal, monitoring, documented manual fallback.
- **SYS-05** WebSocket blocked by campus proxy: polling fallback.
- **SYS-06** Old browser or low-end lab PC: readiness check blocks early with guidance; lightweight exam UI.
- **SYS-07** Mass login at the same second: rate limits that do not lock out legitimate students; capacity tested.
- **SYS-08** Admin makes a destructive mistake: soft delete, audit, restore path.
- **SYS-09** Dependency vulnerability announced: CI audit, upgrade procedure.
- **SYS-10** Maintenance needed during term: maintenance mode never activates during a live exam without invigilator confirmation.

---

## Identity, import and sessions (IDN)

- **IDN-01** Duplicate roll number within or across a batch import: dry-run reports all conflicts; no row is written until the entire batch is clean or the conflict is explicitly resolved.
- **IDN-02** Duplicate email across the system: email is unique per user; import and manual creation both reject duplicates with a clear message.
- **IDN-03** Student changes section mid-term: the old section mapping is closed with an `ended_at` date; the new mapping opens; historical attempt records retain the section they were created under.
- **IDN-04** Faculty member holds multiple roles (for example Faculty and Invigilator): all active roles are checked on every request; removing one role does not affect the others.
- **IDN-05** Session expires while a user is mid-form: the client detects the 401, saves the form state locally, redirects to login, and restores the form after re-authentication.
- **IDN-06** Concurrent edits to the same user or org record by two admins: optimistic concurrency (a version field) causes the second writer to receive a 409 Conflict with a clear message; no silent data loss.
- **IDN-07** Password reset link reuse or use after expiry: each token is single-use and expires after 1 hour; a used or expired token returns a clear error and a prompt to request a new one.
- **IDN-08** Import of a large file (5,000 rows): dry-run completes within 30 seconds and streams row-level results progressively; memory usage stays bounded.
- **IDN-09** Admin hard-deletes a user who owns live exam data: soft-delete only; records are anonymised on the retention schedule, not destroyed immediately.
- **IDN-10** SSO-authenticated user has no matching local account: a clear error is shown; no account is created silently; the admin must provision the account first or enable just-in-time provisioning explicitly.
- **IDN-11** Role assignment for a resource the assigning admin does not own: rejected; an HOD cannot grant department-Admin rights to themselves.
- **IDN-12** Batch promotion run twice for the same cohort: idempotent; second run detects already-promoted students and skips them, reporting skipped rows.
