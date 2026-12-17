# Guidebook full automation: design

Status: approved by owner 2026-12-13 (decision 25) · piece 6 · release 0.5.0 · build plan `docs/plans/automation.plan.md` · revised 2026-12-13 after the M4 gate and red-team reviews (decisions 29 to 37) and after the second round on 2026-12-14 (decisions 40 to 45; findings in `docs/specs/automation-runtime-check.md`) · from decisions 1 to 45 of that plan and contract facts (a) to (e) in `docs/specs/hook-contracts.md`, section PreToolUse

A fourth autonomy level, `auto`, above `merge`. Cell words: allowed (the guard is silent), asked (the guard prints `ask`), blocked (the guard prints `deny`). The guard never prints `allow`.

## Contract caveats

| Fact | What this design may claim |
|---|---|
| (a) hook `ask` and `deny` hold over a settings allow rule | Claimed. Observed for `ask`, documented for both |
| (b) hook `ask` prompts in `default`, `acceptEdits` and auto mode | Claimed for these modes only |
| (b) hook `ask` under `bypassPermissions` | Unknown, so "still asked" is not claimed for this mode. Instead, when `permission_mode` is `bypassPermissions`, the guard prints `deny` for the items still asked at `auto`: every row of section 1 with "asked" in the `auto` column, and a guard error (decisions 13, 21, fact (d)). This holds at every level. An ask that exists only because the level is below `auto` (push, pull request, merge, tag, release, workflow run and the like) stays an ask, with no claim that it prompts in that mode |
| (c) `agent_id` is present for a subagent, absent for the main session | Observed, not documented. If a Claude Code version drops the field, a subagent is judged as the main session. The subagent rule in section 7 is best effort; one M4 runtime row checks it (decision 17) |
| (d) the input carries `permission_mode` | Used for decision 13 only. A missing or other value changes nothing |
| (e) allow-rule syntax | `Bash(<prefix> *)`. The PowerShell form is not in the contract |

## 1 Actions by level

"Enforced by": hook (`skills/autonomy/guard.mjs`), instruction (rules 9 and 16, skill text), server (branch protection on GitHub).

| Action | `ask` | `push` | `merge` | `auto` | Enforced by | Reason |
|---|---|---|---|---|---|---|
| Local commit | allowed | allowed | allowed | allowed | hook (silent) | Stays in the repository. `--no-verify` is in the always-blocked set |
| Push a feature branch | asked | allowed | allowed | allowed | hook | Below `push` the owner decides each outward step |
| Open or update a pull request | asked | allowed | allowed | allowed | hook | Same |
| Merge a pull request | asked | asked | allowed | allowed | hook; "only after green CI" is instruction plus server | Below `merge` the owner decides each merge (decision 8 for CI) |
| Approve a pull request: `gh pr review --approve`, a `gh api` write on `pulls/<n>/reviews` with `event=APPROVE`, a GraphQL review mutation | asked | asked | asked | asked | hook | An approval is the review a merge may depend on; the agent never gives it unasked (decision 35). Stricter than 0.4.0 at `merge` |
| Push with no refspec, or with a colonless refspec, whose configured target is a mirror or a default branch (`remote.<r>.push`, `push.default` `upstream` or `tracking`) | blocked | blocked | blocked | blocked | hook | The guard reads the effective push config locally (decisions 30, 45); unreadable is asked, and so is a lookup past the overall time limit. `--tags` without `--follow-tags` is not judged by `push.default` |
| `gh pr update-branch --rebase`; GraphQL `mergePullRequest`; `delete` under `gh issue`, `gist`, `codespace`, `project`, `discussion`, `ssh-key`, `gpg-key` | asked | asked | asked | asked | hook | A rebase rewrites the pull request branch on the remote (decision 43); a merge through the API as in decision 23 (decision 42); deletion on the remote (second round, M2) |
| GraphQL `enablePullRequestAutoMerge` | asked | asked | allowed | allowed | hook | A merge step (decision 42) |
| `gh skill publish`, `gh gist create --public` | asked | asked | asked | allowed | hook | Publishes outside the repository (second round, M2) |
| `gh` with a first word that is not a built-in command (an alias or an extension) | asked | asked | asked | asked | hook | The guard cannot tell what it runs (decision 34) |
| `gh repo deploy-key add`, `delete`; `gh ssh-key add`; `gh pr close --delete-branch` | asked | asked | asked | asked | hook | Push access or deletion on the remote (finding F9) |
| `gh repo autolink create`, `gh label delete`, `gh cache delete`, `gh pr update-branch`, `gh pr lock` | asked | asked | asked | allowed | hook | Outward writes not classified before (finding F9) |
| Create or push a tag; local `git tag -d` | asked | asked | asked | allowed | hook | Below `auto` a tag starts a release, so the owner decides (decision 6) |
| `gh release create`, `edit`, `upload` | asked | asked | asked | allowed | hook | Same |
| Delete a ref on a remote by push, tag or branch (`--delete`, `-d`, `:<dst>`) | asked | asked | asked | asked | hook | Destructive on the remote; the guard cannot tell a tag from a branch (decisions 6, 15). Stricter than 0.4.0 at `push` and `merge` for a feature branch. Deleting the default branch stays blocked |
| `gh release delete`, `delete-asset` | asked | asked | asked | asked | hook | Destructive on the remote (decision 6) |
| `gh workflow enable`, `disable`; `gh repo rename`, `sync` without `--force`, `unarchive`; `gh run cancel`, `rerun`, `delete` | asked | asked | asked | allowed | hook | Outward writes the guard did not classify before 0.5.0 (decision 20) |
| `gh secret` and `gh variable` writes; `gh repo archive` | asked | asked | asked | asked | hook | Destructive by decision 20 |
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
| A command the guard cannot resolve | asked | asked | asked | asked | hook | The guard cannot tell what runs. Blocked instead when its text carries an always-blocked marker. Denied, not asked, and sent back to the agent when a clear form is known (decision 41, `skills/autonomy/limits.md`) |
| Edit of `.guidebook/config.json` | asked | asked | asked | asked | hook | The autonomy setting changes only with the owner's approval (decisions 1, 2) |
| Edit of the trust record | asked | asked | asked | asked | hook | It is the owner's grant of a level on this machine (decisions 4, 31) |
| Edit of a Claude settings file, of `.claude.json`, or under a `.claude/plugins/` folder | asked | asked | asked | asked | hook for the files in section 5; instruction for the rest | Settings, permissions, hooks and the installed guard are the owner's (decisions 1, 19, rule 16) |
| Run a plugin script: plain `node <script under .claude/plugins/> args` | allowed | allowed | allowed | allowed | hook (silent) | Running is not an edit; the skills run their own scripts this way (decision 27) |
| Always-blocked set: force-push, `gh repo sync --force`, push to the default branch, skipped checks | blocked | blocked | blocked | blocked | hook; server as backstop | Never done by the agent at any level; the owner can run it. `gh repo sync --force` overwrites a remote branch like a force-push (decision 22) |

Not changed by `auto`: every `deny` row, every unresolved or unsure row of the 0.3.2 hardening, the stop conditions of rules 2 and 15 (decision 7).

## 2 Sensitive list

A `gh api` call is a write when its method is not GET, or when it has a field or `--input` and no method. At `auto` a write passes unless a row below matches. Every match is kind `destructive`: asked at every level.

Matching: case-insensitive; the host (`https://api.github.com`, `https://<host>/api/v3`), a leading slash and the query string are dropped first; `{owner}`, `{repo}`, `{branch}` count as path segments; `.` and `..` segments are dropped or resolved before matching, and a path whose top segment the guard does not know is unreadable (finding F7). The guard cannot tell a strengthening from a weakening, so any write on a listed path asks.

Every REST write whose path is outside `repos/` and `repositories/` is sensitive (decision 33): `orgs/`, `user/`, `users/`, `teams/`, `enterprises/` and the rest. `graphql` is the exception: it is judged by the mutation names below.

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
| `repos/<o>/<r>/pulls/<n>/merge` | A merge through the API; with the `gh api` line pasted nothing else stands in front of an admin bypass (decision 23). `gh pr merge` is unchanged |
| `repos/<o>/<r>/merge-upstream` | Moves a branch without a push |
| `repos/<o>/<r>/branches/<b>/rename` | Renames a branch, the default one included |
| `repos/<o>/<r>/collaborators` and under | Who can write to the repository |
| `repos/<o>/<r>/transfer` | Gives the repository away |
| `repos/<o>/<r>/keys` and under | Deploy keys: push access |
| `repos/<o>/<r>/hooks` and under | Webhooks: sends repository events elsewhere |
| `repos/<o>/<r>/actions/secrets`, `repos/<o>/<r>/actions/variables` and under | Secrets and variables the workflows run with |
| `repos/<o>/<r>/dependabot/secrets`, `repos/<o>/<r>/codespaces/secrets` and under | Secrets (decision 33) |
| `repos/<o>/<r>/invitations` and under | Who can write to the repository (decision 33) |
| `repos/<o>/<r>/actions/oidc` and under | What the workflow token may claim (decision 33) |
| `repos/<o>/<r>/tags/protection` and under | Tag protection (decision 33) |
| `repos/<o>/<r>/pulls/<n>/reviews` and under, with field `event=APPROVE` or an unreadable body | An approval (decision 35) |

Rows from `merge-upstream` to `actions/variables` are decision 14. The same paths under `repositories/<id>/` match too.

Fields, on any write to `repos/<o>/<r>` (`-f`, `-F`, `--field`, `--raw-field`, key read before `=`):

| Field key | Reason |
|---|---|
| `visibility`, `private` | Makes the repository public or private |
| `security_and_analysis` and any key starting with `security_and_analysis[` | Turns secret scanning, push protection or advanced security on or off |
| `default_branch` | Changes which branch is protected as the default (decision 14) |
| `archived` | Makes the repository read-only (decision 14) |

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
| `createEnvironment`, `updateEnvironment`, `deleteEnvironment` | Environments (decision 14) |
| Any mutation whose name starts with `delete` | Deletion on the remote, as DELETE is for REST (decision 14) |
| `archiveRepository`, `updateTeamsRepository` | Read-only repository; team access (decision 33) |
| `addPullRequestReview`, `submitPullRequestReview` | May approve; the event is not judged (decision 35) |
| `mergePullRequest` | A merge through the API, as the REST path (decision 42) |

`enablePullRequestAutoMerge` is not on this list: it is kind `merge`, asked below `merge` (decision 42). In `gh pr review`, combined short flags that hold the approve flag (`-ab`) count as an approval.

`gh repo edit` flags, with any value:

| Flag | Reason |
|---|---|
| `--visibility`, `--accept-visibility-change-consequences` | Visibility |
| `--enable-advanced-security`, `--enable-secret-scanning`, `--enable-secret-scanning-push-protection` | A security feature; the value is not judged |
| `--default-branch` | Changes which branch is protected as the default (decision 14) |

`gh` subcommands and pushes:

| Command | Reason |
|---|---|
| `gh repo delete` | Destructive |
| `gh release delete`, `gh release delete-asset` | Destructive |
| `gh repo archive` | Destructive by decision 20 |
| `gh secret set`, `delete`, `remove`; `gh variable set`, `delete` | Destructive by decision 20 |
| `git push` with `--delete`, `-d` or a `:<dst>` refspec, any ref name | Deletes a ref on the remote, tag or branch (decision 15). The default branch stays blocked |

Newly classified, asked below `auto` and allowed at `auto` (decisions 20, 25): `gh workflow enable`, `disable`; `gh repo rename`, `sync`, `unarchive`; `gh run cancel`, `rerun`, `delete`. Reads (`gh secret list`, `gh variable list`, `get`) stay unclassified.

Aliases (decision 28, a fix in 0.5.0): `gh pr new`, `gh release new` and `gh repo new` are judged like `gh pr create`, `gh release create` and `gh repo create`. Before 0.5.0 the guard did not see them.

Blocked at every level (decision 22): `gh repo sync` with `--force`.

Not on the list (decision 24): `gh pr merge --delete-branch` stays a merge, unasked at `merge` and `auto`; it is cleanup after a merge.

The path, flag and mutation names are written from the GitHub REST, GraphQL and `gh` references as known to the author; they were not checked against the live references in this session. M1 checks each before its test row is written.

## 3 Config validation

`.guidebook/config.json`, read by `readLevel`. Never throws.

| Input | Effective level |
|---|---|
| `autonomy` is exactly `ask` | `ask` |
| `autonomy` is exactly `push`, `merge` or `auto` and the trust record grants a level (section 4) | The lower of the config's level and the granted level (decision 31) |
| `autonomy` is above `ask`; trust record missing, unreadable, malformed, or its `autonomy` not exactly `push`, `merge` or `auto` | `ask` |
| `autonomy` is above `ask`; the git call for the common directory fails or times out | `ask` |
| The session's project (`CLAUDE_PROJECT_DIR`) and the repository of the call's `cwd` differ | The lower of the two effective levels, each from its own config and trust record (decision 32). Without `CLAUDE_PROJECT_DIR` the `cwd` repository alone decides, as in 0.4.0 |
| Any other value: `AUTO`, `Auto`, ` auto`, `automatic`, `true`, `["auto"]`, a number, `null` | `ask` |
| Missing file, bad JSON, top level not an object | `ask` |
| Guard error | asked when the call involves git, gh or `.guidebook` |

`autoSubagents` is on only when it is the boolean `true`. `"true"`, `1` and anything else is off. The harness map and the position block show the level as written in the config; the effective level can be lower.

## 4 Trust record

| Item | Value |
|---|---|
| Path | `<git common dir>/guidebook/trust.json`, next to `approvals.json`. The common directory comes from `git rev-parse --git-common-dir`, run only when the config says a level above `ask` |
| Shape | `{ "autonomy": "<granted level>" }` with exactly `push`, `merge` or `auto`, plus `"autoSubagents": true` when the owner grants it. Valid JSON, top level an object, exact values; anything else reads as no record. A config never reads higher than the granted level on this clone (decision 31) |
| Who writes it | The main session with an edit tool: at setup's Write step for a questionnaire answer of `push` or `merge`, and at setup's last step after the owner chose "run fully automatic". The guard asks; the owner approves. The owner may write it by hand. In a `bypassPermissions` session the guard blocks that write and the config write, so setup prints the config line and the record's path and content and the owner writes both files (decision 26). A setup re-run in a project whose config says `auto` with no granting record shows the confirmation text and writes the record, with `autoSubagents` when the config has it (decision 40). `render.mjs` refuses to write it |
| Who never writes it | A script, a subagent without the owner's approval of the prompt, any hook |
| A fresh clone, a fork, another machine | No record: a committed `push`, `merge` or `auto` reads as `ask` |
| A second clone on the same machine | No record: it is per clone, not per machine |
| Worktrees of one clone | Share the common directory, so they share the record |
| A submodule | Has its own git directory, so no record |
| A file committed at `guidebook/trust.json` or anywhere in the work tree | Ignored: only the common directory is read |
| A copy of the whole folder with its `.git` | Carries the record (known limit) |
| A project set to `push` or `merge` before 0.5.0 | Has no record, so after the update it acts as `ask` until the owner grants the level once on that clone. The guard's ask reason names the missing record; a setup re-run writes it (the guard asks); the CHANGELOG and the session notice say how (decision 37) |

## 5 Hook-enforced and instruction-only

The hook sees Bash and PowerShell commands and the four edit tools (Edit, Write, MultiEdit, NotebookEdit). Nothing else.

| Item | Enforced by | Backstop |
|---|---|---|
| Rows marked hook in section 1 | Hook | Server branch protection |
| Edit-tool call on `.guidebook/config.json`, the trust record, a file named `settings*.json` whose parent folder is `.claude` (project or user level), a file named `.claude.json`, or any file under a `.claude/plugins/` folder (decision 19) | Hook, asked at every level | Claude Code's own prompt |
| A plain `node <script under .claude/plugins/> args`: one command, no redirect, no pipe into a writer, no argument naming another protected file (decision 27) | Hook, silent at every level | Claude Code's own prompt |
| Shell command that names one of those files and is not a pure read. Checked on the tokenizer's words in both shells, with glob words expanded; a `.guidebook` argument to `git checkout`, `git restore`, `git apply` or `patch` counts as naming the config (decision 31); a redirect is found quote-aware (finding F10); a name relative to an earlier `cd`, a glob on the base name and a Windows `~1` short name count as naming the file (second round, H2) | Hook, asked at every level | Same |
| `git diff`, `show`, `log`, `status`, `blame` and `add` naming the config | Hook, silent: they are reads of the work tree file the guard judges | |
| A `gh` word that is not a built-in command, after a wrapper | Hook, asked; cleared only after a known installer (`brew`, `winget`, `apt`, `choco`, `scoop`, `npm`, `pip`) | |
| A protected file whose name is built inside interpreter code (`node -e`, `python -c`) | Not seen (documented limit, decision 41) | Claude Code's own prompt |
| `git checkout` or `git restore` of an older config | Hook, asked. If approved it can bring back only a level the trust record still grants, so setup lowers the record whenever it lowers the level (decision 44) | The trust record |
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
Bash(gh api *)
Bash(gh repo create *)
Bash(gh repo edit *)
```

The last three are decision 18. What they remove: for `gh api` and `gh repo edit`, Claude Code's own prompt no longer backs up a risky write that is missing from the sensitive list; the guard's list in section 2 is then the only check on the machine, with server branch protection behind it. `gh repo delete` has no line and must still be asked by the guard; so must every sensitive `gh api` write and every sensitive `gh repo edit` flag.

| Property | How it holds |
|---|---|
| A force-push, a default-branch push or a skipped check stays blocked with the lines in place | Fact (a): the hook's `deny` holds over an allow rule |
| A destructive or sensitive command stays asked | Fact (a), in the modes of fact (b); blocked under `bypassPermissions` (decisions 13, 21) |
| No line covers a command the guard does not parse | Every line is a literal `git` or `gh` prefix. No shell, interpreter, script runner, `ssh`, `git config`, `git -C`, `gh repo delete`, `gh release delete`, `gh secret` or `gh variable` line |
| A compound command is covered only when every part is | Fact (e) |
| No line names `--force`, `-f`, `--no-verify` or `--admin` | Tested in M2 |
| The lines stay after the level is turned back | The guard asks again in front of them |

Known limit: a push target changed by `git config` in an earlier, separate command is not seen by the guard. `git config` has no line, so Claude Code's own prompt covers that earlier command; server branch protection is the backstop.

Not in the contract: the rule form for the PowerShell tool, and whether `Bash(git push *)` matches a bare `git push`. Both are checked in the M4 runtime row; until then the lines are claimed for Bash only.

## 7 Subagents (decisions 12, 17)

A call is a subagent's when its hook input has `agent_id` (fact (c), observed, not documented; kept with that caveat and one M4 runtime row).

| Project level | `autoSubagents` in config | `autoSubagents` in trust record | Subagent judged as |
|---|---|---|---|
| `ask`, `push`, `merge` | any | any | The project level |
| `auto` | not exactly `true` | any | `merge` |
| `auto` | exactly `true` | missing or not exactly `true` | `merge` |
| `auto` | exactly `true` | exactly `true` | `auto` |

- No prompt text, environment variable or other file grants it.
- A subagent's write to the config, the trust record or any other protected file of section 5 is asked, like anyone's.
- A one-task grant has no hook form: the main session runs the outward step itself, or the owner approves the one prompt.

## 8 Turning it back

| Step | Who | Guard |
|---|---|---|
| Set `autonomy` to `ask`, `push` or `merge` in `.guidebook/config.json` | The owner, or the agent on the owner's request | Asks; the owner approves |
| Remove `autoSubagents` or set it to anything but `true` | Same | Asks |
| Set the trust record's `autonomy` to the new level, or delete the record when the new level is `ask` (decisions 16, 31) | Same | Asks |
| Remove the pasted allow lines | The owner only | Not needed for safety: the guard asks again in front of them |

Turning back is both the config change and the trust record change; the confirmation text says so. With the record left at `auto`, a later commit that sets `auto` in the config would bring it back on this clone unasked. Since decision 31 a deleted record means `ask`, so turning back to `push` or `merge` lowers the record instead of deleting it.

Setup's auto offer changes two committed files, `.guidebook/config.json` and `.guidebook/setup.json`. It commits both to the setup pull request and watches CI again, or opens a new branch and pull request when the setup one is already merged (decision 36). The trust record is never committed.

In a `bypassPermissions` session the guard blocks these writes too: the owner changes the config and deletes the trust record by hand (decision 26). The confirmation text and the autonomy skill say so.

The change holds from the next tool call: the guard reads the config on every call and keeps no state.
