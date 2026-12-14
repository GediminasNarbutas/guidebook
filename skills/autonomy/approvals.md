# Approval suggestions

`approvals.mjs` counts approvals of one command prefix. At 10 and every 10 after, its note gives the count, key, rule line and mute command. Offer once, when point 1 of Permission prompts in [SKILL.md](SKILL.md) holds:

- "I'll pick 'don't ask again' next time": nothing to do.
- "Show me the line to paste": show the rule line for `permissions.allow` in `.claude/settings.local.json`. Never write it.
- "Not now": nothing; the next offer comes at the next multiple.
- "Never suggest for this": run `node "<plugin>/skills/autonomy/approvals.mjs" mute "<key>"` from the note. It writes only the state file.

`approvalSuggest` in `.guidebook/config.json`: whole number, default 10, `0` is off. State: `<git common dir>/guidebook/approvals.json`. The count is of approved prompts as Claude Code reports them, not proof each was the owner's click.
