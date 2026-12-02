Product: SMVEC Assess, an examination and coding-contest platform for a college CSE department, designed to scale to other departments.

Roles: Admin, HOD, Faculty, Invigilator, Student. A user may hold several roles. Every permission is checked per role and per resource (a faculty member can only touch their own courses and assessments unless granted otherwise).

Principles (these override convenience):

1. The server is the single source of truth for time, papers, answers and scores. The client is never trusted.
2. Questions are never published by the LLM. Faculty approval is mandatory.
3. The exam must run correctly when the LLM, email, the judge and the internet are all down. Only the judge is required for coding questions.
4. No automatic punishment. Integrity signals produce evidence for humans. The strongest automatic action is locking an attempt pending invigilator review.
5. No silent data loss. Every answer is acknowledged by the server before the UI shows it as saved.
6. Privacy by design: collect the minimum, keep it for a limited time, restrict access, record who viewed what.
7. Every state-changing action by staff is audit-logged.
8. Degrade gracefully: slow network, WebSocket blocked, camera failure, browser crash, power cut and server restart all have defined behaviour.

Exam modes:

- **Lab Strict**: Safe Exam Browser required, validated server-side; camera optional by policy; invigilator present.
- **Remote Standard**: normal browser, fullscreen, camera and event proctoring according to the exam's policy; stricter human review.
