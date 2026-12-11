---
name: workflow
description: Load when starting or resuming work, closing a milestone, briefing a subagent, committing, hitting repeated failures, or deciding whether to interrupt the owner. Holds the resume procedure, the gate, the failure loop, the stop conditions, the briefing template and the git conventions.
---

# Workflow

The plan file is the record of progress. Position comes from disk, never from memory.

## Resume (start of every session)
1. `git status`, `git log --oneline -15`.
2. Read the plan. Find the first unchecked task; the heading above it is the current milestone.
3. Dirty tree: read the diff, then finish or revert the half-done task. Never discard blindly.
4. Run the project's checks: the `check` command from `.guidebook/config.json` when it is set. Confirm the last gate is still green before new work.
5. Read the open questions file. Do not start work that waits on an unanswered question.

## One task at a time
Pick the first unchecked task. Delegate it (see `guidebook:model-routing`). Verify the result. Commit. The main session does no bulk implementation.

## The gate (five points, all required)
A milestone closes only when:
1. Every task is ticked in the plan.
2. Lint, typecheck and tests pass: the `check` command when it is set.
3. The milestone's acceptance checks pass, including runtime verification: the real app was driven, results compared with expectations, screenshots where there is a UI.
4. `guidebook:gate-reviewer` reports no HIGH or CRITICAL finding.
5. Docs are updated and the changelog has an entry.

Then commit `mN: <summary>`. Tagging a milestone is a step the owner approves, and any push follows `guidebook:autonomy`. Resume never depends on a tag.

## Until the goal is met
A task is done when its goal is met and proven, not when the code is written. Run this loop without checking in with the owner:
1. Implement. Run the checks.
2. A check fails: fix it. A trivial cause goes straight back to `guidebook:implementer`. Anything else goes to `guidebook:bug-analyst` for the root cause and a fix plan, then to `guidebook:implementer`, then to review: the main session reads the diff and runs the checks; `guidebook:gate-reviewer` at the gate.
3. After a push, watch CI/CD to its result. A red run goes back to step 2. Green local checks do not close a task while CI is running or red.
4. The same fix fails twice: move it up one model tier (`guidebook:model-routing`). It fails a third time: stop repeating it and ask `guidebook:bug-analyst` for a different approach.
5. Repeat until green everywhere, then verify at runtime and move to the next task.

Limits, so the loop always ends:
- Three bug-analysis rounds on one issue with the same check still failing count as no alternative left.
- A failure caused by a shortage of memory, CPU, disk or ports, or by a CI service outage, is not a failed fix. Wait, then retry the same step. Still failing after three waits: it is a blocker.

## Instructions follow behaviour
When a procedure or behaviour changes, every document that describes it changes in the same commit: agent files, skills, README, examples, comments. Grep for the old wording before committing. Docs describe the current state only; history lives in git and the changelog.

## Briefing a subagent
Every subagent starts with no context. Its prompt contains:
- Task: the plan line, quoted verbatim.
- Files: exact paths to read and to change.
- Base commit (gate review only): the commit the milestone started from. The main session supplies it; the reviewer reads the diff from it to HEAD.
- Acceptance: the checks that must pass, and the commands.
- Rules: the project's hard rules that apply.
- Time budget: expected minutes and a limit. A job silent past its limit is killed, restarted once, then reported.
- "Report, do not guess": on a missing fact, a new dependency or a judgement call, stop and report.
- Commands: every command carries a description of what it does (rule 16).
- Safety hook: when it asks for facts, answer from the quoted task and retry.
Check the report against the task before accepting it.

## Git
- Conventional Commits: `feat`, `fix`, `docs`, `test`, `refactor`, `chore`, `wip(mN)`. No AI attribution trailer or line (rule 8).
- One branch per piece of work, named `<type>/<short-description>`, cut from an up-to-date default branch. Never name a branch after a version.
- Never commit to the default branch. Never force-push or rewrite pushed history.
- Small commits inside a milestone are fine. None with failing checks, except `wip`.
- Run the full checks locally before any push. A push is not a way to find out whether tests pass.
- Never commit secrets, generated output or local environment files.
- Link issues with `Refs #N` in commits and `Closes #N` in the pull request description.
- After a merge, delete the local branch and its worktree once every commit is confirmed to be kept.

## Stop and ask
Interrupt the owner only for:
- a new dependency;
- a missing secret or credential;
- an unclear licence or terms question;
- a destructive action outside the repository;
- an ambiguous requirement;
- an outward action the autonomy setting does not allow;
- no alternative left: bug analysis has run and every approach it named has failed;
- a foundational change: the fix changes the approved design, a recorded decision or the plan's goals.
How to ask: `guidebook:ask-first`.

Stopping on one of the last two:
1. Write the blocker into the plan under "Blockers": what failed, what was tried, the options left.
2. Commit as `wip(mN): blocked - <reason>`.
3. Report to the owner with the options.
Without a plan file, put the blocker in the report and commit as `wip: blocked - <reason>`.

Do not stop for anything else. A failing test, a red CI run or a review finding is the next step of the loop, not a reason to report. While a background job runs, do the next independent step. A wait always has a wake-up: a notification, a monitor or a scheduled check.
