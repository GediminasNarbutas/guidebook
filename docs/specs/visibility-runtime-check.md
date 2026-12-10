# Visibility runtime check

## Artifact tools (M0)

Date 2026-12-10, Windows 11. Test pages are private, named to the owner in chat for deletion; no address is kept in a file (decision 12).

| Question | Desktop app `mcp__claude-artifacts__*` | Built-in `Artifact` tool, terminal Claude Code 2.1.340 |
|---|---|---|
| Publish takes a file path | yes, observed: `publish_files` with `path`; `guide` read first | yes, from the tool's own parameter description (`file_path`, optional `files`); not observed |
| Version and page read back | yes, observed: `read_artifact` returns `version` and the page, including the `guidebook:hash` meta tag; `get_artifact` returns the version without the page | unknown: the tool lists a `read` action; not observed |
| Size limit | 32 MiB a file, 64 MiB a call for `publish_files`; 16 MiB for `publish_version` (tool descriptions) | 16 MB a page or text file, 64 MB a call (tool's own description) |
| Republish with a stale base version | refused, observed: HTTP 409, "Nothing was published: base_version is not the live version", with `live` naming the current version | unknown: the tool says such a publish is rejected with a conflict; not observed |

Tried for the terminal tool: `claude -p` in a scratch folder. The publish stopped at Claude Code's permission prompt ("Claude wants to publish ... It stays private to you until you share it"), which a non-interactive session cannot answer. Owner step left: run the check in an interactive terminal session and approve the prompt.

Other facts from the terminal tool: the page's own `<title>` wins over the `title` parameter; it updates an artifact by `url`, not by a base version.

P12 cap: no tool limit is under 500 KB; the cap stays 500 KB.
