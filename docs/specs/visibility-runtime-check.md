# Visibility runtime check

## Artifact tools (M0)

Date 2026-12-10, Windows 11. Test pages are private, named to the owner in chat for deletion; no address is kept in a file (decision 12).

| Question | Desktop app `mcp__claude-artifacts__*` | Built-in `Artifact` tool, terminal Claude Code 2.1.340 |
|---|---|---|
| Publish takes a file path | yes, observed: `publish_files` with `path`; `guide` read first | yes, from the tool's own parameter description (`file_path`, optional `files`); not observed |
| Version and page read back | yes, observed: `read_artifact` returns `version` and the page, including the `guidebook:hash` meta tag; `get_artifact` returns the version without the page | unknown: the tool lists a `read` action; not observed |
| Size limit | 32 MiB a file, 64 MiB a call for `publish_files`; 16 MiB for `publish_version` (tool descriptions) | 16 MB a page or text file, 64 MB a call (tool's own description) |
| Republish with a stale base version | refused, observed: HTTP 409, "Nothing was published: base_version is not the live version", with `live` naming the current version | unknown: the tool says such a publish is rejected with a conflict; not observed |

Tried for the terminal tool: `claude -p` in a scratch folder. The publish stopped at Claude Code's permission prompt ("Claude wants to publish ... It stays private to you until you share it"), which a non-interactive session cannot answer. Owner step left: run the check in an interactive terminal session and approve the prompt.

Other facts from the terminal tool: the page's own `<title>` wins over the `title` parameter; it updates an artifact by `url`, not by a base version.

P12 cap: no tool limit is under 500 KB; the cap stays 500 KB.

## Gate review (M6)

`guidebook:gate-reviewer` on the diff from `d34811e` to HEAD. Fixed on 2026-12-11.

| # | Severity | Finding | Outcome |
|---|---|---|---|
| 1 | HIGH | `skills/standing-rules/core.md` rule 5 listed five gate conditions; the design and `skills/workflow/SKILL.md` gate point 6 add plan pages current before the merge | fixed, `28d06c8` |
| 2 | MEDIUM | `page.mjs` link filter let `[x](\u0001javascript:...)` render a `javascript:` href | fixed, `e1b2a19`: control characters and spaces are dropped before the scheme test; only `http`, `https`, `mailto` and scheme-less targets are links |
| 3 | MEDIUM | `panel.mjs` ran `claude plugin list` on every `/` and `/state` request (about 2.8 s, blocking) | fixed, `c5ba8e3`: read once at `serve()` start; state cached 3 seconds |
| 4 | MEDIUM | `SKILL.md` step 5 sent the agent to `status.mjs` for a version the CLI did not print | fixed, `4ca0b0b` (each plan in the CLI output carries `version` when recorded) and `5892dca` (step 5) |
| 5 | MEDIUM | The built-in `Artifact` tool updates by url with no base version | fixed, `5892dca`: read the live artifact back, compare its hash meta with the recorded hash, ask the owner on a difference or an unreadable page |
| 6 | MEDIUM | `docs/plans/visibility.plan.md` named base `9ad1322`, which no longer exists | fixed, `4e8ed21`: `d34811e`, with a dated planner decision |
| 7 | LOW | `writePublished` wrote the file in place | fixed, `4ca0b0b`: temporary file and rename |
| 8 | LOW | The map input hash left out `templates/map.md.tmpl` | fixed, `ed461cc` |
| 9 | LOW | `<meta charset>` sat after the title and description, beyond the first 1024 bytes for a long title | fixed, `c5e71d5`: a test requires the title first, so title and description are capped by escaped bytes instead |
| 10 | LOW | Plan file names went into the session notice unchecked | fixed, `4ca0b0b`: a name shows only if it matches `^[\w.-]{1,80}$`, else it counts as "N other plan(s)" |
| 11 | LOW | `README.md` one-line description left out visibility | fixed, `efc3c88` |
| 12 | LOW | The panel is narrower than the design (no progress; `differs` only for the plan file) | not implemented; the narrowing is recorded in the design's Decisions, `efc3c88` |

## Gate re-review and security re-check (M6)

Run 2026-12-12 on `d34811e..b021022` and `744c52d..82716e6`. Verdicts: gate PASS, security PASS. No CRITICAL or HIGH open.

| # | Source | Severity | Finding | Outcome |
|---|---|---|---|---|
| 1 | gate | HIGH | M5b live ping rows need the owner's restart | owner step, not a defect |
| 2 | gate | HIGH | stale setup text on the guard | fixed, `a854ccf` |
| 3 | gate | LOW | CHANGELOG guard line said any branch is asked | fixed in the 0.4.0 bump commit |
| 4 | gate | LOW | core rule 9 wording omits the `cd` exception for a foreign default-branch push | left; the autonomy skill states it |
| 5 | security | MEDIUM | raw plan names in the commit notice | fixed, `744c52d` |
| 6 | security | MEDIUM | foreign push with an unresolved target | fixed, `d5319df`; four rows now ask at every level, kept on the reviewer's advice |
| 7 | security | MEDIUM | without origin/HEAD only main and master are protected | documented, `772bfc3` |
| 8 | security | LOW | toast: soft hyphen, U+034F, U+180E, Hangul fillers pass | open |
| 9 | security | LOW | credential check false positives on plain plan text | open |
| 10 | security | LOW | no fsmonitor or hooksPath defence on the foreign-repo git call | not implemented |

## Pings (M5b)

Windows PC, 2026-12-12. Rows marked "not yet" stay open under M5b task 7.

| Row | Expected | Actual |
|---|---|---|
| `ping.mjs` run by hand with a `permission_prompt` payload | one toast titled `guidebook` with the message, bell rings, no console window | as expected, confirmed by the owner (run twice) |
| `ping.mjs` run by hand with an `idle_prompt` payload | same | as expected, confirmed by the owner |
| A real permission prompt left waiting in an interactive session | hook fires after about 6 s, toast and bell | not yet |
| A real session left idle over a minute | hook fires, toast and bell | not yet |
| `ping: false` in `.guidebook/config.json` | both silent | not yet |
| Hook fired for a subagent's prompt, and in `claude -p` | recorded as observed or unknown | unknown |
| One `PushNotification` call on a real wait | delivered, skipped or tool absent | delivered, confirmed by the owner (sent while they were away). A second call while the owner is active in the terminal is skipped by the tool, as designed |

## Windows runtime check (M6)

Windows PC, 2026-12-12, plugin loaded from this folder, guidebook 0.3.2 installed.

| Row | Expected | Actual |
|---|---|---|
| `map.mjs .` then `page.mjs .` | `docs/plans/harness.plan.md` created; a page for every plan; `core.plan.html` replaced | as expected: map created, five pages (four created, `core.plan.html` updated); no private name in any of them; committed `c725afa` |
| State after generation | every plan `unpublished`, map `current` | as expected |
| PostToolUse reminder after a plan commit without its page (second worktree) | "Plan committed with a stale page: <plan>" | as expected; silent when the page is current |
| Panel in the browser pane, second worktree that differs | both worktrees listed; `Plan vs default` and `Rule sync` show `differs` | as expected: two worktrees, `differs` on both, harness map made by 0.3.2, CI rows listed |
| Light, dark, 360 px | readable, no page-level horizontal scroll | as expected: dark background applies, document width equals viewport at 360 px |

Observed, not a defect of the gate:

- LOW: in a narrow table cell the `Tree` value wraps as "clea / n" and the path wraps one character per line at 360 px. The table scrolls inside its wrapper. Not fixed in 0.4.0.
- LOW (guard): a worktree removal with the force flag, chained to a branch delete piped into `tail`, was blocked as a command carrying a force marker; the same steps without the flag and without the pipe pass. A false positive of the 0.3.2 catch-all for the next guard change.

## Test publish (M6)

Windows PC, 2026-12-12. A copy of a generated plan page, placed outside the repository, published as a private page, then republished once with the base version.

| Step | Expected | Actual |
|---|---|---|
| Publish from a file | a private page with slug, version and address | as expected; address given to the owner in chat only |
| Republish with `edit_version` and the base version | a second version, no conflict | as expected; history shows two versions |
| `.guidebook/artifacts.json`, slug or address in any file | none | none; the file does not exist |

The owner deletes the test page later.

## Catch-up check (M7)

2026-12-12. A plan change made on the dev VM, which has no artifact tool, and merged.

| Step | Expected | Actual |
|---|---|---|
| Plan states on the Windows PC after the merge | the changed plan not current | as expected: `unpublished` |
| Publish from the PC, asked first | the plan shows `current` once its slug is recorded | published as a private page; slug in `.guidebook/artifacts.json` |
