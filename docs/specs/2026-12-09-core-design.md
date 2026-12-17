# Guidebook core: design

Status: approved by owner 2026-12-09 · piece 1 of 5

## Intent

One Claude Code plugin, `guidebook`, carries the universal agent rules, agents and workflow distilled from project-b, project-c and project-a. Projects carry no agent rules of their own. The purpose is trustworthy development with minimal supervision.

Core is the part every later piece builds on: standing rules, agents with model routing, workflow gates, an autonomy guard, context keeping, and the ECC and ponytail integration.

## Goals

- G1. Standing rules reach every session in every project and worktree with no per-project files.
- G2. Work is routed by model: Fable plans and does the senior pull request review (Opus if Fable is unavailable), Opus orchestrates and reviews, Sonnet codes, Haiku does simple actions, bugs go Opus analysis then Sonnet fix.
- G3. An agent never verifies its own output.
- G4. "If unsure, ask; never assume" is a standing rule, with answers recorded.
- G5. ECC skills and agents are used wherever one applies; the mapping lives in one place.
- G6. Compaction loses nothing important: state is on disk, and rules plus position are restored after every compaction.
- G7. One folder per feature inside the plugin; a similar need extends an existing folder.
- G8. Core works in a project that has not run setup (piece 2), using the most cautious defaults, and writes no files into it.
- G9. Outward actions (push, pull request, merge, tag, release) are gated by a hook, not by rule text alone.

## Non-goals (later pieces)

- Project setup questionnaire, generated CI, release and Docker files, git login pre-flight (piece 2).
- Harness map, plan artifacts generator, control panel (piece 3; see the visibility design, `2026-12-10-visibility-design.md`).
- Lessons file and approved rule evolution loop (piece 4; see the learning design, `2026-12-12-learning-design.md`).
- TLA+, bombadil, pstack add-ons (piece 5).
- Cloud sessions and non-Claude tools.

## Anti-goals

- The same rule text in two files.
- Project-specific rules inside the plugin.
- Any rule that disables or weakens GateGuard or another safety hook.
- Long text shown to the owner where a table or diagram would do.
- project-b's rule to defeat bot detection and CAPTCHAs.

## Constraints

- Claude Code loads no `CLAUDE.md` from a plugin. Standing rules are injected by a SessionStart hook, capped at 10,000 characters.
- Must run on Windows 11 and Linux (dev VM). Hook scripts are Node ES modules with no npm dependencies. Node is already required by ECC.
- Private GitHub repo. Install is per machine at user level (this PC, dev VM).
- Agent frontmatter has no model fallback field; fallback is a written rule.
- A plugin cannot set the main session's model or the user's compaction settings; these are rule text only.
- A subagent cannot spawn another subagent.
- Tested against Claude Code 2.1.340 and ECC 2.2.3.

## Sources

| Source | Location | Used for |
|---|---|---|
| project-a, branch `main` | `user@devbox:~/code/project-a` (`.claude/rules/workflow.md`, `.claude/agents/*.md`, `.claude/skills/ponytail/SKILL.md`, `docs/REVIEW-LESSONS.md`) | Base for workflow rules, the four agent bodies, ponytail |
| project-a, branch `feat/m69-six-steps` | `user@devbox:~/code/project-a-m69` | Wins over `main` where its `workflow.md` differs (newer practice) |
| project-b | `C:\Users\owner\Documents\repositories\project-b` (`.claude/rules/workflow.md`, `.claude/rules/security.md`, `.claude/settings.json`) | Resume procedure, deny list, push discipline |
| project-c | `C:\Users\owner\Documents\repositories\project-c` (`CLAUDE.md`) | Hard rules, review cadence, subagent briefing |
| ponytail upstream | `github.com/DietrichGebert/ponytail` v5.3.3 | Compared with the project-a copy; the project section is dropped |

Where projects disagree on how much the agent may do unasked, the answer is the `autonomy` setting. On any other disagreement the stricter rule wins. Domain rules (scraping, content, game, Hugo) are not carried over.

## Approaches

| | Form | Trade-off |
|---|---|---|
| A | Plugin | One install per machine covers all projects and worktrees; versioned updates. No `CLAUDE.md`, no cloud sessions. |
| B | Submodule mounted as `.claude/` | True sub-repo; every worktree needs a submodule init; manual update per project. |
| C | Submodule plus copy script | Works with any tool; copies drift (seen between project-a main and m69). |

Owner picked A.

Builder's calls inside A:

- Ponytail is vendored as one skill (MIT, with licence notice), not installed as its own plugin. Reason: the full ponytail plugin ships its own hooks and status band that overlap ECC's.
- ECC is a declared dependency (`ecc`, marketplace `ecc`, range `^2.2.0`), allowlisted in guidebook's marketplace file.
- Standing rules use a SessionStart hook, not skills alone, because skills load only when their description matches a task.
- Outward actions are gated by a PreToolUse hook (G9).
- No handoff file: position is recomputed from git and the plan at every SessionStart, so core writes nothing into a project.

## Design

### Repository and install

- Repo root is both the marketplace and the plugin: `.claude-plugin/marketplace.json` (name `guidebook`, plugin source `./`) and `.claude-plugin/plugin.json` (name `guidebook`).
- Install id: `guidebook@guidebook`. Skills appear as `guidebook:<name>`, agents as `guidebook:<name>`.
- Versioning: semver in `plugin.json`, `CHANGELOG.md`, git tags `guidebook--vX.Y.Z` (the form plugin dependency resolution expects).
- Local git repo on branch `main`. The private GitHub repo `GediminasNarbutas/guidebook` is created, and the plugin installed on each machine, only on the owner's go-ahead.

### Layout

```
.claude-plugin/        plugin.json, marketplace.json
hooks/hooks.json       wiring only; scripts live in their feature folder
agents/                planner, implementer, chore-runner, gate-reviewer, bug-analyst
skills/
  standing-rules/      core.md (injected text), inject.mjs, tests
  workflow/            SKILL.md: resume, gate, blocker, subagent briefing
  model-routing/       SKILL.md: routing table, fallback, escalation
  ask-first/           SKILL.md: when and how to ask, where answers are recorded
  autonomy/            SKILL.md, guard.mjs, approvals.mjs, tests
  ecc-map/             SKILL.md: action -> ECC skill or agent
  context-keeper/      SKILL.md, position.mjs, tests
  learning/            SKILL.md, lessons.mjs, remind.mjs, tests
  ponytail/            SKILL.md (vendored), LICENSE
tests/                 repo-wide checks
docs/specs, docs/plans
.github/workflows/ci.yml
```

### Standing rules (`skills/standing-rules/core.md`)

One file, one source. Each rule is one or two lines, points to the skill holding the detail, and carries a tag: `all` (main session and subagents) or `main`.

- SessionStart (startup, resume, clear, compact): `inject.mjs` injects the rules plus the position block from `position.mjs`. Rules target 7,000 characters; a test fails if rules plus the largest position block exceed 9,500.
- PermissionRequest and PostToolUse (same matcher as PreToolUse): `approvals.mjs request` and `approvals.mjs done` count repeated approvals of one command kind and print a suggestion at every multiple of `approvalSuggest`; they only record, never decide a prompt. Design: `docs/plans/approvals.plan.md`.
- PostToolUse on `Bash|PowerShell`: `skills/learning/remind.mjs` prints a fixed reminder to record lessons after a milestone or blocked commit. It writes nothing, never blocks and never prints lesson text. Off with `lessonRemind: false`. Design: part 10 of `docs/specs/2026-12-12-learning-design.md`.
- Notification (`permission_prompt`, `idle_prompt`, `elicitation_dialog`, `elicitation_url_dialog`, `agent_needs_input`): `skills/visibility/ping.mjs` prints the terminal bell and, on Windows, starts a toast. Off with `ping: false`. Design: part 5 of `docs/specs/2026-12-10-visibility-design.md`.
- SubagentStart: `inject.mjs` injects only the `all` rules (target 2,000 characters). If SubagentStart cannot add context, the fallback is the briefing template in `guidebook:workflow`.
- Two modes. Full: the project has a plan file or `.guidebook/`. Light: anything else; only rules 2, 8, 9, 10, 11, 12, 15, 16, 17 are injected, plus one line saying no plan was found.
- Process precedence: in full mode guidebook's plan, agents and gate are the process. Other process plugins are used for technique inside it, not to replace it.

Rules:

1. `main` Source of truth: the plan with milestone checkboxes is the record of progress. Resume on start: git status, git log, first unchecked task; a dirty tree is inspected, never blindly discarded.
2. `all` Ask, do not assume: ambiguous requirement, new dependency, missing secret, destructive action outside the repo. Ask with selectable options; record the answer in the decisions log.
3. `main` Model routing table and "an agent never verifies its own output".
4. `main` The main session orchestrates: picks a task, delegates, verifies, commits. It does no bulk implementation.
5. `main` Gate before a milestone is closed: tasks ticked, checks green, runtime verification done, the engineer and security reviews (mid to senior engineer and senior security expert, both Opus, in parallel) report no HIGH or CRITICAL, docs updated, plan pages current before the merge. A pull request merges only after the senior review of the whole of it (Fable with `ecc:code-review`, Opus if unavailable), with no HIGH or CRITICAL finding open. A failed check goes through the loop in rule 15.
6. `all` Runtime verification: a feature is done only after the real app was driven and results compared with expectations, with screenshots where there is a UI.
7. `all` Instructions follow behaviour: when behaviour changes, every document describing it changes in the same commit. Docs describe only the current state.
8. `all` Git: Conventional Commits, feature branches, never push to find out whether tests pass, never force-push, never bypass a check, no AI attribution in commits, pull requests, comments or notes.
9. `all` Autonomy: outward actions follow the project's `autonomy` setting and are gated by a hook. At `auto`, set only by the owner on this machine, they run unasked; destructive actions and any weakening of settings, permissions, branch protection, required checks or security settings are still asked.
10. `all` GateGuard: answer its facts and retry; never disable it. Subagent prompts quote their task verbatim.
11. `main` Communication: tables, diagrams and short blocks over prose. Markdown plans hold no filler; the visual version is generated from them.
12. `all` Minimal code (ponytail) and one folder per feature.
13. `main` Context: delegate wide reading to subagents; tick tasks and record decisions and lessons as they happen; compact at phase boundaries.
14. `main` Use the ECC skill or agent that fits the action (see `guidebook:ecc-map`).
15. `all` Finish the goal: a task is not stopped until its goal is met and proven, locally and in CI/CD. A failure goes to analysis, fix, review and another run. Stop only for the owner's input, no alternative left, or a change to the approved design, a recorded decision or the plan's goals.
16. `all` Permission prompts: for a command that stays inside the project folder and contacts no remote, ask the owner once to choose "always allow" in Claude Code's prompt, or to save the allow rule themselves. When the approvals hook reports repeated approvals of one command prefix, the agent offers once with four options: "I'll pick 'don't ask again' next time", "Show me the line to paste", "Not now", "Never suggest for this"; a subagent passes it up. The agent never approves a prompt, edits permission settings, changes the permission mode or disables a hook. Commands outside the folder, on the network or outward are never part of "always" and follow `guidebook:autonomy`, except the lines setup shows at `auto`, which the owner pastes. The main session tells the owner which subagent waits and for what command. Every command sent for approval carries a description of what it does and to what; a bare command is never sent.
17. `main` Pings and time limits: when the session waits on the owner it sends a push notification; before a long run it gives an estimate and a limit of two to three times that; a job past its limit is killed, restarted once, then reported.

### Agents

| Agent | Model | Tools | Role |
|---|---|---|---|
| `planner` | fable | read, search, write under `docs/` only | High-level plans; records owner decisions inline |
| `implementer` | sonnet | all | One plan task, test first, ticks its checkbox in the same commit, never tags or pushes |
| `chore-runner` | haiku | all | Mechanical work; stops on any judgement call; never security-relevant work |
| `gate-reviewer` | opus | read, search, run tests | Ordered checklist; output `SEVERITY - file:line - problem - fix` |
| `bug-analyst` | opus | read, search, run | Reproduce, root cause, fix plan; hands to `implementer` |

- Fallback: if spawning `planner` fails because Fable is unavailable, spawn it again with the model overridden to Opus.
- Bodies are generalised from project-a's four agents; `bug-analyst` is new.
- Relation to ECC: guidebook's five agents do the planning, coding, chores, gate review and bug analysis. ECC agents are specialists the main session spawns in addition (language reviewers, `ecc:security-reviewer`, `ecc:e2e-runner`), with the model overridden to Opus for any review. Guidebook agents use ECC skills through the Skill tool; they spawn nothing.

### ECC map (`skills/ecc-map`)

One table, action to ECC skill or specialist agent: architecture, TDD guidance, language reviewers, security review, end-to-end and browser checks, verification loop, harness audit, strategic compact, checkpoints, session save and resume. It lists no ECC agent that duplicates a guidebook agent. A test checks every name in the table exists in the installed ECC, and is skipped when ECC is absent.

### Autonomy guard (`skills/autonomy`)

PreToolUse hook, `guard.mjs`, on Bash, PowerShell and the file-editing tools. Any change to `.guidebook/config.json`, the trust record, a Claude settings file, `.claude.json` or an installed plugin, by an edit tool or a shell command, is "ask" at every level, so an agent cannot raise its own level. A plain `node <plugin script> args` passes. Under `bypassPermissions` what is still asked at `auto` is "deny". Level `auto` and its lists: `docs/specs/2026-12-12-automation-design.md`. For shell commands it matches outward commands and decides from `autonomy`:

| Action | `ask` (default) | `push` | `merge` | `auto` |
|---|---|---|---|---|
| Local commit | allow | allow | allow | allow |
| Push a non-default branch, open or update a pull request | ask | allow | allow | allow |
| Merge own pull request | ask | ask | allow | allow |
| Approve a pull request; a `gh` alias or extension | ask | ask | ask | ask |
| Create a tag or release, deploy | ask | ask | ask | allow |
| Destructive: delete a remote ref, release or repository; weaken protection or security settings | ask | ask | ask | ask |
| Force-push, push to the default branch (by refspec or by git config), bypass a check (`--no-verify`, `--admin`) | deny | deny | deny | deny |

"ask" uses the hook's ask decision, so the owner gets the normal permission prompt. Allowed and unrelated commands get no hook output, so the normal permission flow applies. A command the guard cannot resolve (built by shell expansion or history expansion, a computed PowerShell call, a shell, interpreter, `source` or `iex` given neither inline code nor a plain script path, a script path written in the same command, `cmd /v`, a name redefined to run git or gh) is "ask" at every level (except a push of one of the exact shapes, or a plain `sed -i` edit beside a local check, both listed in `skills/autonomy/limits.md`: these are denied and sent back to the agent with their clear form named, decision 41), and "deny" when it carries a force flag, a default-branch push or a check skip. A command that names git or gh and has a runner, a heredoc or here-string, a `<` input, `<(` or `>(`, a background `&`, a subshell, or a pipe into anything but a text-only consumer with plain options (`tail -n 5`, `grep -c`, `cat` and the like; a plain `>` redirect does not count) is "deny" when its text, quoted parts included, holds one of those markers, and "ask" when it holds an outward step the guard did not resolve. Also unresolved: a file written and run in the same command, a text tool told to run a program (`sort --compress-program`, `rg --pre`), a push whose target the same command changes first (git config of push settings or the upstream, checkout or switch to a default branch; "deny" with a default name, `mirror` or `+refs` in the text), and a push to `<src>:HEAD`. Also unresolved: any write into a `.git/` directory (hooks, config); a written path handed to any command other than a text consumer, `git add/diff/apply/commit` or `gh pr/issue/api/release/repo view`; a `gh extension install/create/upgrade` from a local path; a build tool (`make`, `just`, `ninja`, `task`) given `-f` or run after a write; a git setting or environment variable that names a program (`core.editor`, `core.pager`, `alias.*`, `include.*`, `GIT_EDITOR`, `GIT_CONFIG_*` and the like) or, on a push, changes its target (`remote.*`, `push.*`, `branch.*`, `url.*`); and a push with no refspec, `HEAD` or `@` after a checkout or switch with `-t`, `-`, `@{-N}` or a default branch, `git branch -m`, `git symbolic-ref HEAD` or `git remote set-url`. A marker split by expansion (`${b}in`) stays "ask". Not seen: a script written in an earlier command, a custom hooks directory set outside the command. Outside what the guard can see: a script written in an earlier command and run alone, an alias defined in an earlier command, and an encoded payload; server-side branch protection is the backstop. The first push of a default branch that the remote does not have yet is "ask" at every level, not "deny". Deploy commands differ per project and are covered by rule 9, not by the hook.

### Context keeper (`skills/context-keeper`)

- State lives on disk: plan checkboxes, decisions, open questions. Nothing important exists only in conversation.
- `position.mjs` computes the position block at SessionStart from disk: branch, dirty or clean, current milestone, first unchecked task, number of open questions. Capped at 1,500 characters. No handoff file, no PreCompact hook.
- Rule: compact at phase boundaries (after a gate, before a new milestone), following ECC's strategic-compact suggestion.
- Token saving: rules under 10k with detail in on-demand skills, wide reading in subagents, Haiku for chores, two reviewers at every milestone gate and one senior reviewer once per pull request.

### Project contract (read by core, written by piece 2)

`.guidebook/config.json`, all keys optional:

| Key | Default | Meaning |
|---|---|---|
| `autonomy` | `ask` | `ask`, `push`, `merge` or `auto`. A level above `ask` holds only as far as this clone's trust record `<git common dir>/guidebook/trust.json` grants it, else `ask`; the lower of the session project's and the working repository's level holds. See autonomy guard |
| `autoSubagents` | `false` | `true` in the config and in the trust record lets subagents act at `auto`; else they act at `merge` |
| `planPath` | `docs/PLAN.md` | One file. Milestones are `### M<n>` headings; tasks are `- [ ]` / `- [x]` lines. Current milestone is the heading above the first `- [ ]` |
| `decisionsPath` | `planPath`, section `## Decisions` | Dated, numbered decisions |
| `questionsPath` | `docs/OPEN-QUESTIONS.md` | Open questions only, one heading `### Q<n>: title` each; numbers are never reused; an answered question moves to the decisions |
| `check` | none | The one command that runs every local check. Read by the gate, the rule 15 loop and generated CI |
| `targets` | none | OS list the project must build and pass on (`linux`, `windows`, `macos`). Read by setup and generated CI |
| `access` | `private` | `private` or `public`. Read by setup |
| `approvalSuggest` | `10` | Whole number. After this many approvals in a row of one kind of command, and at every multiple, the agent offers to make it permanent or to stop asking. `0` is off; any other value reads as 10. Read by `skills/autonomy/approvals.mjs` |
| `ping` | `true` | `false` is off: the Notification hook's toast and bell. Rule 17 is not affected. Read by `skills/visibility/ping.mjs` |
| `lessonRemind` | `true` | `false` is off: the reminder hook after a milestone or blocked commit. Any other value is on. Read by `skills/learning/remind.mjs` |

With no plan file, core creates nothing: answers are given in the reply and the agent offers to run setup.

### Testing

- `node --test` (no dependencies): rule size caps; rule tags valid; `tests/safeguards.test.mjs` pins the wording of the safeguard rules, the autonomy skill's always-blocked list and the guard hook entry; agent and skill frontmatter valid; every `guidebook:` and `ecc:` reference resolves; `inject.mjs` output for each SessionStart source, for SubagentStart, and for full and light mode; `position.mjs` against fixture plans; `guard.mjs` against a table of commands for each autonomy level; paths on Windows and Linux.
- `claude plugin validate` passes.
- Runtime check, run locally at the gate: start Claude Code with the plugin in a scratch project and confirm the rules are present, the five agents are listed, a subagent receives the `all` rules, a push triggers the permission prompt, and the position block is correct after compaction.
- CI: GitHub Actions on ubuntu and windows running the Node tests; actions pinned by SHA; read-only token.

## Risks

| Risk | Mitigation |
|---|---|
| Another process plugin is active and imposes its own planning steps | Process precedence rule. Owner decision 2026-12-09: guidebook's process governs, superpowers is switched off, ECC's flow is preferred |
| ECC renames a skill or agent | Reference test against installed ECC; dependency range `^2.2.0` |
| Injected rules crowd the context | Size cap tests; detail stays in skills |
| SubagentStart or the hook ask decision behaves differently from the docs | Verified in the runtime check; fallbacks: briefing template, and deny with a message |
| The guard misses an outward command written in an unusual way | A command it cannot resolve is asked, not passed (denied and sent back to the agent when a clear form is known, decision 41); rule 9 still applies; server-side branch protection is the backstop |
| Dev VM non-interactive shell has no `node` on PATH | Checked during install on the VM; ECC's own Node hooks already run there |

## Left to the builder

- Exact wording of rules, agent bodies and skill files.
- Hook output format details.
- Test file layout.
