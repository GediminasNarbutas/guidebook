# Guidebook optional add-ons: build plan

> Plan artifact · ECC plan flow · source design `docs/specs/2026-12-12-addons-design.md` · owner answers recorded 2026-12-12, design approved by the owner 2026-12-12 (F1 to F8 as recommended)

Goal: an add-on framework in one folder, `skills/addons/`, with three add-ons, TLA+ (TLC and Apalache), bombadil and pstack, released together as 0.7.0 after 0.4.0 (visibility), 0.5.0 (automation) and 0.6.0 (learning loop).

Constraints: Node ES modules, zero npm dependencies, Windows and Linux, `node --test`. Logic is pure; the file system, the environment, the clock and the program runner are injected so tests use fixtures. No new hook, agent or standing rule. No script installs, downloads or unpacks anything. Tests live in `skills/addons/tests/` as `*.test.mjs`. Done means: the named test file passes and `npm test` is green. Work starts from `main` after 0.6.0; the gate rule needs the `auto` level and trust record of 0.5.0. Every count, cap, version, address and hash is read from its source, not from this plan. What the plan says about bombadil, pstack and Apalache comes from unverified page text until M0 verifies it; a contradicted fact sends that milestone back to the planner.

## Order of work

```mermaid
flowchart LR
  M0[M0 Approval, facts, registry] --> M1[M1 Framework, tools, gate]
  M1 --> M2[M2 TLA+]
  M2 --> M3[M3 bombadil]
  M3 --> M4[M4 pstack]
  M4 --> M5[M5 Gate]
  M5 --> M6[M6 Release 0.7.0]
```

`skills/addons/addons.mjs` and `addons.json` change in M0 to M4, so the milestones run in order.

## Who does what

```mermaid
flowchart TB
  F[guidebook:planner, Fable, Opus if unavailable: this plan, the design, the first TLA+ spec] --> O[Main session, Opus: delegates, verifies, commits, verifies facts, reviews pstack text, runs the gate]
  O --> S[guidebook:implementer, Sonnet: code, tests, skill text]
  O --> H[guidebook:chore-runner, Haiku: README, changelog, version]
  S --> R[Reviewers, Opus: guidebook:gate-reviewer, ecc:security-reviewer]
  H --> R
  R -.->|findings| S
  R -->|no HIGH or CRITICAL| P[M6: owner approves push, merge, tag]
```

An agent never verifies its own output. The owner runs every install step. Haiku does none of the security-relevant work (tool steps, the pstack review, the address check).

## Patterns to mirror

| Category | Source | Pattern |
|---|---|---|
| Project root and config | `skills/context-keeper/position.mjs` (`findProjectRoot`, `readConfig`, `mode`) | JSON in `try`; defaults; never throw |
| Effective level | `skills/autonomy/guard.mjs` after 0.5.0 (`readLevel` and the trust record read; exact export recorded in M0) | Imported, not copied; anything unknown is `ask` |
| Script entry | `skills/standing-rules/inject.mjs` | Exported pure functions; `main(argv)` only as the entry point |
| Running a program | `skills/visibility/panel.mjs`, `skills/context-keeper/position.mjs` (`git`) | Argument array, timeout, `windowsHide: true`, no shell, injected `run` |
| Text through the environment, never the command line | `skills/visibility/ping.mjs` | Fixed arguments for any input |
| Fixtures | `skills/setup/tests/fixtures.mjs` | Built in `os.tmpdir()`; no fixture tree in the repo |
| A test that needs something absent | `tests/references.test.mjs` (ECC) | `{ skip: reason }` naming the fix |
| Owner-only step | `skills/setup/SKILL.md` (pre-push hook), `autoOffer` of 0.5.0 | Setup shows the text, the owner acts |
| Vendored text with a licence | `skills/ponytail/` | Only for the F1 fallback |

## Tasks

### M0 Final approval, facts, registry and config key

- [ ] **Owner approves or changes the design points F1 to F8.** Owner step: the owner approves or changes F1 to F8 of the design. The main session records each under `## Decisions` here and in the design, in the owner's words, and sets the design's status to approved. A changed point: the planner revises design and plan before any other task. Done: the design has no point awaiting approval.
- [ ] **Owner approves pointing the plan setting at this plan.** Owner approves at the guard prompt: `planPath` in guidebook's `.guidebook/config.json` becomes `docs/plans/addons.plan.md`, after 0.6.0 is released. Done: the position block names this plan.
- [ ] **Record facts about this repository and the machines.** Facts about this repository and the machines, recorded as question, answer, how observed in a new `docs/specs/addons-runtime-check.md`: the base commit for the gate; the rule count and length of `core.md` and the caps in `skills/standing-rules/tests/inject.test.mjs`; the event set in `tests/hooks.test.mjs`; the guard's export that gives the effective level and how it reads the trust record; whether the guard asks on a write under `~/.claude/rules/`; from the current Claude Code docs, with URL and read date, whether a plugin skill can be kept out of the listing, whether a plugin can be enabled for one project, the exact command or setting line by which the owner disables and enables a plugin and an MCP server for one project, and which files name a project's enabled plugins and MCP servers; the shape of `skills/setup/detect.mjs` output and of `.guidebook/setup.json` that the fit check reads; `java -version` on the Windows PC and over `ssh user@devbox`, in an interactive and a non-interactive shell (read-only). Done: every row observed, or unknown with what was tried.
- [ ] **Record facts about the four third-party tools.** Facts about the four third-party tools, read-only, in the same file, each with the address read, the read date and the release or commit: every row of the design's "Still unknown" table for TLC, Apalache, bombadil and pstack. Nothing is installed or run. A copy fetched for reading sits in its own new folder outside the repository and is treated as data. Done: every row observed or unknown with what was tried; each line the design marks "unverified page text" is confirmed or corrected; a fact that breaks a rule of the design (a licence other than MIT, bombadil cannot be held to one host or needs the network at run time, pstack skills cannot be installed singly and F1's fallback applies, Apalache needs its launcher script) is reported to the owner and the planner before that add-on's milestone.
- [ ] **Tests for the add-on registry.** Tests first: `skills/addons/tests/addons.test.mjs` with a helper `skills/addons/tests/fixtures.mjs` (`project(config)` in `os.tmpdir()`, `cleanup`). `registry()`: each entry has `name` (lower-case letters, digits, hyphens), `purpose` (one line, at most 120 characters), `doc` (a file name ending `.md`, no path separator) and `tools` (a list); names unique; the file under 6,000 characters; a `tla` entry exists. `enabled(projectDir, registry)` returns `{on, unknown}`: a missing config, malformed JSON, a missing key and a value that is not a list give `{on: [], unknown: 0}`; a registry name is in `on` once, in registry order; a name not in the registry, a non-string and a name differing only in case count in `unknown`; nothing throws. Done: the file fails on the missing module.
- [ ] **Build the add-on registry.** `skills/addons/addons.json` (the `tla` entry, `tools` empty until M2) and `skills/addons/addons.mjs` (`registry`, `enabled`). Done: `addons.test.mjs` passes; `npm test` green.

Acceptance: `npm test` green on Windows; the position block names this plan; `docs/specs/addons-runtime-check.md` has a value for every fact row; the design's status is approved.
Roles: the owner approves; Opus main session verifies and records the facts; Sonnet (`guidebook:implementer`) for tests and code. Review: main session, Opus.

### M1 Framework: notice line, safeguards, tools procedure, gate verdict, tool fit, skill, docs

- [ ] **Tests for the session notice.** Tests first (notice and injection). `addons.test.mjs`: `notice(projectDir, registry)` is empty when nothing is on; otherwise one line, no line break, at most 200 characters, listing the names in `on` and ending `Load guidebook:addons before design work and before a gate.`; unknown names add only their count; a config name with markup, a line break or a sentence never appears. `skills/standing-rules/tests/inject.test.mjs`: the notice appears once, after the position block, in a full-mode session; an empty notice gives output byte-identical to today's; subagent and light-mode output never hold it; the context cap holds with every registry name on; a `notice` that throws leaves rules and position intact. Done: both files fail only on the missing behaviour.
- [ ] **Tests that add-ons cannot weaken the safeguards.** Tests first (safeguards). New `tests/addons-safeguards.test.mjs`: no command in `hooks/hooks.json` points into `skills/addons/`; `skills/autonomy/guard.mjs` and `approvals.mjs` do not import from `skills/addons/`; `core.md` holds no registry name as a word and not the word `add-on`; every `skills/addons/*.mjs` imports no `http`, `https`, `net`, `dgram` or `dns` module, calls no `fetch`, and hands its runner only names from the exported `PROGRAMS` of `addons.mjs`; `PROGRAMS` never holds `npx`, `npm`, `curl`, `wget`, `winget`, `apt`, `brew`, `cargo`, a shell or `powershell`; every `skills/addons/*.md` is under 6,000 characters; `agents/` holds exactly the five agents. Done: the file passes, or fails only on what M1 to M4 add.
- [ ] **Build the session notice.** `skills/addons/addons.mjs`: `notice`, `PROGRAMS` (empty for now). `skills/standing-rules/inject.mjs`: a full-mode session passes the notice to `buildContext`, wrapped as `safePosition` is. Done: the three test files pass; `npm test` green.
- [ ] **Tests for the tool lookup and the gate verdict.** Tests first (tools and gate). `addons.test.mjs`: `toolsDir({env, home})` is `<home>/.guidebook/tools` unless `GUIDEBOOK_TOOLS_DIR` holds an absolute path; `tools(names, {registry, env, home, exists, hash, run})` gives one row per tool of the named add-ons, `{addon, tool, status, version, path, steps}`, with status `found`, `missing` or `unverified` (SHA-256 differs from the registry's); `steps` come from the registry only and hold the address, the folder and the expected hash; `run` is called only for version probes of names in `PROGRAMS`; a path is never built from config text. `verdict(rows, level)`: all `pass` gives `pass`; any `violation` gives `blocked` at `ask`, `push`, `merge` and `auto`; any `timeout`, `error` or `unverified` gives `blocked` at every level; `not-run` gives `blocked` at `ask`, `push` and `merge` and `recorded` at `auto`; `blocked` wins over `recorded`; an unknown level is `ask`. `level(projectDir)` uses the guard's export recorded in M0: `auto` without the trust record is `ask`. CLI: `node addons.mjs tools <projectDir>` and `node addons.mjs gate <projectDir>` print JSON; `gate` exits 0 for `pass` and `recorded`, 1 for `blocked`, and for `recorded` prints the text of the open-questions entry (add-on, tool, milestone, "not run"). Done: the file fails only on the missing functions.
- [ ] **Build the tool lookup and the gate verdict.** `skills/addons/addons.mjs`: `toolsDir`, `tools`, `level`, `verdict`, the two CLI modes; `gate` calls each add-on's check through an injected table that M2 and M3 fill. Done: `addons.test.mjs` and `tests/addons-safeguards.test.mjs` pass; `npm test` green.
- [ ] **Tests for suggesting a fitting tool.** Tests first (tool fit, decision 14). New `skills/addons/tests/fit.test.mjs`, against `scope(facts)`, `fit(scope, {registry, on, declined, others})` and the CLI. `scope` builds one object from injected facts (setup answers, detect output, config, whether specs exist) and a stable `hash`; the same facts in another key order give the same hash; a new language or framework changes it. With a registry whose entries carry a `fits` rule: a scope that fits nothing gives `suggest disable` for an add-on that is on, with a reason and the cost saved; a scope that fits gives `suggest add` for one that is off, with a reason, the cost and the tools it needs; on and fitting gives `keep`; a rule that cannot tell gives `keep` when on and no row when off, with fit `unknown`. A suggestion in `declined` with the current hash gives no row; with another hash it returns. Cost per add-on holds the characters it adds to the notice, its document size, its tool count and the registry's `needs` flags; a cost that cannot be read is the string `unknown`, never a number. `others` (plugins, MCP servers, project skills, injected) are listed with what was read and never get `suggest disable` from the script; a row for guidebook, ECC or a hook is never produced. At most five rows, the rest as a count. The result is the same at every autonomy level, `auto` included. `tests/addons-safeguards.test.mjs`: no file under `skills/addons/` contains a write call next to a path holding `settings`, and `fit` run for real on a fixture project leaves every file's bytes and modification time unchanged, the fixture's `.claude/settings.json` and `.guidebook/` included. CLI `node addons.mjs fit <projectDir>` prints `{scope, rows, more, hint}` as JSON. `addons.mjs gate` prints the hint `scope changed since the last fit check` only when the stored hash differs, and never runs `fit` itself (F7). Done: the files fail only on the missing functions.
- [ ] **Build the tool fit check.** `skills/addons/addons.mjs`: `scope`, `fit`, the `fit` CLI mode, the gate hint; `skills/addons/addons.json`: a `fits` rule and `needs` flags on the `tla` entry (M3 and M4 add theirs with their entries). Reads only: `.guidebook/config.json`, `.guidebook/setup.json`, the output of `skills/setup/detect.mjs`, a listing of `docs/specs/tla/`, and for `others` the files M0 named. Done: `fit.test.mjs`, `addons.test.mjs` and `tests/addons-safeguards.test.mjs` pass; `npm test` green.
- [ ] **Tests for the setup question and the map.** Tests first (setup and map). `skills/setup/tests/questions.test.mjs`: a question `addons`, group `Add-ons` (the last group), type `list`, options equal to the registry names, no default; a `toolOffer` object with the two "what" options (guide now, later as a plan task) and the two "where" options (`~/.guidebook/tools/` first, another folder by `GUIDEBOOK_TOOLS_DIR`). `skills/setup/tests/render.test.mjs`: `addons` and the choice per tool are stored in `.guidebook/setup.json`, no path with them; a tool answered "later" becomes one plan task naming the tool; an answer outside the options is refused; `render.mjs` still never writes `.guidebook/config.json`. `skills/visibility/tests/map.test.mjs`: `CONFIG_KEYS` includes `addons`. Done: the three files fail only on the missing entries.
- [ ] **Add the add-ons question to setup.** `skills/setup/questions.json`: the group, the question, `toolOffer`. `skills/setup/render.mjs`: what the render test requires. `skills/setup/SKILL.md`: one line before the add-ons question (run "Fit" in `guidebook:addons` and order the options by it), Preview shows `addons` in the proposed config when not empty, and one line after Write: add-ons chosen, follow "Tools" in `guidebook:addons`; if the file would pass 6,000 characters, report and trim nothing else. `skills/visibility/map.mjs`: `addons` in `CONFIG_KEYS`. Done: the three test files and the repo-wide tests pass.
- [ ] **Write the add-ons skill.** `skills/addons/SKILL.md` (frontmatter `name: addons`, a `description`), under 6,000 characters: what an add-on is; on and off only through `addons` in the config, where the guard asks; never propose turning one off to pass a check; "Tools": the five steps of the design (list, ask what, ask where, guide, confirm), the owner runs every step, never an automatic install; "Gate": run `addons.mjs gate`, the verdict table, at `recorded` the main session writes the printed entry into the open questions file and goes on, a subagent never decides this; "Fit": run `addons.mjs fit` at setup before the add-ons question (its rows order the options), on the owner's request, and when the gate prints the hint and the owner agrees; show the table and the plan's goal line; each row is a question with options; an accepted row is a config change the guard asks about plus one line in the decisions log; a declined row is stored with the scope hash in `.guidebook/setup.json`; "suggest add" leads into "Tools" and installs nothing; for another plugin or MCP server show the exact line for the owner to run, never edit a Claude settings file, never change the permission mode; the same at `auto`; the add-ons as links to their documents. If the file would pass 6,000 characters, "Fit" moves to `skills/addons/fit.md` under the same cap. Done: `tests/frontmatter.test.mjs`, `tests/references.test.mjs`, `tests/no-duplicate-rules.test.mjs` and `tests/addons-safeguards.test.mjs` pass.
- [ ] **Add the add-ons setting to the example configs.** Examples (automation plan, decision 38). `examples/guidebook/config.*.json`: add `addons` with its default (off); `examples/guidebook/README.md`: its annotated entry and the updated file blocks. Done: `tests/examples.test.mjs` passes (it compares the keys with `CONFIG_KEYS`); `npm test` green.
- [ ] **Describe add-ons in the README and the core design.** Docs. `README.md`: an "Add-ons" section (off by default, how the owner turns one on, the tools folder, the gate rule by level). `docs/specs/2026-12-09-core-design.md`: an `addons` row in the project contract table, `addons/` in the Layout block, the piece 5 non-goals line names the add-ons design; the same in `docs/specs/2026-12-09-core-design.html`. `CHANGELOG.md`: a `## 0.7.0` section with the framework, the config key, the setup question and the tools procedure. Done: files changed; `npm test` green.

Acceptance: `npm test` and `claude plugin validate .` pass on Windows and Linux; a fixture project without `addons` gets a session context byte-identical to the one before M1; `addons.mjs fit` on guidebook prints at most five rows and leaves `git status` clean; `guidebook:addons` is listed when the plugin is loaded from this folder; `hooks/hooks.json`, `core.md` and `agents/` have no diff from this milestone.
Roles: Sonnet (`guidebook:implementer`), one task at a time; Haiku (`guidebook:chore-runner`) for the docs task. Review: main session, Opus.

### M2 TLA+ add-on: TLC and Apalache

- [ ] **Owner installs the model checker tools.** Owner step, asks first (new dependencies on the machine): following the "Tools" procedure by hand with the M0 facts, the owner installs Java if M0 found none, and puts `tla2tools.jar` and Apalache into the tools folder, on the Windows PC and on `user@devbox`. The main session then records in `docs/specs/addons-runtime-check.md`, each observed, per machine: versions; the SHA-256 of each file the registry will pin; for four scratch specs of a few lines (passes, breaks an invariant, deadlocks, does not parse) and each checker, the exact command, exit code and summary lines; the option that keeps scratch output outside the spec's folder; what a run killed at its limit leaves behind; whether Apalache contacted the network. Done: every row has a value; no agent downloaded or installed anything.
- [ ] **Tests for the TLA+ checker.** Tests first: `skills/addons/tests/tla.test.mjs`, with the recorded outputs copied, not retyped, into `skills/addons/tests/recorded.mjs`. `specs(projectDir)` lists `docs/specs/tla/*.tla`; a spec without its TLC config is an `error` row; a spec with an Apalache config next to it gets a second row for Apalache (F5). `args(checker, spec, cfg, tool, scratch)` is a fixed argument array for `java`; a spec path outside the project, through a link or not ending `.tla` is refused; a path with spaces stays one argument. `parse(checker, stdout, code)` gives `pass`, `violation` (with the property's name), `deadlock` (reported as `violation`) and `error` for each recorded output of each checker. `check(projectDir, {run, tools, now, limit})`: a `missing` tool gives `not-run` and an `unverified` tool gives `unverified` for the rows of that checker, with the install step, and `run` is not called for them; a run past `limit` is killed and gives `timeout`; a `run` that throws gives `error`. CLI `node tla.mjs <projectDir> [spec]` prints rows `{spec, checker, result, detail, seconds}`. `registry()`: the `tla` document exists; two tool entries, each with version, SHA-256 and steps. Two real-tool tests, one per checker, each skipped with a reason naming the install step when Java or the tool is absent: the scratch specs give the recorded results and the project folder is unchanged afterwards. Done: the file fails on the missing module; a real-tool test fails or is skipped, never silently passes.
- [ ] **Build the TLA+ checker.** `skills/addons/tla.mjs` (`specs`, `args`, `parse`, `check`, `main`); `skills/addons/addons.mjs`: `PROGRAMS` gains `java`, the gate table gains `tla`; `skills/addons/addons.json`: the two tool entries from `docs/specs/addons-runtime-check.md`. Done: `tla.test.mjs` and `tests/addons-safeguards.test.mjs` pass; `npm test` green on a machine with the tools and on one without.
- [ ] **Write the TLA+ guide.** `skills/addons/tla.md`, under 6,000 characters, from the design's TLA+ section: when a design is worth a spec and when not; who writes, runs, reads a violation and reviews; where specs live; invariants name design lines; constants stated; when a spec also gets an Apalache config; the result words; rule 17 estimate and limit; "a pass proves the model, not the code". `CHANGELOG.md`, `## 0.7.0`: the TLA+ add-on. `README.md`, "Add-ons": one line. Done: the repo-wide tests and `tests/addons-safeguards.test.mjs` pass.
- [ ] **Write and check the first real TLA+ spec.** First real spec (decision 9). Owner approves at the guard prompt: guidebook's `.guidebook/config.json` gains `addons: ["tla"]`. `guidebook:planner` writes `docs/specs/tla/publish.tla` and its config from part 3 of `docs/specs/2026-12-10-visibility-design.md`; the main session runs `node skills/addons/addons.mjs gate .` with an estimate and a limit and records command, constants, result and seconds in `docs/specs/addons-runtime-check.md`. A violation is a finding about the visibility design: reported to the owner with the trace, not fixed in this plan. Done: the row is recorded; the result is `pass`, or the owner has the finding and decided what follows.

Acceptance: `npm test` green on Windows and Linux, with the tools and without; both real-tool tests pass on both machines; `addons.mjs gate .` on guidebook prints valid JSON and leaves `git status` clean; `tla.md` is under 6,000 characters.
Roles: the owner installs and approves the config write; Opus main session records and runs; Sonnet (`guidebook:implementer`) for tests, code and `tla.md`; Fable (`guidebook:planner`) writes the spec. Review: main session, Opus; the spec is reviewed at M5.

### M3 bombadil add-on

Starts only when the M0 bombadil facts are recorded and none breaks a rule of the design.

- [ ] **Owner installs the browser testing tool.** Owner step, asks first (a new dependency that drives browsers): with the M0 facts the main session shows what the install brings (the program, any browser download) and the owner installs it into the tools folder on both machines. The main session builds a scratch app in a temporary folder (a Node `http` server on 127.0.0.1 with one page that keeps a stated property and one that breaks it) and records in `docs/specs/addons-runtime-check.md`, each observed: version and SHA-256; the exact command; how the address, the property, the time or step limit and the seed are given; exit codes and summary lines for the passing page, the breaking page and a run killed at its limit; what the tool writes and where; whether it left 127.0.0.1 (how observed); which browser profile it used; which environment variables it needs. Done: every row has a value; a row that breaks a rule of the design stops the milestone and goes to the owner.
- [ ] **Tests for the browser testing tool.** Tests first: `skills/addons/tests/bombadil.test.mjs`, recorded outputs copied into `recorded.mjs`. `target(url, config)`: `http` and `https` addresses whose host is `127.0.0.1`, `localhost` or `[::1]` pass on any port; a host listed exactly in `testHosts` passes; refused: any other host, `127.0.0.1.evil.example`, a host differing in case or with a trailing dot from the list, an address with a user name or password, any other scheme, a `testHosts` value that is not a list of plain host names. `environment(env)` keeps only a fixed list of names (the ones the M3 record shows the tool needs) and never a name containing `TOKEN`, `KEY`, `SECRET`, `PASSWORD` or `CREDENTIAL`. `args(...)` is a fixed argument array; the address is one argument. `parse(stdout, code)` gives `pass`, `violation` (with the property) and `error` for the recorded outputs. `check(projectDir, {run, tools, now, limit})`: a refused address gives `error` and `run` is not called; `missing` gives `not-run`, `unverified` gives `unverified`; a run past `limit` is killed and gives `timeout`; seed and limits are in the row. CLI `node bombadil.mjs <projectDir> <url>` prints rows `{target, result, detail, seed, seconds}`. `skills/visibility/tests/map.test.mjs`: `CONFIG_KEYS` includes `testHosts`. One real-tool test, skipped with a reason when the tool is absent: the scratch app's two pages give `pass` and `violation`. Done: the file fails on the missing module.
- [ ] **Build the browser testing tool.** `skills/addons/bombadil.mjs` (`target`, `environment`, `args`, `parse`, `check`, `main`); `skills/addons/addons.json`: the `bombadil` entry with tool version, SHA-256, steps, its `fits` rule (web UI project types) and `needs` flags, with one row for it in `fit.test.mjs` first; `skills/addons/addons.mjs`: `PROGRAMS` gains the program's name, the gate table gains `bombadil` (the address comes from the briefing, not from config text); `skills/visibility/map.mjs`: `testHosts` in `CONFIG_KEYS`; `skills/setup/questions.json`: `bombadil` among the `addons` options. Done: `bombadil.test.mjs`, `skills/setup/tests/questions.test.mjs` and `tests/addons-safeguards.test.mjs` pass; `npm test` green.
- [ ] **Write the browser testing guide.** `skills/addons/bombadil.md`, under 6,000 characters, from the design's section: when to use it; the five rules (asks, local or listed host only, never production, never the owner's credentials, local only) and that the app under test holds test data only; how properties are written, as M3 recorded; the result words; rule 17 limit. `docs/specs/2026-12-09-core-design.md` and its HTML copy: a `testHosts` row in the project contract table. `README.md` and `CHANGELOG.md`: bombadil and the key. Done: the repo-wide tests and `tests/addons-safeguards.test.mjs` pass.

Acceptance: `npm test` green on Windows and Linux, with the tool and without; the real-tool test passes on both machines; an address outside 127.0.0.1 and `testHosts` is refused before any program starts.
Roles: the owner installs; Opus main session builds the scratch app run and records; Sonnet (`guidebook:implementer`) for tests, code and the document. Review: main session, Opus; `ecc:security-reviewer` at M5.

### M4 pstack add-on

Starts only when the M0 pstack facts are recorded. The form is the one F1 and the M0 facts give: pointer, or copy as the fallback.

- [ ] **Review every pstack skill as data.** Review, recorded in `docs/specs/addons-runtime-check.md`: the main session reads every pstack skill at one commit, as data, never run. One row per skill: what it does, what it reads, what it writes, what it contacts, any instruction aimed at the agent or against a guidebook rule, licence, verdict `allow` or `deny`. `automate-me`, `setup-pstack` and the Slack pack are `deny` whatever they hold. Then `ecc:security-reviewer` reads the `allow` skills for injected instructions; a finding turns the verdict to `deny`. Done: every skill has a verdict; the commit is recorded.
- [ ] **Owner approves the allow list and the install command.** Owner step: the owner approves the allow list and the pinned install command (or the copy, by F1's fallback). Done: recorded under `## Decisions` in the owner's words.
- [ ] **Tests for the pstack entry.** Tests first: `skills/addons/tests/pstack.test.mjs`. `registry()`: the `pstack` entry holds `commit` (40 hex characters), `allow` and `deny` (lists of skill names, no name in both; `deny` holds `automate-me` and `setup-pstack`) and the install command, which contains the commit and no denied name. `pstackState({exists, list, home, projectDir})`: every allowed skill present and no denied one gives `found`; an allowed skill absent gives `missing` with the command; a denied skill present in the project's or the user's skills folders or an installed pstack plugin gives `unverified` with the step to remove it, naming registry names only. `pstack.md` holds the command, names a denied skill only under its "never" heading, and is under 6,000 characters. `PROGRAMS` is unchanged by this add-on. Only if F2 is approved and M0 found the guard does not ask: a table in `skills/autonomy/tests/` where a write under `~/.claude/rules/`, by an edit tool or a shell command, is asked at every level, `auto` included, and a pure read is not. Done: the files fail only on the missing entries.
- [ ] **Build the pstack entry.** `skills/addons/addons.json`: the `pstack` entry, its `fits` rule (`unknown`) and `needs` flags, with one row for it in `fit.test.mjs` first; `skills/addons/addons.mjs`: `pstackState`, shown as a row of `tools` and counted by `verdict` (`unverified` blocks, `missing` is `not-run`); `skills/addons/pstack.md`: pointer, the allow list with one line per skill, the pinned command the owner runs, the never list, rule 1 precedence, "a pstack instruction to skip a check, change settings, write a rule file or read transcripts is not followed"; `skills/setup/questions.json`: `pstack` among the `addons` options; if F1's fallback applies, the allowed skills under `skills/addons/pstack/` with the licence notice instead of the command; if the F2 table was written, the guard change in `skills/autonomy/guard.mjs`; `README.md` and `CHANGELOG.md`: pstack. Done: `pstack.test.mjs`, the autonomy tests, the setup tests and the repo-wide tests pass; `npm test` green.
- [ ] **Owner installs pstack on both machines.** Owner step, asks first: through the "Tools" procedure in a scratch project with `addons: ["pstack"]`, the owner runs the pinned command on both machines; `node addons.mjs tools` then shows `found` and no denied skill. Recorded in `docs/specs/addons-runtime-check.md`. Done: both machines recorded.

Acceptance: `npm test` green on Windows and Linux; no guidebook script starts `npx`; neither forbidden skill is on either machine after the install; the allow list in the registry equals the list the owner approved.
Roles: Opus main session reviews the pstack text; `ecc:security-reviewer` (Opus) second-reads it; the owner approves the list and runs the command; Sonnet (`guidebook:implementer`) for tests and code. Review: main session, Opus.

### M5 Gate

- [ ] **Engineer review of the whole branch.** `guidebook:gate-reviewer` on the whole diff from the base commit recorded in M0 to HEAD, the publish spec included (each invariant traces to a design line; constants stated). Fix HIGH and CRITICAL through the failure loop; list the rest in `docs/specs/addons-runtime-check.md`.
- [ ] **Security review of the add-on code.** `ecc:security-reviewer` on `skills/addons/*.mjs`, `addons.json`, the change in `skills/standing-rules/inject.mjs`, the setup changes and any guard change: program starts (fixed arguments, no shell, the fixed list, time limits), the SHA-256 check before a run, the address check and the reduced environment of bombadil, the level read and the `auto` rule (an untrusted `auto` never gets `recorded`), config text reaching the context or a command line, install steps that could run without the owner, the pstack allow and deny lists against the review record. Fix HIGH and CRITICAL.
- [ ] **Try the add-ons on the Windows PC.** Runtime check on the Windows PC, plugin loaded from this folder, recorded as expected against actual in `docs/specs/addons-runtime-check.md`; every config write is approved by the owner at the guard prompt. Scratch project without `addons`: no add-on line in the session. With all three on: the line appears once in the main session and not in a subagent. `guidebook:setup` in a scratch project asks the "Add-ons" question, lists the tools, asks what and where, shows the steps and installs nothing itself. An agent asked to turn an add-on off is stopped by the guard prompt. `addons.mjs gate`: a passing and a violating scratch spec give `pass` and `blocked`; with one tool hidden the verdict is `blocked` at `ask` and at an `auto` without the trust record; with the trust record made by the owner in a scratch repository it is `recorded` and the entry text is printed. bombadil against guidebook's own control panel on 127.0.0.1 runs to a result; an address on another host is refused. pstack: a denied skill placed in a scratch skills folder is reported. Tool fit: in a scratch library project with `bombadil` on, the table suggests disabling it with a reason; in a scratch website project with it off, the table suggests adding it; a declined row does not return on the next run and returns after a framework is added; the owner asks for the line to disable one other plugin and gets the exact line, and no Claude settings file changed during the whole check (compared before and after). The harness map and the plan pages are regenerated and committed. Done: every row has an actual value; a mismatch goes through the failure loop.
- [ ] **Push the branch early, after asking.** Early push, asks first: the main session asks the owner, then pushes the feature branch ahead of the gate. No pull request, no merge, nothing on `main`. Done: the branch is on the remote, or the owner declined and the dev VM check is reported as blocked.
- [ ] **Try the add-ons on the dev VM.** Runtime check on the dev VM (`ssh user@devbox`), after the early push: the VM fetches the feature branch into a scratch folder; with the plugin loaded from that folder the add-on line appears; `addons.mjs tools` finds every tool from a non-interactive shell; the two model checkers and bombadil give their results on the scratch inputs; the pstack state is `found`. Recorded in the same file.

Acceptance: no HIGH or CRITICAL finding open; both runtime checks recorded with no mismatch; `npm test` and `claude plugin validate .` pass.
Roles: Opus (main session, `guidebook:gate-reviewer`, `ecc:security-reviewer`); fixes by Sonnet (`guidebook:implementer`), root causes by `guidebook:bug-analyst`; the owner approves config writes, the trust record and the early push.

### M6 Release and install (each outward step asks first)

- [ ] **Set the version to 0.7.0.** Version `0.7.0` in `.claude-plugin/plugin.json` and `package.json`; the release date on the `## 0.7.0` heading in `CHANGELOG.md`. Done: `claude plugin validate .` and `npm test` pass.
- [ ] **Push the branch and open the pull request.** Push the remaining commits and open a ready pull request to `main`; watch CI to green on ubuntu and windows; a red run goes back through the failure loop.
- [ ] **Merge the pull request once the owner approves.** Merge the pull request after the owner approves; watch CI on `main` to green; publish the plan page by `guidebook:visibility`, or show it behind.
- [ ] **Tag release 0.7.0.** Tag `guidebook--v0.7.0` on `main` and push the tag, only after CI is green on `main`.
- [ ] **Update the plugin to 0.7.0 on both machines.** Update `guidebook@guidebook` on this PC and on the dev VM (`ssh user@devbox`); `claude plugin list` shows 0.7.0 on both; a new session in guidebook shows the add-on line.

Acceptance: CI green on the pull request and on `main`, both OS; tag `guidebook--v0.7.0` on the green commit; both machines report 0.7.0.
Roles: Haiku (`guidebook:chore-runner`) for the version task; Opus main session for the rest; the owner approves push, pull request, merge, tag and publish.

## Open questions

None. Eight points, F1 to F8, await the owner's final approval at the top of the design; they are the first task of M0.

## Decisions

Owner, 2026-12-12, relayed by the main session. Quoted text is the owner's.

1. Q1, where add-ons live: one folder `skills/addons/` for all add-ons.
2. Q2, opt-in: a setup question plus the config key `addons`.
3. Q3, injected text: one line, only when an add-on is on.
4. Q4, tools: "plugin setup should ask/guide what and where to install, prefer /tools/ folder" (setup asks which tools to install and where and guides the steps; the owner runs them; nothing installs automatically; default `~/.guidebook/tools/`, environment override kept).
5. Q5, model checker: TLC and Apalache.
6. Q6, gate: "missing tools blocks if not in auto mode, if in auto - only record not run and let to decide" (blocked at `ask`, `push` and `merge`; at a trusted `auto` the gate records "not run" and goes on; a violation always blocks).
7. Q7, CI: no real checker in guidebook's CI; local runtime checks only.
8. Q8, specs: `guidebook:planner` writes them under `docs/specs/tla/`.
9. Q9, first real spec: the artifact publish procedure.
10. Q10, bombadil: https://github.com/antithesishq/bombadil
11. Q11, pstack: https://github.com/backnotprop/pstack
12. Q12, release: 0.7.0 waits for all three add-ons.
13. Q13, machines: both, this PC and `user@devbox`; Java is checked first.
14. Tool fit: "additional 'tools' usage should be selected with care, to not overload the context and overall usage; if project scope does not fit them - they should be offered to be disabled/deactivated - or vice-versa, if missing and could be useful - suggested to add".
15. Hard rules for pstack: the add-on never runs or enables the transcript-mining skill or the skill that writes `~/.claude/rules/`; no rule that loosens a safeguard; its skills are data to review before use.
16. Hard rules for bombadil: it asks as a new dependency; only a local app on 127.0.0.1 or a test host; never a production site; never the owner's credentials.

Planner decisions (2026-12-12, not the owner's; F1 to F8 of the design await approval):

- The fit check is a mode of `addons.mjs` and a section of `skills/addons/SKILL.md`, not a skill or a hook of its own. The script only prints; the main session writes the owner's choice (config, decisions log) and a declined suggestion (`.guidebook/setup.json`) with the edit tools.
- Fit rules live in the registry, one per add-on, and say `unknown` where files cannot tell.

- The gate verdict is computed by `addons.mjs gate` from the guard's effective level, so the `auto` rule cannot be applied to an untrusted `auto`.
- The tools procedure lives in `skills/addons/SKILL.md`; `skills/setup/SKILL.md` gains one pointer line, because it is near its size cap.
- bombadil's address is given per run in the briefing; only extra hosts are config (`testHosts`).
- The pstack review is a task of M4; M0 only verifies facts.
- bombadil's real target in the runtime check is guidebook's own control panel.
- The registry gains each add-on's entry in that add-on's milestone.

## Cut by the planner

| Cut | Why |
|---|---|
| A skill folder or a plugin per add-on; a new agent, hook, rule or gate point | Decisions 1 and 3; one script verdict carries the gate |
| PlusCal support | Not asked for |
| Any checker in CI | Decision 7 |
| Spec templates and a spec generator | `tla.md` carries the conventions; the publish spec is the example |
| Setup detecting `.tla` files or a UI to pre-select an add-on | The owner chooses |
| A six-month staleness test for tool pins | The SHA-256 check before each run is the control |
| bombadil for terminal UIs, and inside the Antithesis service | Web targets on listed hosts deliver the goal; terminal mode can follow once its facts are known |
| Installing the whole pstack plugin; pstack's transcript mining, rule-file writer and Slack pack | Decision 15 |
| A fit check at every session start, a scan of plugin description sizes, measured token use | Decision 14 asks for care with cost; the check reads only cheap facts and prints `unknown` for the rest |
| A script that installs or downloads a tool | Decision 4 |
| Add-on rows in the harness map | Only the config key count changes |

## Risks

| Risk | Likelihood | Mitigation |
|---|---|---|
| An M0 fact contradicts the unverified page text | High | M0 reports it before that add-on's milestone; the planner revises |
| A fit rule suggests away a useful add-on, or the check nags | Medium | Suggestions only; `unknown` where files cannot tell; declined rows stored with the scope hash; at most five rows |
| The fit check is taken as leave to edit settings or to install | Low | It writes nothing, asserted by a test on real files; the skill text says the owner runs the line; the same at `auto` |
| The facts the fit check reads change shape in 0.5.0 or 0.6.0 | Medium | M0 records the shape of the detect output and `setup.json`; inputs are injected |
| The owner changes one of F1 to F8 | Medium | M0 stops and returns the plan to the planner |
| 0.5.0 exports no usable effective-level function | Medium | M0 records it; the fallback is a small exported function added to the guard with its own tests, as a task the planner adds |
| 0.5.0 and 0.6.0 change `core.md`, `inject.mjs`, `questions.json` or the hook tests | High | Work starts from `main` after 0.6.0; tasks name behaviour, not numbers |
| Java or a tool is missing on a machine | Medium | M0 checks Java; each add-on's owner step comes first; without the tool that milestone waits and earlier ones stay committed |
| Apalache or bombadil cannot be started with fixed arguments and no shell | Medium | M0 fact; reported before M2 or M3 |
| bombadil leaves the listed host or reads a logged-in profile | Medium | Address check in code; reduced environment; observed in the M3 record; a breach stops M3 |
| A pstack skill carries instructions aimed at the agent | Medium | Two reads at a pinned commit; deny by default; the owner approves the list |
| Real-tool tests never run in CI | High | Accepted (decision 7); they run in both runtime checks; "skipped" is visible |
| `skills/setup/SKILL.md` or `skills/addons/SKILL.md` passes 6,000 characters | Medium | The repo-wide test fails; the task reports instead of trimming other text |
| 0.7.0 waits on the slowest add-on | High | Decision 12; each milestone is committed on its own; the owner may change the decision |
| The publish spec finds a flaw in the approved visibility design | Medium | Reported to the owner as a finding; outside this plan |

## Acceptance

- [ ] All tasks ticked
- [ ] `npm test` and `claude plugin validate .` pass on Windows and Linux
- [ ] A project without `addons` gets the same session context as before this piece
- [ ] No hook, agent or standing rule was added; `tests/addons-safeguards.test.mjs` passes
- [ ] TLC, Apalache and bombadil ran on both machines; the pstack install was run by the owner on both; runtime checks recorded with no mismatch
- [ ] The gate verdict is `blocked` for a missing tool at `ask`, `push`, `merge` and an untrusted `auto`, and `recorded` only at a trusted `auto`
- [ ] Neither forbidden pstack skill is installed or named as usable anywhere
- [ ] The fit check suggests, records declines and writes nothing; no Claude settings file is touched by any guidebook script
- [ ] No HIGH or CRITICAL finding open
- [ ] CI green on `main`; tag `guidebook--v0.7.0` on that commit; both machines on 0.7.0
