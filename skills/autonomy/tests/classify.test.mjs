// Table-driven tests for the pure classifier in ../guard.mjs.
// Every row is evaluated at all three autonomy levels (ask, push, merge).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { classify } from '../guard.mjs';

const PASS = ['pass', 'pass', 'pass'];
const PUSHY = ['ask', 'pass', 'pass']; // push or open/update a PR
const MERGY = ['ask', 'ask', 'pass']; // merge or approve a PR
const ASKALL = ['ask', 'ask', 'ask']; // tags, releases, repo changes, unsure
const DENY = ['deny', 'deny', 'deny'];
const LEVELS = ['ask', 'push', 'merge'];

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
  [PUSHY, 'git push origin :feature/old', {}, 'deleting a non-default branch'],
  [PUSHY, 'git push origin --delete feature/old'],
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
  [ASKALL, 'git --git-dir=.git push origin feature/x', {}, 'the target repository is unresolved'],
  [PUSHY, 'git -c user.name=x push origin feature/x'],
  [PUSHY, 'FOO=1 git push origin feature/x'],
  [PUSHY, "$env:FOO='1'; git push origin feature/x"],
  [ASKALL, 'cd sub && git push origin feature/x', {}, 'after a cd the target repository is unresolved'],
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
  [ASKALL, 'cd ../other && git push origin feature/x', {}, 'after a cd any branch may be the default'],

  // ---- merge a PR, approve a PR
  [MERGY, 'gh pr merge 5'],
  [MERGY, 'gh pr merge 5 --squash'],
  [MERGY, 'gh pr merge --auto'],
  [MERGY, 'gh pr merge 5 --squash --auto --delete-branch'],
  [MERGY, 'gh pr review 5 --approve'],
  [MERGY, 'gh pr review 5 -a'],
  [MERGY, 'gh.exe pr merge 5'],
  [MERGY, 'bash -c "gh pr merge 5"'],
  [MERGY, 'gh pr merge 5; echo done'],
  [MERGY, 'node deploy.js "gh pr merge 5"', {}, 'unknown command with quoted text: weak match'],

  // ---- tags, releases, repo changes, workflow runs: ask at every level
  [ASKALL, 'git tag v1.0.0'],
  [ASKALL, 'git tag -a v1 -m x'],
  [ASKALL, 'git tag -am "x" v1', {}, 'combined short flags'],
  [ASKALL, 'git tag -d v1'],
  [ASKALL, 'git tag --delete v1'],
  [ASKALL, 'git tag -s v1'],
  [ASKALL, 'git tag -f v1'],
  [ASKALL, 'git tag v1 && git push origin v1'],
  [ASKALL, 'git push --tags'],
  [ASKALL, 'git push origin --tags'],
  [ASKALL, 'git push origin v1.2.3', {}, 'semver-like bare name is treated as a tag'],
  [ASKALL, 'git push origin refs/tags/v1.2.3'],
  [ASKALL, 'git push origin tag v1'],
  [ASKALL, 'git push origin :refs/tags/v1'],
  [ASKALL, 'git push origin --delete v1.0'],
  [ASKALL, 'git push --follow-tags'],
  [ASKALL, 'gh release create v1'],
  [ASKALL, 'gh release edit v1'],
  [ASKALL, 'gh release delete v1'],
  [ASKALL, 'gh release upload v1 a.zip'],
  [ASKALL, 'gh workflow run ci.yml'],
  [ASKALL, 'gh repo create x --private'],
  [ASKALL, 'gh repo delete x --yes'],
  [ASKALL, 'gh repo edit --visibility private'],
  [ASKALL, 'gh api -X POST repos/o/r/merges -f base=main', {}, 'write via gh api: judgement call'],
  [ASKALL, 'gh api --method PUT repos/o/r/pulls/5/merge'],
  [ASKALL, 'gh api repos/o/r/issues -f title=x', {}, '-f implies POST'],
  [ASKALL, 'gh api -XDELETE repos/o/r/git/refs/tags/v1'],
  [ASKALL, "gh api graphql -f query='mutation { x }'"],
  [DENY, 'node script.js "git push origin main"', {}, 'a runner handed push-to-main text'],
  [DENY, 'python -c "import os; os.system(\'git push origin main\')"', {}, 'an interpreter running push-to-main code'],
  [ASKALL, 'echo main | xargs -I{} git push origin {}', {}, 'arguments come from a pipe'],
  [ASKALL, 'git push origin $BRANCH', {}, 'unresolvable target'],
  [ASKALL, 'git push origin $(git branch --show-current)'],
  [ASKALL, 'git push origin $env:BR'],
  [ASKALL, 'git push', { current: null }, 'target unknown'],
  [ASKALL, 'git push origin HEAD', { current: null }],
  [ASKALL, 'git push', { current: 'HEAD' }, 'detached HEAD'],
  [ASKALL, 'cd ../other && git push', {}, 'cd: current branch is not ours'],
  [ASKALL, 'git -C ../other push'],
  [ASKALL, 'git --git-dir=../o/.git push origin HEAD'],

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
  [ASKALL, 'git push origin refs/tags/v1:feature/x', {}, 'git may create a tag from an unqualified destination'],
  [ASKALL, 'git push origin refs/tags/v1:refs/tags/v2'],
  // git reads a destination heads/x as refs/heads/x
  [DENY, 'git push origin feat:heads/main'],
  [DENY, 'git push origin heads/main'],
  [DENY, 'git push origin :heads/main', {}, 'deleting the default branch'],
  [PUSHY, 'git push origin feat:heads/feature/y'],
  // ref namespaces are matched case-insensitively
  [DENY, 'git push origin refs/tags/v1:refs/HEADS/main'],
  [DENY, 'git push origin feat:refs/Heads/main'],
  [ASKALL, 'git push origin feat:refs/TAGS/x'],
  // base64 PowerShell: "git push origin main" in UTF-16LE
  [DENY, 'powershell -EncodedCommand ZwBpAHQAIABwAHUAcwBoACAAbwByAGkAZwBpAG4AIABtAGEAaQBuAA==', {}, 'decoded and inspected'],
];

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
  for (const level of [undefined, null, '', 'yolo', 'PUSH', 5, ['push'], {}]) {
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
