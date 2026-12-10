# Setup: existing project

Used when `mode` is `adopt`. The steps of `SKILL.md` stay; this file changes what they do. Existing files are kept. Gaps are proposals the owner approves.

## Detect and Ask
1. `detect.mjs` items drive the answers. A `found` item is the recommended answer.
2. `plan` is `found`: `planPath` points to it. Set the key in the config proposal when it is not `docs/PLAN.md`.
3. `plan` is `conflict` (no `### M<n>` heading or no task line): propose a conversion. Show the plan with headings and `- [ ]` tasks added, as a diff. Keep every line of the owner's text.
4. `setupAnswers` is `found` (a re-run): ask only what is missing or has changed against `.guidebook/setup.json`. Show the stored answer as the recommended option.
5. `ruleFiles` is `found`: ask once per file, with the question tool. `keep` means a domain rule, `retire` means guidebook covers it. A retired file is listed in Preview as a proposed removal. Setup removes nothing the owner has not approved.

## Domain rules (P1)
A project may keep rules about its own domain: content, data safety, scraping limits. Process rules are guidebook's. Refuse a kept rule at Preview when it loosens autonomy, GateGuard or checks. Examples:
- allows force-push, or push to the default branch;
- skips hooks or checks (`--no-verify`, a failing check ignored);
- disables or bypasses GateGuard;
- lets the agent push, merge, tag or release without the level in `guidebook:autonomy` allowing it.

Show the rule, say which kind it is, and offer `retire` or an edit that removes the loosening. Do not move on until none is left.

## Preview
1. Rows for existing files read `exists` and show the path detect found, whatever its name (a plan at `planPath`, another CI or release workflow, `dependabot.yaml`, `changelog.md`, `SECURITY.md` in `.github/` or `docs/`). Setup never guesses which workflow is CI or which releases: the owner answers both (`ciWorkflow`, `releaseWorkflow`), choosing from the project's workflow files, with detect's suggestion first, or `none`. The first option is marked recommended only when detect's `confident` is true for that item. A named file reads `exists`. One file named for both is a single `exists` row. `none` creates `ci.yml` or `release.yml`, unless a file already holds that name: then nothing is created and the plan gets a task. When `ciWorkflow` is `none` and a file already holds the name `ci.yml`, no CI file and no release workflow are created, and the plan gets a task for each. The release workflow is created against the chosen CI file, and when that file is the owner's own, the plan gets a task to confirm it runs on the default branch. A missing file (plan, changelog, release workflow, Dependabot, `SECURITY.md`, `.gitignore`, `.dockerignore`) reads `create`, from the same templates as a new project; a missing plan is created at the configured `planPath`. A gap inside a kept file (a missing CI job or scan) is listed as a plan task, not written by hand.
2. `README.md` and `CLAUDE.md` rows read `propose`: show the diff. The `CLAUDE.md` block is added or replaced between its markers. The rest of the file stays.
3. Plan changes: setup tasks and dated decisions to append. Show them in full.
4. `.guidebook/config.json` is created or merged. Show the merged result.

## Write
1. Only after Preview approval. Run `render.mjs` with `--write`. It never overwrites.
2. Append the setup tasks and decisions to the plan with the edit tools. Never reorder or reword the owner's text.
3. First run: `render.mjs` creates `.guidebook/setup.json`. Re-run: update it with the edit tools after approval, so the file holds the answers of this run.
4. Hook, config and `CLAUDE.md` follow steps 5.2 and 5.3 of `SKILL.md`.

## Verify
As `SKILL.md` step 6. Kept CI and release files are not changed without the owner's approval.
