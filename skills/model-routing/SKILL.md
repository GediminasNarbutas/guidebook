---
name: model-routing
description: Load before delegating work or spawning any agent. Holds the model routing table, the three-reviewer pull request review, the Fable fallback, when to escalate a task to a stronger model, and the rule that no agent verifies its own output.
---

# Model routing

| Work | Model | Spawn |
|---|---|---|
| Plans, architecture decisions, re-planning after a blocker; the senior pull request review | Fable | `guidebook:planner`; `guidebook:gate-reviewer` |
| Orchestration, review, gate review, bug analysis | Opus | main session, `guidebook:gate-reviewer`, `guidebook:bug-analyst` |
| Code, tests, build and config changes | Sonnet | `guidebook:implementer` |
| Simple actions: formatting, docs, changelog, running checks, lookups | Haiku | `guidebook:chore-runner` |

## Rules
- The main session orchestrates. It picks the task, delegates, verifies and commits.
- An agent never verifies its own output. Before ticking a task, the main session checks the result itself: it reads the diff and runs the checks. `guidebook:gate-reviewer` and the ECC specialist reviewers run once per milestone at the gate, before a pull request opens (below), and earlier for a security-relevant task.
- Never use Haiku for security-relevant work: authentication, secrets, permissions, network, containers, deploy, input validation, dependencies. Use Sonnet to write it and Opus to review it.
- Agents spawn nothing. Only the main session spawns agents.
- Bugs: Opus analyses (`guidebook:bug-analyst`), then Sonnet fixes (`guidebook:implementer`), then Opus reviews.

## Pull request review
When the branch is ready and before the pull request opens, the main session spawns three reviewers in parallel, on the diff from the default branch to HEAD:

| Reviewer | Model | Spawn | Looks at |
|---|---|---|---|
| Senior engineer | Fable | `guidebook:gate-reviewer`, model overridden to fable, loads `ecc:code-review` | design, data loss, failure modes, what is missing |
| Mid to senior engineer | Opus | `guidebook:gate-reviewer` | line by line: correctness, edge cases, tests, needless code |
| Senior security expert | Opus | `ecc:security-reviewer`, model overridden to opus | injection, secrets, permissions, what leaves the machine |

- The senior engineer uses the context, review, validate and decide steps of `ecc:code-review` on that diff. It skips fetch, report file and publish: no review, comment or approval is posted to GitHub.
- None sees another's report. The main session merges the findings and drops duplicates.
- HIGH and CRITICAL go through the failure loop; the reviewer that found one checks its fix. MEDIUM and LOW are fixed or listed in the pull request.
- It comes on top of the milestone gate. When the gate covered the same diff, its review counts as the Opus engineer's.

## Fable fallback
Frontmatter has no fallback field, so the rule is written here. It covers the planner and the senior pull request review.
1. Spawn `guidebook:planner`, or the senior reviewer.
2. If the spawn fails because Fable is unavailable, spawn it again with the model overridden to opus.
3. Say so in one line to the owner. Do not retry Fable in a loop.

## Escalate to a stronger model
Move a task up one tier when:
- the same task failed twice at its tier;
- it needs a design decision the task did not state;
- it touches security, data migration or concurrency;
- a Haiku chore turns up a judgement call.
Escalate by respawning with the model overridden. Brief the new agent with what was tried and what failed.

## ECC specialists
ECC agents (language reviewers, `ecc:security-reviewer`, `ecc:e2e-runner`) add to the guidebook agents and never replace them. The main session spawns them, with the model overridden to opus for any review. Names and uses: `guidebook:ecc-map`.

## Briefing
Every spawn follows the template in `guidebook:workflow`. Context limits per role: `guidebook:context-keeper`, Compaction.
