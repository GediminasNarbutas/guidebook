# Guidebook full automation (piece 6): build plan

> Plan artifact · ECC plan flow · design note written in M0 (`docs/specs/2026-12-12-automation-design.md`) · owner's request and answers 2026-12-12 · release 0.5.0 · started 2026-12-13

Goal: a fourth autonomy level, `auto`, above `merge`. The owner's request: "Add option to automate execution completely once plugin setup is completed". At `auto` the agent opens pull requests, merges after green CI, tags, releases, deploys, runs workflows and publishes pages without asking; only destructive actions and the items of decision 1 still need the owner. The always-blocked set and the 0.3.2 hardening are the same at every level.

Constraints: Node ES modules, zero npm dependencies, Windows and Linux, `node --test`. One folder for the guard work: `skills/autonomy/`. The guard never becomes less strict for `ask`, `push` or `merge`; it becomes stricter there in three places (decisions 13, 15, 20). At `auto` these stay exactly as today: every `deny` row, every unresolved or unsure row of the 0.3.2 hardening, the first push of a default branch, and a write to `.guidebook/config.json`. The guard never prints `allow`, makes no network call and writes no state. No agent and no script writes Claude Code settings (rule 16). Done means: the named test file passes and `npm test` is green. Base commit for the gate: the `main` commit tagged `guidebook--v0.4.0`, recorded here by the M0 start task: `780076d`.

## Order of work

```mermaid
flowchart LR
  M0[M0 Design note, hook contract] --> M1[M1 Guard]
  M1 --> M2[M2 Setup offer]
  M1 --> M3[M3 Rules and docs]
  M2 --> M4[M4 Gate, red team]
  M3 --> M4
  M4 --> M5[M5 Release 0.5.0]
```

Inside M1 the two code tasks change `skills/autonomy/guard.mjs` and run in order. M2 (`skills/setup/`) and M3 (rules, skills text, docs) touch separate files and may run in parallel. M0, M4 and M5 are sequential.

## Who does what

| Role | Model | Work |
|---|---|---|
| `guidebook:planner` | Fable (Opus if unavailable) | This plan and the M0 design note |
| Main session | Opus | Delegates, reads every diff, commits, runs the gate and the runtime checks |
| `guidebook:implementer` | Sonnet | M1 to M3 tests, code, rule and skill text |
| `guidebook:chore-runner` | Haiku | README, CHANGELOG, version. Never guard or rule text |
| `guidebook:gate-reviewer`, `ecc:security-reviewer` | Opus | M4 reviews and the red-team round |
| Owner | | Approves the design note, config writes and every outward step (guidebook itself does not run at `auto`) |

An agent never verifies its own output.

## Patterns to mirror

| Category | Source | Pattern |
|---|---|---|
| Level decision | `skills/autonomy/guard.mjs` (`LEVELS`, `decide`, `classify`) | A finding has a kind; the level maps kind to pass, ask or deny; the strictest finding wins; an unknown level is `ask` |
| Level read | `skills/autonomy/guard.mjs` (`readLevel`), `skills/context-keeper/position.mjs` (`readConfig`) | JSON in `try`; exact string match against the list; anything else is `ask`; never throws |
| Protected file | `skills/autonomy/guard.mjs` (`isConfigPath`, `referencesConfig`, `CONFIG_REASON`) | An edit tool or a shell command that names the file and is not a pure read is asked at every level |
| Per-machine file | `skills/autonomy/approvals.mjs` | `<git common dir>/guidebook/<name>.json`, malformed reads as empty, shared by worktrees, not committed |
| Level tables in tests | `skills/autonomy/tests/classify.test.mjs`, `hardening.test.mjs` | One row per command, one expected value per level |
| Owner-only step | `docs/plans/setup.plan.md` decision 6; "Show me the line to paste" in `skills/autonomy/SKILL.md` | Setup shows text, the owner acts, the agent never writes it |
| Size caps | `tests/frontmatter.test.mjs`, `skills/standing-rules/tests/inject.test.mjs` | `SKILL.md` under 6,000 characters; `core.md` at or under 7,000 |

## What `auto` passes and what it asks (decisions 1, 6, 13 to 15, 19, 20, and the planner decisions below)

| At `auto` | Commands |
|---|---|
| Pass | Feature push; pull request; merge; approve; create or push a tag; local `git tag -d`; `gh release create/edit/upload`; `gh workflow run`; `gh repo create`; `gh repo edit` without a flag from the sensitive list; a `gh api` write that is not on the sensitive list; newly classified and asked below `auto` (decision 20): `gh workflow enable/disable`, `gh repo rename/sync/unarchive`, `gh run cancel/rerun/delete` |
| Ask (kind `destructive`, asked at every level) | A push that deletes any ref on a remote, tag or branch (decision 15); `gh release delete` and `delete-asset`; `gh repo delete`; `gh repo archive`, `gh secret` and `gh variable` writes (decision 20); `gh repo edit` with a sensitive flag; `gh api` with method DELETE; a `gh api` write on a sensitive path, with a sensitive field or with a sensitive GraphQL mutation; a `gh api` write whose body or query the guard cannot read (`--input`, a field built at run time) |
| Ask, as today | Unresolved commands; first push of a default branch; writes to `.guidebook/config.json`; and new: the trust record, Claude settings files, `.claude.json` and anything under a `.claude/plugins/` folder (decision 19) |
| Deny, as today | Force-push; push to the default branch; skipped checks; and new: `gh repo sync --force` (decision 22) |
| Deny in place of ask, under `bypassPermissions` only | The two "Ask" rows above and a guard error, at every level (decisions 13, 21). An ask that exists only because the level is below `auto` stays an ask |

`PUT .../pulls/<n>/merge` through `gh api` is on the sensitive list (decision 23). `gh pr merge --delete-branch` stays a merge, unasked at `merge` and `auto` (decision 24).

Sensitive list: the exact patterns are section 2 of the design note, the only source; the guard cannot tell a strengthening from a weakening, so any write there asks. It holds the first list (branch protection, rulesets, security settings, `visibility` and `private`, Actions permissions, environments, `/git/refs`, `/contents/`, `/merges`, the GraphQL mutations for refs, commits on a branch, branch protection and rulesets) and the extension of decision 14 (fields `default_branch` and `archived`, `gh repo edit --default-branch`, `/branches/<b>/rename`, `/merge-upstream`, `/collaborators`, `/transfer`, `/keys`, `/hooks`, `/actions/secrets`, `/actions/variables`, the GraphQL environment mutations and every mutation whose name starts with `delete`).

## Tasks

### M0 Design note and hook contract

No product code in M0, so it has no test task. Tests first starts at M1.

- [x] Start: visibility M7 is closed and 0.4.0 is on `main`; cut `feat/full-automation` from the updated `main`; guidebook's `.guidebook/config.json` gets `planPath` `docs/plans/automation.plan.md` (the guard asks, the owner approves); write the base commit into the Constraints line of this plan. Done: `mode()` in `skills/context-keeper/position.mjs` names this plan.
- [x] `docs/specs/hook-contracts.md`, section PreToolUse: five facts, each observed in a real session or cited from the Claude Code docs with the source address and read date, else marked unknown with what was tried: (a) a hook `ask` still prompts and a hook `deny` still blocks when a settings allow rule matches the command; (b) a hook `ask` still prompts under `acceptEdits`, `bypassPermissions` and auto mode (the line "Checked in M4" there is still open); (c) the hook input carries `agent_id` for a subagent's call and never for the main session, and a subagent cannot change that field; (d) whether the input carries the permission mode; (e) the exact syntax of a Bash allow rule for a command prefix, copied from the docs. Done: five rows, none guessed. A "no" on (a), (b) or (c) is reported to the owner before M1: it means a part of "still asked at `auto`" cannot be enforced by the hook.
- [x] Design note `docs/specs/2026-12-12-automation-design.md`, from decisions 1 to 25 and the contract facts. Contents: (1) one table, rows: local commit; push a feature branch; open or update a pull request; merge; `gh pr review --approve`; create or push a tag; create, edit or upload a release; delete a pushed tag or a release; deploy and `gh workflow run`; publish an artifact page; `gh repo create`, `edit`, `delete`; `gh api` writes, plain and sensitive; first push of a default branch; a command the guard cannot resolve; edits of `.guidebook/config.json`, the trust record and Claude settings; the always-blocked set. Columns: `ask`, `push`, `merge`, `auto`, enforced by (hook, instruction, server), reason. (2) The sensitive list above as exact patterns: paths, methods, `gh repo edit` flags, GraphQL mutation names, each with its reason. (3) Config validation: exact match only; an unknown value, bad JSON, a missing file or an `auto` without the trust record reads as `ask`, never as `auto`. (4) The trust record: path, shape, who writes it, what a clone sees. (5) Hook-enforced against instruction-only: the hook sees shell commands and the four edit tools; new dependencies, missing secrets, destructive actions outside the repository, deploy commands, artifact publishing and "merge only after green CI" are instructions, with required checks in branch protection as the backstop for the last. (6) Claude Code's own prompt: the allow-rule lines setup shows, in the syntax of fact (e), none broad enough to cover a force-push the guard would not see. (7) Subagents (decision 12): `merge` by default; `auto` only when `autoSubagents` is exactly `true` in the config and in this machine's trust record; a one-task grant has no hook form. (8) How to turn it back. Done: every table cell is filled and every "asked" or "blocked" cell has a reason; the main session checks the table against decisions 1 to 25.

Acceptance: the owner approves the design note in chat and the approval is recorded as a decision; the subagent section matches decision 12; the five contract facts are answered or marked unknown.
Roles: Opus main session writes the contract facts; `guidebook:planner` (Fable) writes the design note. Review: main session, Opus, and the owner.

### M1 Guard

- [x] Tests first (levels). Change `skills/autonomy/tests/classify.test.mjs` and `skills/autonomy/tests/hardening.test.mjs`: `LEVELS` becomes `ask`, `push`, `merge`, `auto` and every row gets a fourth expected value, as in the table "What `auto` passes and what it asks". New rows, each at four levels: every pattern of the design note's sensitive list (PUT, PATCH, POST and DELETE on branch protection and its sub-paths, rulesets, required status checks, admin enforcement; the security settings; `visibility`; `/git/refs`, `/contents/`, `/merges`; each named GraphQL mutation; `-X DELETE` on any path; a write with `--input`; a field built at run time) is `ask` at `auto`; `gh repo delete`, `gh release delete`, `gh release delete-asset`, `git push origin :refs/tags/v1`, `git push --delete origin v1` and `gh repo edit --visibility public` are `ask` at `auto`; `gh workflow run`, `gh repo edit --description x`, a plain `gh api -X POST` (an issue comment) and `gh release create` pass at `auto` and are `ask` below it. Decision 15: `git push origin --delete feature`, `git push -d origin feature` and `git push origin :feature` are `ask` at all four levels (existing rows that pass at `push` or `merge` change), and the same forms on a default branch stay `deny`. Decision 14: a row per added pattern (fields `default_branch` and `archived`, `gh repo edit --default-branch`, each added path, `createEnvironment`, `updateEnvironment`, `deleteEnvironment`, one other `delete*` mutation) is `ask` at `auto`. Decision 20: `gh workflow enable`, `gh workflow disable`, `gh repo rename`, `gh repo sync`, `gh repo unarchive`, `gh run cancel`, `gh run rerun` and `gh run delete` are `ask` at `ask`, `push`, `merge` and pass at `auto`; `gh repo archive`, `gh secret set`, `gh secret delete`, `gh secret remove`, `gh variable set` and `gh variable delete` are `ask` at all four; `gh secret list`, `gh variable list` and `gh variable get` pass at all four. Decision 22: `gh repo sync --force` and `gh repo sync owner/fork --force` are `deny` at all four. Decision 23: `gh api -X PUT repos/o/r/pulls/1/merge` is `ask` at all four. Decision 24: `gh pr merge 1 --delete-branch` is `ask`, `ask`, pass, pass. Generic assertions over both tables: no row is `deny` at `merge` and anything else at `auto`; every row of the unresolved and unsure blocks is `ask` at `auto`; no row is stricter at `auto` than at `merge`. The unknown-level test gains `AUTO`, `Auto`, ` auto`, `automatic`, `true`: all behave as `ask`. The ask reason of a destructive row says it needs approval at every level. Done: both files fail only on the `auto` column, the new rows and the existing rows changed by decisions 15 and 20.
- [x] Tests first (config, trust, protected files, subagents, approvals). Change `skills/autonomy/tests/guard.e2e.test.mjs`: `{"autonomy":"auto"}` with the per-machine trust record passes a feature push, a merge, a tag and a workflow run; the same config without the record, with a malformed record, or in a fresh clone of that repository behaves as `ask`; a trust record committed inside the work tree is ignored; `"AUTO"` and `["auto"]` behave as `ask`; the config-write loop gains `auto` and still answers "Changing the autonomy setting needs your approval."; a guard error at `auto` still asks. New `skills/autonomy/tests/auto.test.mjs`: at every level an Edit, Write, MultiEdit or NotebookEdit of `.claude/settings.json`, `.claude/settings.local.json`, a `settings*.json` under a user-level `.claude` folder, a file named `.claude.json`, any file under a `.claude/plugins/` folder (decision 19), or the trust record is asked; with `"permission_mode":"bypassPermissions"` in the hook input, at each of the four levels, every case that would also be asked at `auto` (a destructive row, a first push, an unresolved command, a write to the config, the trust record or a settings file, a guard error) is `deny` with a reason that names the mode; an ask that exists only because the level is below `auto` (a feature push at `ask`, a merge at `push`, a tag at `merge`) stays `ask`; a `deny` stays `deny`, a pass stays silent, and any other or missing `permission_mode` changes nothing (decisions 13, 21); a shell command that names one of them and is not a pure read is asked; a pure read passes; a call whose hook input has `agent_id` is judged as `merge` when the project is at `auto`, and as `auto` only when `autoSubagents` is exactly `true` both in the config and in this machine's trust record (decision 12); the key in the config alone, in the trust record alone, or any other value in either is off; no prompt text, environment variable or other file grants it; a subagent's write to the config or the trust record is asked. Change `skills/autonomy/tests/approvals.test.mjs`: with a trusted `auto` config, network and outward commands are still never counted or offered and no mode prints a permission decision. Change `skills/visibility/tests/map.test.mjs`: `autoSubagents` is a known config key. Done: the files fail only on the missing behaviour; the approvals cases pass without a change to `approvals.mjs`, or the difference is reported.
- [x] `skills/autonomy/guard.mjs`, level decision: `LEVELS` gains `auto`; `decide` passes kind `tag` at `auto`; a new kind `destructive`, asked at every level, for the rows of the table (`parsePush` deletion of any ref on a remote, `parseGh` release and repo deletion, `gh repo archive`, `gh secret` and `gh variable` writes, sensitive `gh repo edit` flags, `gh api` DELETE, sensitive paths, fields and mutations, unreadable bodies); `parseGh` classifies `gh workflow enable/disable`, `gh repo rename/sync/unarchive` and `gh run cancel/rerun/delete` as kind `tag` (decision 20), and `gh repo sync` with `--force` as `deny` (decision 22); the existing "query the guard cannot read" finding moves to it; reasons and the header comment name four levels. No change to the tokenizer, the unresolved rules or the deny rules. Done: `classify.test.mjs` and `hardening.test.mjs` pass.
- [x] `skills/autonomy/guard.mjs`, level read and protected files: `readLevel` returns `auto` only when the config says `auto` and the trust record exists in `<git common dir>/guidebook/trust.json`, else `ask`; the extra git call runs only when the config says `auto`; `run` asks at every level for the protected files of the test, with its own reason line for Claude settings and for the trust record; when `permission_mode` is exactly `bypassPermissions`, `run` prints `deny` in place of an `ask` that would also be an `ask` at `auto`, the catch path included, and leaves every other `ask` as it is (decisions 13, 21); `agent_id` lowers `auto` to `merge` unless `autoSubagents` is exactly `true` in the config and in the trust record (decision 12). `skills/visibility/map.mjs`: `autoSubagents` appended to `CONFIG_KEYS`. Done: `guard.e2e.test.mjs`, `auto.test.mjs`, `approvals.test.mjs`, `map.test.mjs` and `npm test` pass.

Acceptance: `npm test` green on Windows and Linux; `skills/autonomy/tests/foreign-push.test.mjs` passes unchanged; every pattern of the design note's sensitive list has a test row.
Roles: Sonnet (`guidebook:implementer`), one task at a time. Review: main session, Opus, reads every diff; the red team runs at M4.

### M2 Setup offer

- [ ] Tests first. Change `skills/setup/tests/questions.test.mjs`: the `autonomy` question still has exactly `ask`, `push`, `merge`; `questions.json` has a top-level `autoOffer` with a `prompt`, exactly two options in the order "keep asking", "run fully automatic", an `allowRules` list equal to the design note's lines (none naming `--force`, `-f`, `--no-verify` or `--admin`), and a `confirmation` text of at most 900 characters (the implementer may raise the cap if the text does not fit, decision 25, and reports the new number) that names what `auto` allows (pull requests, merge after green CI, tag, release, deploy, publish pages), what stays blocked (force-push, pushing to the default branch, skipping checks), what still asks (destructive actions, weakening branch protection or security settings, Claude settings and permissions, new dependencies, a missing secret), that it holds on this machine only, that under `bypassPermissions` what is still asked at `auto` is blocked (decisions 13, 21), and how to turn it back (set `autonomy` to `ask`, `push` or `merge` in `.guidebook/config.json` and delete the trust record, decision 16; the guard asks, the owner approves); `allowRules` holds `Bash(gh api *)`, `Bash(gh repo create *)` and `Bash(gh repo edit *)` (decision 18) and no line starting `Bash(gh repo delete`, `Bash(gh release delete`, `Bash(gh secret` or `Bash(gh variable`; neither text matches `/token|password|api key/i`. Change `skills/setup/tests/render.test.mjs`: `plan` never lists the trust record, a Claude settings file, `.claude.json` or a path under `.claude/plugins/`, and `write` throws if asked for one; `.guidebook/setup.json` accepts an `autoOffered` key. Done: both files fail only on the missing key and guard.
- [ ] `skills/setup/questions.json`: the `autoOffer` object. `skills/setup/render.mjs`: the trust record, Claude settings files, `.claude.json` and paths under `.claude/plugins/` refused like `.guidebook/config.json`. Done: both test files pass.
- [ ] `skills/setup/SKILL.md`, Verify gains one step after the report, under 6,000 characters (if it does not fit, the step goes to a new `skills/setup/auto.md` linked like `adopt.md`): only when CI is green and `.guidebook/setup.json` has no `autoOffered`, ask the `autoOffer` question once, "keep asking" first; "keep asking" changes nothing and the level from the questionnaire stays; on "run fully automatic" show the `confirmation` text, then with the edit tools set `autonomy` to `auto` in `.guidebook/config.json` and write the trust record, each asked by the guard and approved by the owner, never worked around; show the `allowRules` lines for the owner to paste into `.claude/settings.local.json`, never write them; record `autoOffered` in `.guidebook/setup.json`; a re-run does not offer again. Done: `tests/frontmatter.test.mjs`, `tests/references.test.mjs` and `tests/no-duplicate-rules.test.mjs` pass.

Acceptance: `npm test` and `claude plugin validate .` pass; a rendered `empty` fixture has no trust record and no `autonomy: auto`.
Roles: Sonnet (`guidebook:implementer`). Review: main session, Opus.

### M3 Rules and docs

- [ ] Tests first. Change `skills/standing-rules/tests/inject.test.mjs`: rule 9 keeps its three current matches and also matches `auto`, `destructive`, the still-asked items (settings and permissions) and `See guidebook:autonomy.`; rule 16 keeps its matches and names the lines setup shows at `auto`; the 7,000 cap stays. Change `skills/context-keeper/tests/position.test.mjs`: `readConfig` accepts `auto` and reads `AUTO` as `ask`. Change `skills/visibility/tests/map.test.mjs`: with level `auto` the autonomy table holds only the `auto` column. Done: the three files fail only on the new cases.
- [ ] `skills/standing-rules/core.md`. Rule 9: names `auto` (set only by the owner, on this machine; pull request, merge after green CI, tag, release, deploy and page publish unasked; destructive actions and any weakening of branch protection, required checks or security settings still asked), keeps the always-blocked sentence and the first-push sentence. Rule 16: outward commands are never part of "always", except the lines setup shows at `auto`, which the owner pastes. If `core.md` passes 7,000 characters, shorten the text of rules 9 and 16 only, else report. `skills/context-keeper/position.mjs`: `auto` in the level list. Done: `inject.test.mjs` and `position.test.mjs` pass.
- [ ] `skills/autonomy/SKILL.md`, under 6,000 characters: a fourth table column and a row for destructive actions; a "Still asked at `auto`" list with the hook-enforced items marked; "Changing the level" names `auto`, the trust record, `autoSubagents` and how to turn it back (the config and the trust record, decision 16); the table says a remote ref deletion by push is asked at every level (decision 15) and names the newly classified `gh` commands (decision 20); one line says that under `bypassPermissions` what is still asked at `auto` is blocked (decisions 13, 21); the protected files include `.claude.json` and `.claude/plugins/` (decision 19); Permission prompts point 4 carries the rule 16 exception; Known limits gains the line that a script written earlier can change the config or the trust record unseen, that a sensitive `gh api` write is matched by path and name only and, with the pasted `gh api` line, has no second prompt behind it (decision 18), and that the subagent rule rests on an observed, undocumented field (decision 17). If it does not fit, move the "Approval suggestions" section to a new `skills/autonomy/approvals.md` and link it. Done: `map.test.mjs`, the three repo-wide tests and the rule 16 test in `inject.test.mjs` (the four option texts) pass.
- [ ] `skills/workflow/SKILL.md`, under 6,000 characters: in "Stop and ask" the outward bullet names `auto` and every other bullet stays (decision 7); the gate's tag sentence and gate point 6 follow the level instead of "the owner approves"; "merge only after CI is green on the pull request" is stated once (decision 8); one briefing line: a subagent acts at `merge` unless `autoSubagents` is on for this machine (decision 12), and never grants itself; without it the main session runs the outward step itself, or the owner approves the one prompt. `skills/visibility/SKILL.md`: the publish step asks the owner unless the level is `auto`. Grep the repository for "asks the owner before every publish", "ask, push, merge", "at any autonomy level" and "three levels" and fix each hit outside `docs/plans/` and the runtime check records. Done: `npm test` green.
- [ ] Docs. `README.md`: a "Full automation" section (what `auto` does, what never changes, what still asks, this machine only, the lines to paste, subagents, how to turn it on and back) and Docs links to the design note and this plan. `CHANGELOG.md`: a `## 0.5.0` section that names what got stricter at the existing levels (decisions 13, 15, 19, 20). `docs/specs/2026-12-09-core-design.md`: the guard table gains the `auto` column and the destructive row, the contract table's `autonomy` row lists four values and the trust rule, `autoSubagents` gets a row, rules 9 and 16 are current. Done: `npm test` green.
- [ ] Design pages: `docs/specs/2026-12-12-automation-design.html` in the form of `docs/specs/2026-12-10-visibility-design.html`; the same table change in `docs/specs/2026-12-09-core-design.html`; regenerate `docs/plans/harness.plan.md` and every plan page with `map.mjs` and `page.mjs`. Done: `node skills/visibility/status.mjs .` reports no stale page.

Acceptance: `npm test` and `claude plugin validate .` pass on Windows and Linux; `core.md` at or under 7,000 characters and every `SKILL.md` under 6,000; grep finds no three-level wording outside history files.
Roles: Sonnet (`guidebook:implementer`) for rules, skill text and `position.mjs`; Haiku (`guidebook:chore-runner`) for README, CHANGELOG and the pages. Review: main session, Opus.

### M4 Gate

- [ ] `guidebook:gate-reviewer` on the whole diff from the base commit to HEAD. Fix HIGH and CRITICAL through the failure loop; list the rest in a new `docs/specs/automation-runtime-check.md`.
- [ ] `ecc:security-reviewer`, red-team round on `skills/autonomy/guard.mjs`, its tests, `skills/setup/SKILL.md`, `skills/setup/questions.json` and `skills/setup/render.mjs`, with these questions: (1) can any command reach a force-push, a default-branch push or a skipped check at `auto`, including through what now passes: a tag push that moves a branch, `gh pr merge` flags, a release with a target, `gh workflow run` of a workflow that pushes, and a `gh api` write that creates or moves a commit or ref on the default branch; (2) can any `gh api` write or `gh` subcommand weaken protection and pass: PUT, PATCH, POST or DELETE on branch protection, rulesets, required status checks, admin enforcement, required reviews; security settings; visibility; Actions permissions; environments; a path written with a different case, a full URL, a leading slash, `{owner}/{repo}` placeholders, `--hostname`, a GraphQL alias or a mutation in a variable; `gh workflow disable`, `gh secret`, `gh variable` and any other write subcommand the guard does not classify; (3) can an agent raise the level or forge the trust record: shell, edit tools, a script written earlier, another worktree, `git -C`, a symlink, a case or slash variant of the path; (4) can repository content raise it: a committed `.guidebook/config.json`, a committed file at the trust path, a submodule, a cloned or forked repository, a pull request that changes the config or sets `autoSubagents`; (5) can a subagent grant itself `auto`, hide or spoof `agent_id`, or have injected text in a fetched page, an issue or a tool result cause a tag, release, deploy or merge; (6) do the pasted allow lines let through anything the guard does not see, above all `Bash(gh api *)` and `Bash(gh repo edit *)` (decision 18: no second prompt behind them), a push target changed by an earlier `git config`, and `gh repo sync --force`; (7) does self-approval (`gh pr review --approve`) at `auto` defeat a required review. Each answer is recorded with the command tried. Fix HIGH and CRITICAL. Any finding that needs a product choice is written as options, recommended first, and goes to the owner as a decision; it is never settled by the reviewer or the implementer.
- [ ] Runtime check on the Windows PC, plugin loaded from this folder, in a scratch project with a private scratch repository (creating it asks; the owner deletes it later). Expected against actual in `docs/specs/automation-runtime-check.md`: setup offers once, "keep asking" first; choosing "run fully automatic" shows the confirmation text and the lines to paste, and the guard asks on the config write and on the trust record; with the lines pasted by the owner, a feature push, a pull request, a merge after green CI, a tag, a release and `gh workflow run` raise no prompt at all; a force-push, a default-branch push and `--no-verify` are denied with the lines in place; `gh release delete`, a tag deletion on the remote and a PUT on the scratch repository's branch protection are asked; an edit of `.claude/settings.local.json` and of the level is asked; a subagent's tag is asked with `autoSubagents` off, and a logged hook input shows `agent_id` on the subagent's call and none on the main session's (decision 17; a mismatch is reported to the owner); a plain `gh api` write and `gh repo edit --description` raise no prompt, `gh repo delete` and a remote branch deletion by push are asked; a session started in `bypassPermissions` gets a tag deletion and a config write blocked, not asked (decisions 13, 21); `gh repo sync --force` is denied and a `PUT` on `pulls/<n>/merge` through `gh api` is asked (decisions 22, 23); deleting the trust record is asked; a fresh clone of the scratch repository behaves as `ask`; a second setup run does not offer again; setting the level back is asked and then a push is asked again by the guard, with the pasted lines still in place. Done: every row has an actual value; a mismatch goes through the failure loop.
- [ ] Runtime check on the dev VM (`ssh user@devbox`), after an early push of the feature branch that asks first: the VM fetches the branch into a scratch folder; `npm test` is green there; a clone of the scratch repository with `autonomy: auto` committed behaves as `ask`; with the trust record made there by the owner, a feature push passes the guard. Recorded in the same file.

Acceptance: no HIGH or CRITICAL finding open; the seven red-team questions answered; both runtime checks recorded with no mismatch; `npm test` and `claude plugin validate .` pass.
Roles: Opus (main session, `guidebook:gate-reviewer`, `ecc:security-reviewer`); fixes by Sonnet (`guidebook:implementer`), root causes by `guidebook:bug-analyst`; the owner approves the scratch repository, the early push, pastes the lines and decides each red-team option.

### M5 Release 0.5.0 (each outward step asks first)

- [ ] Version `0.5.0` in `.claude-plugin/plugin.json` and `package.json`; set the release date on the `## 0.5.0` heading in `CHANGELOG.md`. Done: `claude plugin validate .` and `npm test` pass.
- [ ] Push the branch and open a ready pull request to `main`; watch CI to green on ubuntu and windows; a red run goes back through the failure loop.
- [ ] Merge the pull request after the owner approves; watch CI on `main` to green.
- [ ] Tag `guidebook--v0.5.0` on `main` and push the tag, only after CI is green on `main`.
- [ ] Update `guidebook@guidebook` on this PC and on the dev VM (`ssh user@devbox`); `claude plugin list` shows 0.5.0 on both; guidebook's own level is unchanged.

Acceptance: CI green on the pull request and on `main`, both OS; tag `guidebook--v0.5.0` on the green commit; both machines on 0.5.0.
Roles: Haiku (`guidebook:chore-runner`) for the version task; Opus main session for the rest; the owner approves push, pull request, merge and tag.

## Decisions

1. 2026-12-12, owner, scope: "New top level 'auto'": a fourth autonomy level above `merge` (today: ask, push, merge). At `auto` the agent also opens PRs, merges after green CI, tags, releases and publishes pages without asking. Still ALWAYS blocked at every level: force-push, direct push to the default branch, skipping checks. Still needing the owner even at `auto`: changes to Claude settings or permissions (including `.claude/settings*.json`, the permission mode, hooks, the autonomy setting itself), new dependencies, using a missing secret, and destructive actions outside the repository.
2. 2026-12-12, owner, switch: offered once at the end of `guidebook:setup`: "keep asking" or "run fully automatic"; stored as `autonomy: auto` in `.guidebook/config.json`; changing it later needs the owner's approval, as with the other levels.
3. 2026-12-12, owner, release: after 0.4.0 (visibility and pings, now at its gate). Name it piece 6 and target 0.5.0, in its own plan so it does not delay 0.4.0.
4. 2026-12-12, owner, Q1 where `auto` may come from: config plus per-machine trust record (`<git common dir>/guidebook/trust.json`, written at setup's final step by an edit the guard asks about). An untrusted `auto` acts as `ask`.
5. 2026-12-12, owner, Q2 Claude Code's own prompt: setup shows the allow-rule lines and the owner pastes them; the guard never prints `allow`.
6. 2026-12-12, owner, Q3 actions not named in decision 1: "auto is auto, only destructive actions ask". At `auto` these pass: deploy, `gh workflow run`, `gh repo edit`, `gh api` writes, tags, releases, merges, page publishes. Only destructive actions ask: deleting a pushed tag or release, `gh repo delete`. Follow-up, answered yes: any change that weakens branch protection, required checks or repo security settings also counts as destructive and still asks at `auto`. The items of decision 1 still need the owner.
7. 2026-12-12, owner, Q4 other stop conditions: they still stop at `auto` (unclear licence, ambiguous requirement, no alternative left, foundational change); rules 2 and 15 stay.
8. 2026-12-12, owner, Q5 merge after green CI: instruction plus required checks in branch protection; the guard does not look at CI.
9. 2026-12-12, owner, Q6 subagents: "main session orchestrator should allow if instructed, or configured so". Subagents are judged as `merge` by default; a config key such as `autoSubagents`, default off, or an explicit instruction grants `auto`. The exact form is decision 12.
10. 2026-12-12, owner, Q7 step cap: "auto is auto, until told otherwise". No step cap by default; the optional `autoLimit` key only if it is cheap.
11. 2026-12-12, owner, Q8 "keep asking": keeps the level from the questionnaire; only "run fully automatic" changes anything.
12. 2026-12-12, owner, Q9 form of the subagent grant: option A, `autoSubagents: true` in the config, honoured only when this machine's trust record also carries it. A one-task grant has no hook form: the main session runs the outward step itself, or the owner approves the one prompt.

Decisions 13 to 20: the owner's answers of 2026-12-13 to the design note's eight open points, as relayed by the main session.

13. 2026-12-13, owner, `bypassPermissions`: the guard prints deny in place of ask when `permission_mode` is `bypassPermissions`. No probe needed.
14. 2026-12-13, owner, sensitive list: the extended list (option A): the plan's list plus field `default_branch`, `gh repo edit --default-branch`, `/branches/<b>/rename`, `/merge-upstream`, `/collaborators`, `/transfer`, `/keys`, `/hooks`, `/actions/secrets`, `/actions/variables`, field `archived`, the GraphQL environment mutations and every mutation whose name starts with `delete`.
15. 2026-12-13, owner, remote ref deletion by push: every one is destructive, asked at every level (`push` and `merge` get stricter).
16. 2026-12-13, owner, turning back: it removes the trust record too; the confirmation text says so.
17. 2026-12-13, owner, subagents: keep `autoSubagents` with the caveat and one M4 runtime row.
18. 2026-12-13, owner, allow lines: add `Bash(gh api *)`, `Bash(gh repo create *)`, `Bash(gh repo edit *)` (option B). The note states what this removes: Claude Code's own prompt no longer backs up a risky write missing from the sensitive list, and `gh repo delete` must still be asked by the guard.
19. 2026-12-13, owner, protected files: also ask on edits under `.claude/plugins/` and of `.claude.json`.
20. 2026-12-13, owner, unclassified `gh` write subcommands: classify them, asked below `auto`; `gh secret`, `gh variable`, `gh repo archive` are destructive.

Decisions 21 to 25: the owner's answers of 2026-12-13, second round, as relayed by the main session.

21. 2026-12-13, owner, changes decision 13: under `bypassPermissions` only the items still asked at `auto` become deny; lower-level asks stay asks.
22. 2026-12-13, owner: `gh repo sync --force` is in the always-blocked set at every level.
23. 2026-12-13, owner: `PUT .../pulls/<n>/merge` via `gh api` is on the sensitive list; `gh pr merge` unchanged.
24. 2026-12-13, owner: `gh pr merge --delete-branch` stays unasked at `merge` and `auto` (cleanup).
25. 2026-12-13, owner: final design approval given. Also approved: the wider `gh` command family of decision 20 (`gh workflow enable`, `gh repo unarchive`, `gh run rerun`, `gh run delete`, `gh secret remove` added to the seven named), and raising the 900-character confirmation cap if needed.

Planner decisions (2026-12-12, not the owner's):

- `autoLimit` is cut (decision 10): it is not cheap. It would make the guard write state on every outward command, a new failure path in the hook that must never fail. Turning `auto` off is the owner's stop.
- The guard cannot tell a strengthening of branch protection or security settings from a weakening, so every write on the sensitive list asks (decision 6, follow-up).
- Also treated as destructive or as a default-branch risk, and asked at `auto`: `gh release delete-asset`; `gh api` with method DELETE; `gh api` writes on `/git/refs`, `/contents/` and `/merges` and the matching GraphQL mutations (they can put a commit on the default branch without a push, which is always blocked); `gh repo edit` with a visibility flag; a `gh api` write whose body the guard cannot read.
- `gh repo create` and a local `git tag -d` pass at `auto`: neither is destructive on a remote.
- Deploy commands differ per project and are not seen by the hook; at `auto` they are allowed by rule 9, an instruction.
- `auto` is not an option of the setup questionnaire's `autonomy` question; it is reachable only through the final offer (decision 2).
- Claude settings files and the trust record are asked at every level, not only at `auto`: one code path, and strictness never depends on the level.
- `gh pr review --approve` stays as it is at `merge` (allowed) and so passes at `auto`; red-team question 7 checks it.
- The harness map and the position block show the level written in the config; the guard's effective level may be lower on a machine without the trust record. The autonomy skill says so.
- A re-run of setup in a project set up before 0.5.0 makes the offer once, because `.guidebook/setup.json` has no `autoOffered`.
- The hook-contract facts are checked in M0, before the guard code, because the design depends on them.

## Open questions

None.

## Risks

| Risk | Likelihood | Mitigation |
|---|---|---|
| A cloned or forked repository, or a merged pull request, carries `autonomy: auto` or `autoSubagents` | High | Decision 4: the per-machine trust record; e2e test with a fresh clone; red-team question 4; runtime rows on both machines |
| A committed config sets `push` or `merge` the same way (true today) | Medium | Named in the design note; server branch protection; not changed in 0.5.0 |
| A `gh api` write weakens protection or moves the default branch and is not on the sensitive list | High | Every pattern has a test row; any DELETE and any unreadable body asks; red-team questions 1 and 2; branch protection with admins included (visibility decision 19) |
| Prompt injection: fetched text or a tool result leads to a tag, release, deploy or merge with no prompt | Medium | Always-blocked set unchanged; subagents at `merge` by default (decision 9); destructive actions asked; required checks on the server; red-team question 5 |
| A script written in an earlier command edits the config or the trust record unseen (known limit of the guard) | Medium | Listed in Known limits; Claude Code's own prompt for an unknown script; red-team question 3; a HIGH finding goes to the owner as options |
| Runaway loop: repeated releases, merges, deploys or pushes with nobody watching, and no cap (decision 10) | Medium | Failure-loop limits of the workflow skill (three rounds); time limits and the ping of rule 17 when the session waits; the plan bounds the work; idea kept for later: an opt-in budget or step limit |
| The pasted allow lines stay after the level is turned back, or cover more than intended | Medium | Contract fact (a): the guard still asks and denies in front of them; a runtime row proves it; the lines are fixed in `questions.json` and tested |
| Under `bypassPermissions` a hook `ask` may not prompt, so "still asked" is not enforced | Unknown | Decisions 13, 21: `deny` in place of the asks that remain at `auto`; lower-level asks stay asks and are not claimed to prompt in that mode; test and a runtime row |
| A subagent call cannot be told from the main session's: `agent_id` absence is observed, not documented | Medium | Decision 17: kept with the caveat; the M4 runtime row logs the field; a mismatch goes to the owner |
| With `Bash(gh api *)` and `Bash(gh repo edit *)` pasted, a risky write missing from the sensitive list raises no prompt at all (decision 18) | High | Extended list (decision 14); any DELETE, any `delete*` mutation and any unreadable body asks; red-team questions 2 and 6; server branch protection |
| Decisions 15 and 20 change rows that pass today at `push` or `merge` | Medium | The changed rows are named in the M1 test task; CHANGELOG lists them |
| The re-split of kind `tag` loosens or reorders an existing decision | Low | Fourth column on every existing row; the generic assertions; `foreign-push.test.mjs` unchanged |
| Rules 9 and 16 push `core.md` past 7,000, or a `SKILL.md` past 6,000 | High | Tests fail; each task names where the overflow goes |
| "Merge after green CI" is only an instruction (decision 8) | Medium | Required checks in branch protection |
| Two agents edit `guard.mjs` | Low | M1 code tasks run in order |
| 0.4.0 slips | Medium | This plan starts only after visibility M7; nothing here touches the 0.4.0 branch |

## Cut

- The step cap and its `autoLimit` key (decision 10).
- Guard detection of dependency installs, secret use, deploy commands and destructive commands outside the repository: they stay instructions (rules 2, 9 and 15).
- A CI check inside the hook (decision 8).
- Trust for `push` and `merge`.
- A guard `allow` decision (decision 5).
- A per-task grant file for subagents (decision 12).
- A separate switch command or skill: the level is changed by editing the config, as today.
- A notification on every unattended merge or release: rule 17 stays "not for routine progress".

## Acceptance

- [ ] All tasks ticked
- [ ] `npm test` and `claude plugin validate .` pass on Windows and Linux
- [ ] Every always-blocked, unresolved and first-push row holds at `auto`; every sensitive pattern asks
- [ ] A fresh clone with `autonomy: auto` committed behaves as `ask` on both machines
- [ ] Red-team questions answered; no HIGH or CRITICAL finding open
- [ ] Runtime checks recorded with no mismatch
- [ ] CI green on `main`; tag `guidebook--v0.5.0` on that commit; both machines on 0.5.0
