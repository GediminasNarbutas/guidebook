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
- Not documented: whether `ask` still prompts under `acceptEdits` or `bypassPermissions`. Checked in M4.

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
- Unconfirmed: whether PostToolUse fires for an approved command that exits non-zero (if not, the approval reads as a denial and `PostToolUseFailure` is added); and the desktop app's dialog, as above.

## hooks/hooks.json

```json
{"description":"...","hooks":{"<Event>":[{"matcher":"...","hooks":[{"type":"command","command":"node \"${CLAUDE_PLUGIN_ROOT}/path/script.mjs\"","timeout":30}]}]}}
```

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
