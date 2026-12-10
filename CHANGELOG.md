# Changelog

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
