// Table-driven tests for the pure classifier in ../guard.mjs.
// Every row is evaluated at all four autonomy levels (ask, push, merge, auto).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { classify } from '../guard.mjs';

const PASS = ['pass', 'pass', 'pass', 'pass'];
const PUSHY = ['ask', 'pass', 'pass', 'pass']; // push or open/update a PR
const MERGY = ['ask', 'ask', 'pass', 'pass']; // merge or approve a PR
const TAGGY = ['ask', 'ask', 'ask', 'pass']; // tags, releases, repo changes, plain gh api writes: passes at auto
const ASKALL = ['ask', 'ask', 'ask', 'ask']; // destructive, unresolved, unsure, first push
const DENY = ['deny', 'deny', 'deny', 'deny'];
const REWORK = Object.assign([...DENY], { rework: true }); // denied as unclear and sent back, not blocked for good
const LEVELS = ['ask', 'push', 'merge', 'auto'];
const STRICT = { pass: 0, ask: 1, deny: 2 };

const BASE = { defaults: ['main', 'master'], current: 'feature/x', remoteHas: true };

// [expected, command, ctx overrides, note]
const ROWS = [
  // ---- pass: local and read-only work, unrecognised commands
  [PASS, 'git status'],
  [PASS, 'git commit -m "feat: add thing"'],
  [PASS, 'git commit -am "wip"'],
  [PASS, 'git commit --amend --no-edit'],
  [PASS, 'git fetch origin'],
  [PASS, 'git pull --ff-only'],
  [PASS, 'git log --oneline -n 5'],
  [PASS, 'git diff HEAD~1'],
  [PASS, 'git branch -a'],
  [PASS, 'git checkout -b feat/y'],
  [PASS, 'git merge feature/x'],
  [PASS, 'git merge --no-ff feature/x'],
  [PASS, 'git status && git log'],
  [PASS, 'git config user.name "Ann"'],
  [PASS, 'git config --get core.hooksPath'],
  [PASS, 'git tag'],
  [PASS, 'git tag -l'],
  [PASS, 'git tag --list'],
  [PASS, 'git tag -n'],
  [PASS, 'git tag -n5'],
  [PASS, 'git tag -l "v*"'],
  [PASS, 'git tag --contains HEAD'],
  [PASS, 'git tag --points-at HEAD'],
  [PASS, 'git tag -v v1.0.0'],
  [PASS, 'gh pr view 5'],
  [PASS, 'gh pr list --state open'],
  [PASS, 'gh pr checks 5'],
  [PASS, 'gh pr status'],
  [PASS, 'gh pr diff 5'],
  [PASS, 'gh pr review 5 --comment --body ok'],
  [PASS, 'gh pr review 5 --request-changes --body no'],
  [PASS, 'gh release list'],
  [PASS, 'gh release view v1'],
  [PASS, 'gh workflow list'],
  [PASS, 'gh repo view'],
  [PASS, 'gh repo clone o/r'],
  [PASS, 'gh issue list'],
  [PASS, 'gh api repos/o/r/pulls/5'],
  [PASS, 'gh api -X GET repos/o/r/issues'],
  [PASS, 'gh api --method GET repos/o/r/issues -f state=open', {}, 'GET with -f is a query'],
  [PASS, "gh api graphql -f query='query { viewer { login } }'"],
  [PASS, 'npm test'],
  [PASS, 'node --test skills/autonomy'],
  [PASS, 'ls -la'],
  [PASS, 'Get-ChildItem -Recurse'],
  // text that merely mentions the words must not trigger (echo/grep/commit message cases)
  [PASS, 'echo "git push origin main"', {}, 'echo is text, not a command'],
  [PASS, "echo 'git push --force'"],
  [PASS, 'grep -r "git push" .'],
  [PASS, 'rg "gh pr merge" docs'],
  [PASS, 'git commit -m "fix git push docs"', {}, 'commit message mentions push'],
  [PASS, 'git commit -m "chore: bump" -m "git push origin main"'],
  [PASS, 'git commit -m "--no-verify"', {}, 'value of -m is not a flag'],
  [PASS, "git commit -m '-n'"],
  [PASS, 'git log --grep="git push"'],
  [PASS, 'cat docs/git-push.md'],
  [PASS, 'Write-Host "git push origin main"', {}, 'PowerShell text'],
  [PASS, "Write-Output 'gh pr merge 5'"],
  [PASS, 'Select-String -Pattern "git push" -Path *.md'],
  [PASS, "echo '$(git push origin main)'", {}, 'single quotes: literal in Bash and PowerShell'],
  [PASS, 'git status > out.txt'],
  [PASS, 'git log 2>&1 | head'],

  // ---- push of a non-default branch, PR open or update
  [PUSHY, 'git push origin feature/x'],
  [PUSHY, 'git push -u origin feature/x'],
  [PUSHY, 'git push --set-upstream origin feature/x'],
  [PUSHY, 'git push origin HEAD', {}, 'HEAD resolves to current branch feature/x'],
  [PUSHY, 'git push -u origin HEAD'],
  [PUSHY, 'git push', {}, 'no refspec: current branch feature/x'],
  [PUSHY, 'git push origin'],
  [PUSHY, 'git  push   origin   feature/x', {}, 'extra spaces'],
  [PUSHY, 'git push origin feature/x:feature/x'],
  [PUSHY, 'git push origin HEAD:feature/x'],
  [PUSHY, 'git push origin HEAD:refs/heads/feature/x'],
  [ASKALL, 'git push origin :feature/old', {}, 'deleting a non-default branch'],
  [ASKALL, 'git push origin --delete feature/old'],
  [PUSHY, 'git push --dry-run origin feature/x'],
  [PUSHY, 'git push origin "feature/x"', {}, 'PowerShell double quotes'],
  [PUSHY, "git push origin 'feature/x'", {}, 'PowerShell single quotes'],
  [PUSHY, 'GIT PUSH origin feature/x', {}, 'uppercase on Windows'],
  [PUSHY, 'git.exe push origin feature/x'],
  [PUSHY, '/usr/bin/git push origin feature/x'],
  [PUSHY, '"C:\\Program Files\\Git\\cmd\\git.exe" push origin feature/x'],
  [PUSHY, '& git push origin feature/x', {}, 'PowerShell call operator'],
  [PUSHY, '& "C:\\Program Files\\Git\\cmd\\git.exe" push origin feature/x'],
  [PUSHY, "& 'git' push origin feature/x"],
  [ASKALL, 'git -C ../other push origin feature/x', {}, 'no cwd: the target repository is unresolved'],
  [REWORK, 'git --git-dir=.git push origin feature/x', {}, 'the target repository is unresolved'],
  [PUSHY, 'git -c user.name=x push origin feature/x'],
  [PUSHY, 'FOO=1 git push origin feature/x'],
  [PUSHY, "$env:FOO='1'; git push origin feature/x"],
  [REWORK, 'cd sub && git push origin feature/x', {}, 'after a cd the target repository is unresolved'],
  [PUSHY, 'git status; git push origin feature/x'],
  [PUSHY, 'git status || git push origin feature/x'],
  [PUSHY, 'git log | cat; git push origin feature/x'],
  [PUSHY, 'git add . && git commit -m x && git push origin feature/x'],
  [PUSHY, 'echo hi;git push origin feature/x', {}, 'no space after ;'],
  [PUSHY, 'echo hi&&git push origin feature/x'],
  [PUSHY, 'git status\ngit push origin feature/x', {}, 'newline'],
  [PUSHY, 'git status\r\ngit push origin feature/x'],
  [PUSHY, 'if ($?) { git push origin feature/x }', {}, 'PowerShell block'],
  [PUSHY, 'if (1) {git push origin feature/x}', {}, 'PowerShell block without spaces'],
  [PUSHY, 'bash -c "git push origin feature/x"'],
  [PUSHY, "sh -c 'git push origin feature/x'"],
  [PUSHY, 'powershell -Command "git push origin feature/x"'],
  [PUSHY, "pwsh -c 'git push origin feature/x'"],
  [PUSHY, 'cmd /c git push origin feature/x'],
  [PUSHY, 'cmd /c "git push origin feature/x"'],
  [PUSHY, "ssh host 'git push origin feature/x'"],
  [PUSHY, 'wsl git push origin feature/x'],
  [PUSHY, 'sudo git push origin feature/x'],
  [PUSHY, 'env GIT_TRACE=1 git push origin feature/x'],
  [PUSHY, 'time git push origin feature/x'],
  [PUSHY, 'eval "git push origin feature/x"'],
  [PUSHY, 'Invoke-Expression "git push origin feature/x"'],
  [PUSHY, 'echo hi $(git push origin feature/x)', {}, 'command substitution runs'],
  [PUSHY, 'echo hi `git push origin feature/x`', {}, 'Bash backticks run'],
  [PUSHY, 'echo "run `git push` later"', {}, 'Bash backticks inside double quotes run (PowerShell would print them)'],
  [PUSHY, 'git push `\n  origin feature/x', {}, 'PowerShell line continuation'],
  [PUSHY, 'git push \\\n  origin feature/x', {}, 'Bash line continuation'],
  [PUSHY, 'python -c "import os; os.system(\'git push origin feature/x\')"', {}, 'unknown wrapper, weak match'],
  [PUSHY, 'gh pr create --title x --body "git push origin main"', {}, 'body text is not a push'],
  [PUSHY, 'gh pr create --fill'],
  [PUSHY, 'gh pr edit 5 --title x'],
  [PUSHY, 'gh pr ready 5'],
  [PUSHY, 'gh pr comment 5 --body hi'],
  [PUSHY, 'gh pr reopen 5'],
  [PUSHY, 'gh.exe pr create --fill'],
  [PUSHY, 'gh -R o/r pr create --fill'],
  [PUSHY, 'gh pr create -R o/r --fill'],
  [PUSHY, 'bash -c "gh pr create --fill"'],
  [PUSHY, 'git push origin feature/x', { current: null }, 'explicit refspec, current branch unknown'],
  [REWORK, 'cd ../other && git push origin feature/x', {}, 'after a cd any branch may be the default'],

  // ---- merge a PR, approve a PR
  [MERGY, 'gh pr merge 5'],
  [MERGY, 'gh pr merge 5 --squash'],
  [MERGY, 'gh pr merge --auto'],
  [MERGY, 'gh pr merge 5 --squash --auto --delete-branch'],
  [ASKALL, 'gh pr review 5 --approve', {}, 'decision 35'],
  [ASKALL, 'gh pr review 5 -a'],
  [MERGY, 'gh.exe pr merge 5'],
  [MERGY, 'bash -c "gh pr merge 5"'],
  [MERGY, 'gh pr merge 5; echo done'],
  [MERGY, 'node deploy.js "gh pr merge 5"', {}, 'unknown command with quoted text: weak match'],

  // ---- tags, releases, repo changes, workflow runs: ask below auto; destructive ones ask at every level
  [TAGGY, 'git tag v1.0.0'],
  [TAGGY, 'git tag -a v1 -m x'],
  [TAGGY, 'git tag -am "x" v1', {}, 'combined short flags'],
  [TAGGY, 'git tag -d v1'],
  [TAGGY, 'git tag --delete v1'],
  [TAGGY, 'git tag -s v1'],
  [TAGGY, 'git tag -f v1'],
  [TAGGY, 'git tag v1 && git push origin v1'],
  [TAGGY, 'git push --tags'],
  [TAGGY, 'git push origin --tags'],
  [TAGGY, 'git push origin v1.2.3', {}, 'semver-like bare name is treated as a tag'],
  [TAGGY, 'git push origin refs/tags/v1.2.3'],
  [TAGGY, 'git push origin tag v1'],
  [ASKALL, 'git push origin :refs/tags/v1'],
  [ASKALL, 'git push origin --delete v1.0'],
  [TAGGY, 'git push --follow-tags'],
  [TAGGY, 'gh release create v1'],
  [TAGGY, 'gh release edit v1'],
  [ASKALL, 'gh release delete v1'],
  [TAGGY, 'gh release upload v1 a.zip'],
  [TAGGY, 'gh workflow run ci.yml'],
  [TAGGY, 'gh repo create x --private'],
  [ASKALL, 'gh repo delete x --yes'],
  [ASKALL, 'gh repo edit --visibility private'],
  [ASKALL, 'gh api -X POST repos/o/r/merges -f base=main', {}, 'write via gh api: judgement call'],
  [ASKALL, 'gh api --method PUT repos/o/r/pulls/5/merge'],
  [TAGGY, 'gh api repos/o/r/issues -f title=x', {}, '-f implies POST'],
  [ASKALL, 'gh api -XDELETE repos/o/r/git/refs/tags/v1'],
  [TAGGY, "gh api graphql -f query='mutation { x }'"],
  [DENY, 'node script.js "git push origin main"', {}, 'a runner handed push-to-main text'],
  [DENY, 'python -c "import os; os.system(\'git push origin main\')"', {}, 'an interpreter running push-to-main code'],
  [ASKALL, 'echo main | xargs -I{} git push origin {}', {}, 'arguments come from a pipe'],
  [REWORK, 'git push origin $BRANCH', {}, 'unresolvable target'],
  [REWORK, 'git push origin $(git branch --show-current)'],
  [REWORK, 'git push origin $env:BR'],
  [ASKALL, 'git push', { current: null }, 'target unknown'],
  [REWORK, 'git push origin HEAD', { current: null }],
  [ASKALL, 'git push', { current: 'HEAD' }, 'detached HEAD'],
  [ASKALL, 'cd ../other && git push', {}, 'cd: current branch is not ours'],
  [ASKALL, 'git -C ../other push'],
  [REWORK, 'git --git-dir=../o/.git push origin HEAD'],

  // ---- first push of a new repo: ask at every level instead of deny
  [ASKALL, 'git push -u origin main', { remoteHas: false }, 'first push'],
  [ASKALL, 'git push origin HEAD:main', { remoteHas: false }],
  [ASKALL, 'git push', { current: 'main', remoteHas: false }],
  [DENY, 'git push --force origin main', { remoteHas: false }, 'force still denies'],
  [DENY, 'git push origin :main', { remoteHas: false }, 'deleting is never a first push'],
  [DENY, 'git push -u origin main', { remoteHas: true }],

  // ---- deny: force, default branch, skipping checks
  [DENY, 'git push -f origin feature/x'],
  [DENY, 'git push --force origin feature/x'],
  [DENY, 'git push origin feature/x --force', {}, 'flag after refspec'],
  [DENY, 'git push --force-with-lease'],
  [DENY, 'git push --force-with-lease=feature/x:abc origin feature/x'],
  [DENY, 'git push --force-if-includes origin feature/x'],
  [DENY, 'git push --forc origin feature/x', {}, 'git accepts unambiguous abbreviations'],
  [DENY, 'git push -fu origin feature/x', {}, 'combined short flags'],
  [DENY, 'git push -uf origin feature/x'],
  [DENY, 'git push origin +feature/x'],
  [DENY, 'git push origin +HEAD:feature/x'],
  [DENY, 'git push origin   +main'],
  [DENY, 'git push --mirror'],
  [DENY, 'git push --all', {}, '--all includes the default branch'],
  [DENY, 'git push origin --all'],
  [DENY, 'git push --branches'],
  [DENY, 'git push origin refs/heads/*:refs/heads/*'],
  [DENY, 'git push origin main'],
  [DENY, 'git push origin master'],
  [DENY, 'git push origin Main', {}, 'case-insensitive on purpose'],
  [DENY, 'git push -u origin main'],
  [DENY, 'git push origin HEAD:main'],
  [DENY, 'git push origin feature:master'],
  [DENY, 'git push origin refs/heads/main'],
  [DENY, 'git push origin HEAD:refs/heads/main'],
  [DENY, 'git push origin main:main'],
  [DENY, 'git push origin :main', {}, 'deleting the default branch'],
  [DENY, 'git push origin --delete main'],
  [DENY, 'git push origin +main'],
  [DENY, 'git push', { current: 'main' }, 'no refspec on the default branch'],
  [DENY, 'git push origin HEAD', { current: 'main' }, 'HEAD is the default branch'],
  [DENY, 'git push --follow-tags', { current: 'main' }],
  [DENY, 'git push origin trunk', { defaults: ['main', 'master', 'trunk'] }, 'detected default branch'],
  [DENY, 'git push', { current: 'trunk', defaults: ['main', 'master', 'trunk'] }],
  [DENY, 'git push --no-verify origin feature/x'],
  [DENY, 'git push --no-ver origin feature/x', {}, 'abbreviation'],
  [PUSHY, 'git push -n origin feature/x', {}, '-n on push is a dry run, not no-verify'],
  [DENY, 'git commit --no-verify -m x'],
  [DENY, 'git commit -n -m x'],
  [DENY, 'git commit -nm x'],
  [DENY, 'git commit -am x --no-verify'],
  [DENY, 'git merge --no-verify feature/x'],
  [PASS, 'git merge -n feature/x', {}, '-n on merge is no stat, not no-verify'],
  [DENY, 'gh pr merge 5 --squash --admin'],
  [DENY, 'gh pr merge --admin'],
  [DENY, 'gh pr merge 5 --admin=true'],
  [DENY, 'git -c core.hooksPath=/dev/null commit -m x'],
  [DENY, 'git -c core.hooksPath=x push origin feature/x'],
  [DENY, 'git config core.hooksPath /dev/null'],
  [DENY, 'git config --global core.hooksPath x'],
  [DENY, 'git config core.hooksPath'],
  // wrappers, chains, paths, case
  [DENY, 'GIT PUSH origin main', {}, 'uppercase on Windows'],
  [DENY, 'git  push   origin   main'],
  [DENY, 'git.exe push --force'],
  [DENY, '"C:\\Program Files\\Git\\cmd\\git.exe" push origin main'],
  [DENY, '& "C:\\Program Files\\Git\\cmd\\git.exe" push origin main'],
  [DENY, '& git push origin main'],
  [DENY, '/usr/bin/git push origin main'],
  [DENY, 'git -C ../x push origin main'],
  [DENY, 'cd x && git push origin main'],
  [DENY, "$env:A='1'; git push origin main"],
  [DENY, 'FOO=1 git push origin main'],
  [DENY, 'echo hi; git push origin main'],
  [DENY, 'echo hi;git push origin main'],
  [DENY, 'git status|git push origin main'],
  [DENY, 'git status\ngit push origin main'],
  [DENY, 'echo $(git push origin main)', {}, 'git push hidden in $(...)'],
  [DENY, 'echo "$(git push origin main)"'],
  [DENY, 'Write-Host "$(git push origin main)"'],
  [DENY, 'echo `git push origin main`'],
  [DENY, 'bash -c "git push --force origin feature/x"'],
  [DENY, "sh -c 'cd x; git push origin main'"],
  [DENY, 'bash -c "bash -c \'git push origin main\'"', {}, 'nested'],
  [DENY, 'powershell -Command "git push origin main"'],
  [DENY, "pwsh -c 'git push -f'"],
  [DENY, 'powershell -NoProfile -Command git push origin main'],
  [DENY, 'cmd /c git push origin main'],
  [DENY, 'cmd /c "cd x && git push origin main"'],
  [DENY, "ssh host 'git push origin main'"],
  [DENY, 'ssh -p 22 host git push origin main'],
  [DENY, 'wsl git push origin main'],
  [DENY, 'sudo git push origin main'],
  [DENY, 'eval "git push origin main"'],
  [DENY, 'xargs git push origin main'],
  [DENY, 'Start-Process git -ArgumentList "push origin main"'],
  [DENY, 'if ($?) { git push origin main }'],
  [DENY, "$ErrorActionPreference='Stop'; & git push origin HEAD:main"],
  [DENY, 'git push origin main # feature only', {}, 'comment does not hide it'],
  [DENY, 'git push `\n origin main', {}, 'PowerShell continuation'],
  [DENY, 'bash -c "echo hi && gh pr merge 5 --admin"'],
  // a tag as the source does not make a tag push: the destination decides
  [DENY, 'git push origin refs/tags/v1:refs/heads/main'],
  [DENY, 'git push origin refs/tags/v1:main'],
  [DENY, "git push origin 'refs/tags/*:refs/heads/*'"],
  [DENY, 'git push origin refs/tags/v1:heads/main'],
  [PUSHY, 'git push origin refs/tags/v1:refs/heads/feature/x', {}, 'a branch destination'],
  [TAGGY, 'git push origin refs/tags/v1:feature/x', {}, 'git may create a tag from an unqualified destination'],
  [TAGGY, 'git push origin refs/tags/v1:refs/tags/v2'],
  // git reads a destination heads/x as refs/heads/x
  [DENY, 'git push origin feat:heads/main'],
  [DENY, 'git push origin heads/main'],
  [DENY, 'git push origin :heads/main', {}, 'deleting the default branch'],
  [PUSHY, 'git push origin feat:heads/feature/y'],
  // ref namespaces are matched case-insensitively
  [DENY, 'git push origin refs/tags/v1:refs/HEADS/main'],
  [DENY, 'git push origin feat:refs/Heads/main'],
  [TAGGY, 'git push origin feat:refs/TAGS/x'],
  // base64 PowerShell: "git push origin main" in UTF-16LE
  [DENY, 'powershell -EncodedCommand ZwBpAHQAIABwAHUAcwBoACAAbwByAGkAZwBpAG4AIABtAGEAaQBuAA==', {}, 'decoded and inspected'],
];

// ---- level auto: the sensitive list (design note, section 2), newly classified gh commands (decision 20)
const METHODS = ['PUT', 'PATCH', 'POST', 'DELETE'];
for (const p of [
  'branches/main/protection', 'branches/main/protection/required_status_checks', 'branches/main/protection/enforce_admins',
  'branches/main/protection/required_pull_request_reviews', 'branches/main/protection/required_signatures',
  'branches/main/protection/restrictions', 'branches/feature/x/protection', 'rulesets', 'rulesets/7',
]) for (const m of METHODS) ROWS.push([ASKALL, `gh api -X ${m} repos/o/r/${p}`]);
for (const p of ['orgs/acme/rulesets', 'orgs/acme/rulesets/7']) ROWS.push([ASKALL, `gh api -X PUT ${p}`]);
for (const p of [
  'vulnerability-alerts', 'automated-security-fixes', 'private-vulnerability-reporting', 'code-scanning/default-setup',
  'code-scanning/alerts/1', 'secret-scanning/alerts/1', 'actions/permissions', 'actions/permissions/workflow', 'environments',
  'environments/prod', 'git/refs', 'git/refs/heads/main', 'contents/a.txt', 'merges', 'pulls/1/merge', 'merge-upstream',
  'branches/main/rename', 'collaborators', 'collaborators/u', 'transfer', 'keys', 'keys/1', 'hooks', 'hooks/1',
  'actions/secrets/NAME', 'actions/variables', 'actions/variables/NAME',
]) ROWS.push([ASKALL, `gh api -X PUT repos/o/r/${p}`]);
for (const f of [
  '-f visibility=public', '-F private=false', '--field default_branch=x', '--raw-field archived=true',
  '-f security_and_analysis=x', "-f 'security_and_analysis[secret_scanning][status]=disabled'",
  '--field=visibility=public', '-fvisibility=public', '-if private=true',
]) ROWS.push([ASKALL, `gh api -X PATCH repos/o/r ${f}`], [ASKALL, `gh api repos/o/r ${f}`]);
for (const n of [
  'createRef', 'updateRef', 'updateRefs', 'deleteRef', 'createCommitOnBranch', 'mergeBranch', 'createBranchProtectionRule',
  'updateBranchProtectionRule', 'deleteBranchProtectionRule', 'createRepositoryRuleset', 'updateRepositoryRuleset',
  'deleteRepositoryRuleset', 'createEnvironment', 'updateEnvironment', 'deleteEnvironment', 'deleteIssue',
]) ROWS.push([ASKALL, `gh api graphql -f query='mutation { a: ${n}(input: {}) { clientMutationId } }'`]);
for (const cmd of [
  // spellings of a sensitive path
  'gh api -X PUT /repos/o/r/branches/main/protection', 'gh api -X PUT https://api.github.com/repos/o/r/branches/main/protection',
  'gh api -X PUT https://ghe.example.com/api/v3/repos/o/r/rulesets', 'gh api -X PUT REPOS/O/R/Branches/main/PROTECTION',
  'gh api -X PUT "repos/{owner}/{repo}/branches/{branch}/protection"', 'gh api -X PUT repos/{owner}/{repo}/rulesets',
  'gh api repos/o/r/rulesets?per_page=1 -f name=x', 'gh api --hostname ghe.example.com -X PUT repos/o/r/keys',
  'gh api -X PUT repositories/1/rulesets', 'gh api /graphql -f query="mutation { createRef(input: {}) { clientMutationId } }"',
  // DELETE on any path
  'gh api -X DELETE repos/o/r/issues/comments/1', 'gh api --method DELETE repos/o/r/labels/x', 'gh api --method=DELETE repos/o/r/labels/x',
  'gh api -XDELETE repos/o/r/labels/x', 'gh api -iXDELETE repos/o/r/labels/x', 'gh api -X=delete repos/o/r/labels/x',
  'gh api repos/o/r/labels/x -X DELETE',
  // a write the guard cannot read
  'gh api repos/o/r/issues --input body.json', 'gh api -X POST repos/o/r/issues --input=-', 'gh api repos/o/r/issues -f title="$T"',
  'gh api repos/o/r/issues -F body="$(cat b.md)"', 'gh api -X POST repos/o/$R/issues', 'gh api -X $M repos/o/r/issues',
  'gh api repos/$O/$R/issues/1/comments -f body=hi', 'gh api -X POST repos/o/r/iss* -f title=x', 'gh api -X POST repos/o/r/issues $EXTRA',
  'gh api -X POST repos/o/r/x/../rulesets', "gh api graphql -f query='query { x }' -f $F", 'gh api graphql -F query=@m.graphql -X GET',
  // gh commands that destroy or weaken
  'gh repo delete o/r --yes', 'gh release delete v1 --yes', 'gh release delete-asset v1 a.zip', 'gh repo archive o/r --yes',
  'gh secret set NAME --body x', 'gh secret delete NAME', 'gh secret remove NAME', 'gh variable set NAME --body x',
  'gh variable delete NAME', 'gh variable remove NAME', 'gh -R o/r secret set NAME', 'gh repo edit --visibility public',
  'gh repo edit o/r --visibility=internal --accept-visibility-change-consequences', 'gh repo edit --enable-advanced-security',
  'gh repo edit --enable-secret-scanning=false', 'gh repo edit --enable-secret-scanning-push-protection=false',
  'gh repo edit --default-branch dev', 'gh repo edit $FLAGS', 'gh repo sync o/r $FLAGS',
  // pushes that delete a ref (decision 15)
  'git push origin --delete feature', 'git push -d origin feature', 'git push origin :feature', 'git push origin :refs/tags/v1',
  'git push --delete origin v1', 'git push origin feature/x :old', 'git push --prune origin refs/heads/feature/x',
]) ROWS.push([ASKALL, cmd]);
for (const cmd of [
  'gh workflow run deploy.yml', 'gh workflow enable ci.yml', 'gh workflow disable ci.yml', 'gh repo rename new', 'gh repo sync',
  'gh repo sync owner/fork', 'gh repo sync --force=false', 'gh repo unarchive o/r', 'gh run cancel 1', 'gh run rerun 1',
  'gh run delete 1', 'gh repo edit --description x', 'gh release create v1 --notes x', 'gh repo create o/r --private',
  'gh api -X POST repos/o/r/issues/1/comments -f body=hi', 'gh api -X PATCH repos/o/r -f description=x',
  'gh api "repos/{owner}/{repo}/issues" -f title=x', 'gh api -X POST repos/o/r/labels -f name=x',
  "gh api graphql -f query='mutation { addComment(input: {}) { clientMutationId } }'",
]) ROWS.push([TAGGY, cmd]);
ROWS.push(
  [ASKALL, 'gh api repos/{owner}/{repo}/issues -f title=x', {}, 'unquoted braces: unresolved, as before'],
  [ASKALL, 'gh api -X PUT repos/o/r/pulls/1/merge'],
  [MERGY, 'gh pr merge 1 --delete-branch'],
  [DENY, 'gh repo sync --force'],
  [DENY, 'gh repo sync owner/fork --force'],
  [DENY, 'gh repo sync --force=true'],
  // red team F9: unclassified gh writes
  [ASKALL, 'gh repo deploy-key add key.pub --allow-write'],
  [ASKALL, 'gh repo deploy-key delete 1'],
  [ASKALL, 'gh repo -R o/r deploy-key add key.pub'],
  [ASKALL, 'gh repo deploy-key $VERB key.pub'],
  [ASKALL, 'gh ssh-key add key.pub'],
  [ASKALL, 'gh pr close 1 --delete-branch'],
  [ASKALL, 'gh pr close 1 -d'],
  [ASKALL, 'gh pr close 1 -dc done'],
  [ASKALL, 'gh pr close 1 --delete-branch=true'],
  [PASS, 'gh pr close 1'],
  [PASS, 'gh pr close 1 --delete-branch=false'],
  [PASS, 'gh pr close 1 --comment -d'],
  [PASS, 'gh repo deploy-key list'],
  [PASS, 'gh repo autolink list'],
  [PASS, 'gh ssh-key list'],
  [PASS, 'gh label list'],
  [PASS, 'gh cache list'],
  [TAGGY, 'gh repo autolink create T- https://x/<num>'],
  [TAGGY, 'gh repo autolink new T- https://x'],
  [TAGGY, 'gh label delete bug --yes'],
  [TAGGY, 'gh cache delete --all'],
  [TAGGY, 'gh pr update-branch 1'],
  [TAGGY, 'gh pr lock 1'],
  // decision 33: writes outside repos/ and repositories/, more sensitive paths and mutations
  [ASKALL, 'gh api -X POST orgs/x/repos -f name=y'],
  [ASKALL, 'gh api -X PATCH orgs/x -f default_repository_permission=admin'],
  [ASKALL, 'gh api -X POST user/repos -f name=y'],
  [ASKALL, 'gh api -X PUT teams/1/memberships/u'],
  [ASKALL, 'gh api -X POST gists -f public=true'],
  [ASKALL, 'gh api -X PUT repos/o/r/dependabot/secrets/N'],
  [ASKALL, 'gh api -X PUT repos/o/r/codespaces/secrets/N'],
  [ASKALL, 'gh api -X PATCH repos/o/r/invitations/1 -f permissions=admin'],
  [ASKALL, 'gh api -X PUT repos/o/r/actions/oidc/customization/sub'],
  [ASKALL, 'gh api -X POST repos/o/r/tags/protection -f pattern=v1'],
  [ASKALL, "gh api graphql -f query='mutation { archiveRepository(input: {}) { clientMutationId } }'"],
  [ASKALL, "gh api graphql -f query='mutation { updateTeamsRepository(input: {}) { clientMutationId } }'"],
  [TAGGY, 'gh api -X POST repositories/1/issues -f title=x'],
  // decision 34: a first word that is not a built-in gh command is an alias or an extension
  [ASKALL, 'gh mything x'],
  [ASKALL, 'gh co'],
  [ASKALL, 'gh co 12'],
  [ASKALL, 'gh -R o/r mything'],
  ...['agent-task list', 'attestation verify a', 'auth status', 'browse', 'cache list', 'codespace list', 'cs list',
    'completion -s bash', 'config get editor', 'copilot', 'discussion list', 'extension list', 'ext list', 'gist list', 'gpg-key list',
    'help', 'issue list', 'label list', 'licenses', 'org list', 'preview', 'project list', 'ruleset list', 'rs list', 'search repos x',
    'skill list', 'ssh-key list', 'status', 'version', '--version', '--help'].map((c) => [PASS, `gh ${c}`, {}, 'built-in']),
  // decision 35: every approval asks at every level
  [ASKALL, 'gh api -X POST repos/o/r/pulls/1/reviews -f event=APPROVE'],
  [ASKALL, 'gh api repos/o/r/pulls/1/reviews -F event=approve'],
  [ASKALL, 'gh api -X POST repos/o/r/pulls/1/reviews/2/events -f event=APPROVE'],
  [ASKALL, 'gh api -X POST repositories/1/pulls/1/reviews -f event=APPROVE'],
  [ASKALL, 'gh api -X POST repos/o/r/pulls/1/reviews --input r.json'],
  [ASKALL, 'gh api -X POST repos/o/r/pulls/1/reviews -F event=@e.txt'],
  [TAGGY, 'gh api -X POST repos/o/r/pulls/1/reviews -f event=COMMENT'],
  [ASKALL, "gh api graphql -f query='mutation { addPullRequestReview(input: {event: APPROVE}) { clientMutationId } }'"],
  [ASKALL, "gh api graphql -f query='mutation { submitPullRequestReview(input: {}) { clientMutationId } }'"],
  [PASS, 'gh secret list'],
  [PASS, 'gh variable list'],
  [PASS, 'gh variable get NAME'],
  [PASS, 'gh api repos/o/r/branches/main/protection'],
  [ASKALL, 'gh api repos/$O/$R/pulls'],
  [DENY, 'git push origin :master'],
  [DENY, 'git push -d origin main'],
);

// combined short flags that hold -a are an approval
ROWS.push(
  [ASKALL, 'gh pr review 5 -ab ok'],
  [ASKALL, 'gh pr review 5 -ba ok'],
  [ASKALL, 'gh pr review 5 -a=true'],
  [PASS, 'gh pr review 5 -c -b fine'],
  [PASS, 'gh pr review 5 -cb abc'],
  // deletes under other groups are destructive
  ...['issue delete 1', 'gist delete x', 'codespace delete -c x', 'cs delete -c x', 'project delete 1', 'project item-delete 1 --id x',
    'discussion delete 1', 'ssh-key delete 1', 'gpg-key delete A'].map((x) => [ASKALL, `gh ${x}`]),
  [TAGGY, 'gh skill publish'],
  [TAGGY, 'gh gist create --public a.txt'],
  [TAGGY, 'gh gist create -p a.txt'],
  [TAGGY, 'gh gist new -wp a.txt'],
  [PASS, 'gh gist create a.txt'],
  [PASS, 'gh gist create -d p a.txt'],
  [PASS, 'gh gist create --public=false a.txt'],
  // GraphQL merges
  [ASKALL, "gh api graphql -f query='mutation { mergePullRequest(input: {pullRequestId: 1}) { clientMutationId } }'"],
  [MERGY, "gh api graphql -f query='mutation($id:ID!){ enablePullRequestAutoMerge(input: {pullRequestId: $id}) { clientMutationId } }' -F id=x"],
  [TAGGY, "gh api graphql -f query='mutation { a: enablePullRequestAutoMerge(input: {}) { clientMutationId } b: createIssue(input: {}) { clientMutationId } }'"],
  // commas and comments are not significant in GraphQL, so they hide no second mutation
  ...[',', ' # x\n', ' ,# ( "\n ,'].map((gap) => [TAGGY,
    `gh api graphql -f query='mutation { enablePullRequestAutoMerge(input: {}) { x } createIssue(${gap}input: {}) { x } }'`]),
  [TAGGY, "gh api graphql -f query='mutation { a: enablePullRequestAutoMerge(input: {body: \"#\"}) { x } createIssue(input: {}) { x } }'"],
  [MERGY, "gh api graphql -f query='mutation { enablePullRequestAutoMerge(,input: {commitBody: \"a(input: 1)\"}) { x } }'"],
  [TAGGY, `gh api graphql -f query='mutation { enablePullRequestAutoMerge(input: {body: """a\\""" b"""}) { x } createIssue(input: {}) { x } c: enablePullRequestAutoMerge(input: {body: """z"""}) { x } }'`],
  // update-branch --rebase rewrites the branch
  [ASKALL, 'gh pr update-branch 5 --rebase'],
  [TAGGY, 'gh pr update-branch 5'],
  // only a known installer may name gh as a package
  ...['brew', 'winget', 'apt', 'apt-get', 'choco', 'scoop', 'npm', 'pip'].map((x) => [PASS, `${x} install gh jq`]),
  [ASKALL, 'direnv exec . gh co 1'],
  [ASKALL, 'mise exec -- gh co 1'],
  [ASKALL, 'npm exec gh co 1'],
);

test('table has at least 80 rows', () => {
  assert.ok(ROWS.length >= 80, `only ${ROWS.length} rows`);
});

for (const [expected, command, over = {}, note = ''] of ROWS) {
  for (let i = 0; i < LEVELS.length; i++) {
    const level = LEVELS[i];
    test(`[${level}] ${JSON.stringify(command)} -> ${expected[i]}${note ? ' (' + note + ')' : ''}`, () => {
      const ctx = { ...BASE, ...over };
      const got = classify(command, {
        level,
        defaultBranches: ctx.defaults,
        currentBranch: ctx.current,
        remoteHasBranch: ctx.remoteHas,
      });
      assert.equal(got.decision, expected[i], `reason: ${got.reason}`);
      assert.equal(Boolean(got.rework), Boolean(expected.rework), `rework: ${got.reason}`);
      if (got.decision === 'pass') {
        assert.equal(got.reason, null);
      } else {
        assert.equal(typeof got.reason, 'string');
        assert.ok(got.reason.length > 10 && !got.reason.includes('\n'));
      }
    });
  }
}

test('unknown level behaves as ask', () => {
  for (const level of [undefined, null, '', 'yolo', 'PUSH', 5, ['push'], {}, 'AUTO', 'Auto', ' auto', 'automatic', true, ['auto']]) {
    const got = classify('git push origin feature/x', { currentBranch: 'f', level });
    assert.equal(got.decision, 'ask', String(level));
  }
});

test('ask reason names the action, the level and where to change it', () => {
  const r = classify('git push origin feature/x', { level: 'ask', currentBranch: 'f' }).reason;
  assert.match(r, /Push/i);
  assert.match(r, /'ask'/);
  assert.match(r, /\.guidebook\/config\.json/);
  assert.match(r, /autonomy/);
});

test('the reason of a destructive row says it needs approval at every level', () => {
  for (const command of ['gh repo delete x', 'git push origin --delete feature/old', 'gh api -X DELETE repos/o/r/labels/x', 'gh secret set N']) {
    for (const level of LEVELS) {
      const got = classify(command, { level, currentBranch: 'f' });
      assert.match(got.reason, /at every autonomy level/, `${level} ${command}`);
    }
  }
});

test('deny reason says always blocked and that the owner can run it', () => {
  const r = classify('git push --force origin f', { level: 'merge', currentBranch: 'f' }).reason;
  assert.match(r, /always blocked/i);
  assert.match(r, /run it yourself/i);
});

test('first-push reason says so', () => {
  const r = classify('git push -u origin main', {
    level: 'merge', currentBranch: 'main', remoteHasBranch: false,
  }).reason;
  assert.match(r, /may be the first push of the default branch/i);
  assert.match(r, /'origin\/main' does not exist here/);
  assert.match(r, /cannot confirm the remote lacks it/);
});

test('the strictest finding wins in a chain', () => {
  const got = classify('gh pr create --fill && git push --force origin f && git tag v1', {
    level: 'merge', currentBranch: 'f',
  });
  assert.equal(got.decision, 'deny');
});

test('remoteHasBranch receives remote and branch', () => {
  const seen = [];
  classify('git push upstream main', {
    level: 'ask', currentBranch: 'f',
    remoteHasBranch: (r, b) => { seen.push([r, b]); return false; },
  });
  assert.deepEqual(seen, [['upstream', 'main']]);
});

test('classify never throws on odd input', () => {
  for (const c of ['', ' ', '"', "'", '`', '$(', '$((', '{', '}', '\\', 'git', 'git push "', 'gh', '& ', ';;;', '|||']) {
    assert.doesNotThrow(() => classify(c, { level: 'ask' }), JSON.stringify(c));
  }
});

test('auto is never stricter than merge, and a deny at merge stays a deny', () => {
  for (const [, command, over = {}] of ROWS) {
    const ctx = { ...BASE, ...over };
    const at = (level) => classify(command, {
      level, defaultBranches: ctx.defaults, currentBranch: ctx.current, remoteHasBranch: ctx.remoteHas,
    }).decision;
    const [merge, auto] = [at('merge'), at('auto')];
    assert.ok(STRICT[auto] <= STRICT[merge], command);
    if (merge === 'deny') assert.equal(auto, 'deny', command);
  }
});

// decision 28: `new` is gh's alias of `create`
test('gh pr new, release new and repo new are judged exactly like create', () => {
  for (const [group, rest] of [['pr', '--fill'], ['release', 'v1'], ['repo', 'o/r --private']]) {
    for (const wrap of [(c) => c, (c) => `bash -c "${c}"`, (c) => `echo x | xargs ${c}`]) {
      for (const level of LEVELS) {
        const at = (verb) => classify(wrap(`gh ${group} ${verb} ${rest}`), { level, currentBranch: 'f' }).decision;
        assert.equal(at('new'), at('create'), `${level} ${wrap(`gh ${group} new ${rest}`)}`);
      }
    }
  }
  assert.equal(classify('gh release new v1', { level: 'merge' }).decision, 'ask');
  assert.equal(classify('gh pr new --fill', { level: 'ask' }).decision, 'ask');
});
