# Guidebook project setup: design

Status: approved by owner 2026-12-10 · piece 2 of 5

## Purpose

One skill, `guidebook:setup`, takes a new or existing project to the point where core runs in full mode and CI, release and image files exist and are proven green.

## Goals

- S1. Pre-flight before any question: tools, git and GitHub login, where the work runs, target OS.
- S2. Questions in chat, grouped, with selectable options, from a template file in the plugin.
- S3. Detect what a project already has. Fill gaps only. Never overwrite without asking.
- S4. Write the project contract, the plan, CI, a tag-driven release and an image build.
- S5. Prove it: checks pass locally and in CI on every target OS before setup reports done (rule 15).
- S6. Re-runnable: answers are stored; a second run asks only what changed or is missing.
- S7. Stack-neutral: Node, Python, Go and Docker-only projects work; anything else works by naming its commands.

## Non-goals

- Deployment scripts. Deployment is asked about and written into the plan as a milestone.
- GitHub hardening (rulesets, branch protection). Offered as a plan task.
- Harness map, plan artifacts, control panel (piece 3). Lessons loop (piece 4). Add-ons (piece 5).
- Hosts other than GitHub. Cloud sessions.

## Decisions

- 2026-12-10, owner: questionnaire "In chat".
- 2026-12-10, owner: scope "New and existing".
- 2026-12-10, owner: release depth "CI + tags + image".

- 2026-12-10, owner: "approved with P1 to P4, include security.md for both public and private".
- 2026-12-10, owner, after the gate and security reviews: "Approve all four". (1) In an existing project setup also creates missing files (plan, changelog, CI, release workflow, Dependabot, one test stub) and never overwrites. (2) A new Python project gets ruff as a dev dependency. (3) Pre-flight never contacts the git remote; the first push proves it works. (4) Repository visibility and app access are two separate questions.

Approved proposals:

- P1. A project may keep rules about its own domain (content, data safety, scraping limits). Process rules are guidebook's. A kept rule that loosens autonomy, GateGuard or checks is refused.
- P2. A release starts only from a `vX.Y.Z` tag the owner approves. No automatic release on a version bump.
- P3. An image is offered only for service and website projects. Dockerfile skeletons ship for Node and Python; other stacks keep their own Dockerfile or get a plan task.
- P4. The secret scan runs on private repositories too.

Owner answers to the build plan's questions:

- 2026-12-10, owner, runtime check repositories: "Yes, two repos". `guidebook-setup-check-node` and `guidebook-setup-check-python`, private, left in place; the owner deletes them.
- 2026-12-10, owner, pre-push hook: "You run one command". Setup prints `git config core.hooksPath .githooks`, the owner runs it, setup confirms with `git config --get core.hooksPath`. The guard is not changed.
- 2026-12-10, owner, `SECURITY.md`: "No email address". Created when missing, existing kept. Public: use GitHub private vulnerability reporting. Private: report to the repository owner directly, not in an issue.
- 2026-12-10, owner, licence: "No licence file". The first commit is README only; a public project gets a "choose a licence" plan task.

Planner decisions (main session, 2026-12-10, not the owner's):

- The preset defaults table below is adopted; `cmdInstall` joins the Stack group.
- The skill updates `.guidebook/setup.json` with the edit tools after Preview approval; it is the fourth skill-edited file. `render.mjs` still creates it on the first run.
- The Release group gains `startCommand` and `port`, shown only when an image is wanted; `healthEndpoint` is required for the Node and Python skeletons.
- The stale-pin test fails, not warns, at six months.
- The runtime check covers the Node and Python presets.
- Decided during the gate, not by the owner: the owner names the CI and release workflow; `.gitignore` is generated; runtime images take security updates and drop npm.

## Sources

| Fact | project-a | project-b | project-c | Setup takes |
|---|---|---|---|---|
| Stack | TypeScript, npm workspaces, Node 26 | Python 3.12, uv | Hugo, Go, Docker-only | Four presets plus "other" |
| One local check command | `npm run verify` | `scripts/check.sh` | none | Always one check command, same as CI |
| Pre-push hook | yes, blocks | yes | none | Offered |
| CI | SHA pins, read-only token, concurrency cancel, drafts skipped, Windows job on demand | same, plus gitleaks, CodeQL, pip-audit | same, plus Trivy, govulncheck | Shared base; scans by public or private |
| Release | `vX.Y.Z`, changelog section required, release after green CI | `vX.Y.Z` by hand | `vX.Y.Z` by hand | `vX.Y.Z`, changelog required, release only after green CI |
| Image | GHCR, sha and version tags, digest pinned | GHCR, multi-arch, SBOM | GHCR, version only | GHCR, version and sha tags, digest in release notes |
| Deploy | Unraid, pull-based updater with rollback | Unraid, manual | Unraid, auto-update with rollback | Plan milestone, not generated |
| Git login | SSH key, `ssh -T` | `gh` for hardening | tokens, deploy key | Pre-flight checks both |
| Node missing in non-interactive shells | reported by pre-push | - | - | Pre-flight check |

## Flow

```mermaid
flowchart LR
  A[Pre-flight] --> B[Detect]
  B --> C[Ask]
  C --> D[Preview]
  D -->|owner approves| E[Write]
  E --> F[Verify locally]
  F --> G[Push and watch CI]
  G -->|red| F
  G -->|green| H[Done: plan M1 ready]
```

### 1 Pre-flight (`preflight.mjs`, read-only)

| Check | Pass | Fail |
|---|---|---|
| `git` present, inside a repo or an empty folder | continue | offer `git init` |
| Where the work runs: SSH session, WSL, Windows, macOS, Linux | detected, owner confirms | ask |
| `node` on PATH, also in a non-interactive shell (`sh -c 'command -v node'`; on Windows also `cmd /c where node`) | continue | stop: hooks would not run; show the fix |
| `gh auth status`: logged in; token scope `repo` | continue | show the login command; owner runs it |
| Token scope `workflow`, for an HTTPS remote | continue | warn only: git may push with another credential than `gh` |
| `gh auth status` shows no scopes (fine-grained token or `GH_TOKEN`) | warn: cannot be checked; the first push will tell | - |
| Remote protocol, read locally. Pre-flight never contacts the remote; the first push proves it is reachable | continue | report |
| `docker` present, when an image is wanted | continue | image step becomes a plan task; installed but the daemon is not running, or did not answer in time: warn, CI can still build the image |
| `claude plugin list` shows `guidebook` and `ecc` enabled; `ECC_GATEGUARD` is not `off` | continue | stop |

Pre-flight never changes anything and never asks for a secret. The image is pushed by CI with the workflow's own token, so no package scope is needed locally.

Setup runs in the main session only: a subagent cannot ask the owner. Questions use the question tool, at most four per call, each with a free-text answer.

### 2 Detect (`detect.mjs`, read-only)

Finds: stack and runtime pin, package manager, check commands, existing workflow files with their triggers and a suggestion of which is CI and which releases (the owner decides: when a project has workflow files, setup asks which file is CI and which releases, or none), Dependabot, `SECURITY.md`, Dockerfile, plan file (at the configured `planPath`), agent rule files (`CLAUDE.md`, `.claude/rules`, `.claude/agents`), default branch, remote, tags, licence. Output is JSON; each item is `found`, `missing` or `conflict`. An existing plan with no `### M<n>` heading or no task line (`- [ ]` or `- [x]`) is a `conflict`: Preview proposes a conversion.

### 3 Ask (`questions.json`)

Detected answers are shown as the recommended option. A group with nothing open is skipped.

| Group | Questions |
|---|---|
| Project | type (app, website, service, game, CLI, library); one-line use case; public or private access; for a new repository its name and visibility |
| Project rules | hard rules of this project's domain, free text (P1) |
| Environment | where development runs; target OS list for build and tests |
| Stack | preset (Node, Python with uv, Go, Docker-only, other); runtime version; the install, lint, typecheck, test, e2e and build commands |
| CI | e2e in CI or local only. The OS matrix is the target OS list; the default branch comes from detect |
| Security | follows public or private (table below); owner may add or drop a scan |
| Release | image yes or no (service and website only, P3); image name; when an image is wanted: start command and port |
| Deployment | target; trigger; rollback; health endpoint (required for the Node and Python image skeletons). Recorded, not generated |
| Git | merge style (merge commit or squash); pre-push hook yes or no |
| Autonomy | `ask`, `push` or `merge`; `auto` is only the offer at the end of Verify |
| Existing rules (adopt only) | per rule file: keep as a domain rule, or retire because guidebook covers it (P1) |

Preset defaults, shown as the recommended answers when detection finds nothing:

| Preset | Runtime | Install | Lint | Typecheck | Test | Build | Audit | Test stub |
|---|---|---|---|---|---|---|---|---|
| Node | 26 | `npm ci` | detected from `package.json` scripts | detected | detected | detected | `npm audit --audit-level=high` | `node:test` |
| Python with uv | 3.12 | `uv sync` | `uv run ruff check .` | none | `uv run python -m unittest discover -s tests` | none | `uvx pip-audit` | stdlib `unittest` |
| Go | asked | `go mod download` | `go vet ./...` | none | `go test ./...` | `go build ./...` | `govulncheck` | `_test.go` |
| Docker-only, other | asked | asked | asked | asked | asked | asked | none; a plan task | none |

A new project with no stack files uses each preset's `fresh` defaults and gets a starter `package.json` or `pyproject.toml` (ruff in the dev group); the lockfile or `go.mod` is an M0 plan task the skill runs in Verify. A pinned uv and pip-audit version come from `pins.json`.

Security follows two separate answers: `access` (who can reach the running app) and `repoVisibility` (the GitHub repository). Both are always asked.

| Scan | Default when |
|---|---|
| Dependency audit for the stack | always |
| Dependabot, grouped | always |
| Secret scan (gitleaks) | always |
| CodeQL | the repository is public |
| Image scan (Trivy), when an image is wanted and a Dockerfile exists or is generated | access is public |
| A security milestone in the plan | access is public |

`SECURITY.md` is always created when missing; its wording and the "choose a licence" task follow the repository's visibility.

Answers are checked before anything is rendered: control characters, backticks and HTML comment markers are refused, and a value that looks like a credential stops the run without being echoed.

### 4 Preview

One table: every file to create, every existing file setup proposes to change (with the diff), every plan task. Nothing is written before the owner approves it.

### 5 Write

`render.mjs` creates files that do not exist, in a new and in an existing project alike, and refuses any path that exists or is reached through a link. Four files are changed by the skill itself with the edit tools, so every change is visible and gated:

- `.guidebook/config.json`: the autonomy guard asks the owner on every write. `render.mjs` never touches it.
- `.guidebook/setup.json`: `render.mjs` creates it on the first run; on a re-run the skill updates it after Preview approval.
- The plan: setup tasks and dated decisions are appended.
- `CLAUDE.md`: one block between `<!-- guidebook:start -->` and `<!-- guidebook:end -->`, replaced whole on a re-run.

| File | New project | Existing project |
|---|---|---|
| `.guidebook/config.json` | created | created or merged |
| `.guidebook/setup.json` (answers, no secrets) | created | created; updated by the skill on a re-run |
| `docs/PLAN.md` | M0 Setup, then milestones for deployment and, if public, security and a "choose a licence" task; answers recorded under `## Decisions` | created if missing; an existing plan is kept, `planPath` points to it, setup tasks and decisions appended only on approval |
| `README.md` section "Develop": tools, start, check, release | created | proposed if missing |
| One passing test stub for the preset, when the project has no tests | created | created |
| `docs/OPEN-QUESTIONS.md` | created | created if missing |
| `.gitignore` | created per preset when missing | existing never changed; a plan task when its main entry (such as `node_modules/` or `.venv`) is missing |
| Check script (`scripts/check.mjs`) and `check` entry in config | created | existing check command reused |
| `.githooks/pre-push`, if chosen | created; the owner switches it on with `git config core.hooksPath .githooks`, setup confirms with `git config --get core.hooksPath` | existing kept |
| `SECURITY.md`, private and public, no email address | created | existing kept |
| `.github/workflows/ci.yml` | created | created if missing; existing kept, gaps listed as plan tasks |
| `.github/workflows/release.yml` | created | created when the owner names no release workflow, unless a file already holds the name `release.yml` or the CI name is taken: then a plan task; it queries the CI workflow the owner named |
| `.github/dependabot.yml` | created | same |
| `Dockerfile`, `.dockerignore`, if an image is wanted | Node or Python skeleton: multi-stage, digest-pinned base, non-root, healthcheck; the final stage applies security updates newer than the pinned base, and the Node runtime image has no npm, npx or corepack, so a generated Node image's start command is a direct command (`node server.mjs`), not `npm start` | existing kept |
| `CHANGELOG.md` | created | existing kept |
| `CLAUDE.md` | marked block: stack, commands, domain rules | marked block added; the rest untouched |

Generated workflows:

- Actions pinned by SHA, concurrency cancel, `persist-credentials: false`, job timeouts. Never `pull_request_target`.
- CI runs on `pull_request` and on push to the default branch, and calls the one check command. Top-level `permissions: contents: read`.
- Release triggers on a `vX.Y.Z` tag. It is created when the owner names no release workflow, unless a file already holds the name `release.yml` or the CI name is taken: then a plan task. Its first job fails unless the tag's commit is on the default branch, the CI workflow has a successful run for it, every check run on it completed as success, skipped or neutral, and the changelog has the version's section. The image is built only when a Dockerfile exists. Only the publish job holds `contents: write` and `packages: write`. It builds and pushes the image to GHCR with version and commit tags and creates the GitHub release with the image digest in its notes.
- Tag protection is part of GitHub hardening, a plan task.

New config keys, all optional, added to core's project contract table in the same commit:

| Key | Read by | Meaning |
|---|---|---|
| `check` | the gate and rule 15 loop (`guidebook:workflow`), generated CI | the one command that runs every local check |
| `targets` | setup, generated CI | OS list the project must build and pass on |
| `access` | setup | `private` or `public` |

### 6 Verify

1. Run the check command locally. Red: the failure loop of rule 15. The session must run in the project folder: the guard blocks a default-branch push from another repository unless it is one plain `git -C <path> push`.
2. New repository: after asking, `gh repo create` with the chosen name and visibility; the remote is added explicitly in the protocol the owner chooses; one initial commit on the default branch (README only) and its first push, which the guard asks about.
3. Commit the setup files on `chore/guidebook-setup`.
4. Push and open a ready (not draft) pull request, as the autonomy level allows. Watch CI on every target OS to its result.
5. Report: what was created, what was left alone, what waits in the plan.
6. CI green: offer once to run at autonomy level `auto`, "keep asking" first (`skills/setup/auto.md`; section 6 of the automation design).

Setup is done only when CI is green or the owner chose not to push.

## Layout

```
skills/setup/
  SKILL.md          the procedure above
  questions.json    groups, questions, options, defaults
  preflight.mjs     checks, JSON out
  detect.mjs        project facts, JSON out
  render.mjs        answers + templates -> new files only; never the config
  templates/        ci, release, dependabot, Dockerfile (Node, Python), plan, check script, hook, test stub, pins.json
  tests/
```

No new standing rule. `guidebook:ask-first` and the light-mode line point to `guidebook:setup`.

## Testing

- Unit: `preflight`, `detect` and `render` against fixture projects for each preset, on Windows and Linux.
- Every generated workflow parses as YAML and every action is SHA-pinned.
- Render twice gives the same files; render over an existing file changes nothing.
- Runtime, at the gate: run setup in a scratch project for the Node and Python presets and push each to its throwaway private repository (`guidebook-setup-check-node`, `guidebook-setup-check-python`); CI must go green.
- Adoption dry run on copies of the three source projects: preview only, nothing written to the originals.

## Risks

| Risk | Mitigation |
|---|---|
| A generated workflow fails on a stack variant | "other" preset takes commands as given; verify step catches it before done |
| Setup overwrites project work | Render refuses existing files; changes go through preview and approval |
| Pinned action SHAs in templates go stale | Dependabot in every project; each template pin carries its date in `templates/pins.json`, and a test fails for pins older than six months |
| Adoption retires a project rule guidebook does not cover | Per-file decision by the owner; kept domain rules stay in the project |
| A kept rule weakens guidebook's safeguards | P1: refused at Preview |
| Questionnaire grows long | Detection pre-fills; groups with nothing open are skipped |

## Milestones (for the build plan)

| M | Content |
|---|---|
| M0 | Question template, config keys, fixtures |
| M1 | Pre-flight and detect |
| M2 | Render and templates: plan, config, check script, hook |
| M3 | CI, release, dependabot, Dockerfile templates per preset |
| M4 | Skill procedure, adoption path, light-mode pointer |
| M5 | Gate: runtime check per preset, adoption dry runs, review |
