---
name: visibility
description: Publish plan pages as private artifacts and catch up pages and artifacts that are stale, behind or unverified. Use when the session notice reports pages stale, artifacts behind or unverified, after a plan change merges to the default branch, or when the owner asks to publish a plan.
---

# Visibility

Scripts sit in this skill's folder (`<plugin>/skills/visibility/`) and run with `node` from the project root. `status.mjs <projectDir>` prints each plan's state: `page stale`, `unpublished`, `behind`, `unverified` or `current`. The session-start notice and the after-commit reminder come from `status.mjs notice`; they only add context. A hook cannot publish: the agent does.

## Publish

Only the main session, only on the default branch, only from the committed page. Ask the owner before every publish, naming the plan and the tool. Artifacts start private; the owner shares them, the agent cannot.

1. State: `node status.mjs .` shows the plan as `unpublished`, `behind` or `unverified`. A `page stale` plan is regenerated first (Catch-up).
2. P8: run `node page.mjs . <plan>` right before publishing. A credential or size stop (exit 1, kind and line, never the value) ends the run: report it, do not publish.
3. Pick the tool the session has, and name both here:
   - claude-artifacts MCP tools: call `guide` first, then `publish_files` with `as` `index.html` and `path` the absolute page path (no HTML passes through the context). Republish with `slug` and `base_version`. `read_artifact` returns the version and the page with its hash meta tag; `get_artifact` returns the version only.
   - Built-in `Artifact` tool: `file_path` is the page; it updates an artifact by its `url`. Whether it reads a version back is not verified (`docs/specs/visibility-runtime-check.md`).
4. First publish: the tool returns a slug and an address. Write them once into `.guidebook/artifacts.json` as `{"<plan>": {"slug": "...", "url": "..."}}` and open a pull request at once (autonomy rules apply: ask when the level asks). If another machine already published the same plan, there are two slugs: report both to the owner, pick neither.
5. Republish: send the slug and the base version read back from the artifact, or else from the per-machine file (`status.mjs` reads it). Afterwards run `node status.mjs published <plan> <version>` so this machine knows the version and the page hash.
6. No known base version, or the tool rejects the one given (observed: HTTP 409, `live` names the current version): report to the owner. Never overwrite, never retry blind.
7. No artifact tool in the session: say the plan stays `behind` or `unverified` until a session with a tool publishes it. The page is committed already.

## Catch-up

Read the notice or run `status.mjs .`, then handle each plan by state:

- `page stale`: run `node page.mjs .` and commit plan and page together. Plan edits are committed with their page in one commit.
- `unpublished`: Publish, first publish.
- `behind`: the default branch text moved past the published one. Publish, republish.
- `unverified`: a slug exists but this machine does not know the published hash. Read the artifact back (`read_artifact`), compare its hash meta with the page's. Equal: run `status.mjs published <plan> <version>`. Different: republish. Not readable: report, do not publish.
- map out of date: run `node map.mjs .` and commit the map with its page.

After a merge to the default branch, the session that merged, or the next main session on that branch, catches up. A branch other than the default never publishes.
