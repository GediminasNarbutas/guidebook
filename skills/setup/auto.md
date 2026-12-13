# The auto offer

The last step of Verify. Take it only when CI is green and `.guidebook/setup.json` has no `autoOffered`, so a re-run does not offer again. `autoOffer` is an object in `S/questions.json`.

1. Ask it once with the question tool: its `prompt` and its two `options` in their order, "keep asking" first.
2. "keep asking": change nothing, so the level from the questionnaire stays. Go to step 6.
3. "run fully automatic": show the `confirmation` text as it is.
4. With the edit tools, set `autonomy` to `auto` in `.guidebook/config.json`, keeping the other keys. Then write the trust record `guidebook/trust.json` inside the folder `git rev-parse --git-common-dir` prints, with `{ "autonomy": "auto" }`. The guard asks on each write and the owner approves. Never work around it.
   - The guard blocks them instead in a `bypassPermissions` session. Do not retry or route around it: print the config line `"autonomy": "auto"`, the record's full path and its content, and the owner writes both files.
5. Show the `allowRules` lines. The owner pastes them into `permissions.allow` in `.claude/settings.local.json`; never write them.
6. After either answer, add `"autoOffered": true` to `.guidebook/setup.json` with the edit tools.
