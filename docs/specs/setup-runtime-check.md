# Setup runtime check

| key | value |
|---|---|
| date | 2026-12-10 |
| guidebook commit | 4efc110 (feat/project-setup) |

## Adoption dry runs

Detect and render only, on copies in a scratch folder under the OS temp folder. Nothing was written to the originals or to the dev VM. Render ran without `--write`.

### project-b (copy)

#### Detect items

| item | status | value |
|---|---|---|
| stack | found | python |
| runtime | found | 3.12 |
| packageManager | found | uv |
| commands | missing |  |
| check | found | scripts/check.sh |
| ci | found | .github/workflows/ci.yml, .github/workflows/codeql.yml, .github/workflows/secrets.yml |
| release | found | .github/workflows/release.yml |
| dependabot | found | .github/dependabot.yml |
| dockerfile | missing |  |
| plan | conflict | docs/PLAN.md (problems: no ### M<n> heading) |
| ruleFiles | found | CLAUDE.md, .claude/rules/scraping.md, .claude/rules/security.md, .claude/rules/workflow.md |
| defaultBranch | found | master |
| remote | found | protocol: https; url: https://github.com/GediminasNarbutas/project-b.git |
| repoVisibility | missing |  |
| tags | found | count: 14; latest: v1.1.1 |
| licence | found | LICENSE |
| changelog | missing |  |
| readme | found | README.md |
| security | found | SECURITY.md |
| hook | found | file: .githooks/pre-push; hooksPath: .githooks |
| tests | found | tests |
| config | missing |  |
| setupAnswers | missing |  |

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

#### Files left alone (`exists`)

`docs/PLAN.md`, `.githooks/pre-push`, `SECURITY.md`, `.github/workflows/ci.yml`, `.github/workflows/release.yml`, `.github/dependabot.yml`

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

#### Originals unchanged

`git -C project-b status --porcelain`: before empty, after empty. Identical: yes.

`git status` of the copy after detect and render: only ` D .env.example` (the copy filter skipped the tracked `.env*` template). No untracked files, so render and detect wrote nothing into the copy.

### project-c (copy)

#### Detect items

| item | status | value |
|---|---|---|
| stack | missing | other |
| runtime | missing |  |
| packageManager | missing |  |
| commands | missing |  |
| check | missing |  |
| ci | found | .github/workflows/ci.yml, .github/workflows/dependabot-merge.yml |
| release | found | .github/workflows/content-release.yml, .github/workflows/release.yml |
| dependabot | found | .github/dependabot.yml |
| dockerfile | missing |  |
| plan | missing |  |
| ruleFiles | found | CLAUDE.md, .claude/rules/.gitkeep, .claude/agents/.gitkeep |
| defaultBranch | found | master |
| remote | found | protocol: https; url: https://github.com/GediminasNarbutas/project-c.git |
| repoVisibility | missing |  |
| tags | found | count: 22; latest: v0.5.0 |
| licence | missing |  |
| changelog | missing |  |
| readme | found | README.md |
| security | found | docs/security.md |
| hook | missing |  |
| tests | missing |  |
| config | missing |  |
| setupAnswers | missing |  |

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
| .github/workflows/content-release.yml | exists |
| .github/dependabot.yml | exists |

#### Files left alone (`exists`)

`docs/security.md`, `.github/workflows/ci.yml`, `.github/workflows/content-release.yml`, `.github/dependabot.yml`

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

#### Originals unchanged

`git -C project-c status --porcelain`: before empty, after empty. Identical: yes.

`git status` of the copy after detect and render: only ` D .env.example` (same filter effect). No untracked files.

### adopt-node (fixture from makeProject)

#### Detect items

| item | status | value |
|---|---|---|
| stack | found | node |
| runtime | found | 26 |
| packageManager | found | npm |
| commands | found | lint: npm run lint; typecheck: npm run typecheck; test: npm test; build: npm run build |
| check | found | npm run verify |
| ci | found | .github/workflows/ci.yml |
| release | missing |  |
| dependabot | missing |  |
| dockerfile | missing |  |
| plan | missing |  |
| ruleFiles | found | CLAUDE.md, .claude/rules/workflow.md |
| defaultBranch | missing |  |
| remote | missing |  |
| repoVisibility | missing |  |
| tags | missing |  |
| licence | missing |  |
| changelog | missing |  |
| readme | missing |  |
| security | missing |  |
| hook | found | file: .githooks/pre-push; hooksPath: null |
| tests | missing |  |
| config | missing |  |
| setupAnswers | missing |  |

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

#### Files left alone (`exists`)

`.githooks/pre-push`, `.github/workflows/ci.yml`

#### Pre-flight checks

Not run for this project (step 6 covers detect and render only).

#### Originals unchanged

No original repository: the fixture is created by `makeProject('adopt-node')`, not a repository. Not applicable.

The copy has no `.git`, so no git status applies.

## Observations

### project-b

- `docs/PLAN.md`: detect status `conflict`, problem "no ### M<n> heading". Render action `exists`, so the file is left alone.
- Commands were not detected. The preview uses the python preset defaults: install `uv sync`, lint `uv run ruff check .`, test `uv run python -m unittest discover -s tests`. Build and typecheck are empty. These were not checked against the project.
- Render proposes `tests/test_smoke.py` (create). `tests/` already holds `conftest.py`, `e2e`, `live`, `seed_data.py`, `sources`, `unit`; no smoke file exists under another name.
- The preset answers, `scans` and `imageScan` are included while `image` is `no`, because `access` is `public`.
- Preflight warns: the gh token lacks the `workflow` scope.

### project-c

- Stack is not detected: status `missing`, value `other`, no source. No install, lint, test or build command was found, and no check was found.
- Render proposes `scripts/check.mjs` (create) with an empty `steps` array. The check that the pre-push hook and CI would run, `node scripts/check.mjs`, runs zero steps and prints "check: no steps configured".
- `docs/security.md` is detected as the security file and left alone; no `SECURITY.md` is proposed.
- The repository name in the answers is `project-c` (the original folder name). The copy folder is named `project-c`.
- `scans` includes `imageScan` while `image` is `no` (same reason as project-b).
- Preflight warns: the gh token lacks the `workflow` scope.

### adopt-node

- `defaultBranch` is not detected (no git remote or origin/HEAD in the fixture). The answers use the default `main`; the proposed `release.yml` hard-codes `DEFAULT_BRANCH "main"`.
- `repoVisibility` is not detected. The answers use the default `private`; `access` is `public` by the run rule.
- Install command is not detected (`npm ci` comes from the node preset default). Lint, typecheck, test and build come from `package.json` scripts.
- The existing `.githooks/pre-push` runs `npm run verify`. Render leaves it alone (`exists`); the template it would have proposed runs `node scripts/check.mjs`, not written.
- `scans` includes `imageScan` while `image` is `no` (same reason as project-b).

