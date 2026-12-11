# Guidebook approval suggestions: design and build plan

> Plan artifact · ECC plan flow · design in this file · owner's request and answers 2026-12-10 · branch `feat/approval-suggestions` · release 0.3.1

Goal: after the owner approves the same kind of command 10 times in a row, and at every 10 after that, the agent offers once to make it permanent, or to stop being asked about that kind. The owner's request: "update plugin skills and rules in a way, that after 10 consecutive confirms (and every 10 later on) for the same/similar script an option or suggestion would to update approval/config file either via button click or manually for the user; or to ignore such proposals for the type of command/execution request - that way it stays organic and adaptive if not disabled by the user".

Constraints: Node ES modules, zero npm dependencies, Windows and Linux, `node --test`. The hook records and suggests only: it never emits a permission decision or `updatedPermissions`, and neither it nor the agent writes permission settings (rule 16). One folder: `skills/autonomy/`. Base commit for the gate: `9ad1322`.

## Design

- One script, `skills/autonomy/approvals.mjs`, three modes: `request` (PermissionRequest hook), `done` (PostToolUse hook), `mute "<key>"` (run by the agent). Exported pure functions take the state, the hook input and a clock; `main(argv)` runs only as the entry point. Every mode exits 0 and prints nothing on any error.
- State: `<git common dir>/guidebook/approvals.json`, `{"counts":{key:n},"pending":{key:{hash,at,paste}},"muted":[key]}`. Per machine, per project, not committed, shared by worktrees. Written to a temp file, then renamed. A missing or malformed file reads as empty. Outside a git repository the script does nothing.
- Key: `tool_name` plus the `ruleContent` of the first allow `addRules` entry in `permission_suggestions`. Without one: `tool_name` plus the first two words of the command (Bash, PowerShell) or the file's directory relative to the project (Edit, Write, MultiEdit, NotebookEdit). Keys are cut to 80 printable characters with no quotes, backticks or newlines.
- Match: `pending` holds a SHA-256 of `tool_name` and `tool_input`, never the input itself. PermissionRequest carries no `tool_use_id`, so a PostToolUse with the same hash means the owner approved.
- Consecutive: a pending entry older than 10 minutes, or replaced by a new PermissionRequest for the same key, counts as a denial and sets that key's count to 0. An answer given after 10 minutes therefore also resets.
- Switch: `approvalSuggest` in `.guidebook/config.json`, a whole number, default 10, 0 is off (nothing is recorded). Any other value reads as 10. The guard already asks before that file changes.
- Not recorded: a command the guard would ask about or block (import the classifier from `guard.mjs`, do not copy it), and any write to `.guidebook/config.json`. Also never recorded, checked in `approvals.mjs` itself: network and outward commands, commands naming a path outside the project root, and edits outside it (see Planner decisions). Outward commands are never offered an "always" answer (rule 16).
- Trigger: when a key's count reaches a multiple of `approvalSuggest` and the key is not muted, `done` prints `additionalContext` with the count, the key, the rule line (for example `"Bash(npm test *)"`), the file to paste it into (`.claude/settings.local.json`, `permissions.allow`) and the mute command with the plugin's absolute path. The Edit and Write fallback key has no rule line: the offer names the dialog only.
- The agent then asks once, only when rule 16's test holds (inside the project folder, no remote), with four buttons: "I'll pick 'don't ask again' next time", "Show me the line to paste", "Not now", "Never suggest for this". The last runs `node <plugin>/skills/autonomy/approvals.mjs mute "<key>"`, which writes only the state file. "Not now" does nothing; the next offer comes at the next multiple.
- Subagents: their approvals count the same. The context tells a subagent to pass the suggestion up in its report; the main session asks.

| Hook | Matcher | Command | Reads | Writes | Prints |
|---|---|---|---|---|---|
| PermissionRequest | `Bash\|PowerShell\|Edit\|Write\|MultiEdit\|NotebookEdit` | `approvals.mjs request` | `tool_name`, `tool_input`, `permission_suggestions`, `cwd` | `pending`, a reset on a denial | nothing |
| PostToolUse | same | `approvals.mjs done` | `tool_name`, `tool_input`, `cwd`, `agent_id` | `counts`, clears `pending` | `additionalContext` at a multiple, else nothing |

## Tasks

### M1 Script

- [x] Tests first: `skills/autonomy/tests/approvals.test.mjs`, projects built in `os.tmpdir()` with a real `git init`, an injected clock. Cases: `request` records a pending hash and no raw input; a matching `done` raises the count by 1 and clears the pending entry; a non-matching `done` changes nothing; key from `permission_suggestions`, and each fallback (Bash, PowerShell, Edit, Write); a pending entry past 10 minutes resets the count; a second `request` for the same key while one is pending resets it; context is printed at N and 2N and not at N+1; `approvalSuggest` 3 triggers at 3; 0 records nothing and prints nothing; a bad value reads as 10; a muted key counts but prints nothing; `mute` adds the key once; malformed and missing state files read as empty and are repaired on the next write; outside a git repository every mode exits 0, prints nothing and writes nothing; two worktrees share one state file; a command the guard asks about or blocks is not recorded; a key with a newline, quote or backtick is cleaned; stdout of `request` is always empty and no output of any mode contains `decision`, `updatedPermissions` or `permissionDecision`; the state file never contains the command text beyond the key. Done: the file fails only because `approvals.mjs` is missing.
- [x] `skills/autonomy/approvals.mjs` per the Design: git common dir through `execFileSync('git', ['rev-parse', '--git-common-dir'])` with a timeout and `windowsHide: true`, mirroring `gitContext` in `skills/autonomy/guard.mjs`; config read mirroring `readConfig` in `skills/context-keeper/position.mjs`; export the classifier from `guard.mjs` if it is not exported yet. Done: `approvals.test.mjs` passes and `npm test` is green.

Acceptance: `npm test` green on Windows; `guard.mjs` behaviour unchanged (its three test files pass untouched).
Roles: Sonnet (`guidebook:implementer`). Review: main session, Opus, reads the diff.

### M2 Hooks, rule and docs

- [x] Tests first, then the file: `tests/hooks.test.mjs` expects five events (adds `PermissionRequest`, `PostToolUse`), five commands, the description "Guidebook: standing rules, autonomy guard and approval suggestions", `approvals.mjs" request` and `approvals.mjs" done` at the ends of the two new commands, both new matchers equal to the PreToolUse matcher, one entry per event, timeout 10. Then `hooks/hooks.json` gets the two entries. Done: `tests/hooks.test.mjs` passes.
- [x] `docs/specs/hook-contracts.md`: sections `PermissionRequest` and `PostToolUse` with the stdin fields from the Design table, the stdout guidebook uses (none; `additionalContext`), the statement that guidebook never emits `decision` or `updatedPermissions`, and the two unconfirmed points (PostToolUse after a failed command; the desktop app's dialog). Done: `npm test` green.
- [x] Rule 16, test first: in `skills/standing-rules/tests/inject.test.mjs` assert rule 16 names the four-option offer and still forbids approving a prompt and editing permission settings; then in `skills/standing-rules/core.md` keep the first-time ask and add wording for: when the approvals hook reports repeated approvals, offer once with its four options; a subagent passes the report up (decision 5). Done: `inject.test.mjs` passes, rules text at or under 7,000 characters, still 16 rules.
- [x] `skills/autonomy/SKILL.md`, section "Permission prompts": point 1 follows rule 16's new wording; add the four buttons with what each does, the mute command, the `approvalSuggest` key (default 10, 0 off) and where the state lives. Done: `tests/frontmatter.test.mjs`, `tests/references.test.mjs`, `tests/no-duplicate-rules.test.mjs` pass; file under 6,000 characters.
- [x] `README.md`, section "Fewer permission prompts": what the owner sees after 10 approvals, the four choices, the line to paste and its file, how to switch it off; add `approvalSuggest` wherever the README lists config keys. `docs/specs/2026-12-09-core-design.md`: an `approvalSuggest` row in the project contract table. `docs/plans/core.plan.md`: one dated line under `## Decisions` pointing to this plan. Done: `npm test` green.
- [x] `CHANGELOG.md`: a `## 0.3.1` section (approval suggestions, two hooks, the config key, rule 16 wording). Version `0.3.1` in `package.json` and `.claude-plugin/plugin.json`. Done: `npm test` and `claude plugin validate .` pass.

Acceptance: `npm test` and `claude plugin validate .` pass on Windows; a session loaded with `claude --plugin-dir .` lists five guidebook hooks.
Roles: Sonnet (`guidebook:implementer`) for the first and third tasks; Haiku (`guidebook:chore-runner`) for the rest. Review: main session, Opus.

### M3 Gate

- [x] `guidebook:gate-reviewer` on the whole diff from `9ad1322` to HEAD. Fix HIGH and CRITICAL through the failure loop; list the rest in `docs/specs/approvals-runtime-check.md`.
- [x] `ecc:security-reviewer` on `skills/autonomy/approvals.mjs` and `hooks/hooks.json`: command text reaching the agent's context through the key (prompt injection), the state file path, secrets in the state file, any path by which the hook or the mute command could decide a prompt or change permission settings, behaviour under a hostile or huge state file. Fix HIGH and CRITICAL.
- [x] Runtime check in a real session, plugin loaded from this folder, scratch project with `approvalSuggest` set to 3 by the owner. Record expected against actual in `docs/specs/approvals-runtime-check.md`: PermissionRequest fires and its stdin has `permission_suggestions`; three approvals of one command give the suggestion with the four buttons and the exact rule line; a denial resets the count; "Never suggest for this" runs the mute command and the sixth approval is silent; `approvalSuggest` 0 is silent; whether PostToolUse fires for an approved command that exits non-zero; the same run in the desktop app's Code tab; no change to any `.claude/settings*.json` file by the agent or the hook.

Acceptance: no HIGH or CRITICAL finding open; the runtime check recorded with no mismatch, or each mismatch fixed and re-run; `npm test` and `claude plugin validate .` pass.
Roles: Opus (main session, `guidebook:gate-reviewer`, `ecc:security-reviewer`); fixes by Sonnet (`guidebook:implementer`).

### M4 Release and install (each outward step asks first)

- [x] Set the release date on the `## 0.3.1` heading in `CHANGELOG.md`; push `feat/approval-suggestions` and open a ready pull request to `main`; watch CI to green on ubuntu and windows; a red run goes back through the failure loop.
- [x] Merge the pull request after the owner approves; watch CI on `main` to green.
- [x] Tag `guidebook--v0.3.1` on `main` and push the tag, only after CI is green on `main`.
- [x] Update `guidebook@guidebook` on this PC and on the dev VM (`ssh user@devbox`); `claude plugin list` shows 0.3.1 on both.
- [x] Rebase `feat/visibility` on `main` locally (no force-push; if the branch is already pushed, stop and ask the owner); `npm test` green on it.

Acceptance: CI green on the pull request and on `main`, both OS; tag `guidebook--v0.3.1` on the green commit; both machines report 0.3.1; `feat/visibility` contains the 0.3.1 commit.
Roles: Opus main session; the owner approves push, pull request, merge and tag.

## Decisions

1. 2026-12-10, owner, offer: "Dialog click + paste line (Recommended)". Buttons: "I'll pick 'don't ask again' next time" (Claude Code's own dialog then saves it), "Show me the line to paste" (exact allow rule for `.claude/settings.local.json`), "Not now", "Never suggest for this". Nothing is written to permission settings by the agent.
2. 2026-12-10, owner, state: "Per machine, per project (Recommended)". In the project's git common dir, not committed, shared by its worktrees.
3. 2026-12-10, owner, switch: "Config key, default on, 10 (Recommended)". `approvalSuggest` in `.guidebook/config.json`: a number, default 10, 0 switches it off; the guard asks before that file changes.
4. 2026-12-10, owner, when: "Own branch, 0.3.1 first (Recommended)".
6. 2026-12-10, owner, after the runtime check (three cases seen live, others covered by unit tests only, see `docs/specs/approvals-runtime-check.md`): "Yes, release".
5. 2026-12-10, owner, first ask: "Keep both". Rule 16 keeps the first-time ask for "always allow" and adds the offer at every multiple of `approvalSuggest`.
7. 2026-12-11, release record, as reported by the main session (no owner quote on file): the repository went public under the same name, with its history rewritten to generic names and an MIT licence; the old private repository is kept as `guidebook-archive`. 0.3.1 was merged in the old repository (PR 4); CI there never ran on `main` because of a billing block. In the new public repository CI passed on `main` after the licence pull request (PR 1) merged, and `guidebook--v0.3.1` is tagged on that merge commit. Both machines show 0.3.1. `feat/visibility` is rebased onto the licence commit; `npm test`: 1480 pass.

Planner decisions (2026-12-10, not the owner's):

- Key, matching by hash, the 10 minute denial window and the reset rules are as in the Design. "Similar" means the same rule prefix, not a fuzzy match.
- Commands the guard asks about or blocks are never recorded. The guard passes some outward commands, so `approvals.mjs` also skips: (a) network commands (curl, wget, ssh, scp, sftp, ftp, nc, rsync with a host:, Invoke-WebRequest, iwr, Invoke-RestMethod, irm, git fetch, pull, push, clone, ls-remote and remote, npm, pnpm and yarn publish, docker push, pull and login, and any `gh`); (b) a Bash or PowerShell command naming a path outside the project root (a `..` that leaves it, an absolute path not under it, `~`, `$HOME`); (c) Edit, Write, MultiEdit or NotebookEdit on a file outside the root.
- A key holding a word with `=`, or bearer, token, secret, password, passwd, apikey, api_key, authorization, or 24 or more base64 or hex-like characters, is never recorded; fallback keys drop words with `=`. The paste line is offered only when the key is Claude Code's own suggestion unchanged (`pending` keeps a `paste` flag). Mutes keep the newest 200. Stdin over 1 MB is ignored.
- The four option names live in `guidebook:autonomy`; rule 16 points to them, to keep the subagent context under its 3,000-character test cap; the M2 rule 16 test checks `autonomy/SKILL.md` for them.
- The Edit and Write fallback key gets no paste line, because the path rule syntax is not confirmed.
- A subagent passes the suggestion up in its report; there is no queue in the state file.
- One script serves both hook events and the mute command; hook timeout stays 10.
- The hooks description becomes "Guidebook: standing rules, autonomy guard and approval suggestions".

Cut: fuzzy similarity; a count or reset command for the owner; a queue that holds a subagent's suggestion for the main session; validation of `approvalSuggest` in `guidebook:setup`; a setup question for the key; any use of `updatedPermissions`.

## Risks

| Risk | Likelihood | Mitigation |
|---|---|---|
| PostToolUse does not fire for an approved command that fails, so the approval reads as a denial | Medium | Checked in M3; if so, add `PostToolUseFailure` to the same script, as a design change the owner sees |
| Piece 3 (`feat/visibility`) adds its own PostToolUse hook | High | One script per event: piece 3 calls into or wraps the existing entry; decided when it is rebased in M4 |
| Command text steers the agent through the suggestion | Medium | Key cleaned and cut to 80 characters; security review in M3 |
| A guard `ask` prompt reaches PermissionRequest and is counted | Medium | Guard-classified commands are skipped before recording; tested in M1 |
| The desktop app's dialog has no "don't ask again" choice | Medium | Checked in M3; the paste line works in both |
| Two agents write the state file at once | Low | Temp file and rename; a lost count delays the offer by one approval |
| A node start after every tool call slows the session | Low | The script exits before any git call when the tool is not matched or the key is off |

## Acceptance

- [x] All tasks ticked
- [x] `npm test` and `claude plugin validate .` pass on Windows and Linux
- [x] Runtime check recorded with no mismatch
- [x] No HIGH or CRITICAL finding open
- [x] No permission setting written by the hook or the agent
- [x] CI green on `main`; tag `guidebook--v0.3.1` on that commit; both machines on 0.3.1
