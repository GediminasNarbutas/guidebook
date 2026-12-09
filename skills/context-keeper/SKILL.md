---
name: context-keeper
description: Keep project state on disk and context small. Use when starting a milestone, after a gate, after compaction, when a session has grown long, or when deciding what to delegate to a subagent.
---

# Context keeper

State lives on disk, not in the conversation. If it matters, it is in the plan, the decisions log or the open questions file.

## Habits

| Do | Not |
|---|---|
| Tick the plan checkbox in the commit that finishes the task | Tick tasks in a batch at the end |
| Record a decision the moment the owner answers | Keep answers in chat only |
| Put a question in the questions file as `### Q<n>: title` | Reuse a question number |
| Send wide reading (many files, logs, search sweeps) to a subagent and ask for conclusions with file:line references | Paste file dumps into the main session |

## Compaction

- Compact at phase boundaries: after a gate passes, before a new milestone starts. Follow ECC's suggestion (`ecc:strategic-compact`).
- After compaction, trust the position block injected at session start. It is computed from git and the plan: branch, tree state, current milestone, first unchecked task, open questions.
- Then re-read only the plan section for the current milestone, and any decision it cites. Do not re-read the whole plan.

## The position block

`position.mjs` computes it at every SessionStart (startup, resume, clear, compact). It writes nothing into the project. Settings come from `.guidebook/config.json`: `planPath` (default `docs/PLAN.md`), `questionsPath` (default `docs/OPEN-QUESTIONS.md`). Without a plan file or `.guidebook/` folder, guidebook runs in light mode: fewer rules, no position block.

## Saving tokens

- Haiku does chores: renames, formatting, file moves, mechanical edits.
- Review is cheap per task and thorough per milestone: the main session reads each diff and runs the checks before ticking, and spawns the reviewers at the gate (sooner for a security-relevant task).
- Detail lives in skills loaded on demand; the injected rules stay short.
- Ask a subagent for a summary under a stated length.
- Prefer targeted reads (offset and limit, grep) to whole-file reads.
