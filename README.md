# guidebook

A Claude Code plugin that shares agent rules, model routing, workflow gates and an autonomy guard across every project, and shows project state: a harness map, plan pages and a local panel.

Every milestone gate has two reviewers in parallel: a mid to senior engineer (Opus) and a senior security expert (Opus). Once a pull request is open, a senior engineer (Fable, Opus if unavailable) reviews the whole of it; see `skills/model-routing`.

## Install

```
/plugin marketplace add GediminasNarbutas/guidebook
/plugin install guidebook@guidebook
```

Requires the ECC plugin 2.2 or newer.

MIT, see `LICENSE`. `skills/ponytail` keeps its own MIT licence, see its `LICENSE`.

## Set up a project

Run `guidebook:setup` in the project, new or existing. It checks the environment, detects the stack, asks its questions, shows a preview and writes only after you approve.

What it writes:

- `.guidebook/config.json` and `.guidebook/setup.json` (answers, no secrets)
- A plan file, `docs/OPEN-QUESTIONS.md` and a marked block in `CLAUDE.md`
- A check script and, if chosen, a `.githooks/pre-push` hook
- `.github/workflows/ci.yml`, `.github/workflows/release.yml` and `.github/dependabot.yml`
- `SECURITY.md`, `CHANGELOG.md` and a Develop section in the README
- A Node or Python `Dockerfile` and `.dockerignore`, if an image is wanted

What it never does:

- Overwrite an existing file
- Write the autonomy setting from a script, or raise it to `auto` unasked
- Ask for a secret
- Run `git config core.hooksPath`

Details: [setup design](docs/specs/2026-12-10-setup-design.md) and [setup plan](docs/plans/setup.plan.md).

## Fewer permission prompts

Rule 16: for commands that stay inside the project folder, the agent asks you once to choose "always allow". You can also save the rules yourself in the project's `.claude/settings.local.json` (local to your machine, not committed). The agent never writes this file. Every approval prompt states what the command will do, in a short line above it.

After you approve the same kind of command 10 times in a row, and at every 10 after that, the agent offers once to make it permanent. You choose:

- "I'll pick 'don't ask again' next time": the next prompt has that choice and Claude Code saves it itself.
- "Show me the line to paste": the agent shows the exact allow rule to put under `permissions.allow` in `.claude/settings.local.json`. You paste it; the agent never does.
- "Not now": nothing changes; the next offer comes 10 approvals later.
- "Never suggest for this": that kind of command is not offered again. Only a small file in the project's git folder changes, never a permission setting.

A denied prompt, or one left unanswered for 10 minutes, starts the count again. Commands that reach outside the folder, use the network (curl, ssh, scp, git fetch, pull or push, npm publish, docker push, any `gh`) or are outward steps (push, pull request, merge, tag, release, deploy) are never counted or offered. A command that looks like it holds a secret (a word with `=`, `token`, `password`, a long random string) is not recorded either. The count is of approved prompts as Claude Code reports them, not proof that each was your own click. The count lives per machine and per project in `<git folder>/guidebook/approvals.json`, not committed.

Switch it off or change the number with `approvalSuggest` in `.guidebook/config.json`: a whole number, default 10, `0` is off (nothing is recorded).

Example, the rules used for this repository:

```json
{
  "permissions": {
    "allow": [
      "Bash(npm test)",
      "Bash(node --test:*)",
      "Bash(node skills/:*)",
      "Bash(claude plugin validate:*)",
      "Bash(git status:*)",
      "Bash(git diff:*)",
      "Bash(git log:*)",
      "Bash(git add:*)",
      "Bash(git commit:*)",
      "Bash(git rev-parse:*)"
    ]
  }
}
```

- Replace `npm test` and `node skills/` with your project's own test command and script folder.
- A rule for a script runner (`npm test`, `npm run`, `make`) covers whatever that script later becomes. Save one only for scripts you review.
- Leave out push, pull request, merge, tag, `gh`, `docker` and `ssh`: they reach outside the folder and stay asked. The one exception is the list under Full automation.

## Full automation

A fourth autonomy level, `auto`, above `merge`. `guidebook:setup` offers it once, after CI is green: "keep asking" (your level stays) or "run fully automatic".

- Done unasked: push, pull requests, merge after green CI, tag, release, deploy, workflow runs, publishing plan pages.
- Never changes: force-push, pushing to the default branch and skipping checks are blocked at every level.
- Still asked: approving a pull request, merging by a GraphQL mutation, rebasing a pull request branch, a `gh` alias or extension, destructive actions (deleting a remote ref, a release or a repository, archiving, keys, secrets and variables), any write that could weaken branch protection or security settings, Claude settings, permissions and plugins, the autonomy setting, new dependencies and a missing secret. Under `bypassPermissions` only what the guard hook itself asks is blocked; dependencies, secrets and other instruction-only items are not enforced there.
- This clone only: the config says the level and `<git folder>/guidebook/trust.json` grants it, `{ "autonomy": "auto" }`. The same holds for `push` and `merge`: the lower of the two files wins, and a clone, a fork or another machine has no record and acts as `ask`. Setup writes the record; a session with another repository acts at the lower of the two levels.
- At `auto`, subagents act at `merge`. To give them `auto`, put `"autoSubagents": true` in the config and in the trust record.
- Turn it on: say yes to setup's offer. The guard asks on both writes and you approve. In a `bypassPermissions` session it blocks them, so setup prints the line and the record and you write both.
- Turn it back: set `autonomy` to `push` or `merge` and lower the trust record to match, or set `ask` and delete the record.

Claude Code's own prompt stays until you paste these lines into `permissions.allow` in `.claude/settings.local.json`. The agent never writes that file. With the `gh api` and `gh repo edit` lines, a risky write the guard does not list gets no second prompt, so protect the default branch on the server.

```
Bash(git push *)
Bash(git tag *)
Bash(gh pr create *)
Bash(gh pr edit *)
Bash(gh pr ready *)
Bash(gh pr comment *)
Bash(gh pr merge *)
Bash(gh pr review *)
Bash(gh pr view *)
Bash(gh pr checks *)
Bash(gh run list *)
Bash(gh run view *)
Bash(gh run watch *)
Bash(gh release create *)
Bash(gh release edit *)
Bash(gh release upload *)
Bash(gh workflow run *)
Bash(gh api *)
Bash(gh repo create *)
Bash(gh repo edit *)
Bash(git fetch *)
Bash(git pull *)
Bash(git switch *)
Bash(git status *)
Bash(git diff *)
Bash(git log *)
Bash(git add *)
Bash(git commit *)
```

## Pings

When a session waits on you (a permission prompt, a question, idle input) you get a ping. Not at every turn end.

- Every system: a terminal bell, also in the local terminal over SSH.
- Windows: a toast titled `guidebook`.
- Phone: the agent's `PushNotification` call, only when Remote Control is connected.
- `ping: false` in `.guidebook/config.json` turns the toast and the bell off. Nothing leaves the machine through the hook.

Estimates and limits: before a run expected to take over about a minute, the agent gives a rough estimate and a limit of two to three times it. (rule 17)

## See the project

- Map: `docs/plans/harness.plan.md` is generated from the rules, hooks, agents and config. Committed; never edited by hand.
- Plan pages: each `docs/plans/<name>.plan.md` has a generated `<name>.plan.html` next to it, committed in the same commit as the plan change. A page is made to be read at a glance: stages and decisions collapse to a name and a progress bar, each task shows one header with its details one click deeper, risks carry a traffic light, and a button switches light and dark.
- Artifact: after a plan merges to the default branch, the agent publishes the plan page as a private artifact, once you approve, or unasked at `auto`. You share it; the agent cannot. The slug and address are committed once in `.guidebook/artifacts.json`. The published version and hash are per machine, not committed.
- Panel: on request, the agent starts a local, read-only page on 127.0.0.1 (default port 4519) and gives you its address. It exits after 30 minutes without a request. Per machine; nothing is committed.

## Lessons

A lesson is a short record of something that went wrong, with its evidence: a fix that failed twice, a HIGH or CRITICAL review finding, or your correction.

- Where: `docs/LESSONS.md` in the project, committed. The main session writes it; a subagent only reports a candidate. You can dictate one in chat.
- Check: `skills/learning/lessons.mjs check` fails on secrets, personal data, web addresses, hidden characters, wording that orders an agent, a format error (any extra line in a lesson included) or a limit. It prints the kind and the line, never the text. A lesson is closed by a decision that cites it, read from `decisionsPath` in `.guidebook/config.json`, else from the `## Decisions` section of the plan and of every `*.plan.md` beside it. After its commit only the Status line of a lesson changes. One whose content, as committed, the check rejects may be removed, only after your recorded decision that cites it; its number is never reused.
- From lesson to rule: at a milestone gate the agent shows you the lesson, its evidence, the exact change and its length. You choose "Approve", "Approve with my wording", "Reject" or "Later". Rule text changes only after your recorded decision, through a pull request and the normal gate, at every autonomy level.
- Never loosened: the autonomy rules, the always-blocked list, GateGuard, the no-attribution rule, permission prompts and "ask, do not assume". Tests pin their wording, so a removed or changed safeguard turns the checks red; the gate reviewer catches an exception added beside it.
- Sharing: a general lesson reaches this plugin only when you start a session in the guidebook repository. It is rewritten without project, machine or personal names first. Nothing is sent by itself.
- Reminder: after a milestone commit (`chore(m1): ...`) or a blocked one (`wip(m1): blocked ...`) a hook reminds the agent to record lessons. It prints a fixed text and a count, never lesson text. `lessonRemind: false` in `.guidebook/config.json` turns it off.

## Docs

- Design: [docs/specs/2026-12-09-core-design.md](docs/specs/2026-12-09-core-design.md)
- Plan: [docs/plans/core.plan.md](docs/plans/core.plan.md)
- Visibility design: [docs/specs/2026-12-10-visibility-design.md](docs/specs/2026-12-10-visibility-design.md)
- Visibility plan: [docs/plans/visibility.plan.md](docs/plans/visibility.plan.md)
- Full automation design: [docs/specs/2026-12-12-automation-design.md](docs/specs/2026-12-12-automation-design.md)
- Full automation plan: [docs/plans/automation.plan.md](docs/plans/automation.plan.md)
- Learning design: [docs/specs/2026-12-12-learning-design.md](docs/specs/2026-12-12-learning-design.md)
- Learning plan: [docs/plans/learning.plan.md](docs/plans/learning.plan.md)
- Example configs: [examples/README.md](examples/README.md)
