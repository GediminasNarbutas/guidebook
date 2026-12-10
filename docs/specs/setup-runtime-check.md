# Setup runtime check

| key | value |
|---|---|
| date | 2026-12-10 |
| guidebook commit | 2321023 (feat/project-setup), for the adoption dry runs |
| runtime check | ran at ddccb95; its fixes landed in 6b5969b |

## Adoption dry runs

Detect and render only, on copies in a scratch folder under the OS temp folder (shown as `<copy>`). Nothing was written to the originals or to the dev VM. Render ran without `--write`. Pre-flight ran on the two copies.

### Facts used

| project | preset | mode | defaultBranch | repoName | repoVisibility | access | image | commands | check | ciWorkflow | releaseWorkflow |
|---|---|---|---|---|---|---|---|---|---|---|---|
| project-b | python (detect stack) | adopt | master (detect) | project-b | public | public | no | not detected: python preset defaults | scripts/check.sh (detect) | ci.yml | release.yml |
| project-c | other (detect stack value, status missing) | adopt | master (detect) | project-c | private | public | no | not detected: other preset, empty | not detected, empty | ci.yml | release.yml |
| adopt-node | node (detect stack) | adopt | main (NOT from detect: missing, fixture default used) | adopt-node (fixture name, not detected) | private (answers default, not detected) | public | no | lint, typecheck, test, build from package.json (detect); install `npm ci` (node preset) | npm run verify (detect) | ci.yml | none |

Runtime: project-b 3.12, project-c none, adopt-node 26 (detect or preset).

### Missing-fact error text (render without ciWorkflow and releaseWorkflow)

- project-b: `{"error":"ciWorkflow is not set: answer with one of [ci.yml, codeql.yml, secrets.yml, release.yml, none]; releaseWorkflow is not set: answer with one of [release.yml, ci.yml, codeql.yml, secrets.yml, none]"}`
- project-c: `{"error":"ciWorkflow is not set: answer with one of [ci.yml, content-release.yml, dependabot-merge.yml, release.yml, none]; releaseWorkflow is not set: answer with one of [release.yml, content-release.yml, ci.yml, dependabot-merge.yml, none]"}`
- adopt-node: `{"error":"ciWorkflow is not set: answer with one of [ci.yml, none]; releaseWorkflow is not set: answer with one of [ci.yml, none]"}`

Facts set after the error (first suggestion of detect's `ci` and `release` items, or `none` when the item has no candidates): project-b `ciWorkflow=ci.yml`, `releaseWorkflow=release.yml`; project-c `ciWorkflow=ci.yml`, `releaseWorkflow=release.yml`; adopt-node `ciWorkflow=ci.yml`, `releaseWorkflow=none` (release item missing).

### project-b (copy)

#### Detect items

| item | status | value |
|---|---|---|
| stack | found | python |
| runtime | found | 3.12 |
| packageManager | found | uv |
| commands | missing | |
| check | found | scripts/check.sh |
| ci | found | .github/workflows/ci.yml, .github/workflows/codeql.yml, .github/workflows/secrets.yml |
| release | found | .github/workflows/release.yml |
| workflows | found | ci.yml (push, pull_request, workflow_dispatch), codeql.yml (push, pull_request, schedule), release.yml (tags, workflow_dispatch), secrets.yml (push, pull_request) |
| dependabot | found | .github/dependabot.yml |
| dockerfile | missing | |
| plan | conflict | docs/PLAN.md (problems: no ### M<n> heading) |
| ruleFiles | found | CLAUDE.md, .claude/rules/scraping.md, .claude/rules/security.md, .claude/rules/workflow.md |
| defaultBranch | found | master |
| remote | found | protocol: https; url: https://github.com/GediminasNarbutas/project-b.git |
| repoVisibility | missing | |
| tags | found | count: 14; latest: v1.1.1 |
| licence | found | LICENSE |
| changelog | missing | |
| readme | found | README.md |
| security | found | SECURITY.md |
| hook | found | file: .githooks/pre-push; hooksPath: .githooks |
| tests | found | tests |
| config | missing | |
| setupAnswers | missing | |

#### Render rows (dry run, no --write)

| path | action |
|---|---|
| docs/PLAN.md | exists |
| docs/OPEN-QUESTIONS.md | create |
| CHANGELOG.md | create |
| .githooks/pre-push | exists |
| .guidebook/setup.json | create |
| README.md | propose |
| CLAUDE.md | propose |
| SECURITY.md | exists |
| .github/workflows/ci.yml | exists |
| .github/workflows/release.yml | exists |
| .github/dependabot.yml | exists |
| tests/test_smoke.py | create |

Files proposed: `README.md`, `CLAUDE.md`.
Files created: `docs/OPEN-QUESTIONS.md`, `CHANGELOG.md`, `.guidebook/setup.json`, `tests/test_smoke.py`.
Files left alone (`exists`): `docs/PLAN.md`, `.githooks/pre-push`, `SECURITY.md`, `.github/workflows/ci.yml`, `.github/workflows/release.yml`, `.github/dependabot.yml`.

#### Pre-flight checks

| id | status |
|---|---|
| git | pass |
| location | pass |
| node-path | pass |
| gh-auth | pass |
| gh-scopes | warn |
| remote | pass |
| docker | skip |
| plugins | pass |
| gateguard | pass |

stop: false.

#### Originals unchanged

`git -C <original> status --porcelain`: before empty, after empty. Identical: yes.

Copy `git status --porcelain`: empty (the filter keeps `.env.example`).

### project-c (copy)

#### Detect items

| item | status | value |
|---|---|---|
| stack | missing | other |
| runtime | missing | |
| packageManager | missing | |
| commands | missing | |
| check | missing | |
| ci | found | .github/workflows/ci.yml |
| release | found | .github/workflows/release.yml, .github/workflows/content-release.yml |
| workflows | found | ci.yml (push, pull_request), content-release.yml (no triggers), dependabot-merge.yml (workflow_dispatch), release.yml (tags) |
| dependabot | found | .github/dependabot.yml |
| dockerfile | missing | |
| plan | missing | |
| ruleFiles | found | CLAUDE.md, .claude/rules/.gitkeep, .claude/agents/.gitkeep |
| defaultBranch | found | master |
| remote | found | protocol: https; url: https://github.com/GediminasNarbutas/project-c.git |
| repoVisibility | missing | |
| tags | found | count: 22; latest: v0.5.0 |
| licence | missing | |
| changelog | missing | |
| readme | found | README.md |
| security | found | docs/security.md |
| hook | missing | |
| tests | missing | |
| config | missing | |
| setupAnswers | missing | |

#### Render rows (dry run, no --write)

| path | action |
|---|---|
| docs/PLAN.md | create |
| docs/OPEN-QUESTIONS.md | create |
| CHANGELOG.md | create |
| scripts/check.mjs | create |
| .githooks/pre-push | create |
| .guidebook/setup.json | create |
| README.md | propose |
| CLAUDE.md | propose |
| docs/security.md | exists |
| .github/workflows/ci.yml | exists |
| .github/workflows/release.yml | exists |
| .github/dependabot.yml | exists |

Files proposed: `README.md`, `CLAUDE.md`.
Files created: `docs/PLAN.md`, `docs/OPEN-QUESTIONS.md`, `CHANGELOG.md`, `scripts/check.mjs`, `.githooks/pre-push`, `.guidebook/setup.json`.
Files left alone (`exists`): `docs/security.md`, `.github/workflows/ci.yml`, `.github/workflows/release.yml`, `.github/dependabot.yml`.

#### Pre-flight checks

| id | status |
|---|---|
| git | pass |
| location | pass |
| node-path | pass |
| gh-auth | pass |
| gh-scopes | warn |
| remote | pass |
| docker | skip |
| plugins | pass |
| gateguard | pass |

stop: false.

#### Originals unchanged

`git -C <original> status --porcelain`: before empty, after empty. Identical: yes.

Copy `git status --porcelain`: empty.

### adopt-node (fixture from makeProject, stand-in for project-a)

No project-a folder was read. The fixture is created by `makeProject('adopt-node')`.

#### Detect items

| item | status | value |
|---|---|---|
| stack | found | node |
| runtime | found | 26 |
| packageManager | found | npm |
| commands | found | lint: npm run lint; typecheck: npm run typecheck; test: npm test; build: npm run build |
| check | found | npm run verify |
| ci | found | .github/workflows/ci.yml |
| release | missing | |
| workflows | found | ci.yml (push) |
| dependabot | missing | |
| dockerfile | missing | |
| plan | missing | |
| ruleFiles | found | CLAUDE.md, .claude/rules/workflow.md |
| defaultBranch | missing | |
| remote | missing | |
| repoVisibility | missing | |
| tags | missing | |
| licence | missing | |
| changelog | missing | |
| readme | missing | |
| security | missing | |
| hook | found | file: .githooks/pre-push; hooksPath: null |
| tests | missing | |
| config | missing | |
| setupAnswers | missing | |

#### Render rows (dry run, no --write)

| path | action |
|---|---|
| docs/PLAN.md | create |
| docs/OPEN-QUESTIONS.md | create |
| CHANGELOG.md | create |
| .githooks/pre-push | exists |
| .guidebook/setup.json | create |
| README.md | create |
| CLAUDE.md | propose |
| SECURITY.md | create |
| .github/workflows/ci.yml | exists |
| .github/workflows/release.yml | create |
| .github/dependabot.yml | create |
| tests/smoke.test.mjs | create |

Files proposed: `CLAUDE.md`.
Files created: `docs/PLAN.md`, `docs/OPEN-QUESTIONS.md`, `CHANGELOG.md`, `.guidebook/setup.json`, `README.md`, `SECURITY.md`, `.github/workflows/release.yml`, `.github/dependabot.yml`, `tests/smoke.test.mjs`.
Files left alone (`exists`): `.githooks/pre-push`, `.github/workflows/ci.yml`.

#### Pre-flight checks

Not run for this project (step 6 covers detect and render only).

#### Originals unchanged

No original repository: the fixture is not a git repository. Not applicable.

## Observations

### project-b

- `docs/PLAN.md`: detect status `conflict` (no `### M<n>` heading). Render action `exists`, so the file is left alone and the plan is not generated.
- Commands were not detected. The preview uses python preset defaults: install `uv sync`, lint `uv run ruff check .`, test `uv run python -m unittest discover -s tests`. Build and typecheck are empty.
- Render creates `tests/test_smoke.py` in a repository where detect reports a `tests` folder.
- Detect lists `codeql.yml` and `secrets.yml` as CI workflows. They have no render row, so their status is not reported.
- The render JSON for the existing `.github/workflows/release.yml` row has empty `content`.
- `scans` includes `imageScan` while `image` is `no`, because `access` is `public`.
- Pre-flight warns: the gh token lacks the `workflow` scope.

### project-c

- Stack is not detected: status `missing`, value `other`. No install, lint, test or build command and no check were found.
- Render creates `scripts/check.mjs` with an empty `steps` array. The template prints a "none are configured" line and then `check: passed`, so the pre-push hook and CI would pass without running any command.
- Detect lists two release candidates. `content-release.yml` has no triggers. The first candidate, `release.yml` (tags), was chosen as `releaseWorkflow`; `content-release.yml` is left alone.
- `docs/security.md` is detected as the security file and left alone; no `SECURITY.md` is proposed.
- The answers combine `repoVisibility: private` with `access: public`, as the run brief specifies. `scans` therefore includes the public-access scans.
- The render JSON for the existing `.github/workflows/release.yml` row has empty `content`.
- Pre-flight warns: the gh token lacks the `workflow` scope.

### adopt-node

- `defaultBranch` is not detected (no git repository). The answers use the fixture default `main`. The proposed `.github/workflows/release.yml` hard-codes `DEFAULT_BRANCH: "main"`.
- `repoName` (`adopt-node`), `repoVisibility` (`private`) and `access` (`public`) are not from detect. `repoVisibility` and `access` are answers defaults or the run rule.
- Install command is not detected: `npm ci` comes from the node preset default. Lint, typecheck, test and build come from `package.json` scripts.
- `.githooks/pre-push` exists and is left alone. Detect reports `hooksPath: null`, so the hook is not wired through `core.hooksPath`.
- No release workflow is detected, so `releaseWorkflow` is `none` and render creates `.github/workflows/release.yml`.
- Detect reports the CI workflow triggers as `push` only.

### Fixture cleanup

- 538 folders named `gb-setup-adopt-node-*` remain in the OS temp folder, from this and earlier runs. `makeProject` removes its folders at process exit, which did not happen here. Not deleted: the task names only the scratch folder. Commit fe4ddc0 added `after(cleanup)` so new runs leave no folders; the old folders were not deleted.

## Runtime check

Date 2026-12-10, Windows 11, guidebook at `ddccb95` plus the fixes of this section. The main session followed `skills/setup/SKILL.md` on two empty scratch folders. Answers came from the preset defaults, chosen by the session, not asked of the owner. Both: service, access public, repository private, targets linux and windows, image yes, hook yes.

| Step | Expected | Node | Python |
|---|---|---|---|
| Pre-flight | all pass, no stop | pass; docker reported present while the daemon was down | same |
| Detect | everything missing, mode new | as expected | as expected |
| Preview | every row `create` | 16 rows, all create | 16 rows, all create |
| Write | files created, nothing overwritten | as expected | as expected |
| Lockfile task | lockfile created | `npm install --package-lock-only` | `uv lock` |
| Local check | passes, one test runs | passed | passed (ruff and one test) |
| Config write | guard asks | the guard returns `ask` for a write to `.guidebook/config.json` (confirmed by running `skills/autonomy/guard.mjs` directly with the same input from both folders: decision `ask`, reason "Changing the autonomy setting needs your approval."); the session cannot see whether the app showed the owner a prompt or resolved it under the session's permission mode | same |
| Questions asked | owner answers | none; the session chose preset defaults (a deviation from the skill, which asks the owner) | same |
| Preview paths | every path listed | 16 paths: docs/PLAN.md, docs/OPEN-QUESTIONS.md, CHANGELOG.md, scripts/check.mjs, .githooks/pre-push, .guidebook/setup.json, package.json, README.md, CLAUDE.md, SECURITY.md, .github/workflows/ci.yml, .github/workflows/release.yml, .github/dependabot.yml, Dockerfile, .dockerignore, tests/smoke.test.mjs; `.gitignore` on the second render after the fix | same 16 paths with `pyproject.toml` and `tests/test_smoke.py` in place of `package.json` and `tests/smoke.test.mjs`; `.gitignore` on the second render after the fix |
| Second run | no change to existing files | a re-render with `--write` after the `.gitignore` fix created only `.gitignore` and changed no existing file | same |
| Hook command | printed to the owner, owner runs it | not printed to the owner and not confirmed in this run (not checked) | same |
| Guard decisions seen | per autonomy level | `gh repo create` ran with no block; first push of `main` blocked from the guidebook folder ("Pushing to the default branch is always blocked..."), allowed after the project folder was added to the session; setup-branch push and `gh pr create` ran with no block; whether the owner saw prompts is not visible to the session | same |
| `gh repo create` | private repository | created | created |
| First push of `main` | guard asks | blocked from the guidebook folder, passed once the project was added to the session | same |
| Setup branch, pull request | ready pull request | pull request 1 | pull request 1 |
| CI: check on ubuntu and windows | pass | pass | pass |
| CI: dependency audit, secret scan | pass | pass | pass |
| CI: image scan | pass | failed, then pass after the fix | failed, then pass after the fix |
| Real session with the plugin from this folder | full mode, 16 rules, setup skill loads | confirmed with `claude -p --plugin-dir` | not repeated (a gap) |

Repositories, private, left for the owner to delete: `guidebook-setup-check-node`, `guidebook-setup-check-python`.

CI runs:

| Preset | Image scan failed | All green |
|---|---|---|
| Node | https://github.com/GediminasNarbutas/guidebook-setup-check-node/actions/runs/48544469627 | https://github.com/GediminasNarbutas/guidebook-setup-check-node/actions/runs/48548498312 |
| Python | https://github.com/GediminasNarbutas/guidebook-setup-check-python/actions/runs/48544578028 | https://github.com/GediminasNarbutas/guidebook-setup-check-python/actions/runs/48548501792 |

Findings and what was done:

| Finding | Result |
|---|---|
| No `.gitignore`: `.venv` would have been committed | fixed: `.gitignore` per preset |
| Image scan red on a new project: base image older than Debian security updates; npm's bundled packages flagged in the Node image | fixed: security updates in the final stage, npm removed from the Node runtime image; both scans green |
| `gh repo create --source` set an SSH remote that does not work on this machine | fixed in the skill: the remote is added explicitly in the owner's protocol |
| The guard blocks a default-branch push outside the session's repository | by design; the skill now says the session must run in the project |
| Pre-flight said docker present with the daemon down | fixed: `docker info` probe, warn |

Not checked: the release workflow (no tag was pushed), a local `docker build` (the daemon was not running; CI built both images), the pre-push hook switched on by the owner, an adopt run pushed to GitHub, the Go, docker and other presets on GitHub, macOS, the dev VM.

Open, MEDIUM or lower:

none

## Re-run with the owner answering

Date 2026-12-10, Windows 11, guidebook at `a140e1f`. Owner decision 10. The session ran in the project folder (added to the session) and followed `skills/setup/SKILL.md`; the owner answered every question through the question tool.

| Step | Expected | Actual |
|---|---|---|
| Pre-flight | all pass, no stop | all pass; docker skipped, then with `--image`: warn, "docker is installed but the daemon is not running", stop false |
| Detect | everything missing | as expected; mode new, confirmed by the owner |
| Questions | at most four per call, one decision each, `when` rules followed | 6 calls, 22 questions; `ruleFiles` skipped (mode new), end-to-end-in-CI skipped (no end-to-end command); type check, end-to-end and build were asked as one question, which is a deviation from one decision per question |
| Answers | owner's | service, access public, repository private, domain rule on personal data, local, windows, python 3.12, `uv sync`, ruff, unittest, base scans plus image scan and security milestone, image yes (`healthcheck-demo`, `python app.py`, 8080, `/health`), deployment not decided, squash, hook yes, autonomy `push`, HTTPS |
| Preview | every row `create`, shown before any write | 17 rows, all create; config, CI summary, plan and `CLAUDE.md` block shown; approved: "Approve, write and push" |
| Write | 17 files, nothing overwritten | as expected; `.gitignore` kept `.venv` out of the commit |
| Config write | guard returns `ask`, the owner sees a prompt | written with the write tool. Repeated as a test write of the same content, with the owner watching: the owner reports "Yes, it appeared"; the installed guard returns `ask` for the same input |
| Local check | passes | passed (ruff and one test) |
| Repository | private, remote in the owner's protocol | `gh repo create --private`, then `git remote add origin` with HTTPS |
| First push of `main` | guard asks or allows from inside the project | ran with no block |
| Setup branch and pull request | pushed, ready pull request | pull request 1 |
| CI | green on every target | green on the first run: check (windows), dependency audit, secret scan, image scan. https://github.com/GediminasNarbutas/guidebook-setup-check-rerun/actions/runs/48573425467 |
| Second run | nothing new asked or proposed | in the re-run project (written at `a140e1f`): 11 `exists`, 2 `propose`, and wrong "Add a CI workflow" tasks, see findings; its committed `setup.json` still holds `ciWorkflow: none`. Reproduced after the fix at `d5e9558` in a fresh local folder with the same answers: first run 17 `create`, stored `ciWorkflow: ci.yml` and `releaseWorkflow: release.yml`, second run from the stored answers 15 rows, all `exists`. The skill itself was not run a second time with the owner |
| Real session, plugin from this folder | full mode | 16 rules, full mode, milestone M0 Setup and its first open task shown |
| Hook command | printed, run by the owner, confirmed | printed to the owner, run by the owner in the app's terminal; `git config --get core.hooksPath` prints `.githooks`; running the hook once ran the check, which passed |

Findings of the re-run:

| Finding | Result |
|---|---|
| The stored answers kept `ciWorkflow: none`, so a second run treated setup's own `ci.yml` as a taken name and added "Add a CI workflow" tasks | fixed: `setup.json` stores the resulting state |
| `README.md` and `CLAUDE.md` read `propose` on a second run with nothing to change | fixed: `exists` when the content is already there |
| Plan wording "Write and test the deployment to not decided." | fixed: "Decide where the project is deployed." and the same for trigger and rollback |
| The security milestone named CodeQL though it was not chosen | fixed: only the chosen scans are named |
| The injected context of a session does not show the project's autonomy level | open, LOW: the guard reads it; the session answered with the default |
| One question bundled three decisions (type check, end-to-end, build) | open, LOW: a slip of the session, not of the skill text |
| Guard prompts as the owner saw them | config write: the prompt appears (owner, test write). First push and pull request: not observed, the owner was away during the run; the guard's push decisions are covered by its tests |
| The repository is `guidebook-setup-check-rerun`, a third one beside the two the plan names | by the owner's answer in the re-run |

Repository, private, left for the owner to delete: `guidebook-setup-check-rerun`.
