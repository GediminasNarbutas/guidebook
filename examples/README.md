# Examples

Example files for a project that uses guidebook. Read the annotated version in each folder before you copy anything.

| File | What it is | Copy to |
|---|---|---|
| [guidebook/README.md](guidebook/README.md) | every config key explained | not copied |
| `guidebook/config.ask.json` | config at `ask` | `.guidebook/config.json` |
| `guidebook/config.push.json` | config at `push` | `.guidebook/config.json` |
| `guidebook/config.merge.json` | config at `merge` | `.guidebook/config.json` |
| `guidebook/config.auto.json` | config at `auto` | `.guidebook/config.json` |
| [claude/README.md](claude/README.md) | every Claude Code line explained | not copied |
| `claude/settings.local.example.json` | allow lines for local commands only | `.claude/settings.local.json` |
| `claude/CLAUDE.block.md` | the project block | into `CLAUDE.md` |

- Copying a config never grants a level. A level above `ask` holds only after you grant it on that clone through setup.
- You copy the Claude files yourself, never an agent.
- The allow lines for `auto` that push, tag or call `gh` are not here. Setup shows them after its offer, with the local git lines.
