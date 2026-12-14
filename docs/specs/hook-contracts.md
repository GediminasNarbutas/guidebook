# Hook contracts

Taken from the Claude Code docs on 2026-12-09. Not yet confirmed against a running 2.1.340 session; the M4 runtime check does that. Sources: https://code.claude.com/docs/en/hooks · https://code.claude.com/docs/en/sub-agents · https://code.claude.com/docs/en/plugins-reference · https://code.claude.com/docs/en/cli-reference

All hooks: JSON on stdin, JSON on stdout, exit 0. Common stdin fields: `session_id`, `transcript_path`, `cwd`, `hook_event_name`, `permission_mode`. Plugin hooks also run inside subagents; there the input carries `agent_id` and `agent_type`.

## SessionStart

- Extra stdin: `source` (`startup` | `resume` | `clear` | `compact` | `fork`), `model` (may be absent), `agent_type`, `session_title`.
- Stdout:

```json
{"hookSpecificOutput":{"hookEventName":"SessionStart","additionalContext":"text"}}
```

- Above 10,000 characters the text is written to a file and only a 2,000-character preview reaches the model. Stay under.
- The matcher filters on `source`.

## SubagentStart

- Extra stdin: `agent_id`, `agent_type` (for plugin agents `plugin:name`).
- Stdout, cannot block:

```json
{"hookSpecificOutput":{"hookEventName":"SubagentStart","additionalContext":"text"}}
```

## PreToolUse

- Stdin for Bash:

```json
{"cwd":"/path","permission_mode":"default","hook_event_name":"PreToolUse","tool_name":"Bash","tool_input":{"command":"npm test","description":"...","timeout":120000,"run_in_background":false},"tool_use_id":"toolu_..."}
```

- PowerShell: `tool_name` is `PowerShell` (inferred from the docs' `Bash|PowerShell` matcher), command in `tool_input.command`.
- Stdout to decide:

```json
{"hookSpecificOutput":{"hookEventName":"PreToolUse","permissionDecision":"deny","permissionDecisionReason":"text"}}
```

| Decision | Effect |
|---|---|
| no output, exit 0 | Normal permission flow. Use this for commands the guard does not object to. |
| `allow` | Skips the permission prompt. The guard never emits this. |
| `ask` | The owner sees a permission prompt with the reason, labelled `[plugin:guidebook]`. |
| `deny` | Blocked; the reason is shown to the model. |
| exit 2 | Blocked; stderr is the message. |

- With several hooks: deny > ask > allow.

Facts for full automation, read 2026-12-13. "Observed" means a `claude -p` session with a throwaway logging plugin, `--permission-mode acceptEdits` and an allow rule for the command.

| # | Fact | Answer | Source |
|---|---|---|---|
| a | A hook `ask` or `deny` still applies when a settings allow rule matches | Yes. Deny and ask still hold; observed for `ask` | https://code.claude.com/docs/en/permissions#precedence-among-rules-hooks-and-mods |
| b | A hook `ask` still prompts under other permission modes | Auto mode: yes (docs). `acceptEdits`: yes (observed: refused in a non-interactive session). `bypassPermissions`: unknown; the docs say nothing and it was not tried | https://code.claude.com/docs/en/permission-modes.md |
| c | `agent_id` is present for a subagent's call and absent for the main session | Observed: absent on both main calls, present on the subagent's. The docs do not state the absence rule or whether a subagent could change it; the harness builds the input, so it cannot (inference) | https://code.claude.com/docs/en/hooks#common-input-fields |
| d | The input carries the permission mode | Yes, `permission_mode`: `default`, `plan`, `acceptEdits`, `auto`, `dontAsk`, `bypassPermissions` | same page |
| e | Allow rule for a command prefix | `Bash(git push *)`; a trailing `:*` is equivalent. Every subcommand of a compound command must be allowed; `git -C . push` does not match | https://code.claude.com/docs/en/permissions#wildcard-patterns |

## PermissionRequest

- Used by `skills/autonomy/approvals.mjs request`. Matcher: the same as PreToolUse (`Bash|PowerShell|Edit|Write|MultiEdit|NotebookEdit`).
- Stdin read: `tool_name`, `tool_input`, `permission_suggestions` (an `addRules` entry with `ruleContent` gives the key), `cwd`. There is no `tool_use_id`, so a later PostToolUse is matched by a SHA-256 of `tool_name` and `tool_input`.
- Stdout guidebook uses: none. The hook only records a pending entry.
- Guidebook never emits `decision` or `updatedPermissions`, and never writes a permission setting. Whatever the owner decides in the dialog is the owner's alone.
- Unconfirmed: whether the desktop app's dialog has a "don't ask again" choice (checked in the M3 runtime check).

## PostToolUse

- Used by `skills/autonomy/approvals.mjs done`. Matcher: the same as PreToolUse.
- Stdin read: `tool_name`, `tool_input`, `cwd`, `agent_id` (present inside a subagent). A hash equal to a pending entry means the owner approved.
- Stdout guidebook uses: nothing, or at a multiple of `approvalSuggest`:

```json
{"hookSpecificOutput":{"hookEventName":"PostToolUse","additionalContext":"text"}}
```

- Guidebook never emits `decision` or `updatedPermissions` here either.
- A second group, matcher `Bash|PowerShell`, runs `skills/visibility/status.mjs notice`. Stdin read: `tool_name`, `tool_input.command`, `cwd`. It returns at once unless the command contains `git commit`; then it runs one `git diff-tree --no-commit-id --name-only -r HEAD` and, only when the commit touched a plan file whose page is stale, prints the same `additionalContext` shape naming the plan. It never blocks, never prints a permission decision and is silent otherwise.
- A third group, matcher `Bash|PowerShell`, runs `skills/learning/remind.mjs`. Stdin read: `tool_name`, `tool_input.command`, `cwd`, `agent_id`; `.guidebook/config.json` for the off key `lessonRemind`; for the count, only the `### L<n>` headings of `docs/LESSONS.md`. It returns at once unless the command contains `git commit`; then it runs one `git log -1 --format=%s`. A subject `chore(m<n>): ...` or `m<n>: ...` (a letter may follow the number) prints the milestone text, a subject `wip: blocked ...` or `wip(m<n>): blocked ...` prints the blocked text (the two fixed texts of the learning design, part 10; the milestone text carries the number of lesson headings, open or closed, and no count sentence at 0). Any passing command that contains `git commit` while HEAD is a milestone commit repeats the reminder; accepted. It is silent when `lessonRemind` is `false`, in light mode, outside a git repository, inside a subagent (`agent_id` present) and for any other subject. It writes no file, keeps no state, never blocks, never prints a permission decision and never prints lesson text.
- Context added here: `additionalContext` inside `hookSpecificOutput` with `hookEventName` `PostToolUse`; Claude Code puts the string next to the tool result as a system reminder. Plain stdout is not added for this event. Each string is capped at 10,000 characters; the notice stays under 300. Source: https://code.claude.com/docs/en/hooks (read 2026-12-11; the tool_response field was not in the part read and is not used). If a runtime check shows PostToolUse context is dropped, the fallback is the SessionStart notice alone.
- Known gap: PostToolUse does not fire for an approved command that exits non-zero (fact a), so `approvals.mjs` counts that approval as a denial. Unconfirmed: the desktop app's dialog, as above.

Facts for the learning loop, 2026-12-14. "Observed" means a `claude -p` session on 2.1.346 with a throwaway logging plugin: three PostToolUse groups and one PostToolUseFailure group, each returning its own marker. Docs: https://code.claude.com/docs/en/hooks (read 2026-12-14).

| # | Fact | Answer | Source |
|---|---|---|---|
| a | PostToolUse fires for a shell command that exits non-zero | No. `PostToolUseFailure` fires instead and can add `additionalContext` (same shape, its own `hookEventName`). `node -e "process.exit(3)"` gave only the failure event, and its marker reached the model | Observed for Bash; docs, `#posttoolusefailure`. PowerShell: docs only |
| b | An input field tells a failed command from a passed one | The event name does. `PostToolUseFailure` carries `error`, whose first line is `Exit code <n>`, and `is_interrupt`; it has no `tool_response`. `PostToolUse` carries `tool_response` without an exit code | Observed for Bash |
| c | `additionalContext` of a third PostToolUse group reaches the model when two others also match | Yes, all three markers reached it. Matching hooks run in parallel, so the order is not fixed | Observed; docs, `#add-context-for-claude` |
| d | `agent_id` is in the input inside a subagent and not in the main session | Yes, with `agent_type` | Observed |

## Notification

- Used by `skills/visibility/ping.mjs`. The matcher filters on `notification_type`. Guidebook uses five types: `permission_prompt` (a permission prompt has waited about 6 seconds), `idle_prompt` (the session finished about 60 seconds ago, the owner has not typed and no background agent runs), `elicitation_dialog`, `elicitation_url_dialog` and `agent_needs_input`. Matcher: `permission_prompt|idle_prompt|elicitation_dialog|elicitation_url_dialog|agent_needs_input`.
- Stdin: `message`, optional `title`, `notification_type`, plus the common fields (`session_id`, `cwd`, `hook_event_name`, ...).
- The hook cannot block. Its exit code and stderr are ignored; `systemMessage` and `continue` are discarded; `terminalSequence` in the stdout JSON is emitted to the terminal. Guidebook prints `{"terminalSequence":"\u0007"}` (the bell) and, on Windows, starts a toast.
- Not stated by the docs, checked at runtime: whether it fires in `claude -p` or for subagents, and whether AskUserQuestion raises one (`idle_prompt` covers it after about 60 seconds).
- Source: https://code.claude.com/docs/en/hooks (read 2026-12-11).

## hooks/hooks.json

```json
{"description":"...","hooks":{"<Event>":[{"matcher":"...","hooks":[{"type":"command","command":"node \"${CLAUDE_PLUGIN_ROOT}/path/script.mjs\"","timeout":30}]}]}}
```

- Visibility adds three entries: a second SessionStart command (`status.mjs notice`, next to `inject.mjs session`), a second PostToolUse group (`status.mjs notice`, matcher `Bash|PowerShell`) and a Notification group (`ping.mjs`, matcher above). The description is unchanged.
- Learning adds one entry: a third PostToolUse group (`learning/remind.mjs`, matcher `Bash|PowerShell`). The description is unchanged.
- Default command timeout is 600 seconds; guidebook hooks set 10.
- `Bash|PowerShell` is a valid matcher.

## Local testing

- `claude --plugin-dir <path>` loads the plugin for one session.
- `claude -p "prompt" --plugin-dir <path>` runs one prompt. Whether SessionStart and PreToolUse fire in `-p` mode is not stated; checked in M4.

## Agents and skills

- Plugin agent frontmatter: `name`, `description` (required), `tools`, `disallowedTools`, `model` (`sonnet` | `opus` | `haiku` | `fable` | full id | `inherit`), `skills`, `maxTurns`, `effort`, `color`. Ignored for plugin agents: `hooks`, `mcpServers`, `permissionMode`, `initialPrompt`.
- Skill frontmatter: `name`, `description`, optional others; unknown keys are ignored. Extra files in a skill folder are allowed. Keep `SKILL.md` under 500 lines.

## PreCompact

- Stdout becomes instructions for the compaction summary. Not used by core.
