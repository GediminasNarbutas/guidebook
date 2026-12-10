---
name: ask-first
description: Load when a requirement is ambiguous, a new dependency or secret seems needed, a destructive action is proposed, or an owner decision has to be recorded. Says when to ask, how to ask, and where the answer goes.
---

# Ask first

If unsure, ask. Never assume.

## When to ask
- The requirement is ambiguous and the plan does not cover it.
- A new dependency, font, external service or origin seems needed.
- A secret or credential is missing.
- An action is destructive and outside the repository.
- Two valid designs differ in cost or risk the owner would care about.
- The plan, the code and the owner's words disagree.
Do not ask what the plan, the project files or the code already answer. Read them first.

## How to ask
- Use the question tool with selectable options.
- One decision per question.
- Put the recommended option first and mark it. Give one line of reason per option.
- State what is blocked until the answer arrives.
- Batch independent questions into one turn. Keep working on tasks that do not depend on them.

## Where the answer goes
Paths come from `.guidebook/config.json`. Defaults apply when a key is missing.

| Item | Key | Default |
|---|---|---|
| Plan | `planPath` | `docs/PLAN.md` |
| Decisions | `decisionsPath` | the `## Decisions` section of the plan |
| Open questions | `questionsPath` | `docs/OPEN-QUESTIONS.md` |

1. The questions file holds open questions only, one heading `### Q<n>: title` each.
2. When you ask, add the question under the next number: one more than the highest `Q<n>` ever used, in the questions file or cited by a decision. Numbers are never reused.
3. When the owner answers, add a dated, numbered entry to the decisions section. Quote the owner and cite `Q<n>`.
4. Remove the answered entry from the questions file in the same commit.
5. Change the plan only as far as the answer requires.

## No plan file
The project has not run setup. Create nothing.
1. Ask the question and take the answer in the reply.
2. Act on the answer for this session only.
3. Offer once to run `guidebook:setup`, and name what it creates: a plan file, the project config, CI and release workflows, Dependabot, SECURITY.md and, if wanted, a Dockerfile.
