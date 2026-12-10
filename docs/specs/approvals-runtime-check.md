# Approvals runtime check

Branch `feat/approval-suggestions`, plugin 0.3.1. The live run (plan M3, runtime check) is not done yet; this file holds the gate findings first and takes the expected-against-actual table when the run is made.

## Gate findings

Source: the gate review of the diff from `9ad1322`, and the follow-up review of `approvals.mjs`. All fixed in `skills/autonomy/approvals.mjs` with a test in `skills/autonomy/tests/approvals.test.mjs`, except the last row.

| # | Severity | Finding | Fix | Test |
|---|---|---|---|---|
| 1 | HIGH | README and plan promise outside-folder and outward commands are never counted, but `skipped()` only skipped what the guard asks about or blocks; `npm publish`, `curl https://...`, `ssh user@devbox ls`, `scp`, `rm -rf ../other`, `git pull` were counted | `skipped()` also skips network commands (curl, wget, ssh, scp, sftp, ftp, nc, rsync with a host:, Invoke-WebRequest, iwr, Invoke-RestMethod, irm, git fetch, pull, push, clone, ls-remote, remote, npm, pnpm and yarn publish, docker push, pull and login, any `gh`), shell commands naming a path outside the project root (`..` leaving it, absolute path not under it, `~`, `$HOME`), and Edit, Write, MultiEdit and NotebookEdit on a file outside the root. README and plan wording follow the code | `network and outward commands are never counted`, `commands naming a path outside the project folder are never counted`, `commands that stay inside the project folder are still counted`, `an Edit, Write, MultiEdit or NotebookEdit outside the project folder is never counted` |
| 2 | MEDIUM | The paste line was offered for fallback and changed keys | `pending` keeps a `paste` flag, true only when `cleanKey(raw) === raw` for Claude Code's `ruleContent`; otherwise the offer names the dialog only | `the paste line is offered only for a key that came unchanged from the suggestion` |
| 3 | MEDIUM | A key could carry a secret into the state file and the agent's context | A key with a word containing `=`, or bearer, token, secret, password, passwd, apikey, api_key, authorization (any case), or a 24 or more character base64 or hex-like run with a digit, is never recorded; fallback keys drop words with `=` | `a key that looks like a secret is never recorded, suggested or fallback`, `a plain key is still recorded and fallback keys drop words with =` |
| 4 | MEDIUM | Core design did not list `approvals.mjs` or the two new hooks | Layout line and one hooks line added to `docs/specs/2026-12-09-core-design.md`; layout row in the `.html` (the `.html` has no hooks list) | none (docs) |
| 5 | MEDIUM | No test for the 1 MB state cap | Test added; the code already read such a file as empty | `a state file over 1 MB reads as empty` |
| 6 | LOW | A pending entry dated in the future never expired | Dropped on read when `at` is later than now | `a pending entry dated in the future is dropped on read` |
| 7 | LOW | Over 200 mutes the newest were dropped | Read and write keep the last 200 (insertion order is mute order) | `over 200 mutes the oldest are dropped, not the newest` |
| 8 | LOW | A failed rename left a `.tmp` file | The temp file is deleted when the rename fails | `a failed rename leaves no temp file behind` |
| 9 | LOW | The `polluted` assertion could not fail | Asserts no own `__proto__` key in `counts`. It then failed: a `__proto__` key in the file was kept as an own key on read; now skipped for counts and pending | `a hostile state file is cleaned on read` |
| 10 | LOW | `rev-parse --git-common-dir` ran without the safe git arguments | Imports `SAFE_GIT_ARGS` from `skills/setup/detect.mjs` (already exported) | `the git call uses the safe arguments from setup/detect.mjs` (source check only; no behaviour differs for a plain repository) |
| 11 | LOW | stdin was read without a cap | `main` reads stdin as a stream, stops past 1 MB and exits 0 silently | `stdin over 1 MB is ignored and exits 0` |
| 12 | LOW | The count could be read as proof of the owner's click | One sentence in `skills/autonomy/SKILL.md` and `README.md`; SKILL.md stays under 6,000 characters (one example in point 6 shortened to make room) | `tests/frontmatter.test.mjs` |
| 13 | LOW | Plan did not record why rule 16 points to the options, or the skip classes | Added to Planner decisions in `docs/plans/approvals.plan.md` | none (docs) |
| 14 | MEDIUM | Open: two parallel requests for the same key reset the count (`request` mode treats a pending entry of the same key as a denial, so two tool calls asked at once read as a denial) | Not changed. A lost count delays the offer; the plan's risk table accepts this for two writers | To check in the runtime check: ask for two approvals of one command kind at once and see whether the count restarts |

## Runtime check

Not run. Cases are in `docs/plans/approvals.plan.md`, M3.
