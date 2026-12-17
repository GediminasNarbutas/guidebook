# Changelog

## Unreleased

Fixed:

- Guard: at autonomy level `push` and above, a push to a feature branch is no longer asked for a `cd` into the repository root that starts the command (`cd <root> && git push origin <branch>`); at `ask` the push itself still asks. The path is read from the raw text, ASCII only, exactly the root; any other `cd` and a second `cd` are denied as unclear and sent back where the push has one of the forms in the next entry, and ask where it has none; `pushd`, `builtin cd`, a `cd` with a variable, a `cd` in a group or after another program, and every PowerShell `cd` are never sent back and always ask. A default-branch push, a force-push and a skipped check stay blocked, and a first push of the default branch behind that `cd` is denied.
- Guard: a command the guard cannot read, with a known clear form, is now denied at every level and sent back to the agent to rework (the text of an ask only reaches the owner). The reason says it is unclear, not always blocked, and names the form, keeping the push's own flags, remote and source:destination: `git -C <path> push <flags> <remote> <branch>` after a `cd` elsewhere or with `--git-dir` (with `HEAD:refs/heads/<branch>` or `<src>:refs/heads/<branch>` where there is no branch); the same two tails for a push here with no branch or `<src>:HEAD`; the branch name written out where it was a variable (never a secret); a plain `sed -i` edit and a local check (`npm test`, `pytest` and the like) as two calls. Only exact push shapes are sent back. Here: no option before `push` (so no `-C` and no `git -c`), no assignment before a command, no loop, at most one refspec. A push here is sent back from PowerShell as from Bash, but not with an assignment (`$b = 'x'`) or a loop (`for`, `foreach`, `while`, `until`, `select`, the word anywhere in the text). In another repository (Bash only) the whole raw text must be ONE literal `cd <path>` (ending in `&&`, `;` or a newline) and then the push, or `git --git-dir=<path> push ...` alone, with a path that does not start with `-`, go back up after a named folder, or hold a `worktrees` folder (a leading `../` is fine); a variable there asks. Flags only `-u`, `--set-upstream`, `-q`, `--quiet`, `-v`, `--verbose`; a literal plain remote name first; a variable only in the refspec with no `://`, `@` or `=`, and not beside a destination left to `HEAD`. Everything else (any other flag, `--repo`, a URL, a bare `git push`, `||`, `|`, `&`, an assignment, a push with other programs around it) asks as before, as do nested pushes, texts with `<<`, a command in which anything else needs the owner (a tag, release, merge, destructive or approval command, a first push) and every command without a clear form. A send-back never hides a write to a guarded file, which is asked, and under `bypassPermissions` the check at `auto` does not bring a dropped send-back back. The `sed -i` split also keeps asking for the setup and config files a check reads (`tsconfig*.json`, `.env*`, `*.setup.*`, `.pnp.cjs`, `rust-toolchain*`, `GNUmakefile`, `turbo.json` and more), tested against the edited files, not the sed script. A block for a command the guard cannot resolve now starts with "Always blocked:".

## 0.6.1 - 2026-12-15

- A lesson whose content, as committed, the lessons checker rejects may be removed, but only after your recorded decision that cites it; its number is never reused and the text stays in git history. The gate reviewer reports a lesson removed or rewritten (its Status line excepted) without that decision as HIGH.

Fixed:

- Guard: in Bash, a plain `sed -i` on project files (literal `s`, `d` and `p` commands) no longer asks as if it ran the file it edits, alone or beside commands that only read, `cd` in the project and `git add` or `commit`. With any other program in the same command it is still asked.
- Guard: combined in-place flags such as `sed -Ei` are judged like `sed -i`.
- Guard: `*`, `?`, `[` and similar characters in inline `node -e` or `python -c` code that only computes or reads a file are no longer read as shell wildcards. With such a character, code that can start a program, write a file or load another module is still asked.
- Guard: on macOS both exemptions are off, so a `sed -i` edit and inline code with such characters keep asking there.

## 0.6.0 - 2026-12-14

- Learning skill `guidebook:learning`: a project keeps lessons in `docs/LESSONS.md`; a lesson becomes rule text only after your recorded decision, through a pull request and the gate.
- `skills/learning/lessons.mjs`: a read-only checker of the lessons file (any extra line inside a lesson is a format error), the next lesson number, and a flag for text that names a safeguard. Without `decisionsPath`, closed lessons are read from the plan and every `*.plan.md` beside it; one that cannot be read gives a warning, and a lesson number has at most 5 digits.
- `tests/safeguards.test.mjs` pins the safeguard rules, the autonomy skill's always-blocked list and the guard hook entry.
- Reminder hook `skills/learning/remind.mjs` (PostToolUse, Bash and PowerShell) after a milestone or blocked commit. Config key `lessonRemind`, default `true`; `false` turns it off.
- Rule 13 names lessons. The gate reviewer reports a rule text change as HIGH unless a decision of yours covers it; the decision cites its lesson when the change came from one.
- Briefing template: a subagent reports lesson candidates, and its report leads with the conclusion in at most 25 lines.
- ECC map: `ecc:learn-eval` for a reusable technique that is not a rule.
- `guidebook:context-keeper` sets context limits: 400k to 600k tokens for planning and orchestration, 200k to 300k for coding and execution agents.
- Reviews: every milestone gate has a mid to senior engineer (`guidebook:gate-reviewer`) and a senior security expert (`ecc:security-reviewer`), both on Opus; once the pull request is open, a senior engineer on Fable with `ecc:code-review` (Opus if Fable is unavailable) reviews the whole of it. Rules 3 and 5 and `guidebook:model-routing` describe it.
- Coming from 0.5.0: a project in full mode gets the lesson reminder by default (`lessonRemind: false` turns it off), after a commit `chore(mN): ...` or `mN: ...`; every milestone gate now has two reviews and every pull request one senior review, whatever its size; and nothing runs the lessons checker in a project's CI by itself.

## 0.5.0 - 2026-12-14

- Autonomy level `auto`, above `merge`: push, pull request, merge after green CI, tag, release, deploy, workflow run and page publish without asking. It needs `"autonomy": "auto"` in the config and a trust record `<git folder>/guidebook/trust.json` on this machine, else it acts as `ask`.
- `guidebook:setup` offers it once, after CI is green, and shows the allow lines you can paste: push, tag and `gh` lines, plus `git fetch`, `pull`, `switch`, `status`, `diff`, `log`, `add` and `commit`, so `auto` runs from branch to release without git prompts.
- Config key `autoSubagents`: subagents act at `merge` unless it is `true` in both the config and the trust record.
- Rules 9 and 16 describe `auto`. The autonomy skill's approval suggestions moved to `skills/autonomy/approvals.md`.
- `examples/`: a config per autonomy level, a local-only Claude settings file and a `CLAUDE.md` block, each explained line by line.

Stricter at the existing levels:

- Guard: deleting a ref on a remote by push, a feature branch included, is asked at `push` and `merge` too.
- Guard: `gh release delete`, `gh repo delete` and `archive`, `gh secret` and `gh variable` writes, and sensitive `gh api` and `gh repo edit` calls are asked at every level.
- Guard: `gh workflow enable` and `disable`, `gh repo rename`, `sync` and `unarchive`, and `gh run cancel`, `rerun` and `delete` are now asked. `gh repo sync --force` is blocked.
- Guard: edits of Claude settings files, `.claude.json`, installed plugins and the trust record are asked at every level. Running a plugin script with plain `node` passes.
- Guard: under `bypassPermissions`, what is still asked at `auto` is blocked.
- `push` and `merge` now need the trust record `<git folder>/guidebook/trust.json` on each clone, else they act as `ask`. After updating, re-run `guidebook:setup` or write `{ "autonomy": "push" }` (or `"merge"`) there; the guard asks. The session notice and the guard's reason say so.
- Guard: the lower of the session project's level and the level of the repository the command runs in holds.
- Guard: approving a pull request is asked at every level, `merge` included.
- Guard: a GraphQL `mergePullRequest`, `gh pr update-branch --rebase` and `delete` under `gh issue`, `gist`, `codespace`, `project`, `discussion`, `ssh-key` or `gpg-key` are asked at every level; `gh skill publish` and `gh gist create --public` below `auto`. `enablePullRequestAutoMerge` is judged as a merge.
- Guard: a refspec without `:` is judged by where git config sends it.
- Guard: protected files are recognised after `cd` or `Set-Location` and by their Windows short names, and from the folder below the project that an earlier call left the shell in.
- Guard: git lookups share one time limit; a git or `gh` command whose lookups run out of it is asked.
- Guard: `git diff`, `show`, `log`, `status`, `blame` and `add` (not `-p`, `-i` or `-e`) of `.guidebook/config.json` pass, as do those reads of `.claude/settings.local.json` and a read after `cd`, and `git push --tags` is no longer blocked by `push.default`.
- Guard: a push with no refspec follows the git config: a mirror or default-branch target is blocked, unreadable config is asked.
- Guard: a redirect that only reaches the null device or another stream (`2>/dev/null`, `>/dev/null`, `&>/dev/null`, `2>&1`, `2>$null`, `*>$null`) no longer turns a read of a protected file into an ask.
- Guard: any `gh api` write outside `repos/`, more secret, access and tag protection paths, deploy and SSH keys, `gh pr close --delete-branch`, and a `gh` alias or extension are asked at every level; `gh label delete`, `gh cache delete`, `gh repo autolink create`, `gh pr update-branch` and `gh pr lock` below `auto`.
- Guard: protected files are recognised through quoting, escapes, glob words and `git checkout`, `restore`, `apply` or `patch` on `.guidebook`.

Fixed:

- Guard: `gh release new`, `gh pr new` and `gh repo new` are judged like their `create` commands.
- Guard: inline code with an outward step is asked even beside another outward command; `.` segments in a `gh api` path are dropped; a quoted `>` in a read of a protected file passes.

## 0.4.1 - 2026-12-13

- Guard: a refspec whose source is a tag is judged by its destination, so a tag sent to the default branch or through a wildcard is blocked. A tag source with a destination that does not start with `refs/` is still asked, since git may create a tag from it.
- Guard: a destination written `heads/<branch>` is read as that branch, so `heads/main` is blocked like `main`. Ref namespaces are matched case-insensitively: `refs/HEADS/main` is blocked and `refs/TAGS/x` is asked as a tag.

## 0.4.0 - 2026-12-12

- Visibility skill `guidebook:visibility`: harness map, a plan page next to each plan, artifact publish after a merge to the default branch (owner asked first), and a read-only control panel on 127.0.0.1.
- Two new hook entries: SessionStart and PostToolUse (Bash and PowerShell) run `skills/visibility/status.mjs notice`. They only add context.
- Workflow gate point 6: plan pages current before the merge, artifact published after it or shown behind.
- ECC map drops the plan canvas row.
- Notification hook `skills/visibility/ping.mjs`: when a session waits on you, a Windows toast and a terminal bell. Config key `ping` in `.guidebook/config.json`, default `true`; `false` silences toast and bell.
- Rule 17, Pings and time limits: the main session calls `PushNotification` when it waits on you; before a long run it gives a rough estimate and a time limit.
- Guard: the first push of a default branch from another repository is asked when the command is a single plain `git -C <path> push`; anything else, including a `cd`, stays blocked. A push of any branch other than this project's default branch into a repository the guard cannot read (after a `cd`, not one plain `git -C`, not a repository, a lookup that failed) is asked at every level.

## 0.3.2 - 2026-12-11

- Guard: commands built by shell expansion (braces, globs, IFS splitting, history expansion, computed PowerShell calls, shells, interpreters, `source` and `iex` fed on stdin or a device path, named pipes, `cmd /v`, git and gh name rebinding) are asked, or blocked when they carry a force-push, default-branch push or check skip, instead of passing.
- Guard: a command that names git or gh and has a runner, heredoc, `<` input, background `&`, subshell or a pipe into anything but a text-only consumer with plain options is blocked when its text holds a force-push, default-branch push or check skip, quoted text included.
- Guard: a file written and run in the same command, `sort --compress-program` and `rg --pre`, and a push whose target the same command changes first (git config of push settings or upstream, checkout or switch to a default branch) are asked, or blocked with a default branch name, `mirror` or `+refs` in the text.
- Guard: writes into `.git/`, a written file handed to any non-text command, build tools given `-f` or run after a write, git settings and variables that name a program (`core.editor`, `core.pager`, `alias.*`, `GIT_EDITOR`, `GIT_CONFIG_*` and the like), and a push after `checkout -`, `--track`, `branch -m`, `symbolic-ref HEAD` or `remote set-url` are asked, or blocked with a marker in the text. `node --test`, `node --check` and `python -m` count as inline code.

## 0.3.1 - 2026-12-10

- Approval suggestions: after 10 approvals in a row of one kind of command, and at every 10 after, the agent offers once with four choices: "I'll pick 'don't ask again' next time", "Show me the line to paste", "Not now", "Never suggest for this". It never writes permission settings.
- Two new hooks, PermissionRequest and PostToolUse, run `skills/autonomy/approvals.mjs`. They only record counts in the project's git folder.
- Config key `approvalSuggest` in `.guidebook/config.json`: whole number, default 10, `0` is off.
- Rule 16 keeps the first-time "always allow" ask and adds the offer; a subagent passes it up.
- Rule 8: no AI attribution in commits, pull requests and comments.

## 0.3.0 - 2026-12-10

- `guidebook:setup` skill: pre-flight, detect, questions, preview, write and verify, for new and existing projects.
- Generated CI, tag-driven release, Dependabot, Dockerfile skeletons for Node and Python, `.gitignore` and SECURITY.md.
- In an existing project setup keeps every file that is there, creates only what is missing, and asks which workflow is CI and which one releases.
- Config keys `check`, `targets` and `access`.
- The light-mode line and `guidebook:ask-first` now point to `guidebook:setup`.
- Rule 16, Permission prompts: for a command that stays inside the project folder, the agent asks the owner to choose "always allow" once. It never approves a prompt or edits permission settings itself, and every command sent for approval carries a short description of what it does.

## 0.2.0 - 2026-12-10

- Rule 15, Finish the goal: a task is not stopped until its goal is met and proven, locally and in CI/CD. A failure goes to bug analysis, fix, review and another run.
- The three-failure rule no longer stops the work; it sends the issue to bug analysis for a different approach.
- Stop conditions: the owner's input, no alternative left, or a change to the design or the plan's foundations.

## 0.1.1 - 2026-12-10

- CI runs on Node 26 with `actions/setup-node` v7.2.0.
- The guard's worst-case timing test allows for slow CI runners. No change to plugin behaviour.

## 0.1.0 - 2026-12-09

- Standing rules and injection: fourteen rules injected at SessionStart and SubagentStart, in full or light mode.
- Position block: branch, tree state, current milestone, next task and open questions, computed from disk.
- Autonomy guard: a PreToolUse hook asks or blocks on push, pull request, merge, tag and release by the `autonomy` setting, and on any change to that setting.
- Five agents: planner, implementer, chore-runner, gate-reviewer, bug-analyst, routed by model.
- Workflow skills: workflow, model-routing, ask-first, context-keeper.
- ECC map: one table from action to ECC skill or agent.
- Vendored ponytail skill (MIT).
