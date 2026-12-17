# Guidebook visibility: build plan

> Plan artifact · ECC plan flow · source design `docs/specs/2026-12-10-visibility-design.md` · approved by owner 2026-12-10

Goal: one skill, `guidebook:visibility`, in one folder, `skills/visibility/`, released as 0.4.0, with owner pings and time limits in the same release (M5b, decisions 14 to 18). The plan builds the design and nothing more.

Constraints: Node ES modules, zero npm dependencies, Windows and Linux, `node --test`. Logic is pure; git, `gh` and the clock are injected so tests use fixtures. Tests live in `skills/visibility/tests/` as `*.test.mjs`; templates end in `.tmpl` (except `pins.json`). Done means: the named test file passes and `npm test` is green. Base commit for the gate: `d34811e`.

## Order of work

```mermaid
flowchart LR
  M0[M0 Config, tool checks, fixtures] --> M1[M1 Map, credential check]
  M1 --> M2[M2 Plan pages]
  M2 --> M3[M3 Status, notices, publishing]
  M3 --> M4[M4 Panel]
  M3 --> M5[M5 Skill, gate line, docs]
  M4 --> M6[M6 Gate]
  M5 --> M5b[M5b Pings and time limits]
  M5b --> M6
  M6 --> M7[M7 Release, install, first publish]
```

`status.mjs` changes in M0, M1 and M3, so M0 to M3 run in order. M4 and M5 touch separate files and may run in parallel. M5b follows M5: both change `skills/visibility/SKILL.md`, `skills/workflow/SKILL.md`, `README.md` and `CHANGELOG.md`. The first two M6 reviews cover the diff without M5b; the M6 review task for M5b covers its commits; the M6 runtime checks, test publish and early push run after M5b. M6 and M7 are sequential.

## Who does what

```mermaid
flowchart TB
  F[guidebook:planner, Fable: this plan] --> O[Main session, Opus: delegates, verifies, commits, runs the gate, publishes]
  O --> S[guidebook:implementer, Sonnet: M0 to M5b code, tests, skill text]
  O --> H[guidebook:chore-runner, Haiku: README, changelog, version]
  S --> R[Reviewers, Opus: guidebook:gate-reviewer, ecc:security-reviewer]
  H --> R
  R -.->|findings| S
  R -->|no HIGH or CRITICAL| P[M7: owner approves push, merge, tag, publish]
```

An agent never verifies its own output: the main session reads every diff, and the reviewers did not write the code they review.

## Patterns to mirror

| Category | Source | Pattern |
|---|---|---|
| Project root, config, plan position | `skills/context-keeper/position.mjs` (`findProjectRoot`, `readConfig`, `planFacts`, `mode`) | Walk up to `.git`; parse JSON in `try`; fall back to defaults; never throw |
| Git calls | `skills/context-keeper/position.mjs` (`git`), `skills/autonomy/guard.mjs` (`gitContext`) | `execFileSync` with an argument array, a timeout, `windowsHide: true`, stderr ignored; `null` on failure |
| Script entry | `skills/standing-rules/inject.mjs` | Exported pure functions; `main(argv)` runs only when the file is the entry point |
| Fixtures | `skills/setup/tests/fixtures.mjs` | Projects built in `os.tmpdir()` by `write(root, rel, text)` and `makeProject(kind)`; no fixture tree in the repo |
| Pins | `skills/setup/templates/pins.json`, the stale-pin case in `skills/setup/tests/workflows.test.mjs` | A value copied from its source, never typed from memory; a pin over 183 days old fails |
| Repo-wide tests | `tests/frontmatter.test.mjs`, `tests/references.test.mjs`, `tests/no-duplicate-rules.test.mjs`, `tests/hooks.test.mjs` | A new skill is picked up automatically; `SKILL.md` under 6,000 characters; every `guidebook:` name resolves; every hook entry is asserted |

## Tasks

### M0 Config, tool checks, fixtures, pins, state shapes

- [x] **Owner approves pointing the plan setting at this plan.** Owner approves at the guard prompt: the main session writes guidebook's `.guidebook/config.json` with `planPath` set to `docs/plans/visibility.plan.md` (decision 9). Done: `mode()` in `skills/context-keeper/position.mjs` returns full for this repository and the position block names this plan.
- [x] **Check what the artifact tool can do.** Artifact tool checks, recorded in a new `docs/specs/visibility-runtime-check.md`. Asks first: each check publishes a private throwaway page. Desktop `mcp__claude-artifacts__*` tools (after `guide`): the main session. Built-in Artifact tool: the main session runs a terminal `claude -p` session on this PC; if that cannot answer, the owner runs it (owner step). Per tool: does publish take a file path; can the published version and page be read back; what is the size limit; is a republish with a stale base version refused. Done: four answers per tool, each observed, or marked unknown with what was tried; a limit under 500 KB is recorded as the P12 cap; the test pages are named to the owner in chat for deletion and no slug or address is written to a file.
- [x] **Tests for the test fixtures and pinned texts.** Tests first: `skills/visibility/tests/fixtures.test.mjs` (every `makeProject` kind is created and holds its listed files), `pins.test.mjs` (`templates/pins.json` has a `mermaid` entry with `version`, `url` under `https://cdn.jsdelivr.net/npm/`, `integrity` starting `sha384-` and `date`; a date more than 183 days old fails) and `state.test.mjs` (`readSlugs(projectDir)` returns `{plan: {slug, url}}` from `.guidebook/artifacts.json`; `readPublished(commonDir)` and `writePublished(commonDir, plan, {version, hash})` use `<git common dir>/guidebook/artifacts.json`; a missing or malformed file gives `{}` and never throws; two worktrees of one repository read the same per-machine file).
- [x] **Build the test project helper.** `skills/visibility/tests/fixtures.mjs` (helper, not a test): `write(root, rel, text)` and `makeProject(kind)` for `light`, `full`, `stale-page`, `published`, `two-worktrees` (a second worktree on a branch whose plan and `CLAUDE.md` guidebook block differ). `skills/visibility/templates/pins.json`: the Mermaid UMD build, its integrity hash computed from the downloaded file and never typed from memory. `skills/visibility/status.mjs`: `readSlugs`, `readPublished`, `writePublished`. Done: the three test files pass.

Acceptance: `npm test` green on Windows; guidebook is in full mode; the runtime check file answers the eight tool questions.
Roles: the owner approves the config write and each test publish; Opus main session runs the tool checks; Sonnet (`guidebook:implementer`) for tests and code. Review: main session, Opus, reads the diff.

### M1 Harness map, credential check

- [x] **Tests for the credential check and the map.** Tests first: `skills/visibility/tests/credential.test.mjs`: `textHash` gives one hash for the same text with CRLF, with LF and with a BOM; `findCredential(text)` hits a GitHub token, an AWS access key id, a private key header, an `sk-` style key and a `password`, `token` or `secret` assignment with a quoted value, and misses the plain words, a 40-character commit SHA, a `sha256:` digest and a `sha384-` integrity value; a hit returns `{kind, line}` and never the value. `skills/visibility/tests/map.test.mjs`: same inputs give identical bytes; no date; LF only; the eight sections of the design's map table in order; one rules row per rule in `skills/standing-rules/core.md`; concept counts equal the files on disk; the blockquote holds project, mode, autonomy level, plugin version and input hash; the autonomy table has only this project's level; the gaps table lists a missing config key; a credential in the config or the `CLAUDE.md` block stops the run, names kind and line, echoes no value and writes nothing; in light mode nothing is written without `--force`.
- [x] **Build the text hash and the credential finder.** `skills/visibility/status.mjs`: add `textHash` (BOM stripped, CRLF to LF, SHA-256) and `findCredential`. Done: `credential.test.mjs` passes.
- [x] **Build the harness map generator.** `skills/visibility/map.mjs` and `skills/visibility/templates/map.md.tmpl`: exported `build(pluginDir, projectDir)`; CLI `node map.mjs <projectDir> [--force]` writes `docs/plans/harness.plan.md` and prints `{"path","action"}`; on an internal error prints `{"error":"..."}` and exits 1. Done: `map.test.mjs` passes.

Acceptance: both test files green on Windows and Linux; running `map.mjs` twice on a `full` fixture leaves identical bytes.
Roles: Sonnet (`guidebook:implementer`). Review: main session, Opus.

### M2 Plan pages

- [x] **Tests for the plan page generator.** Tests first: `skills/visibility/tests/page.test.mjs`: each construct of the design's converter list renders (headings, blockquotes, lists, task lines, tables, code fences, inline code, bold, links); markup in plan text and inside a code fence is escaped; a `mermaid` fence keeps its source as the fallback and the page loads only the pinned URL with its integrity value; progress per milestone and for the plan equals the checkbox counts; milestone state is done, current or waiting; decisions render as dated cards; `<title>` comes first, then the `claude:search` meta, under 600 characters; the hash meta equals `textHash` of the plan; no address outside the pinned CDN; CRLF input gives LF output; same input gives identical bytes; a page over 500 KB (or the lower M0 limit) is not written; a credential hit is not written and not echoed; in light mode nothing is written without `--force`; `plans(projectDir)` lists the `planPath` file and every `docs/plans/*.plan.md` once each.
- [x] **Build the plan page generator.** `skills/visibility/page.mjs` and `skills/visibility/templates/page.html.tmpl`: exported `render(markdown, pin)` and `plans(projectDir)`; CLI `node page.mjs <projectDir> [plan] [--force]` writes the page next to each plan and prints `[{"path","action"}]`; same error contract as `map.mjs`. Done: `page.test.mjs` passes.

Acceptance: `page.test.mjs` green on Windows and Linux; a page rendered from `docs/plans/setup.plan.md` into a temporary folder opens without the network and shows the Mermaid source.
Roles: Sonnet (`guidebook:implementer`). Review: main session, Opus.

### M3 Status, notices, publishing procedure

- [x] **Record the tool-use hook contract.** `docs/specs/hook-contracts.md`: a `## PostToolUse` section with the input fields, the output that adds context and the source URL from the current Claude Code docs; the `hooks/hooks.json` section names the two new entries. Done: the contract has a URL or is marked unsupported with the fallback (the SessionStart notice alone).
- [x] **Tests for the page status check.** Tests first: `skills/visibility/tests/status.test.mjs`: each of the five states, tested in the design's table order; `behind` compares with `git show <default branch>:<plan>`; the map is out of date only when its input hash differs and the installed plugin is not older than the recorded one (P4); the notice is at most 300 characters, empty when everything is current and empty in light mode; the hook path calls git zero times for a command without `git commit`, calls `git diff-tree` exactly once and stays silent for a commit that touches no plan file, and reminds, naming the plan, only when a touched plan's page is stale; malformed input exits 0 with no output; `published <plan> <version>` writes the version and the page's hash to the per-machine file.
- [x] **Tests for the new hook entries.** Tests first: change `tests/hooks.test.mjs` (it now expects three events, three commands and one SessionStart command read through `Object.fromEntries`, which a second entry would overwrite): the event set is `PostToolUse`, `PreToolUse`, `SessionStart`, `SubagentStart`; five commands, each with an existing script and timeout 10; SessionStart commands are read as a list holding `inject.mjs session` and `status.mjs notice`; PostToolUse has one group with matcher `Bash|PowerShell` running `status.mjs notice`; SubagentStart, the PreToolUse matcher and the description assertion stay as they are. Done: the file fails only on the entries `hooks/hooks.json` does not have yet.
- [x] **Build the page status check and its hooks.** `skills/visibility/status.mjs`: `states(projectDir, git)`; CLI `node status.mjs <projectDir>` prints JSON, `notice` reads the hook input on stdin and prints the contract's output, `published <plan> <version>` records a publish. `hooks/hooks.json`: the PostToolUse entry and the second SessionStart entry, description unchanged. Done: `status.test.mjs`, `tests/hooks.test.mjs` and `skills/standing-rules/tests/inject.test.mjs` pass.
- [x] **Write the first half of the visibility skill.** `skills/visibility/SKILL.md` (frontmatter `name: visibility`, a `description`), sections Publish and Catch-up only: main session, default branch, committed page; the agent asks the owner before every publish; P8 check; `guide` first for the claude-artifacts tools; publish by path or as M0 found for each tool, both tools named in one place; first publish: slug and address into `.guidebook/artifacts.json`, pull request at once; a second slug for the same plan (two machines first-published) is reported to the owner; republish with the base version read back or from the per-machine file, then `status.mjs published`; no known base version or a rejected one: report, never overwrite; no tool: say the plan stays behind. Done: `tests/frontmatter.test.mjs`, `tests/references.test.mjs` and `tests/no-duplicate-rules.test.mjs` pass.

Acceptance: `npm test` green on Windows and Linux; in this repository `node skills/visibility/status.mjs .` prints valid JSON and leaves `git status` clean.
Roles: Sonnet (`guidebook:implementer`), one task at a time. Review: main session, Opus.

### M4 Control panel

- [x] **Tests for the local project panel.** Tests first: `skills/visibility/tests/panel.test.mjs`: state from `two-worktrees` holds, per worktree, path, branch, clean or dirty, ahead and behind, plan position equal to `planFacts` in `position.mjs`, the differs flag, artifact state with its address, and rule sync same or differs for the `CLAUDE.md` block and the config; the map's recorded plugin version and the installed guidebook and ECC versions each appear once; state from the `light` fixture is served with 200; `gh` absent or logged out gives empty pull requests and CI with a reason and no error; every `gh` call is one of a fixed read-only list (`auth status`, `pr list --json`, `run list --json`); `gh` answers are reused for 60 seconds (injected clock); `Host` `127.0.0.1:4519`, `localhost:9999` and `[::1]:1` pass; `Origin` `http://127.0.0.1:4519` and `http://localhost:9999` pass; a missing `Host`, `evil.example` and `127.0.0.1.evil.example` get 403; a foreign `Origin` gets 403; POST, PUT, DELETE and OPTIONS get 405; a branch name and a pull request title with markup are escaped; the content security policy names no other host; the server listens on 127.0.0.1 only; a taken port moves to the next free one; it exits after 30 minutes without a request (injected clock); the page script asks for state every 5 seconds (injected clock) and stops asking on `visibilitychange`; every command reaches the injected `run` as an argument array; the state holds no environment value and no remote address.
- [x] **Build the local project panel.** `skills/visibility/panel.mjs` and `skills/visibility/templates/panel.html.tmpl`: exported `state(projectDir, run, now)` and `serve(projectDir, options)`; CLI `node panel.mjs <projectDir> [--port <n>]` prints `{"url"}`, default port 4519. Done: `panel.test.mjs` passes.

Acceptance: `panel.test.mjs` green on Windows and Linux; started on this repository, the panel answers GET with 200 and POST with 405.
Roles: Sonnet (`guidebook:implementer`). Review: main session, Opus; `ecc:security-reviewer` runs at M6.

### M5 Skill, gate line, ECC map row, docs

- [x] **Finish the visibility skill.** `skills/visibility/SKILL.md` completed, under 6,000 characters: Map (when to regenerate, P4), Pages (the committing agent runs `page.mjs` and commits plan and page together), Panel (start on request, give the address, port forwarding on the dev VM), Sync (merge the default branch into the branch on request), full mode or on the owner's request (P10). Done: the three repo-wide tests pass.
- [x] **Update the ECC map and the workflow skill.** P9: `skills/ecc-map/SKILL.md` drops the plan canvas row; `skills/workflow/SKILL.md` gains gate point 6 (pages current before the merge, artifact published after it or shown behind) and one briefing line (a plan commit carries its page), and its heading becomes `## The gate (six points, all required)`; "five-point gate" becomes "six-point gate" in `docs/specs/2026-12-09-core-design.html`; `docs/specs/2026-12-09-core-design.md` drops `ecc:plan-canvas` from the ECC map paragraph and its non-goals line for piece 3 names the visibility design. Done: the gate list has six numbered points, grep finds no "five points" or "five-point" in the repo, and `npm test` is green (the repo-wide tests hold `skills/workflow/SKILL.md` under 6,000 characters).
- [x] **Describe the visibility features in the README and changelog.** `README.md`: a "See the project" section (map, plan pages, artifact, panel; what is committed, what is per machine) and Docs links to the visibility design and this plan. `CHANGELOG.md`: a `## 0.4.0` section listing the visibility skill, the two hook entries, the gate line and the dropped plan canvas row, and the guard fix for a first push from another repository. Done: both files changed, `npm test` green.
- [x] **Fix the guard on a first push from another repository.** Guard bug, first push from a foreign repository (observed 2026-12-11, pushing the new public repository's first `main`): in `skills/autonomy/guard.mjs`, function `parsePush`, inner `defaultPush`, a command that targets a repository other than the session's project (`c.foreign` true, for example `git -C <other repo> push -u origin main` or `cd <other repo> && git push ...`) gets the first push of a default branch to an empty remote denied instead of asked, against rule 9 and `skills/autonomy/SKILL.md` line 25. Tests first, in `skills/autonomy/tests/`, with a scratch repository and an empty bare remote: a first push from a foreign repository is asked; a push when the remote already has the branch stays denied; a force push still denies. Then the fix: resolve the target repository (from `-C` or the `cd` path) and run the remote check there; if it cannot be resolved, keep deny. Done: the new tests pass, `npm test` green.

Acceptance: `npm test` and `claude plugin validate .` pass; `guidebook:visibility` is listed when the plugin is loaded from this folder; grep finds no `ecc:plan-canvas` outside `docs/` history files.
Roles: Sonnet (`guidebook:implementer`) for `SKILL.md` and P9; Haiku (`guidebook:chore-runner`) for README and CHANGELOG. Review: main session, Opus.

### M5b Pings and time limits

Design: part 5 of `docs/specs/2026-12-10-visibility-design.md`. Decisions 14 to 18.

- [x] **Tests for the waiting-ping hook.** Tests first (hook). New `skills/visibility/tests/ping.test.mjs`, against an exported `ping(input, {platform, spawn, env})` that returns the stdout string, and `enabled(projectDir)`: for each of `permission_prompt`, `idle_prompt`, `elicitation_dialog`, `elicitation_url_dialog`, `agent_needs_input` the output is exactly `{"terminalSequence":"\u0007"}`; on `win32` the injected `spawn` is called once with `powershell.exe`, a fixed argument array (`-NoProfile`, `-NonInteractive`, `-WindowStyle Hidden`, `-Command`, a fixed script) that is byte-identical for any message, options `detached: true`, `windowsHide: true`, `stdio: 'ignore'`, and the child is unref'd; the text travels only in the child's environment as `GUIDEBOOK_PING_TEXT` and the title as `GUIDEBOOK_PING_TITLE` equal to `guidebook`; the text is `message` with control characters removed (newline, tab, ESC, BEL among them) and cut to 120 characters; a missing or empty `message` gives the `notification_type` as text; on `linux` and `darwin` `spawn` is never called and the bell is still printed; any other `notification_type`, or none, gives empty output and no spawn; `ping: false` in `.guidebook/config.json` (found from the input's `cwd` by `findProjectRoot` in `skills/context-keeper/position.mjs`) gives empty output and no spawn; a missing or malformed config, or a `ping` value that is not `false`, is on; a `spawn` that throws still prints the bell; the source of `ping.mjs` imports no `http`, `https`, `net`, `dgram` or `dns` module and calls no `fetch`. CLI, spawned for real with `ping: false` and with malformed, empty and non-object stdin only (no real toast in a test run): exit 0, empty stdout. Change `tests/hooks.test.mjs`: the event set gains `Notification`; eight commands; `Notification` has one group, one command ending `visibility/ping.mjs"`, matcher exactly `permission_prompt|idle_prompt|elicitation_dialog|elicitation_url_dialog|agent_needs_input`, timeout 10; the description assertion stays. Done: `ping.test.mjs` fails on the missing module and `tests/hooks.test.mjs` fails only on the missing entry and script.
- [x] **Record the notification hook contract.** `docs/specs/hook-contracts.md`: a `## Notification` section: matcher on `notification_type` and the five types used (`permission_prompt`: a prompt has waited about 6 seconds; `idle_prompt`: finished about 60 seconds ago, the owner has not typed, no background agent runs); stdin `message`, optional `title`, `notification_type` plus the common fields; the hook cannot block, exit code and stderr are ignored, `systemMessage` and `continue` are discarded, `terminalSequence` in the stdout JSON is emitted; not stated by the docs: whether it fires in `claude -p` or for subagents, and whether AskUserQuestion raises one (covered by `idle_prompt`); source https://code.claude.com/docs/en/hooks with the read date. The `## hooks/hooks.json` section names the third visibility entry. Done: the section exists with the source URL; `npm test` unchanged.
- [x] **Build the waiting-ping hook.** `skills/visibility/ping.mjs`: `ping`, `enabled` and `main` (runs only as the entry point; reads stdin, never throws, always exits 0). Toast: Windows PowerShell 5.1 (`powershell.exe`, not `pwsh`), WinRT `Windows.UI.Notifications.ToastNotificationManager`, text set as XML text nodes read from the two environment variables; no module install, no new dependency, no network. `hooks/hooks.json`: the `Notification` group from the test, description unchanged. `skills/visibility/map.mjs`: `ping` appended to `CONFIG_KEYS`. `skills/visibility/SKILL.md`: a `## Ping` section of at most 300 characters (the hook pings on a waiting prompt or an idle session: toast on Windows, bell everywhere; `ping: false` in `.guidebook/config.json` turns it off; the phone push is rule 17); if the file would pass 6,000 characters, leave the section out and report. Done: `ping.test.mjs`, `tests/hooks.test.mjs`, `skills/visibility/tests/map.test.mjs` and the three repo-wide tests pass; `npm test` green.
- [x] **Tests for the new standing rule 17.** Tests first (rule). Change `skills/standing-rules/tests/inject.test.mjs`: 17 rules numbered 1 to 17 (the count in the full-mode session test and the `safePosition` test becomes 17); the light set is 2, 8, 9, 10, 11, 12, 15, 16, 17; rule 17 has scope `main` and `light` true; its line matches `PushNotification`, `Not for routine progress`, `With nothing to confirm, continue`, `rough estimate`, `two to three times`, `killed, restarted once, then reported` and ends `See guidebook:workflow.`; the 7,000 size cap, the 9,500 context cap and the 3,000 subagent cap stay as they are. Done: the file fails only on rule 17.
- [x] **Add standing rule 17 on pings and time limits.** `skills/standing-rules/core.md`: add this line, unchanged, after rule 16: `17. [main,light] **Pings and time limits.** When the session stops and waits on the owner (a question, a confirmation, a blocker), call PushNotification, if the session has it, with one line saying what is needed; the tool decides delivery. Not for routine progress. With nothing to confirm, continue. Before running or delegating anything expected to take over about a minute (tests, scripts, agents, CI watches), tell the owner a rough estimate and the limit, and set the tool timeout or agent time limit to two to three times the estimate. Long jobs run in the background with a wake-up, not polled. Do not judge a result before the estimate has passed. A job past its limit is killed, restarted once, then reported. See guidebook:workflow.` `skills/workflow/SKILL.md`: the briefing line `Time budget` becomes `- Time budget: expected minutes and the limit, two to three times that (rule 17).`; nothing else is added there. If `core.md` passes 7,000 characters, report; do not trim other rules. Done: `inject.test.mjs`, `skills/visibility/tests/map.test.mjs`, `tests/no-duplicate-rules.test.mjs` and `tests/frontmatter.test.mjs` pass; `npm test` green.
- [x] **Describe pings in the README.** Docs. `README.md`: a short "Pings" section (when a ping comes, toast on Windows, bell everywhere, phone only with Remote Control connected, `ping: false` turns toast and bell off, nothing leaves the machine through the hook) and one line on estimates and limits. `docs/specs/2026-12-09-core-design.md`: a `ping` row in the project contract table (default `true`; `false` is off; read by `skills/visibility/ping.mjs`), the Notification hook in the standing-rules hook list, rule 17 wherever the rules or the light set are listed. `docs/specs/2026-12-10-visibility-design.html`: part 5 and the M5b row, as in the `.md`. `CHANGELOG.md`, under `## 0.4.0`: the Notification hook with toast and bell, the config key `ping`, rule 17. Done: grep finds no "16 rules" and no light set without 17 outside `docs/plans/` and the runtime check records; `npm test` green.
- [ ] **Try the pings on the Windows PC.** Runtime check on the Windows PC, plugin loaded from this folder, real interactive session; owner step for what is seen and heard. Recorded as expected against actual under a `## Pings (M5b)` heading in `docs/specs/visibility-runtime-check.md`: a permission prompt left waiting shows one toast titled `guidebook` and rings the bell, no console window flashes; a session left idle for over a minute does the same (`idle_prompt`); with `ping: false` (the guard asks on that config write; the owner approves, and again on the revert) both are silent; whether the hook fired for a subagent's prompt and in `claude -p` is recorded as observed or unknown; one `PushNotification` call on a real wait is recorded as delivered, skipped or tool absent. Done: every row has an actual value; a mismatch goes through the failure loop.

Acceptance: `npm test` and `claude plugin validate .` pass on Windows and Linux; the Windows runtime rows are recorded with no mismatch; `core.md` is at or under 7,000 characters and both `SKILL.md` files under 6,000.
Roles: Sonnet (`guidebook:implementer`) for tests, `ping.mjs`, hooks, rule and skill text; Haiku (`guidebook:chore-runner`) for the two doc-only tasks; Opus main session runs the runtime check with the owner. Review: main session, Opus, reads every diff; reviewers at M6.

### M6 Gate

- [x] **Engineer review of the whole branch.** `guidebook:gate-reviewer` on the whole diff from base commit `d34811e` to HEAD. Fix HIGH and CRITICAL through the failure loop; list the rest in `docs/specs/visibility-runtime-check.md`.
- [x] **Security review of the panel and the hooks.** `ecc:security-reviewer` on `skills/visibility/panel.mjs`, its template, the hook path of `status.mjs` and the first-push change in `skills/autonomy/guard.mjs`: host and origin checks, methods, command spawning, escaping, content security policy, anything secret in the state or the notice. Fix HIGH and CRITICAL.
- [x] **Engineer and security reviews of the ping commits.** `guidebook:gate-reviewer` and `ecc:security-reviewer` on the M5b commits only (the diff from the commit that added M5b to this plan to HEAD). Security scope: `skills/visibility/ping.mjs` and its hook entry: the PowerShell spawn (fixed arguments, text only through the environment, no shell), control characters and markup in the message, no network, nothing secret in the toast. Fix HIGH and CRITICAL; list the rest in `docs/specs/visibility-runtime-check.md`.
- [x] **Try page generation and the panel on the Windows PC.** Runtime check on the Windows PC with the plugin loaded from this folder, recorded as expected against actual in `docs/specs/visibility-runtime-check.md`: generate `docs/plans/harness.plan.md` and the pages of every plan for guidebook itself and commit them (the generated `docs/plans/core.plan.html` replaces the hand-made one); the PostToolUse reminder appears after a plan commit without its page; open the panel in the browser pane with a second worktree that differs; screenshots in light, in dark and at 360px.
- [x] **Publish a private test page.** Test publish (decision 12), asks first: the main session publishes a private throwaway test page, a copy of a generated page placed outside the repository, by the Publish procedure of `SKILL.md`, then republishes it once with the base version. No `status.mjs published`, no `.guidebook/artifacts.json`, no slug or address in any file; the address goes to the owner in chat and the owner deletes the page later. Done: publish and republish recorded as expected against actual, without the address, in `docs/specs/visibility-runtime-check.md`; `.guidebook/artifacts.json` does not exist on the feature branch.
- [x] **Push the branch early, after asking.** Early push (decision 13), asks first: the main session asks the owner, then pushes the feature branch ahead of the gate. No pull request, no merge, nothing on `main`. Done: the branch is on the remote, or the owner declined and the dev VM check is reported as blocked.
- [ ] **Try the feature on the dev VM.** Runtime check on the dev VM (`ssh user@devbox`), after the early push: the VM fetches the feature branch into a scratch folder; with the plugin loaded from that folder the notice hooks find `node` and the panel starts; owner step: the owner opens the address through VS Code port forwarding and confirms the page opens; owner step (M5b): in a session on the VM a permission prompt left waiting rings the bell in the owner's local SSH terminal and shows no toast. Recorded in the same file.

Acceptance: no HIGH or CRITICAL finding open; both runtime checks and the test publish recorded with no mismatch; no artifact slug or address in the repository; `npm test` and `claude plugin validate .` pass.
Roles: Opus (main session, `guidebook:gate-reviewer`, `ecc:security-reviewer`); fixes by Sonnet (`guidebook:implementer`), root causes by `guidebook:bug-analyst`; the owner approves the test publish and the early push and confirms the dev VM page.

### M7 Release and install (each outward step asks first)

- [x] **Set the version to 0.4.0.** Version `0.4.0` in `.claude-plugin/plugin.json` and `package.json`; set the release date on the `## 0.4.0` heading in `CHANGELOG.md`. Done: `claude plugin validate .` and `npm test` pass.
- [x] **Push the branch and open the pull request.** Push the remaining commits of the branch and open a ready pull request to `main`; watch CI to green on ubuntu and windows; a red run goes back through the failure loop.
- [x] **Merge the pull request once the owner approves.** Merge the pull request after the owner approves; watch CI on `main` to green.
- [x] **Tag release 0.4.0.** Tag `guidebook--v0.4.0` on `main` and push the tag, only after CI is green on `main`.
- [x] **Update the plugin to 0.4.0 on this PC.** Update `guidebook@guidebook` on this PC; `claude plugin list` shows 0.4.0; a new session in this repository shows the visibility notice or nothing when all is current.
- [x] **Update the plugin to 0.4.0 on the dev VM.** Update `guidebook@guidebook` on the dev VM (`ssh user@devbox`); `claude plugin list` shows 0.4.0; the notice hook runs in a session started from an interactive shell.
- [x] **Publish the harness map page for real.** First real publish (decision 12), asks first: a main session on the Windows PC on `main` publishes the harness map page by the Publish procedure; its slug and address go into `.guidebook/artifacts.json` through a pull request (asked). Done: the panel shows the harness map `current`; the slug is on `main`.
- [x] **Check that an out-of-date page is noticed and republished.** Catch-up check: a plan change is merged from the dev VM, which has no artifact tool; the panel shows that plan not current (`behind`, or `unpublished` when it has no slug yet); asks first: a main session on the Windows PC on `main` publishes it and the panel shows `current`. Recorded in `docs/specs/visibility-runtime-check.md`.

Acceptance: CI green on the pull request and on `main`, both OS; tag `guidebook--v0.4.0` exists on the green commit; both machines report 0.4.0; the harness map artifact is published from `main`; the catch-up check is recorded.
Roles: Haiku (`guidebook:chore-runner`) for the version task; Opus main session for the rest; the owner approves push, pull request, merge, tag and each publish.

## Decisions

1. 2026-12-10, owner, harness map: "Generated by a script" (a script reads guidebook's rules, hooks, agents and the project's config and writes a .plan.md with Mermaid diagrams and tables; regenerated whenever they change).
2. 2026-12-10, owner, plan artifacts: "After every plan commit" (regenerate HTML from the Markdown and republish the private artifact; one artifact per plan file).
3. 2026-12-10, owner, per branch: "One per plan, default branch wins" (the artifact shows the plan as on the default branch; the control panel shows where other branches differ).
4. 2026-12-10, owner, control panel: "Local read-only page" (small local server on 127.0.0.1, no dependencies, live: branches and worktrees, plan position per branch, open PRs and CI status, plugin version and rule sync per worktree; shows, runs nothing).
5. 2026-12-10, owner, panel launch: "A skill starts it on request" (agent starts it and gives the address; on the dev VM VS Code forwards the port).
6. 2026-12-10, owner, approval: "No, keep questions in chat" (ECC plan canvas is not used for approvals; the artifact is for viewing and sharing).
7. 2026-12-10, owner, sessions without artifact tools: "Yes, use it" for: publish with whichever artifact tool the session has (desktop app's claude-artifacts MCP tools, or Claude Code's built-in Artifact tool); if neither, the HTML is still generated and committed and the next session that can publish catches up; the control panel shows a plan whose artifact is behind.
8. 2026-12-10, owner, P1 publish point: "After merge to default (Recommended)" (the page is regenerated in every plan commit on any branch; the artifact is republished only from the default branch's text after a merge).
9. 2026-12-10, owner, P11 plan named by guidebook's config: "The piece 3 build plan" (guidebook's own `.guidebook/config.json` points `planPath` to `docs/plans/visibility.plan.md`; the owner approves the config write when the guard asks).
10. 2026-12-10, owner, unverified state: "Show \"unverified\" (Recommended)".
11. 2026-12-10, owner, P2 to P10 and P12: "Approve the rest (Recommended)".
12. 2026-12-10, owner, test publish: "Throwaway test page (Recommended)" (before the merge, the test run publishes a private test page that is recorded nowhere, not in artifacts.json; the first real artifact is published from main after the merge; the owner deletes the test page later).
13. 2026-12-10, owner, VM before merge: "Push the branch early (Recommended)" (the main session asks the owner before pushing the feature branch ahead of the gate; the VM fetches that branch into a scratch folder for the check; no merge, nothing on main).
14. 2026-12-11, owner, pings and time limits: "add to guidebook ruleset, so the plugin would ping user, when it stops and starts to idle, needs user input, confirmation. etc. also, when certain actions are confirmed and will executed or delegated to agents, any tests, scripts, etc.. - provide rough estimation of how much time it will take, and add a reasonable guardrail for time, to avoid hanging up, stalling, timeout, premature checks, etc."
15. 2026-12-11, owner, ping channel: "A + mobile notification if app/remote is activated" (A: a Windows desktop toast on the PC plus a terminal bell everywhere, which reaches the local terminal over SSH from the dev VM; nothing leaves the machine. Mobile: the main session's `PushNotification` tool, which pushes to the phone only when Remote Control is connected and skips itself when the owner is at the terminal).
16. 2026-12-11, owner, when to ping: "Only when it waits on you (Recommended)": permission prompts, a question, idle waiting for input; not at every turn end.
17. 2026-12-11, owner, release: "In 0.4.0 with piece 3 (Recommended)".
18. 2026-12-11, owner: "if there's nothing to confirm from user - continue execution".
19. 2026-12-11, owner, guard bypass found on main: "Quick fix" (a 0.3.2 release from main, then merged into this branch). Server-side backstop: "Turn on protections" (branch protection on `main`: pull request and both CI checks required, no force-push, no deletion, admins included).
20. 2026-12-12, owner, piece 6 (full automation, level `auto`): after 0.4.0, in its own plan, target 0.5.0, so it does not delay 0.4.0. See `docs/plans/automation.plan.md`, decisions 1 to 3.

Planner decisions (2026-12-10, not the owner's):

- `textHash` is built in M1, not M2: the map's input hash needs it. Shared pure functions live in `status.mjs`; the design's layout gains no file.
- The PostToolUse contract is written in M3, before the hook that depends on it, not in M5.
- The publishing procedure is the first part of `SKILL.md` (M3); M5 completes the file.
- Release and install is M7, after the design's M0 to M6.
- The P9 gate line is gate point 6, so the gate heading counts six. The `hooks/hooks.json` description stays as it is.
- The throwaway test page is a copy of a generated page outside the repository; the M0 test pages follow decision 12 too (no address in a file).
- The first real artifact is the harness map page.
- 2026-12-11, after the rebase on 0.3.1: `hooks/hooks.json` already has PermissionRequest and a PostToolUse group (`approvals.mjs done`). The M3 hooks test expects the event set `PermissionRequest`, `PostToolUse`, `PreToolUse`, `SessionStart`, `SubagentStart` and seven commands; `status.mjs notice` is a second PostToolUse group with matcher `Bash|PowerShell`; the approvals group stays as it is. The M3 contract task extends the existing PostToolUse section.
- A plan's page is its file name with `.md` replaced by `.html` (`core.plan.md` gives `core.plan.html`, design P2). The `stale-page` fixture follows this.
- 2026-12-11, M5b: a new rule 17 tagged `[main,light]`, not an extension of rule 11 or 15. Rule 15 is tagged `all` and the subagent context is capped at 3,000 characters; `PushNotification` belongs to the main session; subagents get their limit through the briefing line. The rule points to `guidebook:workflow`, so the skill list in `inject.test.mjs` does not change.
- 2026-12-11, M5b: the config key is `ping` (`true` by default, only `false` turns it off). It silences the hook (toast and bell), not rule 17. The `hooks/hooks.json` description stays as it is.
- 2026-12-11, M5b: the toast text reaches PowerShell through environment variables, never through the command line, so a notification message cannot become script.
- 2026-12-11, M5b: the dev VM bell check is part of the existing M6 dev VM task, not a task of its own, so one owner session on the VM covers both.
- 2026-12-11, M6: the gate base is `d34811e`, the merge base with `main`. The first base commit `9ad1322` no longer exists after the history rewrite; the diff from `d34811e` to HEAD is the same set of changes.

## Risks

| Risk | Likelihood | Mitigation |
|---|---|---|
| The new hook entries turn `tests/hooks.test.mjs` red | High | M3 changes that test first; Done names it |
| An artifact tool is missing or behaves differently in the checking session | Medium | M0 records each answer as observed or unknown; the procedure names both tools in one place |
| The PostToolUse contract does not allow added context | Low | M3 contract task: fallback is the SessionStart notice alone |
| `SKILL.md` or `skills/workflow/SKILL.md` exceeds 6,000 characters | Medium | Repo-wide tests fail; trim before adding |
| Two agents edit `status.mjs` | Low | M0, M1 and M3 run in order |
| A test page or its address stays behind | Medium | Decision 12: no address in a file; the owner is told in chat and deletes it |
| The dev VM check needs a branch that is not on the remote | High | Decision 13: early push, asked; declined means the check is reported blocked |
| CI goes red by date when the Mermaid pin passes six months | Low | Refresh `pins.json`; the failure names the pin |
| The Notification hook does not fire on some surface (desktop app, `claude -p`, a subagent's prompt) | Medium | The M5b runtime check records each as observed or unknown; rule 17's `PushNotification` does not depend on the hook |
| The WinRT toast does not show from a detached, hidden PowerShell, or Windows focus mode hides it | Medium | The bell is printed regardless; a missing toast in the runtime check is reported, no module is added |
| Rule 17 pushes `core.md` past 7,000 characters or `skills/visibility/SKILL.md` past 6,000 | Low | The tests fail; the task reports instead of trimming other text |

## Acceptance

- [ ] All tasks ticked
- [ ] `npm test` and `claude plugin validate .` pass on Windows and Linux
- [ ] Runtime checks, the test publish and the catch-up check recorded with no mismatch
- [ ] No HIGH or CRITICAL finding open
- [ ] CI green on `main`; tag `guidebook--v0.4.0` on that commit; both machines on 0.4.0
- [ ] The harness map artifact is published from `main` and its slug is on `main`

## Catch-up check

This line was added from the dev VM, which has no artifact tool, to check that the panel on the Windows PC reports the plan as not current.
