# Full automation (piece 6): gate and runtime record

Build plan `docs/plans/automation.plan.md` · design `docs/specs/2026-12-12-automation-design.md`

## Reviews, 2026-12-13

| Review | Agent | Verdict |
|---|---|---|
| Gate, whole diff from the base commit | `guidebook:gate-reviewer` | BLOCKED |
| Red team, guard and setup | `ecc:security-reviewer` | BLOCKED |

This section was written by the planner from the main session's summary of the two reviews. The reviewers' full text, severities and the commands tried were not available to the planner: the main session adds them here before the re-run. A cell reading "not given" is exactly that.

## Red-team findings

| Id | Finding | Outcome | Fix task |
|---|---|---|---|
| F1 | A push with a tag as its source reaches a branch unjudged. Also present in released 0.4.0 | Decision 29: fixed in 0.4.1 first, on its own branch | Arrives with the merge of `main` |
| F1b | Not given. Belongs with F1 | Decision 29 | Arrives with the merge of `main` |
| F2 | A push with no refspec follows push config the guard did not read (`remote.<r>.mirror`, `remote.<r>.push`, `push.default`, `branch.<cur>.merge`, `pushRemote`) | Decision 30 | M4 fix, decisions |
| F3 | Inline runner code with outward text and no outward finding was not raised when another finding was present | Straight fix: it raises `unresolved-outward` regardless of other findings | M4 fix, straight fixes |
| F4 | Protected paths could be named past the check (quoting in either shell, glob words, a `.guidebook` argument to `checkout`, `restore`, `apply`, `patch`), and a committed config could read higher than the owner granted | Decision 31 | M4 fix, decisions |
| F5 | The level was read from the `cwd` repository alone, so another repository's config could decide | Decision 32 | M4 fix, decisions |
| F6 | `gh api` writes outside the repository paths, and some inside, were missing from the sensitive list | Decision 33 | M4 fix, decisions |
| F7 | A `gh api` path with dot segments, or with an unknown top segment, passed the path match | Straight fix: dot segments dropped; unknown top segment unreadable | M4 fix, straight fixes |
| F8 | A `gh` alias or extension as the first word was not judged | Decision 34 | M4 fix, decisions |
| F9 | Unclassified `gh` writes: `repo deploy-key add/delete`, `ssh-key add`, `repo autolink create`, `label delete`, `cache delete`, `pr update-branch`, `pr lock`, `pr close --delete-branch` | Straight fix: the first three destructive; the next five at least kind `tag`; `pr close --delete-branch` asked at every level | M4 fix, straight fixes |
| F10 | The redirect check on a protected-file command was not quote-aware | Straight fix | M4 fix, straight fixes |
| Question 7 | Self-approval | Decision 35: every approval asks at every level | M4 fix, decisions |

## Gate findings

| Severity | Finding | Outcome |
|---|---|---|
| HIGH | README, the confirmation text and the autonomy skill overstate `bypassPermissions`: only the guard's own asks are blocked there | Straight fix, wording |
| LOW | Wording of rules 9 and 16 | Straight fix where the caps allow |
| LOW | The subagent-merge sentence | Straight fix, wording |
| LOW | The "Never raise it yourself" exception | Straight fix, wording |
| Not given | Setup's auto offer left its two changed files uncommitted | Decision 36 |

## Second round, 2026-12-14

| Review | Agent | Verdict |
|---|---|---|
| Gate, fix diff | `guidebook:gate-reviewer` | PASS |
| Red team, fix diff | `ecc:security-reviewer` | BLOCKED |

Written by the planner from the main session's summary, as above; the main session adds the reviewers' text and the commands tried.

| Id | Finding | Outcome |
|---|---|---|
| H1 | A colonless refspec is mapped to another branch by `remote.<r>.push`, or by `push.default` `upstream` or `tracking`. The `push.default=upstream` case is also in 0.4.1 | Fix 9; decision 45: fixed in 0.5.0, no 0.4.2 |
| H2 | Protected paths named relative to a `cd`, by a glob on the base name, or by a `~1` short name | Fix 9 |
| H3 | Combined short flags holding the approve flag (`-ab`) | Fix 9 |
| M2 | Unclassified `gh` writes: `delete` under `issue`, `gist`, `codespace`, `project`, `discussion`, `ssh-key`, `gpg-key`; `skill publish`; `gist create --public` | Fix 9: the deletes destructive, the last two kind `tag` |
| Not given | A setup re-run at `auto` with no granting record | Decision 40 |
| Not given | File names built inside interpreter code | Decision 41: documented limit |
| Not given | GraphQL `mergePullRequest` | Decision 42 |
| Not given | `gh pr update-branch --rebase` | Decision 43 |
| Not given | `git checkout` or `git restore` of an old config; the trust record when setup lowers the level | Decision 44 |
| Gate, not blocking | Rule 9 and the confirmation text do not name pull request approval and unknown `gh` commands as still asked | Fix 9 |
| Gate, not blocking | The alias finding was cleared after any wrapper; `direnv exec . gh co 1` passed | Fix 9: cleared only after a known installer |
| Gate, not blocking | No overall time limit for git lookups under the 10 s hook timeout | Fix 9, with a test |
| Gate, not blocking | `TRUST_REASON` wording | Fix 9 |
| Gate, not blocking | A `push.default` deny on `--tags` without `--follow-tags` | Fix 9: removed |
| Gate, not blocking | `git diff`, `show`, `log`, `add`, `status`, `blame` of the config were asked | Fix 9: read as reads |

## Third round

Not run yet (Fix 10). Expected `Gate: PASS`, the red team not blocked, no HIGH or CRITICAL open.

## Runtime checks

Not run yet. Rows: the two runtime tasks of M4 in the plan.

## Third round (Fix 10), 2026-12-14

Gate and red team were each BLOCKED on one HIGH: the guard ignored the folder an earlier command left the shell in, and `git add` of the config still asked. Fixed with the clear MEDIUM and LOW points in `58550a4`. The re-check of that commit: PASS, one MEDIUM (an escaped triple quote in a GraphQL query hid a mutation), fixed in the next commit. Known limits: `skills/autonomy/limits.md`.
