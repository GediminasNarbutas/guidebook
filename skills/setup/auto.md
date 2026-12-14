# Granting a level

A level above `ask` holds only as far as this clone's trust record grants it: `guidebook/trust.json` inside the folder `git rev-parse --git-common-dir` prints.

## `push` or `merge`

Right after the config write, when the level is `push` or `merge`: write the trust record with the edit tools, `{ "autonomy": "<level>" }`. The guard asks and the owner approves. Never work around it. In a `bypassPermissions` session the guard blocks it: print the record's full path and its content, and the owner writes it.

A re-run where the config is at `push` or `merge` and no record exists writes it the same way; do not ask the level again.

A re-run where the config is at `auto` and no record grants it: show the `confirmation` text of `autoOffer`, then write the record with `{ "autonomy": "auto" }`, adding `autoSubagents` (`true`) when the config has it. Do not offer again.

When setup lowers the level, lower the trust record to match in the same step; for `ask`, delete it.

## The auto offer

The last step of Verify. Take it only when CI is green and `.guidebook/setup.json` has no `autoOffered`, so a re-run does not offer again. `autoOffer` is an object in `S/questions.json`.

1. Ask it once with the question tool: its `prompt` and its two `options` in their order, "keep asking" first.
2. "keep asking": change nothing, so the level from the questionnaire stays. Go to step 6.
3. "run fully automatic": show the `confirmation` text as it is.
4. With the edit tools, set `autonomy` to `auto` in `.guidebook/config.json`, keeping the other keys. Then write the trust record with `{ "autonomy": "auto" }`. The guard asks on each write and the owner approves. Never work around it.
   - The guard blocks them instead in a `bypassPermissions` session. Do not retry or route around it: print the config line `"autonomy": "auto"`, the record's full path and its content, and the owner writes both files.
5. Show the `allowRules` lines. The owner pastes them into `permissions.allow` in `.claude/settings.local.json`; never write them.
6. After either answer, add `"autoOffered": true` to `.guidebook/setup.json` with the edit tools.
7. After "run fully automatic": commit `.guidebook/config.json` and `.guidebook/setup.json` to the setup pull request and watch CI again. When that pull request is merged already, use a new branch and pull request. It stays on this clone: never commit the trust record.
