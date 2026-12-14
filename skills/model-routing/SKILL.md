---
name: model-routing
description: Load before delegating work or spawning any agent. Holds the model routing table, the Fable fallback, when to escalate a task to a stronger model, and the rule that no agent verifies its own output.
---

# Model routing

| Work | Model | Spawn |
|---|---|---|
| Plans, architecture decisions, re-planning after a blocker | Fable | `guidebook:planner` |
| Orchestration, review, gate review, bug analysis | Opus | main session, `guidebook:gate-reviewer`, `guidebook:bug-analyst` |
| Code, tests, build and config changes | Sonnet | `guidebook:implementer` |
| Simple actions: formatting, docs, changelog, running checks, lookups | Haiku | `guidebook:chore-runner` |

## Rules
- The main session orchestrates. It picks the task, delegates, verifies and commits.
- An agent never verifies its own output. Before ticking a task, the main session checks the result itself: it reads the diff and runs the checks. `guidebook:gate-reviewer` and the ECC specialist reviewers run once per milestone at the gate, and earlier for a security-relevant task.
- Never use Haiku for security-relevant work: authentication, secrets, permissions, network, containers, deploy, input validation, dependencies. Use Sonnet to write it and Opus to review it.
- Agents spawn nothing. Only the main session spawns agents.
- Bugs: Opus analyses (`guidebook:bug-analyst`), then Sonnet fixes (`guidebook:implementer`), then Opus reviews.

## Fable fallback
Frontmatter has no fallback field, so the rule is written here.
1. Spawn `guidebook:planner`.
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
