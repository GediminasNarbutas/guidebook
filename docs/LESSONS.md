# Lessons

### L1: One reviewer before a pull request is not enough
- Date: 2026-12-14
- Source: owner
- Evidence: owner instruction of 2026-12-14, decision 26 in `docs/plans/learning.plan.md`
- Lesson: A pull request needs three independent reviews before it opens: a senior engineer, a mid to senior engineer and a senior security expert.
- Scope: general
- Status: open

### L2: A documented promise had no test
- Date: 2026-12-14
- Source: review
- Evidence: `docs/specs/approvals-runtime-check.md:11`, HIGH
- Lesson: The README said outward commands are never counted, but the hook skipped only what the guard asks about or blocks. No test compared the promise with the behaviour, so only the review found the gap.
- Scope: general
- Status: open

### L3: A shortened rule lost a condition
- Date: 2026-12-14
- Source: review
- Evidence: `docs/specs/visibility-runtime-check.md:26`, HIGH
- Lesson: The injected rule 5 listed five gate conditions while the skill it points to had six. A short copy of a longer list lost an item, and no test compared the two.
- Scope: general
- Status: open

### L4: The guard judged a command without its folder
- Date: 2026-12-14
- Source: review
- Evidence: `docs/specs/automation-runtime-check.md:106`, HIGH
- Lesson: The guard read each command alone. The shell keeps the folder an earlier command moved to, so a relative path could name a protected file that the guard did not recognise.
- Scope: project
- Status: open
