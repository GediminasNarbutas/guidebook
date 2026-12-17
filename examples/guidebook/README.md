# Project config examples

Each file is a complete `.guidebook/config.json`. The four differ only in `autonomy`. JSON holds no comments, so every key is explained here, once.

Before copying any of them:

- A level above `ask` does nothing until you grant it on that clone through setup. Without the grant the project behaves as `ask`.
- The level limits git and GitHub actions. It does not replace Claude Code's own permission prompts, and branch protection on the server stays your backstop.
- Change `planPath`, `check`, `targets` and `access` to fit your project.

## config.ask.json

The default: you approve each outward step.

```json
{
  "autonomy": "ask",
  "planPath": "docs/PLAN.md",
  "check": "npm test",
  "decisionsPath": "docs/PLAN.md",
  "questionsPath": "docs/OPEN-QUESTIONS.md",
  "targets": ["linux", "windows"],
  "access": "private",
  "approvalSuggest": 10,
  "ping": true,
  "autoSubagents": false,
  "lessonRemind": true
}
```

## config.push.json

The agent pushes its branch and opens the pull request; you merge.

```json
{
  "autonomy": "push",
  "planPath": "docs/PLAN.md",
  "check": "npm test",
  "decisionsPath": "docs/PLAN.md",
  "questionsPath": "docs/OPEN-QUESTIONS.md",
  "targets": ["linux", "windows"],
  "access": "private",
  "approvalSuggest": 10,
  "ping": true,
  "autoSubagents": false,
  "lessonRemind": true
}
```

## config.merge.json

The agent also merges; you release.

```json
{
  "autonomy": "merge",
  "planPath": "docs/PLAN.md",
  "check": "npm test",
  "decisionsPath": "docs/PLAN.md",
  "questionsPath": "docs/OPEN-QUESTIONS.md",
  "targets": ["linux", "windows"],
  "access": "private",
  "approvalSuggest": 10,
  "ping": true,
  "autoSubagents": false,
  "lessonRemind": true
}
```

## config.auto.json

The agent also tags, releases, deploys and publishes. Read the `autonomy` entry below first.

```json
{
  "autonomy": "auto",
  "planPath": "docs/PLAN.md",
  "check": "npm test",
  "decisionsPath": "docs/PLAN.md",
  "questionsPath": "docs/OPEN-QUESTIONS.md",
  "targets": ["linux", "windows"],
  "access": "private",
  "approvalSuggest": 10,
  "ping": true,
  "autoSubagents": false,
  "lessonRemind": true
}
```

## Keys

### `autonomy`

- Does: sets how far the agent acts on git and GitHub without asking you.
- Allowed values: exactly `ask`, `push`, `merge` or `auto`. Anything else, such as `AUTO`, reads as `ask`.
- Default: `ask`.
- Lets the agent do unasked: depends on the level, see the table below.
- Check before copying: that you accept the whole row for your level, that the default branch is protected on the server, and, for `merge` and `auto`, that pull requests need green CI there. "Merge only after green CI" is an instruction to the agent; the guard does not look at CI.

| Level | Unasked | Still asked | Always blocked |
|---|---|---|---|
| `ask` | local commits, fetch, pull, branches, read-only commands | push, pull request, merge, tag, release, workflow run, deploy, page publish, and everything still asked at `auto` | force-push, push to the default branch, skipped checks |
| `push` | the above, plus pushing a feature branch and opening or updating a pull request | merge, tag, release, workflow run, deploy, page publish, and everything still asked at `auto` | the same |
| `merge` | the above, plus merging a pull request and enabling auto-merge | tag, release, workflow run, deploy, page publish, and everything still asked at `auto` | the same |
| `auto` | the above, plus tag, release, workflow run, repository create and edit, plain `gh api` writes, deploy, page publish | destructive actions (deleting a remote branch, tag, release or repository, secrets and variables), approving a pull request, weakening branch protection or security settings, unknown `gh` commands, changing this file or Claude settings, new dependencies, a missing secret, a command the guard cannot resolve and has no clear form for (one with a clear form is sent back to the agent to be reworked) | the same |

The "still asked" items about new dependencies, missing secrets and deploys are instructions to the agent; the guard hook cannot see them. In a `bypassPermissions` session, what the guard would ask at `auto` is blocked instead.

### `planPath`

- Does: names the plan file, whose first unticked task is the agent's next work.
- Allowed values: a non-empty path relative to the project root.
- Default: `docs/PLAN.md`.
- Lets the agent do unasked: take the next task from that file, do it, tick it and commit locally.
- Check before copying: that the path is your plan and that you agree with its open tasks.

### `check`

- Does: names the one command that runs every local check (lint, types, tests).
- Allowed values: one command line, as a string.
- Default: none.
- Lets the agent do unasked: run that command at the gate, on resume and after a fix. Claude Code may still prompt for it.
- Check before copying: read what the command runs in your project. The guard sees the command line only, not what a script behind it does.

### `decisionsPath`

- Does: names the file that holds your dated decisions.
- Allowed values: a non-empty path relative to the project root.
- Default: the `## Decisions` section of the plan file.
- Lets the agent do unasked: record your answers there and commit them locally.
- Check before copying: that the file is committed and holds nothing private.

### `questionsPath`

- Does: names the file that lists open questions.
- Allowed values: a non-empty path relative to the project root.
- Default: `docs/OPEN-QUESTIONS.md`.
- Lets the agent do unasked: add and close questions there.
- Check before copying: that the path does not point at a file you keep for something else.

### `targets`

- Does: lists the operating systems the project must build and pass on. Setup and the generated CI read it.
- Allowed values: a list drawn from `linux`, `windows`, `macos`.
- Default: none; generated CI then runs on Linux.
- Lets the agent do unasked: nothing.
- Check before copying: that you want CI jobs for each system listed, since each one costs CI minutes.

### `access`

- Does: records who can reach the running app. Setup uses it to pick security scans.
- Allowed values: `private` or `public`.
- Default: `private`.
- Lets the agent do unasked: nothing.
- Check before copying: set `public` when anyone can reach the app. It does not change the visibility of the GitHub repository.

### `approvalSuggest`

- Does: after this many approvals of one kind of command, the agent offers to make it permanent or to stop asking.
- Allowed values: a whole number; `0` turns the offer off.
- Default: `10`.
- Lets the agent do unasked: nothing; it only counts and offers, and never answers a prompt.
- Check before copying: use `0` if you do not want these offers.

### `ping`

- Does: sounds a bell, and on Windows shows a toast, when the session waits for you.
- Allowed values: `true` or `false`; only `false` turns it off.
- Default: `true`.
- Lets the agent do unasked: nothing.
- Check before copying: that a notification with a short line of the prompt text is acceptable on your screen.

### `autoSubagents`

- Does: lets subagents act at `auto`, not only at `merge`.
- Allowed values: `true` or `false`; only the boolean `true` counts.
- Default: `false`.
- Lets the agent do unasked: at `false`, nothing extra. At `true`, on a project at `auto` whose owner grant on this clone also allows it, subagents tag, release and deploy like the main session.
- Check before copying: leave it `false` unless you want agents you do not watch to release. The guard tells a subagent apart by an observed, undocumented field.

### `lessonRemind`

- Does: after a milestone commit or a commit marked blocked, the agent is reminded to record a lesson. The reminder is a fixed text and a count; it never holds lesson text.
- Allowed values: `true` or `false`; only `false` turns it off.
- Default: `true`.
- Lets the agent do unasked: nothing; it only reminds, and writes no file.
- Check before copying: set `false` if you do not keep a lessons file.
