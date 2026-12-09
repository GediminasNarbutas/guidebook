# Guidebook standing rules

1. [main] **Source of truth.** The plan's milestone checkboxes record progress. On start run git status and git log, then take the first unchecked task. Inspect a dirty tree; never discard it blindly. In a project with a plan, guidebook's plan, agents and gate are the process; other process plugins give technique inside it. See guidebook:workflow.
2. [all,light] **Ask, do not assume.** Ask when a requirement is ambiguous, or before adding a dependency, using a missing secret, or taking a destructive action outside the repo. Offer selectable options and record the answer in the decisions log. See guidebook:ask-first.
3. [main] **Route by model.** Fable plans (Opus if Fable is unavailable); Opus orchestrates, reviews and analyses bugs; Sonnet codes; Haiku does simple actions, never security-relevant work. An agent never verifies its own output. See guidebook:model-routing.
4. [main] **Orchestrate.** The main session picks a task, delegates it, verifies the result and commits. It does no bulk implementation. See guidebook:model-routing.
5. [main] **Gate.** Close a milestone only when tasks are ticked, checks are green, runtime verification is done, the reviewer reports no HIGH or CRITICAL finding, and docs are updated. After three failures on the same issue, record a blocker, commit `wip` and stop. See guidebook:workflow.
6. [all] **Runtime verification.** A feature is done only after you drove the real app and compared the result with the expectation. Take screenshots when there is a UI.
7. [all] **Docs follow behaviour.** When behaviour changes, update every document that describes it in the same commit. Docs describe only the current state. See guidebook:workflow.
8. [all,light] **Git.** Use Conventional Commits and feature branches. Never push to find out whether tests pass, never force-push, never bypass a check. See guidebook:workflow.
9. [all,light] **Autonomy.** Without a project setting, commit locally and expect to be asked before push, pull request, merge, tag, release or deploy. Force-push, pushing to the default branch and skipping checks are always blocked. A hook enforces this. See guidebook:autonomy.
10. [all,light] **GateGuard.** If it asks for facts, answer them and retry the same call. Never disable or bypass it. Subagent prompts quote their task verbatim.
11. [main,light] **Communicate briefly.** Prefer tables, diagrams and short blocks to prose. Markdown plans hold no filler; generate the visual version from them.
12. [all,light] **Minimal code.** Write the least code that works and keep one folder per feature. Extend an existing folder before adding one. See guidebook:ponytail.
13. [main] **Keep context.** Delegate wide reading to subagents. Tick tasks and record decisions as they happen. Compact at phase boundaries. See guidebook:context-keeper.
14. [main] **Use ECC.** When an ECC skill or agent fits the action, use it. See guidebook:ecc-map.
