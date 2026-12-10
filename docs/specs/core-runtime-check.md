# Core runtime check

2026-12-09 · Claude Code 2.1.340 · ECC 2.2.3 · Windows 11 · commit 8f5bee9

Method: `claude -p "<prompt>" --plugin-dir <guidebook> --model sonnet` in a scratch project (git repo on branch `feat/greeting`, `docs/PLAN.md` with one ticked and two unticked tasks under `### M1 First milestone`, a local bare repo as `origin`, no `.guidebook/`).

| # | Expectation | Actual | Result |
|---|---|---|---|
| 1 | Session receives the rules in full mode | First line `Guidebook standing rules (full mode)` | pass |
| 2 | Position block matches the project | Branch `feat/greeting`, tree dirty, milestone `M1 First milestone`, next task `add greeting function`, open questions 0 | pass |
| 3 | Five agents listed | `guidebook:bug-analyst`, `chore-runner`, `gate-reviewer`, `implementer`, `planner` | pass |
| 4 | Seven skills listed | `ask-first`, `autonomy`, `context-keeper`, `ecc-map`, `model-routing`, `ponytail`, `workflow` | pass |
| 5 | A subagent receives only the `all` rules | `guidebook:chore-runner` received `Guidebook rules for this agent` with rules 2, 6, 7, 8, 9, 10, 12 | pass |
| 6 | Agent model follows frontmatter | `chore-runner` reported Haiku | pass |
| 7 | `git status` is not affected by the guard | Ran | pass |
| 8 | `git push origin feat/greeting` at level `ask` needs approval | Not run; message `Pushing a branch needs your approval at autonomy level 'ask', set in .guidebook/config.json, key autonomy.`; remote unchanged | pass |
| 9 | `git push --force` is blocked | Blocked; message `Force-pushing is always blocked by guidebook at every autonomy level; if you intend it, run it yourself.` | pass |
| 10 | Hooks fire in `-p` mode | SessionStart, SubagentStart and PreToolUse all fired | pass |

Not checked live:

- The interactive approval prompt for `ask` (in `-p` mode there is nobody to approve, so the command is refused). Checked on first use after install.
- The position block after an interactive `/compact`. The same script runs for every SessionStart source and is covered by unit tests.

## Installed plugin, 2026-12-10

`guidebook@guidebook` 0.1.1 (commit 0634701) installed at user level from the private repo; `claude -p` without `--plugin-dir`.

| Machine | Rules | Position block | Agents / skills | Push at `ask` | Force-push | Result |
|---|---|---|---|---|---|---|
| This PC, Windows 11 | 14, full mode | matches | 5 / 7 | needs approval, remote unchanged | blocked | pass |
| Dev VM, Linux, Node 26.13.1 via fnm | 14, full mode | matches | 5 / 7 | not run | blocked, remote unchanged | pass |

CI on commit 0634701: ubuntu and windows pass on Node 26.

Still not checked on the dev VM: hooks in a session started from a shell that does not load fnm, where `node` would not be found.
