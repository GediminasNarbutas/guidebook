# Handover: guard exemptions for sed and inline code

Temporary note for continuing on another machine. Delete it before the pull request.

## Goal

Two false alarms in `skills/autonomy/guard.mjs`, for 0.6.1:

- A: a plain `sed -i` on project files no longer asks.
- B: `*`, `?`, `[` in quoted `node -e` / `python -c` code that only computes or reads a file are no longer read as shell wildcards.

Narrow by design: when in doubt the guard keeps asking. No existing test was weakened.

## Design (as committed)

Both exemptions hold only when the guard can read the whole command exactly:

- `plainShell` reads the text once, left to right; only syntax in `PLAIN_SHELL` is accepted (plain words, simple quotes, `&& || | ;`, output to the null device or another stream, and the quoted heredoc commit message form).
- `plainWords`: every word is literal; the message form only as the value of `git commit -m` / `-am`.
- Every command must be on a short list: reads (`READS`), `git add|commit|diff|log|show|status` without options in `GIT_ACTS`, `cd`, plain sed (`plainSed`: literal `s`, `d`, `p`; project paths outside `.git`, `.claude`, `.guidebook`), or inert code (`inertCode`).
- PowerShell text with `$`, `@`, curly quotes or `--%` gets no exemption; sed passes only in Bash, inside a repository.
- Anything else is judged exactly as in 0.6.0.

## State

- Commits `9772841` to `e80511c` on this branch, `origin/main` (0.6.0) merged in, no version change.
- Full `npm test` on `e80511c`: 5,272 tests, 5,270 pass, 0 fail (2 skipped).
- Two Opus gate reviews (engineering, security), several rounds: no HIGH or CRITICAL open. Every finding has a test row that failed before its fix.
- `CHANGELOG.md` has the entries under `## Unreleased`; `skills/autonomy/limits.md` describes the rules.

## Next steps

1. Open LOW from both reviewers: on macOS turn off both exemptions (a `process.platform === 'darwin'` check at the top of `everyCommand`, and drop the separate check in `onlyEditsText`). Older bash may read the message form differently. Note in `limits.md`: macOS keeps asking; `--ext` also catches `git log --extended-regexp` (a harmless false alarm).
2. Run the guard tests (`node --test skills/autonomy/tests/*.test.mjs`), then the full `npm test`.
3. Delete this file, commit, fetch `origin/main` and merge if it moved (no rebase).
4. Open a ready pull request to `main`; watch CI on ubuntu and windows.
5. Senior review of the whole pull request (`guidebook:gate-reviewer` on Fable, Opus if unavailable).
6. Stop before the merge. Merge and release as 0.6.1 are the owner's decision.

## Out of scope (own change after 0.6.1)

List in the pull request as known gaps, in general words only (the repository is public, no example commands): some inline code that starts a program without such characters, some sed commands that run a program, an environment prefix before sed, and sed inside a shell `if` block.

## Rules that stay

Conventional Commits, no AI attribution anywhere, no force-push, no auto-merge, reviewers post nothing to GitHub.
