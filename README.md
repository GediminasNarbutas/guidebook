# guidebook

A Claude Code plugin that shares agent rules, model routing, workflow gates and an autonomy guard across every project.

## Install

```
/plugin marketplace add GediminasNarbutas/guidebook
/plugin install guidebook@guidebook
```

Requires the ECC plugin 2.2 or newer.

Private. All rights reserved. `skills/ponytail` is MIT, see its LICENSE.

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

## Docs

- Design: [docs/specs/2026-12-09-core-design.md](docs/specs/2026-12-09-core-design.md)
- Plan: [docs/plans/core.plan.md](docs/plans/core.plan.md)
