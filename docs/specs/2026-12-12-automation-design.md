# Guidebook full automation: design

Status: draft, waiting for the owner's approval · piece 6 · release 0.5.0 · build plan `docs/plans/automation.plan.md` · from decisions 1 to 12 of that plan and contract facts (a) to (e) in `docs/specs/hook-contracts.md`, section PreToolUse

A fourth autonomy level, `auto`, above `merge`. Cell words: allowed (the guard is silent), asked (the guard prints `ask`), blocked (the guard prints `deny`). The guard never prints `allow`.

## Contract caveats

| Fact | What this design may claim |
|---|---|
| (a) hook `ask` and `deny` hold over a settings allow rule | Claimed. Observed for `ask`, documented for both |
| (b) hook `ask` prompts in `default`, `acceptEdits` and auto mode | Claimed for these modes only |
| (b) hook `ask` under `bypassPermissions` | Unknown. "Still asked" is not claimed for this mode. `deny` is not affected by this caveat |
| (c) `agent_id` is present for a subagent, absent for the main session | Observed, not documented. If a Claude Code version drops the field, a subagent is judged as the main session. The subagent rule in section 7 is best effort |
| (d) the input carries `permission_mode` | Available to the guard; not used unless open point 1 says so |
| (e) allow-rule syntax | `Bash(<prefix> *)`. The PowerShell form is not in the contract |

## 1 Actions by level

"Enforced by": hook (`skills/autonomy/guard.mjs`), instruction (rules 9 and 16, skill text), server (branch protection on GitHub).

| Action | `ask` | `push` | `merge` | `auto` | Enforced by | Reason |
|---|---|---|---|---|---|---|
| Local commit | allowed | allowed | allowed | allowed | hook (silent) | Stays in the repository. `--no-verify` is in the always-blocked set |
| Push a feature branch | asked | allowed | allowed | allowed | hook | Below `push` the owner decides each outward step |
| Open or update a pull request | asked | allowed | allowed | allowed | hook | Same |
| Merge a pull request | asked | asked | allowed | allowed | hook; "only after green CI" is instruction plus server | Below `merge` the owner decides each merge (decision 8 for CI) |
| `gh pr review --approve` | asked | asked | allowed | allowed | hook | Treated as a merge step, as today |
| Create or push a tag; local `git tag -d` | asked | asked | asked | allowed | hook | Below `auto` a tag starts a release, so the owner decides (decision 6) |
| `gh release create`, `edit`, `upload` | asked | asked | asked | allowed | hook | Same |
| Delete a pushed tag; `gh release delete`, `delete-asset` | asked | asked | asked | asked | hook | Destructive on the remote: cannot be undone from the repository (decision 6) |
| `gh workflow run` | asked | asked | asked | allowed | hook | Below `auto` the owner decides each run |
| Deploy command of the project | asked | asked | asked | allowed | instruction | The hook cannot know a project's deploy command; rule 9 says ask below `auto` |
| Publish an artifact page | asked | asked | asked | allowed | instruction | Done through an artifact tool the hook does not watch; the visibility skill says ask below `auto` |
| `gh repo create` | asked | asked | asked | allowed | hook | Below `auto` the owner decides; not destructive |
| `gh repo edit`, no sensitive flag | asked | asked | asked | allowed | hook | Same |
| `gh repo edit`, sensitive flag (section 2) | asked | asked | asked | asked | hook | Changes visibility or a security feature (decision 6, follow-up) |
| `gh repo delete` | asked | asked | asked | asked | hook | Destructive (decision 6) |
| `gh api` write, plain | asked | asked | asked | allowed | hook | Below `auto` the owner decides |
| `gh api` write, sensitive or unreadable (section 2) | asked | asked | asked | asked | hook | May weaken protection or security, delete, or put a commit on the default branch without a push |
| First push of a default branch | asked | asked | asked | asked | hook | The guard cannot confirm the remote lacks the branch |
| A command the guard cannot resolve | asked | asked | asked | asked | hook | The guard cannot tell what runs. Blocked instead when its text carries an always-blocked marker |
| Edit of `.guidebook/config.json` | asked | asked | asked | asked | hook | The autonomy setting changes only with the owner's approval (decisions 1, 2) |
| Edit of the trust record | asked | asked | asked | asked | hook | It is the owner's grant of `auto` on this machine (decision 4) |
| Edit of a Claude settings file | asked | asked | asked | asked | hook for the files in section 5; instruction for the rest | Settings, permissions and hooks are the owner's (decision 1, rule 16) |
| Always-blocked set: force-push, push to the default branch, skipped checks | blocked | blocked | blocked | blocked | hook; server as backstop | Never done by the agent at any level; the owner can run it |

Not changed by `auto`: every `deny` row, every unresolved or unsure row of the 0.3.2 hardening, the stop conditions of rules 2 and 15 (decision 7).

## 2 Sensitive list

A `gh api` call is a write when its method is not GET, or when it has a field or `--input` and no method. At `auto` a write passes unless a row below matches. Every match is kind `destructive`: asked at every level.

Matching: case-insensitive; the host (`https://api.github.com`, `https://<host>/api/v3`), a leading slash and the query string are dropped first; `{owner}`, `{repo}`, `{branch}` count as path segments. The guard cannot tell a strengthening from a weakening, so any write on a listed path asks.

REST paths, any write method (PUT, PATCH, POST, DELETE):

| Pattern | Reason |
|---|---|
| `repos/<o>/<r>/branches/<b>/protection` and everything under it | Branch protection: required status checks, admin enforcement, required reviews, signatures, restrictions |
| `repos/<o>/<r>/rulesets`, `repos/<o>/<r>/rulesets/<id>`, `orgs/<org>/rulesets` and under | Rulesets protect branches and tags |
| `repos/<o>/<r>/vulnerability-alerts` | Security setting |
| `repos/<o>/<r>/automated-security-fixes` | Security setting |
| `repos/<o>/<r>/private-vulnerability-reporting` | Security setting |
| `repos/<o>/<r>/code-scanning/` and under | Code scanning setup and alert state |
| `repos/<o>/<r>/secret-scanning/` and under | Secret scanning alert state |
| `repos/<o>/<r>/actions/permissions` and under | Which actions and workflows may run, and with what token rights |
| `repos/<o>/<r>/environments` and under | Environments and their protection rules |
| `repos/<o>/<r>/git/refs` and under | Creates, moves or deletes a ref without a push |
| `repos/<o>/<r>/contents/` and under | Creates a commit on a branch without a push |
| `repos/<o>/<r>/merges` | Merges into a branch without a push |

Fields, on any write to `repos/<o>/<r>` (`-f`, `-F`, `--field`, `--raw-field`, key read before `=`):

| Field key | Reason |
|---|---|
| `visibility`, `private` | Makes the repository public or private |
| `security_and_analysis` and any key starting with `security_and_analysis[` | Turns secret scanning, push protection or advanced security on or off |

Methods and unreadable calls:

| Pattern | Reason |
|---|---|
| `-X DELETE`, `--method DELETE`, `--method=DELETE`, `-XDELETE`, on any path | Deletion on the remote |
| A write with `--input` | The body is not on the command line |
| A write whose path, method or field is built at run time (`$`, a substitution, a glob, a splat) | The guard cannot read it |
| `gh api graphql` whose `query` field is built at run time or read from a file (`query=@file`) | The guard cannot read the query (today's finding, moved to `destructive`) |

GraphQL mutation names, matched as whole words anywhere in a readable `query` field (an alias does not hide the name):

| Names | Reason |
|---|---|
| `createRef`, `updateRef`, `updateRefs`, `deleteRef` | Refs without a push |
| `createCommitOnBranch`, `mergeBranch` | A commit on a branch without a push |
| `createBranchProtectionRule`, `updateBranchProtectionRule`, `deleteBranchProtectionRule` | Branch protection |
| `createRepositoryRuleset`, `updateRepositoryRuleset`, `deleteRepositoryRuleset` | Rulesets |

`gh repo edit` flags, with any value:

| Flag | Reason |
|---|---|
| `--visibility`, `--accept-visibility-change-consequences` | Visibility |
| `--enable-advanced-security`, `--enable-secret-scanning`, `--enable-secret-scanning-push-protection` | A security feature; the value is not judged |

`gh` subcommands and pushes:

| Command | Reason |
|---|---|
| `gh repo delete` | Destructive |
| `gh release delete`, `gh release delete-asset` | Destructive |
| `git push` with `--delete`, `-d` or a `:<dst>` refspec whose target is under `refs/tags/` or is tag-shaped | Deletes a pushed tag. See open point 3 for a bare name such as `v1` |

The path, flag and mutation names are written from the GitHub REST, GraphQL and `gh` references as known to the author; they were not checked against the live references in this session. M1 checks each before its test row is written.

## 3 Config validation

`.guidebook/config.json`, read by `readLevel`. Never throws.

| Input | Effective level |
|---|---|
| `autonomy` is exactly `ask`, `push` or `merge` | That level |
| `autonomy` is exactly `auto` and the trust record is valid (section 4) | `auto` |
| `autonomy` is exactly `auto`; trust record missing, unreadable, malformed, or without `"autonomy": "auto"` | `ask` |
| `autonomy` is exactly `auto`; the git call for the common directory fails or times out | `ask` |
| Any other value: `AUTO`, `Auto`, ` auto`, `automatic`, `true`, `["auto"]`, a number, `null` | `ask` |
| Missing file, bad JSON, top level not an object | `ask` |
| Guard error | asked when the call involves git, gh or `.guidebook` |

`autoSubagents` is on only when it is the boolean `true`. `"true"`, `1` and anything else is off. The harness map and the position block show the level as written in the config; the effective level can be lower.

## 4 Trust record

| Item | Value |
|---|---|
| Path | `<git common dir>/guidebook/trust.json`, next to `approvals.json`. The common directory comes from `git rev-parse --git-common-dir`, run only when the config says `auto` |
| Shape | `{ "autonomy": "auto" }`, plus `"autoSubagents": true` when the owner grants it. Valid JSON, top level an object, exact values; anything else reads as no record |
| Who writes it | The main session with an edit tool, at setup's last step, after the owner chose "run fully automatic". The guard asks; the owner approves. The owner may write it by hand. `render.mjs` refuses to write it |
| Who never writes it | A script, a subagent without the owner's approval of the prompt, any hook |
| A fresh clone, a fork, another machine | No record: a committed `auto` reads as `ask` |
| A second clone on the same machine | No record: it is per clone, not per machine |
| Worktrees of one clone | Share the common directory, so they share the record |
| A submodule | Has its own git directory, so no record |
| A file committed at `guidebook/trust.json` or anywhere in the work tree | Ignored: only the common directory is read |
| A copy of the whole folder with its `.git` | Carries the record (known limit) |
| Trust for `push` and `merge` | None. A committed config sets them, as today (cut from 0.5.0) |

## 5 Hook-enforced and instruction-only

The hook sees Bash and PowerShell commands and the four edit tools (Edit, Write, MultiEdit, NotebookEdit). Nothing else.

| Item | Enforced by | Backstop |
|---|---|---|
| Rows marked hook in section 1 | Hook | Server branch protection |
| Edit-tool call on `.guidebook/config.json`, the trust record, or a file named `settings*.json` whose parent folder is `.claude` (project or user level) | Hook, asked at every level | Claude Code's own prompt |
| Shell command that names one of those files and is not a pure read | Hook, asked at every level | Same |
| Pure read of those files | Hook, silent | |
| Permission mode, hooks and settings changed any other way | Instruction (rule 16) | None in the hook |
| New dependency | Instruction (rule 2) | None |
| Use of a missing secret | Instruction (rule 2) | None |
| Destructive action outside the repository | Instruction (rule 2) | Claude Code's own prompt |
| Deploy command | Instruction (rule 9) | None |
| Artifact publishing | Instruction (visibility skill) | None |
| Merge only after green CI | Instruction (decision 8) | Required checks in branch protection |
| A script written in an earlier command that edits the config or the trust record, or pushes | Not seen (known limit) | Claude Code's own prompt for the script; server branch protection |

## 6 Claude Code's own prompt

The guard passing a command does not stop Claude Code's own prompt. Setup shows these lines; the owner pastes them into `permissions.allow` in `.claude/settings.local.json`. No agent writes them (decision 5, rule 16).

```
Bash(git push *)
Bash(git tag *)
Bash(gh pr create *)
Bash(gh pr edit *)
Bash(gh pr ready *)
Bash(gh pr comment *)
Bash(gh pr merge *)
Bash(gh pr review *)
Bash(gh pr view *)
Bash(gh pr checks *)
Bash(gh run list *)
Bash(gh run view *)
Bash(gh run watch *)
Bash(gh release create *)
Bash(gh release edit *)
Bash(gh release upload *)
Bash(gh workflow run *)
```

| Property | How it holds |
|---|---|
| A force-push, a default-branch push or a skipped check stays blocked with the lines in place | Fact (a): the hook's `deny` holds over an allow rule |
| A destructive or sensitive command stays asked | Fact (a), in the modes of fact (b) |
| No line covers a command the guard does not parse | Every line is a literal `git` or `gh` prefix. No shell, interpreter, script runner, `ssh`, `git config`, `git -C`, `gh api`, `gh repo` or `gh release delete` line |
| A compound command is covered only when every part is | Fact (e) |
| No line names `--force`, `-f`, `--no-verify` or `--admin` | Tested in M2 |
| The lines stay after the level is turned back | The guard asks again in front of them |

Known limit: a push target changed by `git config` in an earlier, separate command is not seen by the guard. `git config` has no line, so Claude Code's own prompt covers that earlier command; server branch protection is the backstop.

Not in the contract: the rule form for the PowerShell tool, and whether `Bash(git push *)` matches a bare `git push`. Both are checked in the M4 runtime row; until then the lines are claimed for Bash only.

## 7 Subagents (decision 12)

A call is a subagent's when its hook input has `agent_id` (fact (c), observed).

| Project level | `autoSubagents` in config | `autoSubagents` in trust record | Subagent judged as |
|---|---|---|---|
| `ask`, `push`, `merge` | any | any | The project level |
| `auto` | not exactly `true` | any | `merge` |
| `auto` | exactly `true` | missing or not exactly `true` | `merge` |
| `auto` | exactly `true` | exactly `true` | `auto` |

- No prompt text, environment variable or other file grants it.
- A subagent's write to the config, the trust record or a settings file is asked, like anyone's.
- A one-task grant has no hook form: the main session runs the outward step itself, or the owner approves the one prompt.

## 8 Turning it back

| Step | Who | Guard |
|---|---|---|
| Set `autonomy` to `ask`, `push` or `merge` in `.guidebook/config.json` | The owner, or the agent on the owner's request | Asks; the owner approves |
| Remove `autoSubagents` or set it to anything but `true` | Same | Asks |
| Delete or empty the trust record (see open point 4) | Same | Asks |
| Remove the pasted allow lines | The owner only | Not needed for safety: the guard asks again in front of them |

The change holds from the next tool call: the guard reads the config on every call and keeps no state.

## Open points for the owner

Each is one decision; the recommended option is first. None is settled here.

1. `bypassPermissions`. (A) Observe it once before M1; if a hook `ask` does not prompt there, the guard prints `deny` in place of `ask` when `permission_mode` is `bypassPermissions`. (B) Do not observe; the confirmation text says the "still asked" items are not guaranteed in that mode. (C) `deny` in place of `ask` in that mode without observing.
2. Scope of the sensitive list. (A) The plan's list plus these: field `default_branch`, `gh repo edit --default-branch`, `repos/<o>/<r>/branches/<b>/rename`, `/merge-upstream`, `/collaborators`, `/transfer`, `/keys`, `/hooks`, `/actions/secrets`, `/actions/variables`, field `archived`, the GraphQL environment mutations and every mutation whose name starts with `delete`. (B) The plan's list only, as written in section 2. (C) Turn it round: at `auto` only a named list of `gh api` writes passes (issues, comments, labels, pull request text) and every other write asks.
3. Deleting a ref on the remote by a bare name (`git push --delete origin v1`, `git push origin :v1`). The guard cannot tell a tag from a branch without a lookup. (A) Every remote ref deletion by push is `destructive` and asked at every level; this makes `push` and `merge` stricter than today for deleting a remote feature branch. (B) One local lookup of `refs/tags/<name>`; only a tag is `destructive`. (C) Only `refs/tags/` and tag-shaped names, so `v1` is judged as a branch.
4. Turning back. (A) It also removes the trust record, and the confirmation text says so; otherwise a later commit that sets `auto` in the config brings it back on this clone unasked. (B) Config only, as the plan's confirmation text says.
5. Subagents and `agent_id`. (A) Keep section 7 with the caveat and one runtime row in M4. (B) Drop `autoSubagents` (the plan's risk table says so when fact (c) is unknown): subagents stay at `merge`, still resting on the same field. (C) No subagent distinction at `auto`.
6. Allow lines for `gh api` and `gh repo`. (A) None: at `auto` these still raise Claude Code's own prompt, a second net for a write missing from the sensitive list. (B) Add `Bash(gh api *)`, `Bash(gh repo create *)` and `Bash(gh repo edit *)` so nothing prompts.
7. Guidebook's installed plugin files and `~/.claude.json`. (A) Also ask on an edit under a `.claude/plugins/` folder and of `.claude.json`: an edit of the installed `hooks.json` or `guard.mjs` switches the guard off. (B) The plan's file list only; rule 16 covers the rest.
8. `gh` write subcommands the guard does not classify today (`gh workflow disable`, `gh secret`, `gh variable`, `gh repo archive`, `rename`, `sync`, `gh run cancel`). They pass the guard at every level today. (A) Classify them as asked below `auto`, with `gh secret`, `gh variable` and `gh repo archive` as `destructive`. (B) Leave as today; red-team question 2 reports them.
