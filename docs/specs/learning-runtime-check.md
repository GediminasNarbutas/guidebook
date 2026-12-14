# Learning loop (piece 4): facts and runtime record

Build plan `docs/plans/learning.plan.md` · design `docs/specs/2026-12-12-learning-design.md`

## Fact checks (M0), 2026-12-14

Branch `feat/learning`, base `803613d` (tag `guidebook--v0.5.0`), ECC 2.2.3, Claude Code 2.1.346. Lengths are JavaScript string lengths, as the tests count them.

| # | Question | Answer | Source |
|---|---|---|---|
| 1 | Headroom of the rule text | `core.md` 5,363 of 7,000, 17 rules. Largest session context, with a 1,500 position block and the model note, 6,818 of 9,500. Subagent context 2,997 of 3,000: no `all` rule may grow | `buildContext` of `skills/standing-rules/inject.mjs`, run on the branch |
| 1 | Headroom of the files that gain a line | `skills/workflow/SKILL.md` 5,989 of 6,000: the briefing line does not fit as it stands. `skills/ecc-map/SKILL.md` 3,281 of 6,000. `agents/gate-reviewer.md` 1,862 | File lengths; `tests/frontmatter.test.mjs` |
| 2 | Where a domain rule is stored, and whether it survives a setup re-run | In the answer `domainRules`, kept in `.guidebook/setup.json` and rendered into the guidebook block of `CLAUDE.md`. A re-run offers the stored answer again and replaces the block whole. A rule in `setup.json`, or outside the markers, survives; a rule edited into the block alone is lost | `skills/setup/questions.json`, `skills/setup/SKILL.md`, `skills/setup/adopt.md`, `skills/setup/templates/claude-block.md.tmpl` |
| 3 | The `auto` column of design part 8 | Holds, row by row. Writes to the config, the trust record and Claude settings are asked at every level. A subagent is judged as `merge` unless `autoSubagents` is `true` in both `.guidebook/config.json` and the trust record. `push` and `merge` also need the trust record | `skills/autonomy/SKILL.md`; `skills/autonomy/guard.mjs` (`TRUST_REASON`, `CLAUDE_REASON`, `trustRecord`) |
| 4 | `ecc:learn-eval` exists | Yes, as a command | `commands/learn-eval.md` in the installed ECC 2.2.3 |
| 5 | The phrases the pin test names | All present but one: "A hook enforces this" is not in rule 9. Nearest wording: "A PreToolUse hook (`guard.mjs`) checks Bash, PowerShell and edits of protected files." in `skills/autonomy/SKILL.md` | `skills/standing-rules/core.md`, `skills/autonomy/SKILL.md` |

The hook contract facts are in `docs/specs/hook-contracts.md`, section PostToolUse.

| Conflict with the design | Owner's answer |
|---|---|
| A failed command fires `PostToolUseFailure`, so the streak trigger needs a second hook entry | Dropped (decision 18) |
| The approvals hook counts an approved command that exits non-zero as a denial | Fixed on its own branch after 0.6.0 (decision 19) |
| "A hook enforces this" is missing from rule 9 | The skill sentence is pinned (decision 20) |
| The briefing line does not fit the workflow skill | Existing wording is shortened (decision 21) |

## Reviews (M4)

| Review | Finding | Severity | Status |
|---|---|---|---|
| Security, 2026-12-14: no CRITICAL or HIGH | Only the title of rule 2 was pinned; rules 2, 8, 9, 10 and 16 now pin their ban, ask and approval clauses | MEDIUM | fixed |
| | The security reviewer ran only when the flag on the new text was non-empty, so a deletion escaped | MEDIUM | fixed |
| | A decision, lesson or `Source: owner` inside the diff under review counted as the owner's | MEDIUM | fixed |
| | Hidden characters: format, tag, variation-selector and U+3164 were not flagged | LOW | fixed |
| | Checker error output could hold a path | LOW | fixed |
| | The autonomy skill's Destructive and Approve rows and the owner sentence were not pinned | LOW | fixed |
| | The gate reviewer did not name `PINS`; no test failed when a phrase was dropped from `PINS` | LOW | fixed |
| | `covers()` took any non-string matcher as a match | LOW | fixed |
| | Hooks start `git` with the project folder as working directory; on Windows a planted `git.exe` ran when `NoDefaultCurrentDirectoryInExePath` was unset; older than 0.6.0 | LOW | not exposed on Claude Code 2.1.346: hooks received `NoDefaultCurrentDirectoryInExePath=1` in a session started without it (checked 2026-12-14); no change |
| Gate, 2026-12-14: PASS, no CRITICAL or HIGH | Without `decisionsPath`, closed lessons were read only from the plan `planPath` names, so a project that switches `planPath` per piece saw every closed lesson as open again; now every `*.plan.md` of that folder is read (plan decision 25) | MEDIUM | fixed |
| | The literal minimum set in `tests/safeguards.test.mjs` missed the skill sentence and the items of the blocked list; dropping one from `PINS` stayed green | MEDIUM | fixed |
| | Any other non-empty line inside a lesson (a continuation, an extra line, an extra field) was not reported, so "one heading and six lines" and the length limits did not hold | LOW | fixed |
| | `closed(text, decisionsText)` took a parameter it never used | LOW | fixed |
| | Raw invisible characters in `lessons.test.mjs` and `remind.test.mjs` | LOW | fixed |
| | The "writes nothing" source checks allowed any `fs.` member | LOW | fixed |
| | The pattern `tru[s]t` in `lessons.mjs` is spelled so that the source passes its own forbidden-word test | LOW | accepted, the comment says so |
