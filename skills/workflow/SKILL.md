---
name: workflow
description: Load when starting or resuming work, closing a milestone, briefing a subagent, committing, hitting repeated failures, or deciding whether to interrupt the owner. Holds the resume procedure, the gate, the blocker rule, the briefing template and the git conventions.
---

# Workflow

The plan file is the record of progress. Position comes from disk, never from memory.

## Resume (start of every session)
1. `git status`, `git log --oneline -15`.
2. Read the plan. Find the first unchecked task; the heading above it is the current milestone.
3. Dirty tree: read the diff, then finish or revert the half-done task. Never discard blindly.
4. Run the project's checks. Confirm the last gate is still green before new work.
5. Read the open questions file. Do not start work that waits on an unanswered question.

## One task at a time
Pick the first unchecked task. Delegate it (see `guidebook:model-routing`). Verify the result. Commit. The main session does no bulk implementation.

## The gate (five points, all required)
A milestone closes only when:
1. Every task is ticked in the plan.
2. Lint, typecheck and tests pass.
3. The milestone's acceptance checks pass, including runtime verification: the real app was driven, results compared with expectations, screenshots where there is a UI.
4. `guidebook:gate-reviewer` reports no HIGH or CRITICAL finding.
5. Docs are updated and the changelog has an entry.

Then commit `mN: <summary>`. Tagging a milestone is a step the owner approves, and any push follows `guidebook:autonomy`. Resume never depends on a tag.

## Three failures
The same issue fails three times in a row:
1. Stop.
2. Write the blocker into the plan under "Blockers": what failed, what was tried.
3. Commit as `wip(mN): blocked - <reason>`.
4. Report to the owner.
A failure caused by a shortage of memory, CPU, disk or ports does not count. Wait, then retry the same step.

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
- Safety hook: when it asks for facts, answer from the quoted task and retry.
Check the report against the task before accepting it.

## Git
- Conventional Commits: `feat`, `fix`, `docs`, `test`, `refactor`, `chore`, `wip(mN)`.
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
- an outward action the autonomy setting does not allow.
How to ask: `guidebook:ask-first`.

Do not stop for anything else. While a background job runs, do the next independent step. A wait always has a wake-up: a notification, a monitor or a scheduled check.
