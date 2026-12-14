---
name: autonomy
description: How far the agent may act unasked on git and GitHub (push, pull request, merge, tag, release), what the guard hook blocks, and what to do when it asks or denies. Use before any outward action, or when the guard hook prompts or blocks.
---

# Autonomy

A PreToolUse hook (`guard.mjs`) checks Bash, PowerShell and edits of protected files. The owner sets the level in `.guidebook/config.json`, key `autonomy`. A missing file, bad JSON or an unknown value means `ask`.

| Action | `ask` (default) | `push` | `merge` | `auto` |
|---|---|---|---|---|
| Push a non-default branch; open or update a pull request | asked | allowed | allowed | allowed |
| Merge a pull request; approve one | asked | asked | allowed | allowed |
| Tag; release create/edit/upload; run a workflow; repo create or edit; plain `gh api` writes; `gh workflow enable/disable`, `gh repo rename/sync/unarchive`, `gh run cancel/rerun/delete`; deploy, publish a page (instruction) | asked | asked | asked | allowed |
| Destructive: delete a remote ref by push; `gh release delete/delete-asset`; `gh repo delete/archive`; `gh secret`, `gh variable` writes; sensitive `gh repo edit` flags and `gh api` writes | asked | asked | asked | asked |
| Always blocked (below) | blocked | blocked | blocked | blocked |

Local commits, fetch, pull, branch, checkout and read-only commands pass.

## Always blocked, at every level

- Force-push in any form (`-f`, `--force`, `--force-with-lease`, `--force-if-includes`, a `+` refspec, `--mirror`, `gh repo sync --force`).
- Pushing to the default branch (`main`, `master`, and whatever `origin/HEAD` names; without it only those two), `git push --all`, deleting the default branch.
- Skipping checks: `--no-verify` on any git command, or `-n` on `git commit` (on `push` it is a dry run, on `merge` no stat); `gh pr merge --admin`; `git -c core.hooksPath=...`; `git config core.hooksPath`.

Exception: a missing `refs/remotes/<remote>/<branch>` may mean a first push, so it is asked at every level. Another repository is read only for one plain `git -C <path> push`; otherwise a push there is asked, or denied for a default branch. Force still blocks.

## Still asked at `auto`

- Hook: the destructive row, a first push, a command the guard cannot resolve.
- Hook: edits of `.guidebook/config.json`, the trust record, Claude settings, `.claude.json` and `.claude/plugins/`. Running a plugin script with plain `node` is not an edit and passes.
- Instruction: other settings, permissions and hooks, new dependencies, a missing secret, destructive actions outside the repository. Merge only after green CI; required checks back this.

Under `bypassPermissions` only the guard's own asks at `auto` are blocked: the owner then writes the config line and trust record by hand, and removes them to turn `auto` off.

## When the guard asks or denies

- Asked: say what you are about to do and why; the owner decides in the prompt.
- Denied: stop. Do not rephrase, split, wrap or script the command to get past the guard. Tell the owner what you wanted to do; they can run it.

## Changing the level

Only the owner changes it, or approves the change, for example `{ "autonomy": "push" }`. Never raise it yourself, except in setup's offer. Every edit or shell write to the config asks.

`auto` also needs this machine's trust record `<git common dir>/guidebook/trust.json`, `{ "autonomy": "auto" }`; without it `auto` acts as `ask`, though the position block and map show `auto`. `guidebook:setup` offers it once. At `auto` a subagent is judged as `merge` unless `autoSubagents` is `true` in both files. To turn it back, set `ask`, `push` or `merge` and delete the trust record.

## Permission prompts

Claude Code's prompt is separate from the guard. For a command that stays inside the project folder and contacts no remote:

1. Ask the owner once to choose "always allow", or to save the rule themselves. When the approvals hook reports repeated approvals of one prefix, offer the four buttons below once; a subagent passes it up.
2. A script runner rule (`npm run`, `make`) covers whatever the script becomes: save one only for reviewed scripts.
3. Never approve a prompt yourself, edit `.claude` or user settings, change the permission mode or disable a hook.
4. Commands outside the folder, on the network or outward are never part of "always"; they follow the levels above. Exception: the lines setup shows at `auto`, which the owner pastes.
5. For a subagent stopped by a prompt, the main session tells the owner which agent waits, and for what command.
6. Every command that can raise a prompt, a subagent's too, carries a `description`: one plain line, effect first, saying what it does and to what (each effect, for a script).

Buttons ([approvals.md](approvals.md)): "I'll pick 'don't ask again' next time", "Show me the line to paste", "Not now", "Never suggest for this".

## Known limits

- Asked at every level: built by expansion or history, a computed PowerShell call, a code runner without inline code or a script path, a file written and run in one command, a write into `.git/`, a git setting or variable naming a program, a push retargeted earlier in it, a name bound to git or gh, `@args` splats, run-time targets.
- Such a command, or one naming git or gh with a runner, a non-text pipe, `<`, `&` or subshell, is blocked when its text holds a force-push, default-branch push or check skip, quotes included. A split marker (`${b}in`) is asked.
- Not seen: a script written earlier (it can push, or change the config or trust record), an earlier alias, an encoded payload, a custom hooks directory. Server branch protection is the backstop.
- A sensitive `gh api` write is matched by path and name only; with the pasted `gh api` line no second prompt is behind it.
- The subagent rule rests on `agent_id`, observed, not documented.
- Mentions in a plain command (`echo`, a commit message) are ignored.
- Only shells and the four edit tools are watched.
