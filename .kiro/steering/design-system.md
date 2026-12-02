Goal: a calm, institutional, professional product. It must not look like a template or like generated UI.

Do:

- Typography: IBM Plex Sans for UI, IBM Plex Mono for code and timers (self-hosted). Tabular numerals for scores, timers and tables. Real type scale (12, 13, 14, 16, 20, 24, 32), 1.5 line height for reading text, comfortable 65-75 character measure for question text.
- Colour: warm neutral greys for surfaces, near-black ink for text, **one** accent used sparingly (default petrol blue `#1E4D6B`, replaceable via a single CSS variable from the college brand). Semantic colours muted and AA-compliant: success `#2F6B4F`, warning `#9A6700`, danger `#A33A3A`. Light theme is the default; dark theme supported for portal and contest editor.
- Shape and depth: 4 to 6 px radii, 1 px hairline borders instead of heavy shadows, flat surfaces, generous but disciplined spacing on a 4 px grid.
- Density: faculty and admin screens are information-dense (real tables with sorting, filtering, sticky headers, column control, keyboard navigation). Student exam screens are quiet and focused.
- Motion: 120 to 180 ms ease-out, only to explain state change. No decorative animation. Respect `prefers-reduced-motion`.
- Copy: plain, specific, human. "Your answers are saved. You can continue." not "Oops! Something went wrong." Real empty states that explain what to do next. No emoji in UI, no exclamation marks, no filler.
- Icons: one consistent stroke icon set, used only where they add meaning.
- Accessibility: WCAG 2.2 AA, full keyboard operation, visible focus rings, screen-reader labels, scalable text, no colour-only meaning, 44 px touch targets in the portal.

Do not:

- No purple-to-blue gradients, glassmorphism, neon glows, floating blobs, oversized rounded cards everywhere, centred marketing hero sections inside an app, stock illustrations, emoji headings, "AI sparkle" iconography, or lorem-ipsum-looking placeholder text.
- No toy-like gamification in exam screens.

Key screens:

- **Student portal**: upcoming exams as a clear list grouped by "Today", "This week", "Later", with status chips (Scheduled, Opens in 12 min, Live, Closed, Result published), a calendar view, a pre-exam readiness check, past results with topic breakdown.
- **Exam runner (MCQ)**: slim top bar (exam title, server-synced timer, save status "Saved 10:42:07", network indicator, Submit). Main column: question number, marks, stem, options with large click targets and keyboard keys 1 to 4. Right column or bottom drawer: numbered question palette with states (unanswered, answered, marked for review, current). Shortcuts: 1-4 select, N/P next/previous, M mark for review. Timer turns amber at 10 minutes and again at 1 minute, with a calm one-time announcement for screen readers. Submit opens a summary dialog (answered, unanswered, marked).
- **Coding runner**: three resizable panes: problem statement, Monaco editor with language switcher and theme, results panel with tabs (Samples, Custom input, Submissions). Per-test-case verdicts, with hidden cases shown only as pass or fail counts. Draft autosave indicator.
- **Faculty**: assessment wizard (steps: Basics, Audience, Blueprint, Rules and Proctoring, Review) with a live "pre-flight" checklist (pool size sufficient, schedule conflict, judge reachable). AI Question Studio as a split-pane review screen: generated question on the left, source excerpt and validation results on the right, approve, edit, reject and regenerate-one actions, bulk approve for validated items.
- **Invigilator console**: live grid or table of students (status, heartbeat age, connectivity, flag count, last event), filters, per-student side panel with timeline and evidence, actions (message, pause, extend time, unlock, force submit, void) each requiring a reason.
- **Review dashboard**: incident timeline per attempt, snapshots, explainable score showing which events contributed and how much, decision buttons (clear, warn, escalate) with mandatory note, appeal handling.
- Build a `/dev/design` route (excluded from production builds) showing every component and state for visual review.
