# Changelog

## 0.4.0

- Visibility skill `guidebook:visibility`: harness map, a plan page next to each plan, artifact publish after a merge to the default branch (owner asked first), and a read-only control panel on 127.0.0.1.
- Two new hook entries: SessionStart and PostToolUse (Bash and PowerShell) run `skills/visibility/status.mjs notice`. They only add context.
- Workflow gate point 6: plan pages current before the merge, artifact published after it or shown behind.
- ECC map drops the plan canvas row.
- Notification hook `skills/visibility/ping.mjs`: when a session waits on you, a Windows toast and a terminal bell. Config key `ping` in `.guidebook/config.json`, default `true`; `false` silences toast and bell.
- Rule 17, Pings and time limits: the main session calls `PushNotification` when it waits on you; before a long run it gives a rough estimate and a time limit.
- Guard: the first push of a default branch from another repository is asked when the command is a single plain `git -C <path> push`; anything else, including a `cd`, stays blocked.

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
