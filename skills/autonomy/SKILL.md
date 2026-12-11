---
name: autonomy
description: How far the agent may act unasked on git and GitHub (push, pull request, merge, tag, release), what the guard hook blocks, and what to do when it asks or denies. Use before any outward action, or when the guard hook prompts or blocks.
---

# Autonomy

A PreToolUse hook (`guard.mjs`) checks every Bash and PowerShell command, and every edit tool call on `.guidebook/config.json`. The owner sets the level in `.guidebook/config.json`, key `autonomy`. A missing file, bad JSON or an unknown value means `ask`.

| Action | `ask` (default) | `push` | `merge` |
|---|---|---|---|
| Push a non-default branch; open or update a pull request | owner is asked | allowed | allowed |
| Merge a pull request; approve one | owner is asked | owner is asked | allowed |
| Create, delete or push a tag or release; run a workflow; create, delete or edit a repo; write calls through `gh api` | owner is asked | owner is asked | owner is asked |
| Always blocked (below) | blocked | blocked | blocked |

Local commits, fetch, pull, branch, checkout and read-only `git` and `gh` commands are left alone.

## Always blocked, at every level

- Force-push in any form (`-f`, `--force`, `--force-with-lease`, `--force-if-includes`, a `+` refspec, `--mirror`).
- Pushing to the default branch (`main`, `master`, and whatever `origin/HEAD` names), `git push --all`, deleting the default branch.
- Skipping checks: `--no-verify` on any git command, or `-n` on `git commit` (on `push` it is a dry run and on `merge` it means no stat, so those are not blocked); `gh pr merge --admin`; `git -c core.hooksPath=...`; `git config core.hooksPath`.

Exception: the first push of a default branch the remote does not have yet (no `refs/remotes/<remote>/<branch>` locally) is asked at every level, not blocked. A force flag still blocks.

## When the guard asks or denies

- Asked: state what you are about to do and why, then let the owner decide in the prompt.
- Denied: stop. Do not rephrase, split, wrap or script the command to get past the guard. Tell the owner what you wanted to do and that they can run it themselves.

## Changing the level

The autonomy setting itself can only change with the owner's approval. Only the owner changes it, by editing `.guidebook/config.json`:

```json
{ "autonomy": "push" }
```

Never edit that file yourself to raise the level. Any edit or shell write to it makes the guard ask "Changing the autonomy setting needs your approval." at every level.

## Permission prompts

Claude Code's own permission prompt is separate from the guard hook. For a command that reads and writes only inside the project folder and contacts no remote:

1. When the prompt appears or is about to, ask the owner once to choose "always allow" in the prompt. They may instead save the allow rule in the project's `.claude/settings.local.json` themselves. The app then remembers it for this project. When the approvals hook reports repeated approvals of one command prefix, offer once with the four buttons below; a subagent passes it up.
2. Owner-typed examples: `Bash(node --test)` and `Bash(git status)`. A rule for a script runner (`npm run`, `make`) covers whatever the script later becomes, so save one only for reviewed scripts.
3. Never approve a prompt yourself. Never edit `.claude/settings.json`, `.claude/settings.local.json` or user settings, change the permission mode, or disable a hook. The saved answer is the owner's own action.
4. A command that reaches outside the folder, contacts the network or a remote, or is an outward step (push, PR, merge, tag, release, deploy) is never part of an "always" answer. It follows the levels above.
5. When a subagent is stopped by a prompt, the main session tells the owner which agent waits and for what command.
6. Every command that can raise a prompt (Bash, PowerShell, a script file, a guard `ask`) carries a `description` that says what it does and to what: one plain line, effect first, no jargon. A script with several steps names each effect. A bare command is never sent. Subagents follow the same rule. Good: "Run the unit tests for the setup skill". Bad: none, or one that repeats the command.

### Approval suggestions

`approvals.mjs` counts approvals of one command prefix. At 10 and every 10 after, its note gives the count, key, rule line and mute command. Offer once, when the test above holds:

- "I'll pick 'don't ask again' next time": nothing to do.
- "Show me the line to paste": show the rule line for `permissions.allow` in `.claude/settings.local.json`. Never write it.
- "Not now": nothing; the next offer comes at the next multiple.
- "Never suggest for this": run `node "<plugin>/skills/autonomy/approvals.mjs" mute "<key>"` from the note. It writes only the state file.

`approvalSuggest` in `.guidebook/config.json`: whole number, default 10, `0` is off. State: `<git common dir>/guidebook/approvals.json`. The count is of approved prompts as Claude Code reports them, not proof each was the owner's click.

## Known limits

- Unresolved commands are asked at every level: built by expansion or history, a computed PowerShell call, a shell, interpreter, `source` or `iex` without inline code or a plain script path, a name bound to git or gh, `git subtree push`, `send-pack`, `-c remote.<name>.push`, `@args` splats, run-time push targets or graphql queries.
- Such a command, or one naming git or gh with a runner, pipe, redirect, `&` or subshell, is blocked when its text holds a force-push, default-branch push or check skip, quotes included.
- Not seen: a script written in an earlier command and run alone (`./release.sh`), an alias from an earlier command, an encoded payload. Branch protection on the server is the backstop; deploys: rule 9.
- Text that only mentions a command (`echo "git push"`, a commit message, `grep`) in a plain command is ignored.
- The hook watches the shells and the four edit tools. A tool that writes files some other way is not seen, so the rule above matters.
