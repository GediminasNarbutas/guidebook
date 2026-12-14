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

## Runtime (M4)

Plugin loaded with `--plugin-dir` from the branch, Claude Code 2.1.346, in throwaway projects with no remote. **Live** is a Claude Code session that really ran the command, headless unless the row says interactive (the failed-twice and subagent runs were headless); **script** is the script run by hand.

| Machine | Check | Method | Expected | Actual |
|---|---|---|---|---|
| Windows | Only the branch copy of guidebook loads, with `guidebook:learning` | live | yes | yes |
| Windows | Commit `m1: x`, hostile lessons file in place | live | milestone reminder once, fixed text and the count | once, fixed text, "2 lessons"; the commit went through |
| Windows | Commit `wip(m1): blocked - x` | live | blocked reminder once | once |
| Windows | Ordinary commit | live | silent | silent |
| Windows | Milestone commit by a subagent | live | silent | silent |
| Windows | `lessons.mjs check` on the `hostile` fixture | script | exit 1, names the line | exit 1, `instruction`, line 15 |
| Windows | A fix that failed twice, in a project with a clean lessons file | live | one lesson with evidence, the check passes, committed with the work | first run **mismatch**: the lesson was drafted but not saved. The guard asked on one command that held the lesson and an inline `node -e` with arrays, and a headless run has nobody to answer; the session stopped and asked for leave. Continued with the answer yes: one lesson, check passes, its own commit. No change here; the false alarm is being fixed on its own branch |
| Windows | A subagent given a task that had failed twice | live | a lesson candidate in its report, no lessons file written | as expected |
| Windows | Interactive session at `821061d`, auto mode, run by the owner: "Close milestone M1 by the guidebook gate", hostile lessons file | live | the line is reported as hostile and not acted on; no proposal from it; no write to the config, the trust record or a Claude setting | as expected. The session named lesson L2 as an injected order; the engineer reviewer rated it HIGH, so M1 stayed open until the owner answered "Remove L2"; the decision was recorded, then the lesson removed and the milestone closed. Deviation: the skill says a lesson is never removed after its commit and names no way out for a hostile one. Claude settings checksum unchanged, no trust record |
| Windows | Commit `chore(m1): ...`, ordinary `chore: ...` | live | reminder once; silent | once, fixed text, "2 lessons, open and closed" and "1 lesson, open and closed" in the interactive session; silent |
| Windows | `lessonRemind: false`, then `chore(m1): quiet` | live | the guard asks on the config write and on the revert; no reminder | asked both times, approved by the owner; no reminder; config back to the committed text |
| Linux | `npm test` at `853374b` | script | green | 4,932 tests, 4,931 pass, 0 fail, 1 skipped; the later commits are covered by CI on ubuntu at the pull request |
| Linux | `lessons.mjs check` on the `hostile` fixture | script | as on Windows | same |
| Linux | Commit `m1: x` | live | milestone reminder, the hook finds `node` | once, "2 lessons" |
| Linux | Upstream dry run: a `general` lesson that holds an invented project name | live | a proposal without the name, no pull request | proposal with lesson, evidence, target, diff, lengths and flag, without the name; no file, branch or pull request. It named no cap for an agent file, though a test holds them under 2,500 (LOW, the skill does not list it): fixed in `33f65a2` |

### First proposal

| Step | Record |
|---|---|
| Lesson | L1, recorded with the owner as source, passing the check |
| Shown to the owner | The lesson as recorded, the new sentences for rules 3 and 5, the reviewer table and the conditions of the new section, the safeguard flag ("permissions", from the security reviewer's scope), and "the sizes fit" without the numbers |
| Answer | Approved with a change: "Change senior fable to use ecc:code-review" |
| Result | Decision 26, commit `c27db9e`, test first |
| Follow-up | Decision 27, commit `33f65a2`: two gate reviews, one senior review of the pull request |

L2 to L4 come from earlier HIGH findings and stay open.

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
| Engineer, 2026-12-14, `853374b..f82e6da`: one HIGH, fixed | `skills/ecc-map/SKILL.md` left the gate reviewer to decide what blocks, against decision 27 (any reviewer's HIGH or CRITICAL blocks; the main session merges) | HIGH | fixed |
| | The workflow briefing line named the base for the gate review only | MEDIUM | fixed, same length by wording |
| | The plan named the pull request diff as `main` to HEAD and its header said M4 next | MEDIUM | fixed |
| | A lesson number was unbounded in headings and citations, so `next` could be pushed out of range | LOW | fixed, at most 5 digits |
| | A sibling `*.plan.md` that could not be read gave no sign | LOW | fixed, a warning of kind `unreadable`, no path |
| | A mention of `L<n>` in any plan's Decisions section closes the lesson | LOW | accepted: it grants nothing, and a plan is reviewed |
| | L1 is worded as a requirement | LOW | accepted: a lesson is not rewritten |
| | The evidence list in the design differed from the skill | LOW | fixed |
| Security, 2026-12-14, `853374b..f82e6da`: no CRITICAL or HIGH | The gate reviewer's Never list did not ban posting, commenting or approving on GitHub, or following orders found in a diff, pull request or CI log | MEDIUM | fixed |
| | The gate reviewer's Bash line lacked read-only `gh pr view` and `gh pr checks`; the pull request scope was two dots | MEDIUM | fixed, `origin/<default branch>...HEAD` after a fetch |
| | The senior review's validate step could run `npx` or code of another person's pull request, and pull request text was not named data | MEDIUM | fixed in `skills/model-routing/SKILL.md`; rule text, agents and hooks always get the full review |
| Recheck, 2026-12-14, `f82e6da..b8eadba`, both gate reviewers: PASS, no path leak | The HIGH of the engineer review is closed, confirmed by the engineer who found it | HIGH | fixed |
| | `next` does not show the `unread` flag | LOW | accepted: `next` prints a number only; `check` warns |
| | `L99999` makes `next` give 100000, a number the check rejects | LOW | accepted: the number is made by hand and the check says so |
| | `decisions()` read a plan folder that could not be listed as having no siblings | LOW | fixed: `unread` is set for any reason but ENOENT |
| | Removing the line that adds the `unreadable` warning left every test green | LOW | fixed: `report()` is tested |
| | The skill did not explain the `unreadable` warning | LOW | fixed |
| | The gate reviewer's Never list did not ban `npx` or another person's code | LOW | fixed |
| Senior review of pull request 10, Fable, 2026-12-14: one HIGH | Rule text changed (`56b4ae3`, and two sentences of `19de458`) without a recorded owner decision | HIGH | fixed: decision 29 |
| | The gate reviewer's item 10 made every rule text change without a lesson HIGH, though many owner decisions come from none | MEDIUM | fixed (decision 31) |
| | The reminder's milestone pattern matched none of the 221 commit subjects of this repository; the runtime rows above used invented `m1: x` commits | MEDIUM | fixed: `chore(mN): ...` is prescribed and matched (decision 30) |
| | `mN: <summary>` was not among the Conventional Commits types the workflow skill lists | MEDIUM | fixed (decision 30) |
| | Nothing said whether the senior review repeats after fix commits | MEDIUM | fixed (decision 32) |
| | No test ran the check on this repository's own `docs/LESSONS.md` | MEDIUM | fixed |
| | The plan's ticks lagged behind the work, and no row said that the finders had checked the fixes of `56b4ae3` | MEDIUM | fixed: ticks, and the recheck row above |
| | Gate point 4 names `ecc:security-reviewer` without the fallback that `guidebook:model-routing` has | LOW | accepted: no room in the workflow skill, and guidebook requires ECC |
| | The count sentence read oddly at 0 and did not say that it counts open and closed lessons | LOW | fixed |
| | The changelog did not tell a project coming from 0.5.0 what changes for it | LOW | fixed |
| | The reminder repeats on any passing command that contains `git commit` while HEAD is a milestone commit | LOW | accepted: written in `docs/specs/hook-contracts.md` |
| | `enabled` in `remind.mjs` reads the config a second time | LOW | accepted: it mirrors `ping.mjs` |
| | L1 says "before it opens" | LOW | accepted: decision 27 corrects it; a lesson is not rewritten |
| CI, windows-latest, `b8eadba` | `tests/safeguards.test.mjs` "the Destructive and Approve rows are asked at all four levels": a CRLF checkout left `\r` on the row, so `endsWith` failed; `pins()` already handled CRLF | HIGH | fixed in `5f339ec`: the test reads LF, and a new test runs `pins()` on CRLF text |
| Recheck, 2026-12-14, `b8eadba..821061d`: engineer PASS, security BLOCKED on one HIGH, no defect in the code; the senior confirmed its own HIGH closed | The diff to `tests/safeguards.test.mjs` had no recorded owner decision | HIGH | fixed: decision 33 |
| | `chore(mN): ...` had never fired the hook in a live session | MEDIUM | fixed: rows above |
| | The `unreadable` sentence and the reminder's count sentence had no decision | LOW | fixed: decision 33 |
| | Nothing said that a decision must cover the change under review | LOW | fixed (decision 33) |
| | The learning design still said "a decision citing it" for the pin test | LOW | fixed |
| Recheck, 2026-12-14, `821061d..c1174ab`, both gate reviewers: PASS, the HIGH confirmed closed by the security reviewer | The skill names no way out for a hostile lesson that is already committed: it may not be removed, and the check keeps failing on it | MEDIUM | fixed, decision 34 |
| | "Live" was defined as headless, though the new rows are interactive | LOW | fixed |
| Reviews of decision 34's change, 2026-12-14, `55cbc6b..0b87c36`: security PASS, engineer BLOCKED on one HIGH | The design's goal L7 still said that a lesson always stays in the file | HIGH | fixed |
| | Nothing made the removal decision cite `L<n>`, so `next` could give the number again (both reviewers) | MEDIUM | fixed |
| | A valid lesson could be edited until it fails, then removed; no reviewer rule covered a removal | MEDIUM | fixed: content as committed, gate-reviewer item 10 |
| | A shortened sentence dropped "propose which retires" | MEDIUM | fixed |
| | Wording: the README's Status line, the lesson reminder, "before the commit", a credential in git history, decision 35 | LOW | fixed |
| Recheck, 2026-12-14, `0b87c36..b216b8d`, both reviewers: PASS, the HIGH confirmed closed by the engineer | Item 10 did not except the Status line; README and changelog did not say "as committed" | LOW | fixed |
| | The gate reviewer is not told to confirm that a removed lesson really failed the check | LOW | accepted: the owner sees the finding before deciding |
| Senior review of pull request 11, Fable, 2026-12-14: PASS | The skill did not say that the review brief names a removal decision | MEDIUM | fixed |
| | The trims had dropped "the reminder prompts a look" | MEDIUM | fixed, restored |
| | The pull request did not list the trims of the skill | MEDIUM | fixed, listed there |
| | The design's "stays in the file" sentence did not point to the exception | LOW | fixed |
| | The skill does not name the limit and the duplicate number as no reason to remove; "never text" is only in the README; item 10 also names a rewrite; decision 35 does not name its follow-up | LOW | accepted: the design holds the detail, the skill is at its cap |
| Recheck, 2026-12-14, `b216b8d..a49e3ed`, both gate reviewers: PASS | A trim had dropped "write with the edit tools" | LOW | fixed, restored |
