---
name: setup
description: Load when the owner asks to set up a project for guidebook, or when a project has no plan file and the owner accepts the offer. Takes a new or existing project to full mode with a plan, CI, release and image files, proven green. Main session only.
---

# Setup

Main session only: a subagent cannot ask the owner. `P` is the project folder. `S` is this skill's base directory, shown at load. The session must run in `P`: the guard blocks a default-branch push from another repository unless it is one plain `git -C <path> push`. If not, before step 5 ask the owner to add `P` or restart there. Never route around the guard. Never ask for a token, password or secret value.

## 1 Pre-flight
1. Run `node "S/preflight.mjs" P`. Add `--image` once the owner wants an image.
2. Show `checks` as a table: id, status, detail.
3. `stop` is true: show each `fix`, end the run. Other `fail` or `warn` checks: show the `fix` and go on. A `location` or `git` fail is asked about; offer `git init` for a folder with files.
4. The owner runs every login or install command. Never log in.

## 2 Detect
1. Run `node "S/detect.mjs" P`. Each item is `found`, `missing` or `conflict`.
2. `setupAnswers` is `found`: a re-run, `mode` stays as stored. Else `mode` is `adopt` when `plan`, `workflows` or `ruleFiles` is `found` or `conflict`, else `new`. Ask the owner to confirm it.
3. `adopt`: follow [adopt.md](adopt.md) next to this file.

## 3 Ask
Read `S/questions.json`. Keep the answers in a JSON file outside the project (scratchpad or OS temp) called `A`. Put `mode` and `defaultBranch` in it.
1. Go group by group, in `groups` order. Skip a group with nothing open.
2. Skip a question whose `when` is false against `A`.
3. Use the question tool: at most four questions per call, one decision per question.
4. Option order: the detected value first, marked recommended, then `presetDefaults` for the chosen `preset` (its `fresh` values when the project has no stack files), then the rest. Free text is always allowed.
5. `access` is who can reach the running app. `repoVisibility` is the GitHub repository. Ask both. `scans` starts from the default list for the two.
6. `image` is offered for `service` and `website` only. Docker missing: record the image as a plan task.
7. Write every answer to `A` as it comes. Keys are the question ids.
8. `workflows` is `found`: ask two questions, which file is CI and which file releases. Options: every workflow file, detect's `ci` or `release` suggestion first, then "none of these" (setup creates its own; when a file already holds the name `ci.yml`, it creates no CI file and no release workflow, and the plan gets a task for each). Mark the first option recommended only when that item's `confident` is true. Write the answers to `A` as `ciWorkflow` and `releaseWorkflow`: a file name or `none`. `workflows` is `missing`: do not ask, write `none` for both into `A`.

## 4 Preview
1. Run `node "S/render.mjs" P A` without `--write`. It prints a list of `path`, `content`, `action`. An `error` field means fix the answer and run again. An error naming `ciWorkflow` or `releaseWorkflow` lists its options: ask Ask step 8.
2. Show one table: path and action. `create` is a new file, `exists` is kept (the path detect found, for example a CI file with another name), `propose` is a change to a file that exists.
3. Show the proposed `.guidebook/config.json`: `autonomy`, `planPath` when not `docs/PLAN.md`, `check`, `targets`, `access`. Keep other keys of an existing file.
4. Show the plan tasks and decisions, and the `CLAUDE.md` block.
5. Nothing is written before the owner approves; a change goes back to step 3.

## 5 Write
1. Run the Preview command with `--write`. It creates missing files and nothing else.
2. With the edit tools, in this order:
   - `.guidebook/config.json`. The autonomy guard asks the owner. That is expected: never work around it.
   - Level `push` or `merge` (a re-run too), or `auto` on a re-run: grant it, [auto.md](auto.md).
   - The plan, when it exists already.
   - `CLAUDE.md`: the block from the `CLAUDE.md` row of the render output: its first and last lines are the HTML comment markers `guidebook`, colon, `start` and `end`. Only when the row reads `propose`: add the block, or replace the block whole when it is there. Touch nothing outside it.
   - `.guidebook/setup.json`, on a re-run.
3. Pre-push hook chosen: print `git config core.hooksPath .githooks` for the owner to run. Never run it. Then run `git config --get core.hooksPath`; it must print `.githooks`.

## 6 Verify
1. Do the lockfile tasks the plan lists (`npm install --package-lock-only`, `uv lock`, `go mod init <path>`; when the path reads `<module path>`, ask the owner for it). Run the `check` command locally. A `check` command from the project's own files is shown to the owner and approved before its first run. Red: the failure loop of `guidebook:workflow`.
2. New repository, after asking the owner: `gh repo create <name> --private|--public` with the answered name and visibility, no `--source` or `--remote`. Ask once: HTTPS or SSH; recommend HTTPS unless the owner says SSH is set up here. Then `git remote add origin <url>`, `https://github.com/<owner>/<name>.git` or the SSH form. The first commit holds the README only, no licence file. Push it to the default branch; the guard asks.
3. Commit the setup files on `chore/guidebook-setup`. Stage a new hook with `git add --chmod=+x .githooks/pre-push`.
4. Push and open a ready pull request, as the level in `guidebook:autonomy` allows. When it asks, the owner decides. Watch CI on every target OS to its result.
5. A red run, the first "Image scan" included, goes through the failure loop of `guidebook:workflow`: fix, check, push, watch. Never remove the scan.
6. Report: created, left alone, waiting in the plan.
7. CI is green: follow [auto.md](auto.md) next to this file.

Done only when CI is green or the owner chose not to push. Ask with `guidebook:ask-first`.
