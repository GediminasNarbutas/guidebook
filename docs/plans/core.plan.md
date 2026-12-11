# Guidebook core: build plan

> Plan artifact · ECC plan flow · source design `docs/specs/2026-12-09-core-design.md` · approved by owner 2026-12-09

## Order of work

```mermaid
flowchart LR
  M0[M0 Skeleton and hook contracts] --> M1[M1 Rules and position]
  M0 --> M2[M2 Autonomy guard]
  M0 --> M3[M3 Agents and skills]
  M1 --> M4[M4 Gate]
  M2 --> M4
  M3 --> M4
  M4 --> M5[M5 Publish and install]
  style M4 fill:#c2600a,color:#fff
  style M5 fill:#2740c9,color:#fff
```

M1, M2 and M3 touch separate folders and run in parallel.

## Who does what

```mermaid
flowchart TB
  O[Main session, Opus: delegates, verifies, commits] --> H[chore-level agent, Haiku: M0 files, ponytail copy]
  O --> S[coding agents, Sonnet: M1, M2, M3]
  S --> R[Reviewers, Opus: ecc code-reviewer, ecc security-reviewer on the guard]
  H --> R
  R -->|no HIGH or CRITICAL| G[Gate M4]
  R -.->|findings| S
```

## Patterns to mirror

Guidebook has no code yet. Patterns come from the sources named in the design.

| Category | Source | Pattern |
|---|---|---|
| Agent bodies | project-a `.claude/agents/*.md` | Frontmatter with model and tools; short ordered duties; explicit "never" list |
| Workflow rules | project-a `.claude/rules/workflow.md` (m69 wins over main) | Resume, gate, blocker, briefing, time budgets |
| Deny list | project-b `.claude/settings.json` | Commands that are always blocked |
| Hook scripts | ECC `hooks/` in the installed plugin | Node, JSON on stdin, JSON on stdout, exit 0 on internal error |
| Tests | none in sources for hooks | `node --test`, fixtures beside the feature |

## Tasks

### M0 Skeleton and hook contracts

- [x] `git init -b main`; `.gitignore`; commit the design and this plan.
- [x] `.claude-plugin/plugin.json` (name, version `0.1.0`, dependency on `ecc` `^2.2.0`) and `marketplace.json` (plugin source `./`, cross-marketplace allowlist for `ecc`).
- [x] `hooks/hooks.json` wiring SessionStart and SubagentStart to `skills/standing-rules/inject.mjs`, PreToolUse (Bash, PowerShell) to `skills/autonomy/guard.mjs`.
- [x] `package.json` with `"test": "node --test"` and no dependencies; `README.md`; `CHANGELOG.md`.
- [x] `.github/workflows/ci.yml`: ubuntu and windows, Node tests, actions pinned by SHA, read-only token.
- [x] `docs/specs/hook-contracts.md`: exact input and output for SessionStart context, SubagentStart context, PreToolUse allow, ask and deny, the dependency syntax, and how to load a local plugin for testing. Taken from the current Claude Code docs, each with its URL.

Acceptance: `claude plugin validate .` passes; `npm test` runs with zero tests; every contract has a source URL or is marked unsupported with the fallback from the design.
Roles: Haiku for files; claude-code-guide agent for contracts.

### M1 Rules and position

- [x] Tests first: size caps, tag validity, full and light mode, each SessionStart source, SubagentStart subset, position from fixture plans (no plan, all ticked, mid-milestone, dirty tree).
- [x] `skills/standing-rules/core.md`: the 14 rules, tagged, each pointing to its skill.
- [x] `skills/standing-rules/inject.mjs` and `skills/context-keeper/position.mjs`.
- [x] `skills/context-keeper/SKILL.md`.

Acceptance: tests green on Windows; rules at or under 7,000 characters; rules plus largest position block under 9,500.
Roles: Sonnet.

### M2 Autonomy guard

- [x] Tests first: a command table per level (`ask`, `push`, `merge`), covering git and gh forms, PowerShell and Bash quoting, chained commands, default-branch detection, missing or malformed config.
- [x] `skills/autonomy/guard.mjs`; `skills/autonomy/SKILL.md`.

Acceptance: tests green; malformed config falls back to `ask`; an internal error never blocks an unrelated command and never allows an outward one.
Roles: Sonnet; `ecc:security-reviewer` on Opus.

### M3 Agents and skills

- [x] Tests first (`tests/`): agent and skill frontmatter valid; every `guidebook:` and `ecc:` name resolves; no rule sentence appears in two files.
- [x] `agents/`: planner, implementer, chore-runner, gate-reviewer, bug-analyst.
- [x] `skills/workflow`, `skills/model-routing`, `skills/ask-first`, `skills/ecc-map`.
- [x] `skills/ponytail`: project-a copy without its project section, compared with upstream v5.3.3, with the MIT licence text.

Acceptance: tests green; ECC names checked against the installed ECC 2.2.3.
Roles: Sonnet for agents and skills; Haiku for the ponytail copy.

### M4 Gate

- [x] `ecc:code-reviewer` on the whole diff, on Opus. Fix HIGH and CRITICAL; list the rest.
- [x] Runtime check in a scratch project with the plugin loaded: rules present; five agents listed; a subagent receives the `all` rules; `git push` raises the permission prompt at level `ask`; force-push is blocked; position block correct after `/compact`. Record expected against actual in `docs/specs/core-runtime-check.md`.
- [x] `claude plugin validate .`; `npm test`; CHANGELOG entry; tag `guidebook--v0.1.0`.

Acceptance: all five design gate conditions met.
Roles: Opus.

### M5 Publish and install (each step asks first)

- [x] Create private GitHub repo `guidebook`; push `main` and the tag.
- [x] Install `guidebook@guidebook` at user level on this PC; repeat the runtime check once.
- [x] Install on the dev VM; confirm `node` is reachable by hooks there.
- [x] Owner switches superpowers off.

### M6 Finish the goal

- [x] Rule 15 and the failure loop in `guidebook:workflow`: no stop on a failing check, red CI or review finding.

## Decisions

- 2026-12-10, owner: "update agentic ruleset so it would not stop implementation task until goal is achieved, if needed pass to bug analysis, fix, review, monitor tests and CI/CD for failures/passes - only stop when user input is required, no alternative solution can be found, foundational changes needed, etc." Recorded as rule 15.
- 2026-12-10, owner: "If script is executed in local scope / folder ask for confirm all/always and save it; add this to ruleset too". Answers: confirmation = "Claude Code permission prompts"; local scope = "Any command that stays in the folder". Recorded as rule 16.
- 2026-12-10, owner: "add to guidebook that every prompt for execution approval must have a short intro/header of what it will do, instead of sometimes giving just a plain script context". Recorded in rule 16, `guidebook:autonomy` and the subagent brief.
- 2026-12-10, owner: "remove all of the markings and notes 'Co-Authored-By: Claude' and etc. - from here, and from all comments, notes, pushes, etc. - add this to the ruleset". Recorded in rule 8 and `guidebook:workflow`.
- 2026-12-10, owner: "update plugin skills and rules in a way, that after 10 consecutive confirms (and every 10 later on) for the same/similar script an option or suggestion would to update approval/config file either via button click or manually for the user; or to ignore such proposals for the type of command/execution request - that way it stays organic and adaptive if not disabled by the user". Designed and built in [approvals.plan.md](approvals.plan.md); recorded in rule 16, `guidebook:autonomy` and the `approvalSuggest` config key.

## Risks

| Risk | Likelihood | Mitigation |
|---|---|---|
| A hook contract differs from what the design assumes | Medium | M0 confirms contracts before any hook is written; fallbacks are in the design |
| Parallel agents edit the same file | Low | M0 owns shared files; M1 to M3 own separate folders |
| Guard misreads PowerShell quoting | Medium | Command table includes PowerShell forms; unknown commands pass, outward ones never pass on error |
| The runtime check needs interactive steps | Medium | Owner is asked to press through the permission prompt once; the rest is scripted |

## Acceptance

- [ ] All tasks ticked
- [ ] `npm test` and `claude plugin validate .` pass
- [ ] Runtime check recorded with no mismatch
- [ ] No HIGH or CRITICAL finding open
