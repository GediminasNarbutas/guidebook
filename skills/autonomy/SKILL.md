---
name: autonomy
description: How far the agent may act unasked on git and GitHub (push, pull request, merge, tag, release), what the guard hook blocks, and what to do when it asks or denies. Use before any outward action, or when the guard hook prompts or blocks.
---

# Autonomy

A PreToolUse hook (`guard.mjs`) checks every Bash and PowerShell command. The owner sets the level in `.guidebook/config.json`, key `autonomy`. A missing file, bad JSON or an unknown value means `ask`.

| Action | `ask` (default) | `push` | `merge` |
|---|---|---|---|
| Push a non-default branch; open or update a pull request | owner is asked | allowed | allowed |
| Merge a pull request; approve one | owner is asked | owner is asked | allowed |
| Create, delete or push a tag or release; run a workflow; create, delete or edit a repo; write calls through `gh api` | owner is asked | owner is asked | owner is asked |
| Always blocked (below) | blocked | blocked | blocked |

Local commits, fetch, pull, branch, checkout and read-only `git` and `gh` commands are never touched.

## Always blocked, at every level

- Force-push in any form (`-f`, `--force`, `--force-with-lease`, `--force-if-includes`, a `+` refspec, `--mirror`).
- Pushing to the default branch (`main`, `master`, and whatever `origin/HEAD` names), `git push --all`, deleting the default branch.
- Skipping checks: `--no-verify` or `-n` on `git commit`, `push` or `merge`; `gh pr merge --admin`; `git -c core.hooksPath=...`; `git config core.hooksPath`.

Exception: the first push of a default branch the remote does not have yet (no `refs/remotes/<remote>/<branch>` locally) is asked at every level, not blocked. A force flag still blocks.

## When the guard asks or denies

- Asked: state what you are about to do and why, then let the owner decide in the prompt.
- Denied: stop. Do not rephrase, split, wrap or script the command to get past the guard. Tell the owner what you wanted to do and that they can run it themselves.
- A command that parses as outward but whose target cannot be resolved (for example `git push origin $BRANCH`) is asked.

## Changing the level

Only the owner changes it, by editing `.guidebook/config.json`:

```json
{ "autonomy": "push" }
```

Never edit that file yourself to raise the level.

## Known limits

- Shell aliases, functions and scripts that push internally (`./release.sh`, `npm run deploy`) cannot be seen. Deploy commands are covered by the standing rule on outward actions, not by the hook.
- Commands built at run time (`& $tool push`), piped into a shell, or hidden in a script file are not resolved.
- Text that only mentions a command (`echo "git push"`, a commit message, `grep`) is ignored. A command inside a quoted string passed to an unknown program is asked, never blocked.
- The hook watches Bash and PowerShell only. Editing the config file with another tool is not seen, so the rule above matters.
