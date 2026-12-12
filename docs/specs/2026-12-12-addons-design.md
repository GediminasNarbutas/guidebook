# Guidebook optional add-ons: design

Status: owner answers recorded, design approved by the owner 2026-12-12 (F1 to F8 as recommended) · piece 5 of 5 · planner 2026-12-12 · build plan `docs/plans/addons.plan.md`

## For the owner's final approval

The owner's answers of 2026-12-12 are under Decisions. These eight points are the planner's and follow from them; each is one choice, recommended option first.

| | Point | Options |
|---|---|---|
| F1 | How pstack reaches a machine | Only the reviewed skills, at a pinned commit, by a command the owner runs; if M0 finds no way to install single skills, the reviewed skills are copied into guidebook with the licence notice, as ponytail was (Recommended) / Always copy / Install the whole pstack plugin (not recommended: it brings the two forbidden skills) |
| F2 | A write under `~/.claude/rules/` | The guard asks at every level, added as a core hardening task if 0.5.0 does not already do it (Recommended) / Instruction only |
| F3 | Hosts bombadil may drive besides this machine | A config key `testHosts`, empty by default, so only 127.0.0.1 until the owner lists a host (Recommended) / Loopback only in 0.7.0, no key |
| F4 | Reach of the Q6 rule | It holds for every add-on check, bombadil included; a time-out, a tool error and a tool whose SHA-256 does not match block at every level, `auto` included (Recommended) / Model checks only |
| F5 | Which checker runs which spec | TLC runs every spec; Apalache also runs a spec that has an Apalache config next to it, written by the planner when the spec is typed for it (Recommended) / Both run every spec |
| F6 | Where "not run" is recorded at `auto` | One entry in the project's open questions file, so the position block counts it until the owner decides (Recommended) / A line in the plan under "Blockers" |
| F7 | When the tool fit check runs besides setup and on request | The gate script prints one hint line when the project scope changed since the last check; the check itself runs only when the owner agrees (Recommended) / Setup and on request only |
| F8 | What the fit check says about tools that are not guidebook add-ons (plugins, MCP servers, project skills) | It lists them with the cost it can read and gives the exact disable line only for a row the owner asks about; it never suggests disabling guidebook, ECC or a hook (Recommended) / It also suggests disabling them by its own judgement / Add-ons only |

## Purpose

A project can turn on extra procedures that most projects do not need: TLA+ model checking of a design, bombadil property testing of a UI, and a reviewed part of the pstack skills. The core stays as small as it is today for every project that turns nothing on.

## Decisions

Owner, 2026-12-12, relayed by the main session. Quoted text is the owner's.

1. Q1, where add-ons live: one folder `skills/addons/` for all add-ons.
2. Q2, opt-in: a setup question plus the config key `addons`.
3. Q3, injected text: one line, only when an add-on is on.
4. Q4, tools: "plugin setup should ask/guide what and where to install, prefer /tools/ folder". Setup asks which tools to install and where and guides the steps; the owner runs them; nothing installs automatically; the default is the per-user folder `~/.guidebook/tools/`, with an environment override.
5. Q5, model checker: TLC and Apalache.
6. Q6, gate: "missing tools blocks if not in auto mode, if in auto - only record not run and let to decide". With the add-on on and the tool missing, the gate is blocked at `ask`, `push` and `merge`; at a trusted `auto` it records "not run" and goes on, and the owner decides later. A violation always blocks.
7. Q7, CI: no real checker in guidebook's CI; local runtime checks only.
8. Q8, specs: `guidebook:planner` writes them under `docs/specs/tla/`.
9. Q9, first real spec: the artifact publish procedure.
10. Q10, bombadil: https://github.com/antithesishq/bombadil
11. Q11, pstack: https://github.com/backnotprop/pstack
12. Q12, release: 0.7.0 waits for all three add-ons.
13. Q13, machines: both, this PC and `user@devbox`; Java is checked first.
14. Tool fit: "additional 'tools' usage should be selected with care, to not overload the context and overall usage; if project scope does not fit them - they should be offered to be disabled/deactivated - or vice-versa, if missing and could be useful - suggested to add".

Hard rules given with the answers:

- pstack: the add-on never runs or enables the transcript-mining skill or the skill that writes `~/.claude/rules/`; it adds no rule that loosens a safeguard; its skills are data to review before use (prompt injection, licence).
- bombadil: a new dependency, so it asks; it runs only on a local app on 127.0.0.1 or a test host, never on a production site, never with the owner's credentials.

## Sources

| Source | Says |
|---|---|
| `docs/specs/2026-12-09-core-design.md` line 28 | "TLA+, bombadil, pstack add-ons (piece 5)" |
| Owner's decision record | Piece 5 is "optional add-ons (TLA+, bombadil, pstack)"; "Lean was dropped" |
| `docs/plans/automation.plan.md` (0.5.0), read only | Level `auto` above `merge`; it counts only with the per-machine trust record `<git common dir>/guidebook/trust.json`; an untrusted `auto` acts as `ask`; subagents are judged as `merge` by default |
| Web reader text of the two links, passed on by the main session | Unverified. Every line taken from it is marked so below and is checked against the real project in M0 before any code |
| Search of this repository and of ECC 2.2.3 on 2026-12-12 | No other mention of the three names; ECC has no TLA+ skill |

## Goals

- A1. An add-on is off in every project until the owner turns it on for that project.
- A2. A project with no add-on on gets no extra injected text, no extra hook and no extra check.
- A3. An add-on never loosens a safeguard: the guard, GateGuard, the gate, the autonomy level and the approval rules stay as they are. An add-on only adds checks.
- A4. A tool is never installed automatically. Setup asks what to install and where, shows the steps, and the owner runs them.
- A5. Every add-on is tested without its tool: recorded output as fixtures; a test that needs the real tool is skipped with a reason.
- A6. Third-party text and programs are untrusted until reviewed: pinned, hashed where there is a file, read as data.
- A7. Node ES modules, no npm dependencies, Windows and Linux.

## Non-goals

- Lean. Dropped by the owner.
- A model checker or bombadil in guidebook's CI or in a project's generated CI (decision 7). A project may add it as its own plan task.
- Proof of code. A model check proves the model; a property run proves the paths it walked.
- bombadil inside the Antithesis service, or against any host the owner did not list.
- pstack's transcript mining, its rule-file writer and its Slack pack.
- A new agent, a new hook or a new standing rule.
- Third-party add-ons; add-ons a project defines itself.

## Facts

| Fact | Design takes |
|---|---|
| Every skill and agent of an enabled plugin is listed in every session (seen in this session's list; confirmed in M0) | One skill for all add-ons |
| `tests/frontmatter.test.mjs` requires exactly five agents and a `SKILL.md` under 6,000 characters | No new agent. Add-on documents get the same cap |
| `core.md` holds 17 rules under a 7,000 target; rules plus position stay under 9,500 | No new rule; one conditional line |
| `guard.mjs` asks on every change to `.guidebook/config.json` at every level | Turning an add-on on or off, and listing a test host, is the owner's act. No new guard code for that |
| `guidebook:planner` writes only under `docs/` and runs nothing | Specs live under `docs/specs/tla/`; another agent runs the check |
| On the dev VM `node` is found only in interactive shells | The default tools folder needs no variable; the override is checked in both shell kinds |
| The gate is an instruction run by the main session, not a hook | The gate verdict comes from a script, so the level rule of decision 6 is computed, not remembered |

Still unknown, each an M0 fact, none an owner question:

| About | To verify against the real project or docs |
|---|---|
| Claude Code | Whether a plugin skill can be kept out of the listing; whether a plugin can be enabled for one project; the exact command or setting line by which the owner disables and enables a plugin and an MCP server for one project; which files name a project's enabled plugins and MCP servers |
| 0.5.0 guard | The exported function that gives the effective level (trusted `auto` or not); whether a write under `~/.claude/rules/` is already asked |
| Machines | Java present and its version on both, in interactive and non-interactive shells |
| TLC | Release and jar to pin; minimum Java; exit codes; output lines; the option that keeps scratch output outside the project |
| Apalache | Release form and what to hash; minimum Java; whether it runs from `java` with fixed arguments, without its launcher script; its config and type needs; output folder option; whether it contacts the network |
| bombadil | Licence; how it is installed and what that downloads; toolchain; Windows and Linux support; the command, how the target and the properties are given, exit codes, output; browser driver and whether it downloads browsers; network or telemetry; limits by time, steps and seed; whether it can be held to one origin; whether it uses a fresh browser profile; release to pin and hash |
| pstack | Licence; the skill list at one commit; per skill what it reads, writes and contacts; whether single skills can be installed; where an install writes; whether an install can be pinned to a commit; where its principles conflict with guidebook's rules |

## What an add-on is

A named procedure that ships inside guidebook and applies only in projects that list its name.

| Part | Where | Required |
|---|---|---|
| Registry entry: name, one-line purpose, document, tools (version, SHA-256, install steps) | `skills/addons/addons.json` | yes |
| Document under 6,000 characters: when to use, steps, gate effect, limits | `skills/addons/<name>.md` | yes |
| Script, when a result must be read the same way every time | `skills/addons/<name>.mjs` | no |
| Tests with recorded tool output | `skills/addons/tests/` | yes |

An add-on has no hook, no agent and no standing rule.

## Opt-in (decisions 2 and 3)

- Config key `addons`: a list of names, default `[]`. Names in 0.7.0: `tla`, `bombadil`, `pstack`.
- Setup asks one question, group "Add-ons", nothing selected by default. The skill shows `addons` in the proposed config and writes it with the edit tools, where the guard asks.
- A name not in the registry is ignored and only counted; config text never reaches the injected context.
- An agent never proposes turning an add-on off to get past its check.
- Injected, main session only, only when at least one is on, at most 200 characters: `Add-ons on: tla. Load guidebook:addons before design work and before a gate.` Subagents get what applies through the briefing. `core.md` does not change.

## Tools: setup asks and guides (decision 4)

A new part of setup, run after the add-ons question and again on every re-run, and on request through `guidebook:addons`.

| Step | Who | What |
|---|---|---|
| 1 List | `node addons.mjs tools <project>`, read-only | One row per tool the chosen add-ons need: `found` with version and path, `missing`, or `unverified` (the file's SHA-256 differs from the registry's) |
| 2 Ask what | setup, question tool | Per missing tool: "Guide me now" or "Later, as a plan task" |
| 3 Ask where | setup, once | `~/.guidebook/tools/` (recommended), or another folder the owner names by setting `GUIDEBOOK_TOOLS_DIR` themselves |
| 4 Guide | setup | Shows the registry's steps for that tool: what, from which address, into which folder, the expected SHA-256. The owner runs each step, or approves each command at the normal prompt. A system install such as Java is the owner's alone |
| 5 Confirm | step 1 again | Every chosen tool is `found`; anything else is shown with its step |

- No script downloads, unpacks, installs or changes PATH. `addons.mjs` runs only version probes of programs in a fixed list.
- Paths are per machine and never committed. `.guidebook/setup.json` records only the choice per tool (now or later).
- With the override set, step 1 also checks that a non-interactive shell sees it and warns when it does not.
- Versions, addresses and hashes in the registry are copied from the real release during the build, never typed from memory.

## The gate (decision 6, F4, F6)

`node addons.mjs gate <project>` runs the checks of the add-ons that are on and prints one verdict. The level is the effective one from the 0.5.0 guard: an `auto` without this machine's trust record is `ask`.

| Result of a check | `ask`, `push`, `merge` | trusted `auto` |
|---|---|---|
| `pass` | pass | pass |
| `violation` | blocked | blocked |
| `timeout`, `error`, `unverified` tool | blocked | blocked |
| `not-run`: the tool is missing | blocked: the owner installs it or turns the add-on off | recorded: one entry in the open questions file, the gate goes on, the owner decides later |

The verdict is one more acceptance check of the milestone. It replaces none of the six gate points. "Recorded" is never written as a pass. A subagent never decides this; the main session runs the gate.

## Tool fit (decision 14, F7, F8)

One read-only check, `node addons.mjs fit <project>`, that compares what each tool costs with what the project is, and prints suggestions. It recommends; the owner decides and acts.

**When.** At setup, before the add-ons question, so its result orders that question's options. On the owner's request. After a scope change: the gate script compares a hash of the scope with the one stored at the last check and prints one hint line (F7). Never at session start; no hook scans a session; nothing is injected beyond the one line of decision 3.

**Scope of a project**, from facts that already exist, no new scan:

| Fact | Source |
|---|---|
| Project type, stack preset, use case | `.guidebook/setup.json` |
| Languages, frameworks, package manager, Dockerfile | `skills/setup/detect.mjs` output |
| Add-ons on, `testHosts`, autonomy level | `.guidebook/config.json` |
| Whether specs exist | Files under `docs/specs/tla/` |
| The plan's goal line | The plan file; shown to the owner next to the table, not interpreted by the script |

**Cost of a tool**, only what can be read cheaply:

| Tool kind | Cost read | Reported as unknown |
|---|---|---|
| Guidebook add-on | Characters it adds to the notice line; size of its document, loaded on demand; number of external tools; from the registry: needs Java, a browser, the network | Tokens spent when it is used |
| Plugin enabled for the project | Number of skills and agents it lists (one folder listing) | Size of its descriptions in the listing; its hooks' per-call cost |
| MCP server named in the project | That it is there | Its tool count and schema size, unless the main session reads them from its own tool list |
| Project skill | Size of its description | How often it loads |

**Fit**, one rule per registry entry, kept in the registry:

| Add-on | Fits when | Does not fit when | Otherwise |
|---|---|---|---|
| `tla` | A spec exists under `docs/specs/tla/` | It is on and no spec exists | `unknown`: whether a design has concurrency is the planner's and the owner's judgement, not a file fact |
| `bombadil` | The project type has a web UI (website, app) | The type has none (library, CLI) | `unknown` |
| `pstack` | Not decidable from files | Not decidable from files | `unknown`, with its cost |

**Output.** One table of at most five rows, the largest saving or gain first; anything beyond is one line with a count.

| Verdict | Meaning | Row holds |
|---|---|---|
| keep | On and fits, or fit unknown | The cost |
| suggest disable | On and does not fit | Why, the cost saved, the exact change |
| suggest add | Off, fits, not declined | Why, the cost, the tools it needs |

- The owner's choice for an add-on is a change of `addons` in the config, written by the agent with the edit tools where the guard asks, and one line in the decisions log.
- A suggestion the owner declines is stored with the scope hash in `.guidebook/setup.json` and stays quiet until the scope hash changes.
- "Suggest add" installs nothing: it leads into the Tools procedure, where the owner runs every step.
- Other tools (F8): the check never writes `.claude/settings*.json`, never changes the permission mode and starts no command that does. For a row the owner asks about, it prints the exact command or setting line from the M0 facts for the owner to run. Guidebook, ECC and hooks are never suggested for disabling.
- At `auto` a suggestion is still only a suggestion.
- Unknowns are printed as `unknown`, never guessed.

## Safeguards (A3), asserted by tests

- No entry in `hooks/hooks.json` points into `skills/addons/`.
- `guard.mjs`, `approvals.mjs` and `core.md` import or name nothing in `skills/addons/`.
- `skills/addons/*.mjs` import no network module, call no `fetch`, and start only programs from one exported list.
- Documents and the registry stay under their caps; `agents/` holds the five agents.
- No file under `skills/addons/` opens a Claude settings file for writing; the fit check writes nothing at all.

## Add-on: TLA+ (`tla`)

What the planner states without a source: TLA+ specifies a design as states and steps. TLC is its explicit-state model checker, shipped as `tla2tools.jar`, run on Java. Apalache is a symbolic, bounded checker for the same language, also on the JVM. Versions, exit codes, options and output lines come from the installed tools in M2.

**Purpose.** Find design errors in concurrent or stateful behaviour before code exists.

**When an agent uses it.** The planner proposes a spec and the owner agrees when a design has one of:

| Signal | Guidebook's own examples |
|---|---|
| Two or more actors change shared state | The artifact publish procedure: two machines, base versions, the slug race (decision 9) |
| A state machine with rules about allowed moves | Autonomy levels and the trust record: no step raises the level without the owner |
| A protocol with retries, time-outs or catch-up | The rule 15 loop always ends; publishing catch-up |
| A property stated as "never" or "always eventually" | "A publish never overwrites a version it did not read" |

Not worth a spec: forms, pages, text conversion, one actor with no interleaving. The guard's command classification is a pure function and stays with its table tests.

**How it fits the work.**

| Step | Who | Output |
|---|---|---|
| Decide | `guidebook:planner` proposes; the owner agrees | A decision |
| Write | `guidebook:planner` | `docs/specs/tla/<name>.tla` and its TLC config; an Apalache config too when the spec is typed for it (F5); each invariant names its design line; constants stated |
| Run | main session, through the gate script | One row per spec and checker |
| Read a violation | `guidebook:bug-analyst` | The trace as a design finding; the design changes, then the spec |
| Review | `guidebook:gate-reviewer` | Invariants trace to the design; constants stated; result from this commit |

**Needs.** Java, `tla2tools.jar` and Apalache in the tools folder, on both machines (decisions 5 and 13).

**Adds.** `tla.md`, `tla.mjs`, a registry entry with two tools, tests. In a project: specs under `docs/specs/tla/`; scratch output outside the project.

**Risks.**

| Risk | Mitigation |
|---|---|
| Spec and code drift apart | Invariants name design lines; reviewed at the gate; updated with the design (rule 7) |
| A pass is read as proof of the code | The document says "model"; code tests stay required |
| State explosion | Small stated constants; rule 17 estimate and limit; `timeout` blocks |
| A jar is not what it claims | SHA-256 before every run; the owner downloads |
| The two checkers disagree | Both rows are shown; any violation blocks |

## Add-on: bombadil (`bombadil`)

From unverified page text: "Property-based testing for web and terminal UIs" by Antithesis; it explores an app on its own and checks properties; it runs in local development, in CI and inside Antithesis; MIT; probably Rust; a manual with an installation page exists; the browser driver is probably Playwright.

**Purpose.** Let a tool walk a running UI in ways no written test lists and report where a stated property breaks.

**When an agent uses it.** In a project with a web UI, as part of runtime verification (rule 6) of a milestone that changes UI behaviour, when the design states properties that must hold on every screen ("no error page", "input is never lost"). Not for a project without a UI, and not instead of the project's own tests.

**Rules.**

| Rule | How it is kept |
|---|---|
| A new dependency: it asks | Installed only through the setup guidance; the owner runs every step |
| Only a local app or a listed test host | `bombadil.mjs` refuses any address whose host is not `127.0.0.1`, `localhost`, `[::1]` or an exact name in `testHosts` (F3); a redirect or link off that host is a `violation` of the run where the tool can report it, else an M0 fact decides |
| Never a production site | `testHosts` is the owner's list and a config write the guard asks about; the document forbids listing a production host; the app under test uses test data only, because the tool presses every button |
| Never the owner's credentials | The tool is started with a reduced environment (no token, key or secret variable), an address with a user name or password is refused, a fresh browser profile is used where the tool allows, and only accounts made for the test are entered |
| Local only | No Antithesis service, no upload of results |

**Needs.** The bombadil program and whatever browser it drives, in the tools folder; a way to start the project's app locally.

**Adds.** `bombadil.md`, `bombadil.mjs` (address check, reduced environment, fixed arguments, time limit, result reading), a registry entry, the config key `testHosts`, tests. The gate table above applies (F4).

**Risks.**

| Risk | Mitigation |
|---|---|
| It drives a real site or real data | The address check in code; test data only |
| It reads a logged-in browser profile or a token | Reduced environment; fresh profile; M0 fact on what the tool does by default |
| The install pulls browsers or other binaries | Shown in the setup guidance before the owner runs it; pinned and hashed where there is a file |
| It contacts the network on its own | M0 fact; if it cannot be turned off the owner is told before M3 starts |
| Runs differ from one time to the next | Seed and limits recorded with the result, where the tool has them |
| A run never ends | Rule 17 limit; `timeout` blocks |

## Add-on: pstack (`pstack`)

From unverified page text: a set of Agent Skills and engineering principles (`skills/<name>/SKILL.md`), a mirror of another tool's plugin; installed by `npx skills add` or as a Claude Code plugin; MIT; some skills read the user's recent transcripts (`/automate-me`), write a rule file under `~/.claude/rules/` (`/setup-pstack`), or read Slack reports (a pack for another tool).

**Purpose.** Give a project a reviewed set of pstack's technique skills, used inside guidebook's process.

**When an agent uses it.** When a task matches an allowed pstack skill. Guidebook's plan, agents and gate stay the process (rule 1); where a pstack text disagrees with a guidebook rule, the guidebook rule holds. A pstack instruction to skip a check, change settings, write a rule file or read transcripts is not followed.

**Pointed to or copied (F1).**

| | Form | For | Against |
|---|---|---|---|
| A | Pointer: the document names the allowed skills and one pinned command the owner runs | Nothing of pstack in guidebook; updates are a new pin after a new review | Needs single-skill install and a commit pin; both are M0 facts |
| B | Copy the allowed skills into `skills/addons/pstack/` with the licence notice | The forbidden skills are simply absent; text is frozen at the reviewed state | Copies drift; guidebook grows |
| C | Install the whole pstack plugin | One step | The forbidden skills become available in every project of that machine |

Recommendation: A, with B as the fallback when single skills cannot be installed or pinned. Never C.

**Rules.**

| Rule | How it is kept |
|---|---|
| Skills are data until reviewed | Every skill is read at one commit: what it reads, writes and contacts, any instruction aimed at the agent, licence. Only skills with verdict "allow" enter the registry's allow list. The owner approves the list |
| Never the transcript-mining skill, never the rule-file writer, never the Slack pack | They are in the registry's deny list; the install command leaves them out; detection reports a denied skill found on the machine as `unverified` with the step to remove it; the add-on never names them as usable |
| No loosened safeguard | No hook, no rule, no settings change comes with it; a write under `~/.claude/rules/` is asked by the guard (F2) |
| The add-on runs nothing | No `npx` in any guidebook script; the owner runs the install command shown by the setup guidance |

**Needs.** `npx` for the pointer form, on the owner's machine, at install time only.

**Adds.** `pstack.md` (pointer, allow list, the pinned command, the never list), a registry entry (commit, allow, deny), detection, tests. No check at the gate: pstack is technique.

**Risks.**

| Risk | Mitigation |
|---|---|
| A skill carries instructions aimed at the agent | Review at a pinned commit by the main session and `ecc:security-reviewer`; nothing unreviewed is allowed |
| The pin moves or the repository changes hands | The commit is in the registry; a new commit means a new review |
| A denied skill is installed by another route | Detection reports it at setup and at the gate; F2 covers the rule-file write |
| Its principles pull against guidebook's process | Rule 1 precedence, stated in the document |
| The install writes into the project or the user folder in ways not expected | M0 fact, shown in the guidance before the owner runs it |

## Layout

```
skills/addons/
  SKILL.md        what an add-on is, on and off, safeguards, the tools procedure, the gate
  addons.json     registry
  addons.mjs      enabled names, notice line, tools list, gate verdict, tool fit; read-only
  tla.md, tla.mjs
  bombadil.md, bombadil.mjs
  pstack.md
  tests/
```

Changed outside the folder:

| File | Change |
|---|---|
| `skills/standing-rules/inject.mjs` | Appends the notice line in a full-mode main session |
| `skills/setup/questions.json`, `skills/setup/SKILL.md`, `skills/setup/render.mjs` | The "Add-ons" question, the tool offer, one line pointing to the tools procedure, "later" as a plan task |
| `skills/visibility/map.mjs` | `addons` and `testHosts` in `CONFIG_KEYS` |
| `skills/autonomy/guard.mjs` and its tests | Only if F2 is approved and 0.5.0 does not already ask |
| `docs/specs/2026-12-09-core-design.md` and its HTML copy, `README.md`, `CHANGELOG.md` | Contract rows, layout, the piece 5 line, an "Add-ons" section, `## 0.7.0` |

No change to `hooks/hooks.json`, `core.md`, `agents/` or `skills/workflow/SKILL.md`.

New config keys:

| Key | Default | Meaning |
|---|---|---|
| `addons` | `[]` | Add-on names turned on for this project. Unknown names are ignored |
| `testHosts` | `[]` | Exact host names, besides this machine, that bombadil may drive. Never a production host |

## Testing

- Pure functions for result reading, command building, the address check, the reduced environment and the gate verdict; each tested on recorded output and tables.
- Recorded output is copied once from the real tool, never typed.
- Tool fit: a scope that fits nothing gives "suggest disable" with a reason for an add-on that is on; a scope that fits gives "suggest add" for one that is off; a declined suggestion stays quiet until the scope changes; at most five rows; unknowns are printed as unknown; the check writes no file and no settings.
- One real-tool test per tool, skipped with a reason that names the install step when the tool is absent. Guidebook's CI skips them (decision 7).
- Runtime, at the gate, on both machines: the tools procedure in a scratch project; TLC and Apalache on scratch specs and on the publish spec; bombadil against guidebook's own control panel on 127.0.0.1; pstack detection with an allowed and a denied skill present.

## Risks (framework)

| Risk | Mitigation |
|---|---|
| Add-ons grow the core by small steps | A2 and A3 as tests |
| An agent turns an add-on off to pass a gate | Config changes ask the owner; the skill forbids proposing it |
| Config text reaches the injected context or a command line | Only registry names are printed; hosts are matched, never passed on unparsed |
| The fit check itself becomes context cost | No rule, no hook, no injected text; a section of the one skill; at most five rows |
| A fit rule is wrong and a useful add-on is suggested away | It only suggests; "unknown" where files cannot tell; the owner decides; the reason is in the row |
| The same suggestion nags | Declined suggestions are stored with the scope hash |
| The check is read as leave to change settings | It writes nothing; a test asserts it; the skill says the owner runs the line |
| An M0 fact contradicts this design | Reported to the owner before that add-on's milestone; the planner revises |
| 0.7.0 waits on the slowest add-on (decision 12) | Each add-on is its own milestone and stays committed; the owner may change decision 12 |
| 0.5.0 and 0.6.0 change the files this piece touches | Work starts from `main` after 0.6.0; M0 re-reads counts, caps and the level function |

## Milestones (for the build plan)

| M | Content |
|---|---|
| M0 | Final approval, plan pointer, facts verified against the real projects, registry and config key |
| M1 | Framework: notice line, safeguard tests, tools procedure in setup, gate verdict, tool fit check, skill, docs |
| M2 | TLA+ with TLC and Apalache, first spec |
| M3 | bombadil |
| M4 | pstack |
| M5 | Gate: reviews, runtime checks on both machines |
| M6 | Release 0.7.0 |

## Open questions for the owner

None. The eight points for final approval are at the top.

## Left to the builder

- Exact wording of the skill, the documents and the notice line.
- The registry's field names.
- Test file layout inside `skills/addons/tests/`.
