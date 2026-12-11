# guidebook

A Claude Code plugin that shares agent rules, model routing, workflow gates and an autonomy guard across every project, and shows project state: a harness map, plan pages and a local panel.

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
- Write the autonomy setting from a script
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
- Leave out push, pull request, merge, tag, `gh`, `docker` and `ssh`: they reach outside the folder and stay asked.

## Pings

When a session waits on you (a permission prompt, a question, idle input) you get a ping. Not at every turn end.

- Every system: a terminal bell, also in the local terminal over SSH.
- Windows: a toast titled `guidebook`.
- Phone: the agent's `PushNotification` call, only when Remote Control is connected.
- `ping: false` in `.guidebook/config.json` turns the toast and the bell off. Nothing leaves the machine through the hook.

Estimates and limits: before a run expected to take about a minute, the agent gives a rough estimate and a limit of two to three times it. A job past its limit is killed, restarted once, then reported (rule 17).

## See the project

- Map: `docs/plans/harness.plan.md` is generated from the rules, hooks, agents and config. Committed; never edited by hand.
- Plan pages: each `docs/plans/<name>.plan.md` has a generated `<name>.plan.html` next to it, committed in the same commit as the plan change.
- Artifact: after a plan merges to the default branch, the agent publishes the plan page as a private artifact, once you approve. You share it; the agent cannot. The slug and address are committed once in `.guidebook/artifacts.json`. The published version and hash are per machine, not committed.
- Panel: on request, the agent starts a local, read-only page on 127.0.0.1 (default port 4519) and gives you its address. It exits after 30 minutes without a request. Per machine; nothing is committed.

## Docs

- Design: [docs/specs/2026-12-09-core-design.md](docs/specs/2026-12-09-core-design.md)
- Plan: [docs/plans/core.plan.md](docs/plans/core.plan.md)
- Visibility design: [docs/specs/2026-12-10-visibility-design.md](docs/specs/2026-12-10-visibility-design.md)
- Visibility plan: [docs/plans/visibility.plan.md](docs/plans/visibility.plan.md)
