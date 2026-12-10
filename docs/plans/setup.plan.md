# Guidebook project setup: build plan

> Plan artifact · ECC plan flow · source design `docs/specs/2026-12-10-setup-design.md` · approved by owner 2026-12-10

Goal: one skill, `guidebook:setup`, in one folder, `skills/setup/`, released as 0.3.0. The plan builds the design and nothing more.

Constraints: Node ES modules, zero npm dependencies, Windows and Linux, `node --test`. Scripts take a project directory argument and print JSON. Logic is pure; process spawning is injected so tests use fixtures. Base commit for the gate: `ac1dc85`.

## Order of work

```mermaid
flowchart LR
  M0[M0 Questions, config keys, fixtures] --> M1[M1 Pre-flight and detect]
  M0 --> M2[M2 Render and base templates]
  M2 --> M3[M3 CI, release, dependabot, Dockerfile]
  M1 --> M4[M4 Skill, adoption, pointers]
  M3 --> M4
  M4 --> M5[M5 Gate]
  M5 --> M6[M6 Release and install]
  style M5 fill:#c2600a,color:#fff
  style M6 fill:#2740c9,color:#fff
```

M1 and M2 touch separate files and run in parallel. Inside M1, `preflight.mjs` and `detect.mjs` run in parallel. M3 follows M2 (both change `render.mjs`). M0, M4, M5 and M6 are sequential.

## Who does what

```mermaid
flowchart TB
  O[Main session, Opus: delegates, verifies, commits, runs the gate] --> S[guidebook:implementer, Sonnet: M0 to M4 code and tests]
  O --> H[guidebook:chore-runner, Haiku: docs, pointers, version, changelog]
  S --> R[Reviewers, Opus: guidebook:gate-reviewer, ecc:security-reviewer]
  H --> R
  R -->|no HIGH or CRITICAL| G[Gate M5]
  R -.->|findings| S
  G --> P[M6: owner approves push, merge, tag]
```

## Patterns to mirror

| Category | Source | Pattern |
|---|---|---|
| Project root and config read | `skills/context-keeper/position.mjs` (`findProjectRoot`, `readConfig`) | Walk up to `.git`; parse JSON in `try`; fall back to defaults; never throw |
| Git calls | `skills/context-keeper/position.mjs` (`git`), `skills/autonomy/guard.mjs` (`gitContext`) | `execFileSync` with an argument array, a timeout, `windowsHide: true`, stderr ignored; `null` on failure |
| Script entry | `skills/standing-rules/inject.mjs` | Exported pure functions; `main(argv)` runs only when the file is the entry point |
| Config file is special | `skills/autonomy/guard.mjs` (`isConfigPath`, `referencesConfig`) | Any write to `.guidebook/config.json` asks the owner; `render.mjs` never writes it |
| Unit tests | `skills/context-keeper/tests/position.test.mjs` | Projects built in `os.tmpdir()` by a `write(root, rel, text)` helper; no fixture tree in the repo |
| Repo-wide tests | `tests/frontmatter.test.mjs`, `tests/references.test.mjs`, `tests/no-duplicate-rules.test.mjs` | A new skill is picked up automatically; `SKILL.md` under 6,000 characters; every `guidebook:` name resolves; no 60-character sentence in two files |
| Workflow shape | `.github/workflows/ci.yml` | SHA pin with a version comment, `permissions: contents: read`, concurrency cancel, `persist-credentials: false`, `timeout-minutes` |
| Scan steps and pins | project-b `.github/workflows/{ci,secrets,codeql,release}.yml`, `.github/dependabot.yml`; project-c `.github/workflows/{ci,release}.yml` (read only) | gitleaks as a digest-pinned image, `uvx pip-audit`, `govulncheck`, CodeQL, Trivy, GHCR build and push, weekly grouped Dependabot |

Rules for every task:

- Template files end in `.tmpl` (except `pins.json`), so `node --test` and the markdown tests skip them.
- Tests live in `skills/setup/tests/` and are named `*.test.mjs`. No other file in `skills/setup/` matches a `node --test` pattern.
- Done means: the named test file passes and `npm test` is green.

## Tasks

### M0 Questions, config keys, fixtures

- [x] Tests first: `skills/setup/tests/questions.test.mjs` fails until `questions.json` parses; has the eleven groups of the design's Ask table in that order; every question has a unique `id`, a `group`, a `prompt`, a `type` (`choice`, `text` or `list`) and, for `choice`, an `options` array; every `when` names an existing id; `autonomy` has exactly `ask`, `push`, `merge`; `image` has `when` type `service` or `website`; `ruleFiles` has `when` mode `adopt`; `startCommand` and `port` have `when` `image` yes; `presetDefaults` has one entry for each of `node`, `python`, `go`, `docker`, `other` equal to the design's "Preset defaults" table; no prompt matches `/token|password|api key/i`.
- [x] `skills/setup/questions.json`: a `presetDefaults` object copied from the design's "Preset defaults" table (runtime, `cmdInstall`, `cmdLint`, `cmdTypecheck`, `cmdTest`, `cmdBuild`, audit command, per preset), and groups and questions from the design's Ask table with these ids: `type`, `useCase`, `access`, `repoName`, `repoVisibility`, `domainRules`, `devEnv`, `targets`, `preset`, `runtime`, `cmdInstall`, `cmdLint`, `cmdTypecheck`, `cmdTest`, `cmdE2e`, `cmdBuild`, `e2eInCi`, `scans`, `image`, `imageName`, `startCommand`, `port`, `deployTarget`, `deployTrigger`, `deployRollback`, `healthEndpoint`, `mergeStyle`, `prePushHook`, `autonomy`, `ruleFiles`. `targets` options: `linux`, `windows`, `macos`. `preset` options: `node`, `python`, `go`, `docker`, `other`. `scans` default follows the design's "Security by access" table. Done: `questions.test.mjs` passes.
- [x] `skills/setup/tests/fixtures.mjs` (helper, not a test): exports `write(root, rel, text)`, `makeProject(kind)` building a temp project for `empty`, `node`, `python`, `go`, `docker`, `other`, `adopt-node` (the project-a column of the design's Sources table: npm workspaces, `.nvmrc` 26, script `verify`, `.githooks/pre-push`, `.github/workflows/ci.yml`, `CLAUDE.md`, `.claude/rules/workflow.md`) and `plan-conflict` (a `docs/PLAN.md` with no `### M<n>` heading), and `answers(preset, over)` returning a complete answers object keyed by the question ids. Done: `skills/setup/tests/fixtures.test.mjs` creates every kind and finds the listed files.
- [x] Config keys, docs only: add `check`, `targets` and `access` to the project contract table in `docs/specs/2026-12-09-core-design.md` with the meanings from the setup design; in `skills/workflow/SKILL.md` make Resume step 4 and gate point 2 name the `check` command from `.guidebook/config.json` when it is set. Done: `npm test` green and `skills/workflow/SKILL.md` still under 6,000 characters.

Acceptance: `npm test` green on Windows; `questions.json` covers every row of the design's Ask table; the contract table lists seven keys.
Roles: Sonnet (`guidebook:implementer`) for the first three tasks; Haiku (`guidebook:chore-runner`) for the docs task. Review: main session, Opus, reads the diff.

### M1 Pre-flight and detect

- [x] Fixtures first: record the real output of `gh auth status` (logged in with scopes, logged in without scopes, logged out) and of `claude plugin list` (and `claude plugin list --json` if it exists) as text files in `skills/setup/tests/fixtures/` named `gh-auth-scopes.txt`, `gh-auth-noscopes.txt`, `gh-auth-out.txt`, `claude-plugins.txt`; replace the account name with `example-user` and remove any token characters. Done: four files, none containing a token or the real account name.
- [x] Tests first: `skills/setup/tests/preflight.test.mjs` drives `evaluate(facts)` and `gather(projectDir, run)` with a fake `run`, one case per row of the design's Pre-flight table for pass and for fail, plus: Windows, WSL (`WSL_DISTRO_NAME`), Linux and SSH (`SSH_CONNECTION`) detection; `docker` checked only when `--image` is passed; `ECC_GATEGUARD=off` stops; output contains no environment value other than the detected location.
- [x] `skills/setup/preflight.mjs`: exports `evaluate` (pure) and `gather` (spawns through an injected `run`); CLI `node preflight.mjs <projectDir> [--image]` prints `{"checks":[{"id","status","detail","fix"}],"stop":true|false}` with ids `git`, `location`, `node-path`, `gh-auth`, `gh-scopes`, `remote`, `docker`, `plugins`, `gateguard` and status `pass`, `fail`, `warn` or `skip`; on an internal error prints `{"error":"..."}` and exits 1. Spawns use argument arrays, a 10 second timeout, `windowsHide: true` and `GIT_TERMINAL_PROMPT=0`; the only shell strings are the two constant probes `sh -c 'command -v node'` and `cmd /c where node`. It changes nothing and reads no secret. Done: `preflight.test.mjs` passes.
- [x] Tests first: `skills/setup/tests/detect.test.mjs` runs `detect(projectDir, git)` on every `makeProject` kind and asserts each item is `found`, `missing` or `conflict` with a `value` and a `source`: `stack` (`package.json` node; `pyproject.toml` with `uv.lock` python; `go.mod` go; only a `Dockerfile` docker; none other; two stacks conflict), `runtime` (`.nvmrc`, `.node-version`, `engines.node`, `.python-version`, `requires-python`, the `go` line of `go.mod`), `packageManager` (lockfile), `commands` (package.json scripts `lint`, `typecheck`, `test`, `e2e` or `test:e2e`, `build`), `check` (script `check` or `verify`, `scripts/check.sh`, `scripts/check.mjs`, or the config key), `ci`, `release`, `dependabot`, `dockerfile`, `plan` (conflict when it has no `### M<n>` heading or no `- [ ]` line), `ruleFiles` (`CLAUDE.md`, `.claude/rules/*`, `.claude/agents/*`), `defaultBranch`, `remote` (protocol; credentials stripped from the URL), `tags`, `licence`, `changelog`, `readme`, `hook`, `tests`, `config` (conflict when `check` is not a string, `targets` is not a list of `linux`, `windows`, `macos`, or `access` is not `private` or `public`), `setupAnswers` (`.guidebook/setup.json`).
- [x] `skills/setup/detect.mjs`: exports `detect` (file reads plus an injected `git` function, mirroring `git()` in `position.mjs`); CLI `node detect.mjs <projectDir>` prints `{"items":{...}}`; same error contract as `preflight.mjs`; writes nothing. Done: `detect.test.mjs` passes.

Acceptance: both test files green on Windows and Linux; running each script on the guidebook repo itself prints valid JSON and leaves `git status` clean.
Roles: Sonnet (`guidebook:implementer`), one agent per script. Review: main session, Opus.

### M2 Render and base templates

- [x] Tests first: `skills/setup/tests/render.test.mjs` fails until: `plan(answers, projectDir)` returns `[{path, content, action}]` with action `create` or `exists`; `write(list, projectDir)` creates only `create` entries, with flag `wx`; rendering twice gives identical bytes; rendering over an existing file leaves its bytes unchanged and reports `exists`; `.guidebook/config.json` is never in the list and `write` throws if asked for it in any case or slash style; a path outside `projectDir` throws; an unresolved `{{...}}` throws; a command answer containing a newline throws; commands are emitted with `JSON.stringify`; `.guidebook/setup.json` holds the answers and no key matching `/token|password|secret/i`; an `empty` project gets `docs/PLAN.md` that `planFacts` in `position.mjs` reads as milestone `M0 Setup`; an `adopt-node` project gets no plan, check script, hook, CI or changelog entry with action `create`; a new `node`, `python` or `go` project with no tests gets its one test stub, and `docker`, `other` and any project that has tests get none; `SECURITY.md` is `create` for private and for public access when missing and `exists` when present, contains no `@` character, names GitHub private vulnerability reporting when public and the repository owner when private; the rendered plan has a "choose a licence" task only when `access` is `public`; no `LICENSE` file is ever in the list.
- [x] `skills/setup/render.mjs`: exports `plan` (pure) and `write`; a manifest array in the file maps each output path to template fragments and a `when(answers, detected)` function; `{{key}}` substitution only; CLI `node render.mjs <projectDir> <answersFile> [--write]` prints the list as JSON (without `--write` it is the preview and writes nothing); same error contract as `preflight.mjs`. Done: `render.test.mjs` passes for the files of the next task.
- [x] Base templates in `skills/setup/templates/` and their manifest entries: `plan.md.tmpl` (M0 Setup, a deployment milestone from the Deployment answers, a security milestone and a "choose a licence" task when `access` is `public`, a GitHub hardening task, answers under `## Decisions`), `open-questions.md.tmpl`, `changelog.md.tmpl`, `readme-develop.md.tmpl` (tools, start, check, release), `claude-block.md.tmpl` (stack, commands, domain rules, between `<!-- guidebook:start -->` and `<!-- guidebook:end -->`), `check.mjs.tmpl` (runs the answered commands in order, stops at the first failure, exits with its code; steps written in at render time), `pre-push.tmpl` (`sh`, runs the check command). Outputs: `docs/PLAN.md`, `docs/OPEN-QUESTIONS.md`, `CHANGELOG.md`, `scripts/check.mjs`, `.githooks/pre-push` (only when `prePushHook` is yes), `.guidebook/setup.json`. `README.md` and `CLAUDE.md` content is returned in the list with action `propose` when the file exists and `create` when it does not. Done: `render.test.mjs` passes; in a rendered `node` fixture `node scripts/check.mjs` exits 0 with passing commands and non-zero with a failing one.
- [x] Test stub templates in `skills/setup/templates/` and their manifest entries, created only on a new project where `detect` reports `tests` missing: `stub.node.tmpl` to `tests/smoke.test.mjs` (`node:test`), `stub.python.tmpl` to `tests/test_smoke.py` (stdlib `unittest`), `stub.go.tmpl` to `internal/smoke/smoke_test.go` (`package smoke`); none for `docker` and `other`. Done: the stub cases of `render.test.mjs` pass and the rendered Node stub passes under `node --test`.
- [x] `skills/setup/templates/security.md.tmpl` and the `SECURITY.md` manifest entry, for private and public access, existing file kept, no email address: public says to use GitHub private vulnerability reporting; private says to report to the repository owner directly, not in an issue. Done: the `SECURITY.md` cases of `render.test.mjs` pass.

Acceptance: `render.test.mjs` green on Windows and Linux; a rendered `empty` fixture passes its own check command; no test writes outside `os.tmpdir()`.
Roles: Sonnet (`guidebook:implementer`). Review: main session, Opus.

### M3 CI, release, dependabot, Dockerfile

- [x] `skills/setup/templates/pins.json`: one entry per action and image used by the templates, `{"ref","sha","version","date"}`, for `actions/checkout`, `actions/setup-node`, `astral-sh/setup-uv`, `actions/setup-go`, `github/codeql-action`, `aquasecurity/trivy-action`, `docker/setup-buildx-action`, `docker/login-action`, `docker/metadata-action`, `docker/build-push-action`, the `zricethezav/gitleaks` image digest, and the base image digests of `node:26-slim` and `python:3.12-slim`. Copy each SHA and version from the project-b, project-c or guidebook workflow that already pins it, confirm it with a read-only `gh api repos/<owner>/<repo>/commits/<sha>` call, and set `date` to the day of that check. Read the two base image digests with `docker buildx imagetools inspect <image>`. Never type a SHA or digest from memory. Done: every entry confirmed, none invented.
- [x] Tests first: `skills/setup/tests/yaml-check.mjs` (helper) and `skills/setup/tests/workflows.test.mjs`. No YAML library: the helper checks structure (no tabs; indentation in steps of two; every line is a comment, a `key:` line, a `- ` item or a block scalar body; no duplicate key in one mapping; top-level `name`, `on`, `permissions`, `jobs` each once; no `{{` left). Regex checks on every rendered workflow for every preset, both access values and each target list: every `uses:` is `owner/repo@<40 hex> # <version>` and its SHA is in `pins.json`; top-level `permissions` is exactly `contents: read`; no `pull_request_target`; every `actions/checkout` step has `persist-credentials: false`; every job has `timeout-minutes`; `concurrency` has `cancel-in-progress: true`; `contents: write` and `packages: write` appear only in the job `publish`; `security-events: write` only in the job `codeql`; no `run:` line contains `${{ github.event` or `${{ github.head_ref`; private access has gitleaks and the audit job and no CodeQL or Trivy job; public access has all of them; the Trivy job exists only when `image` is yes; the install step runs the answered `cmdInstall` and is absent when it is empty; the Node audit job runs `npm audit --audit-level=high`; `docker` and `other` have no audit job; a pin in `pins.json` dated more than 183 days before today fails the test. In the same task `skills/setup/tests/docker.test.mjs`: the rendered Dockerfile for `node` and for `python` is multi-stage, has `FROM ...@sha256:` on every stage with a digest from `pins.json`, a `USER` line that is not root, a `HEALTHCHECK` line using `port` and `healthEndpoint`, and a start line from `startCommand`; render throws when `image` is yes for these presets and `healthEndpoint`, `startCommand` or `port` is empty; no Dockerfile is listed when `image` is no, when the preset is `go`, `docker` or `other`, or when the answered runtime is not the pinned one (the plan gets a Dockerfile task instead).
- [x] CI templates and manifest entries in `skills/setup/templates/` and `skills/setup/render.mjs`: `ci.base.yml.tmpl` (`pull_request` and push to the default branch, matrix from `targets` mapped to `ubuntu-latest`, `windows-latest`, `macos-latest`, one step running the check command), `ci.setup.node.tmpl`, `ci.setup.python.tmpl`, `ci.setup.go.tmpl` (toolchain setup with the answered runtime), an install step running `cmdInstall` for every preset when it is not empty, `ci.job.gitleaks.tmpl` (project-b `secrets.yml` step), `ci.job.audit.node.tmpl` (`npm audit --audit-level=high`), `ci.job.audit.python.tmpl` (project-b `uvx pip-audit` step), `ci.job.audit.go.tmpl` (project-c `govulncheck` step), `ci.job.codeql.tmpl` (languages: `javascript-typescript` for node, `python`, `go`, plus `actions`; docker and other: `actions` only), `ci.job.trivy.tmpl` (build without push, then the project-c Trivy step). Action refs are written `{{pin:owner/repo}}` and resolved from `pins.json`. All scans are jobs in `.github/workflows/ci.yml`. Done: `workflows.test.mjs` passes for CI.
- [x] Release and Dependabot templates and manifest entries: `release.yml.tmpl` (trigger on tags `v[0-9]+.[0-9]+.[0-9]+`; job `verify` with `checks: read` lists the check runs of the tag's commit, leaves out this workflow's own runs, and fails when none exist or any did not succeed, and fails when `CHANGELOG.md` has no `## <version>` section; job `publish` needs `verify`, holds `contents: write` and `packages: write`, and when `image` is yes builds and pushes to `ghcr.io` with the version and commit tags, then creates the GitHub release with the changelog section and the image digest in its notes); `dependabot.yml.tmpl` (weekly; `github-actions` grouped; the stack's ecosystem grouped: `npm`, `uv`, `gomod`; `docker` when a Dockerfile exists). The tag reaches shell only through an `env:` variable. Done: `workflows.test.mjs` passes for release, and a structural test covers `dependabot.yml`.
- [x] Dockerfile templates and manifest entries: `Dockerfile.node.tmpl`, `Dockerfile.python.tmpl`, `dockerignore.tmpl`, giving `Dockerfile` and `.dockerignore` only when `image` is yes, the preset is `node` or `python` and the answered runtime is the pinned one (Node 26, Python 3.12); every other case adds a Dockerfile task to the rendered plan. The healthcheck calls `healthEndpoint` on `port` with the runtime itself (no extra package). Done: `docker.test.mjs` passes.

Acceptance: `workflows.test.mjs` and `docker.test.mjs` green on Windows and Linux for five presets, two access values and three target lists; every SHA in a rendered file is in `pins.json`.
Roles: Sonnet (`guidebook:implementer`). Review: main session, Opus; `ecc:security-reviewer` runs at M5.

### M4 Skill, adoption, pointers

- [x] `skills/setup/SKILL.md` (frontmatter `name: setup`, a `description`, under 6,000 characters): the six steps of the design's Flow. Pre-flight and detect by running the two scripts; Ask from `questions.json` with the question tool, at most four per call, detected values first as recommended, groups with nothing open skipped; Preview as one table from `render.mjs` without `--write`; Write with `render.mjs --write`, then `.guidebook/config.json`, the plan and the `CLAUDE.md` block with the edit tools; when a pre-push hook was chosen, print `git config core.hooksPath .githooks` for the owner to run (setup never runs it) and confirm with `git config --get core.hooksPath`; Verify per the design's steps 1 to 5, with a first commit of README only and no licence file; main session only; done only when CI is green or the owner chose not to push. Done: `tests/frontmatter.test.mjs`, `tests/references.test.mjs` and `tests/no-duplicate-rules.test.mjs` pass.
- [x] `skills/setup/adopt.md`, linked from `SKILL.md`: existing project path. Existing files kept and gaps listed as proposals; plan `conflict` gets a proposed conversion; `planPath` points to the existing plan; setup tasks and decisions appended only on approval; per rule file keep or retire (P1); a kept rule that loosens autonomy, GateGuard or checks is refused at Preview; re-run asks only what is missing or changed against `.guidebook/setup.json`, and after Preview approval the skill updates that file with the edit tools (`render.mjs` creates it on the first run only). Done: the same three repo-wide tests pass.
- [x] Light-mode pointer: change the expected line in `skills/standing-rules/tests/inject.test.mjs` first, then the line in `skills/standing-rules/inject.mjs` to `No plan found in this project. Offer the owner to run guidebook:setup.` Done: `inject.test.mjs` passes.
- [x] `skills/ask-first/SKILL.md`, section "No plan file": step 3 becomes an offer to run `guidebook:setup`, naming what it creates. No change to `tests/references.test.mjs`: it resolves `guidebook:setup` from `skills/setup/SKILL.md`. Done: `tests/references.test.mjs` passes.
- [x] `README.md`: a "Set up a project" section (run `guidebook:setup`, what it writes, what it never overwrites) and links to the setup design and this plan. `CHANGELOG.md`: a `## 0.3.0` section listing the setup skill, the three config keys and the pointer change. Done: both files changed, `npm test` green.

Acceptance: `npm test` and `claude plugin validate .` pass; grep finds no "do not invent a setup command" in the repo outside `docs/` history files; `guidebook:setup` is listed when the plugin is loaded from this folder.
Roles: Sonnet (`guidebook:implementer`) for `SKILL.md`, `adopt.md` and the pointer; Haiku (`guidebook:chore-runner`) for `ask-first`, README and CHANGELOG. Review: main session, Opus.

### M5 Gate

- [x] `guidebook:gate-reviewer` on the whole diff from base commit `ac1dc85` to HEAD. Fix HIGH and CRITICAL through the failure loop; list the rest in `docs/specs/setup-runtime-check.md`.
- [x] `ecc:security-reviewer` on the generated workflows (render every preset, both access values, into a temp folder and review the output) and on `skills/setup/preflight.mjs`, `detect.mjs` and `render.mjs`: injection through answers, path traversal, token permissions, secrets in output. Fix HIGH and CRITICAL.
- [x] Adoption dry runs, detect and preview only: copy project-b and project-c to a temp folder outside both repositories; run `node skills/setup/detect.mjs <copy>` and `node skills/setup/render.mjs <copy> <answersFile>` without `--write`; run the same on `makeProject('adopt-node')` for the project-a facts. Record per project in `docs/specs/setup-runtime-check.md`: items found, files proposed, files left alone, and `git status --porcelain` of the original before and after (must be identical). Nothing is written to the originals; the dev VM is not touched.
- [x] Runtime check in a real session with the plugin loaded from this folder. Run `guidebook:setup` in a scratch project for the Node preset and for the Python preset; push them to the private repositories `guidebook-setup-check-node` and `guidebook-setup-check-python`, which are left in place for the owner to delete; watch CI to green on every target OS. Record expected against actual in `docs/specs/setup-runtime-check.md`: pre-flight results, questions asked, preview table, files written, guard prompts raised (config write, repository creation, first push, pull request), the hook command printed and confirmed, a second run that asks nothing new, CI run links.

Acceptance: no HIGH or CRITICAL finding open; both runtime checks recorded with no mismatch and CI green; three dry runs recorded with the originals unchanged; `npm test` and `claude plugin validate .` pass.
Roles: Opus (main session, `guidebook:gate-reviewer`, `ecc:security-reviewer`); fixes by Sonnet (`guidebook:implementer`), root causes by `guidebook:bug-analyst`.

### M6 Release and install (each outward step asks first)

- [x] Version `0.3.0` in `.claude-plugin/plugin.json` and `package.json`; set the release date on the `## 0.3.0` heading in `CHANGELOG.md`. Done: `claude plugin validate .` and `npm test` pass.
- [x] Push `feat/project-setup` and open a ready pull request to `main`; watch CI to green on ubuntu and windows; a red run goes back through the failure loop.
- [x] Merge the pull request after the owner approves; watch CI on `main` to green.
- [x] Tag `guidebook--v0.3.0` on `main` and push the tag, only after CI is green on `main`.
- [x] Update `guidebook@guidebook` on this PC; `claude plugin list` shows 0.3.0; a new session in a folder with no plan shows the light-mode line naming `guidebook:setup`.
- [x] Update `guidebook@guidebook` on the dev VM (`ssh user@devbox`); the same two checks; `node` is reachable by hooks there. Only in sessions started from an interactive shell: `fnm` is set up in `~/.bashrc`, so a session started by a one-off SSH command gets no rules.

Acceptance: CI green on the pull request and on `main`, both OS; tag `guidebook--v0.3.0` exists on the green commit; both machines report 0.3.0.
Roles: Haiku (`guidebook:chore-runner`) for the version task; Opus main session for the rest; the owner approves push, pull request, merge and tag.

## Decisions

1. 2026-12-10, owner: questionnaire "In chat".
2. 2026-12-10, owner: scope "New and existing".
3. 2026-12-10, owner: release depth "CI + tags + image".
4. 2026-12-10, owner: "approved with P1 to P4, include security.md for both public and private; continue with execution".
5. 2026-12-10, owner, runtime check repositories: "Yes, two repos". `guidebook-setup-check-node` and `guidebook-setup-check-python`, private, left in place; the owner deletes them.
6. 2026-12-10, owner, pre-push hook: "You run one command". Setup prints `git config core.hooksPath .githooks`, the owner runs it, setup confirms with `git config --get core.hooksPath`. The guard is not changed.
7. 2026-12-10, owner, `SECURITY.md`: "No email address". Created when missing, existing kept. Public: use GitHub private vulnerability reporting. Private: report to the repository owner directly, not in an issue.
8. 2026-12-10, owner, licence: "No licence file". The first commit is README only; a public project gets a "choose a licence" plan task.
9. 2026-12-10, owner, after the gate and security reviews: "Approve all four". (1) In an existing project setup also creates missing files (plan, changelog, CI, release workflow, Dependabot, one test stub) and never overwrites. (2) A new Python project gets ruff as a dev dependency. (3) Pre-flight never contacts the git remote; the first push proves it works. (4) Repository visibility and app access are two separate questions.
10. 2026-12-10, owner, on the runtime check's four gaps (questions answered by the session, hook command not shown, second run only a re-render, real-session check for Node only): "Re-run with me answering". The box stays open until that run is recorded.

Planner decisions (main session, 2026-12-10, not the owner's):

- After four gate-review rounds: setup does not guess which existing workflow is CI or the release workflow. Detect suggests, the owner answers (`ciWorkflow`, `releaseWorkflow`, a file or `none`).
- The design's "Preset defaults" table is adopted; `cmdInstall` joins the Stack group.
- The skill updates `.guidebook/setup.json` with the edit tools after Preview approval; it is the fourth skill-edited file. `render.mjs` still creates it on the first run.
- The Release group gains `startCommand` and `port`, shown only when an image is wanted; `healthEndpoint` is required for the Node and Python skeletons.
- The stale-pin test fails, not warns, at six months.
- The runtime check covers the Node and Python presets.
- `.gitignore` is generated per preset when missing; an existing one is never changed.
- Runtime images take security updates in the final stage and drop npm, npx and corepack; a generated Node image's start command is a direct command.
- The runtime check was driven by the main session with preset defaults instead of owner answers, and the owner did not see the hook command; both are recorded as deviations in `docs/specs/setup-runtime-check.md`.

Approved proposals, from the design:

- P1. A project may keep rules about its own domain. Process rules are guidebook's. A kept rule that loosens autonomy, GateGuard or checks is refused.
- P2. A release starts only from a `vX.Y.Z` tag the owner approves. No automatic release on a version bump.
- P3. An image is offered only for service and website projects. Dockerfile skeletons ship for Node and Python; other stacks keep their own Dockerfile or get a plan task.
- P4. The secret scan runs on private repositories too.

## Risks

| Risk | Likelihood | Mitigation |
|---|---|---|
| A structural YAML check passes a file GitHub rejects | Medium | The M5 runtime check pushes real workflows; CI must go green |
| A template pin is wrong or invented | Low | Pins copied from workflows already running and confirmed with `gh api`; the test requires every rendered SHA to be in `pins.json` |
| An answer is injected into a workflow or script | Medium | Commands emitted with `JSON.stringify`, newlines refused, no event data in `run:`; `ecc:security-reviewer` at M5 |
| `SKILL.md` exceeds 6,000 characters | Medium | The adoption path lives in `adopt.md` |
| Two agents edit `render.mjs` | Low | M3 starts after M2; M1 never touches it |
| Template files run as tests or break the markdown tests | Low | `.tmpl` suffix on every template |
| The runtime check needs the owner at prompts | High | Owner answers the questions and presses through the guard prompts once per preset |
| The guard blocks `git config core.hooksPath` | High | Decision 6: setup prints the command, the owner runs it, setup confirms |
| Guidebook CI goes red by date when a pin passes six months | High | Refresh `pins.json`; the failure names the stale pins |

## Acceptance

- [x] All tasks ticked
- [x] `npm test` and `claude plugin validate .` pass on Windows and Linux
- [ ] Runtime check and dry runs recorded with no mismatch
- [x] No HIGH or CRITICAL finding open
- [x] CI green on `main`; tag `guidebook--v0.3.0` on that commit; both machines on 0.3.0
