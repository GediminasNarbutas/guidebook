---
name: visibility
description: Publish plan pages as private artifacts and catch up pages and artifacts that are stale, behind or unverified. Use when the session notice reports pages stale, artifacts behind or unverified, after a plan change merges to the default branch, or when the owner asks to publish a plan.
---

# Visibility

Scripts sit in this skill's folder (`<plugin>/skills/visibility/`) and run with `node` from the project root. `status.mjs <projectDir>` prints each plan's state: `page stale`, `unpublished`, `behind`, `unverified` or `current`. The session-start notice and the after-commit reminder come from `status.mjs notice`; a hook only adds context; the agent publishes.

## Publish

Only the main session, only on the default branch, only from the committed page. Ask the owner before every publish, naming the plan and the tool, unless the level is `auto` with this machine's trust record. Artifacts start private; the owner shares them, the agent cannot.

1. State: `node status.mjs .` shows the plan as `unpublished`, `behind` or `unverified`. A `page stale` plan is regenerated first (Catch-up).
2. P8: run `node page.mjs . <plan>` right before publishing. A credential or size stop (exit 1, kind and line, never the value) ends the run: report it, do not publish.
3. Pick the tool the session has, and name both here:
   - claude-artifacts MCP tools: call `guide` first, then `publish_files` with `as` `index.html` and `path` the absolute page path. Republish with `slug` and `base_version`. `read_artifact` returns the version and the page with its hash meta tag; `get_artifact` returns the version only.
   - Built-in `Artifact` tool: `file_path` is the page; it updates an artifact by its `url` and takes no base version. Before republishing, read the live artifact back and compare its hash meta with the recorded hash (the page hash `status.mjs published` stored); if they differ or it cannot be read, ask the owner. Whether it reads a version back is not verified (`docs/specs/visibility-runtime-check.md`).
4. First publish: the tool returns a slug and an address. Write them once into `.guidebook/artifacts.json` as `{"<plan>": {"slug": "...", "url": "..."}}` and open a pull request at once (autonomy rules apply). If another machine already published the same plan, there are two slugs: report both to the owner, pick neither.
5. Republish: send the slug and the base version read back from the artifact, or else the `version` that `node status.mjs .` shows for the plan (recorded on this machine). Afterwards run `node status.mjs published <plan> <version>` to record the version and page hash.
6. No known base version, or the tool rejects the one given (observed: HTTP 409, `live` names the current version): report to the owner. Never overwrite, never retry blind.
7. No artifact tool in the session: say the plan stays `behind` or `unverified` until a session with a tool publishes it. The page is committed already.

## Catch-up

Read the notice or run `status.mjs .`, then handle each plan by state:

- `page stale`: run `node page.mjs .` and commit plan and page together.
- `unpublished`: Publish, first publish.
- `behind`: the default branch text moved past the published one. Publish, republish.
- `unverified`: a slug exists but this machine does not know the published hash. Read the artifact back (`read_artifact`), compare its hash meta with the page's. Equal: run `status.mjs published <plan> <version>`. Different: republish. Not readable: report, do not publish.
- map out of date: run `node map.mjs .` and commit the map with its page.

After a merge to the default branch, the session that merged, or the next main session on that branch, catches up. A branch other than the default never publishes.

## Map

`node map.mjs .` writes `docs/plans/harness.plan.md` from guidebook's rules, hooks and agents and the project config; never edit it by hand. Regenerate when the notice says the map is out of date (P4: its inputs changed and the installed plugin is not older than the one recorded) and commit the map with its page. A stop (exit 1, credential or size) is reported, not worked around.

## Pages

A plan change and its page go in one commit: run `node page.mjs . [plan]` (no plan: all plans) and commit both, on any branch. Pages are generated, never edited by hand.

A page is for the owner: little text. A stage is collapsed to its name, progress bar and done/total; opened, it lists each task as one short header, with the details one click deeper. Before publishing or handing over any visual, open it in a browser at desktop and phone width, light and dark; fix unreadable text, cut-off parts and broken words first.

Risks carry a traffic light: High red, Medium amber, Low green, always with the word.

## Full mode (P10)

The generators write only in full mode (a plan and `.guidebook/` exist) or when the owner asks: then add `--force` to `map.mjs` and `page.mjs`. In light mode they report `skipped` and the notices stay silent; the panel works in both.

## Panel

On request: `node panel.mjs .` (from the project root) prints `{"url": ...}`; give the owner that address. It binds 127.0.0.1, default port 4519 (the next free port if taken), is read-only and exits after 30 minutes without a request. Stop only the process you started. On the dev VM the owner forwards the port shown in the address (VS Code); the local port may differ. In the browser pane, open the address as given.

## Sync

Rule sync compares each worktree's `CLAUDE.md` guidebook block and `.guidebook/config.json` with the default branch. When the panel or the owner reports `differs`, merge the default branch into that branch only on request, then run the checks.

## Ping

The Notification hook pings when a prompt or the idle session waits on the owner: a toast on Windows, a bell everywhere. `ping: false` in `.guidebook/config.json` turns it off. The phone push is rule 17.
