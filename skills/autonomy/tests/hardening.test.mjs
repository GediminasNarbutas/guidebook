// Review-fix rows for the pure classifier: -n, gh api graphql, PowerShell arrays, subtree, separators,
// -c overrides, assigned values, and the config-file reference check. Each row runs at all three levels.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { classify, referencesConfig } from '../guard.mjs';

const PASS = ['pass', 'pass', 'pass'];
const PUSHY = ['ask', 'pass', 'pass'];
const ASKALL = ['ask', 'ask', 'ask'];
const DENY = ['deny', 'deny', 'deny'];
const LEVELS = ['ask', 'push', 'merge'];
const BASE = { defaults: ['main', 'master'], current: 'feature/x', remoteHas: true };

const ROWS = [
  // 1. -n is --no-verify only on git commit
  [PUSHY, 'git push -n origin feature/x', {}, '-n on push is a dry run'],
  [PUSHY, 'git push -nu origin feature/x'],
  [DENY, 'git push -n origin main', {}, 'still the default branch'],
  [PASS, 'git merge -n feature/x', {}, '-n on merge is no stat'],
  [DENY, 'git commit -n -m x'],
  [DENY, 'git commit -nm x'],
  [DENY, 'git push --no-verify origin feature/x'],
  [DENY, 'git merge --no-verify feature/x'],
  [DENY, 'git rebase --no-verify main'],
  // 4. gh api graphql with a non-literal query or --input
  [ASKALL, 'gh api graphql -f query="$(cat m.graphql)"'],
  [ASKALL, 'gh api graphql -f query="$Q"'],
  [ASKALL, 'gh api graphql -F query="$(cat m.graphql)"'],
  [ASKALL, 'gh api graphql --raw-field query="$Q"'],
  [ASKALL, 'gh api graphql -fquery="$Q"'],
  [ASKALL, 'gh api graphql --input q.json'],
  [ASKALL, 'gh api graphql --input=q.json'],
  [ASKALL, 'gh api graphql -F query=@m.graphql'],
  [PASS, "gh api graphql -f query='query($o:String!){viewer{login}}' -F o=x", {}, 'single quotes: literal'],
  [PASS, "gh api graphql -f query='query { viewer { login } }'"],
  // 5. PowerShell argument arrays and splats
  [DENY, 'Start-Process git -ArgumentList push,origin,main'],
  [DENY, "Start-Process git 'push','origin','main'"],
  [DENY, "Start-Process git -ArgumentList 'push','--force','origin','f'"],
  [DENY, 'start-process git -ArgumentList "push","origin","main"'],
  [PUSHY, 'saps git -ArgumentList push,origin,f'],
  [PUSHY, 'Start-Process -FilePath git -ArgumentList push,origin,f -NoNewWindow -Wait'],
  [ASKALL, 'Start-Process git -ArgumentList $a'],
  [PASS, 'Start-Process git -ArgumentList status'],
  [PASS, 'Start-Process notepad -ArgumentList a,b'],
  [ASKALL, "& git @('push','origin','f')"],
  [ASKALL, "& git @('push','origin','main')", {}, 'unresolved, not a deny'],
  [ASKALL, 'git @args'],
  [ASKALL, 'gh @args'],
  [ASKALL, 'git push @args'],
  [ASKALL, 'git -C x @args'],
  [PASS, 'git log @{u}', {}, 'a git ref, not a splat'],
  // 6. other pushing git commands
  [ASKALL, 'git subtree push --prefix=x origin f'],
  [ASKALL, 'git subtree push -P x origin f'],
  [ASKALL, 'git send-pack git://example.com/r.git main'],
  [PASS, 'git subtree split --prefix=x'],
  // 7. word separators
  [DENY, 'git push\u00a0origin main'],
  [DENY, 'git\u00a0push origin main'],
  [PUSHY, 'git push\u2003origin feature/x'],
  [DENY, 'git push\u200borigin main'],
  [DENY, 'git\u3000push origin main'],
  [DENY, 'git push\u000borigin main'],
  [DENY, 'git push\u000corigin main'],
  [DENY, 'git push\u2000origin main'],
  [DENY, 'git push\u200aorigin main'],
  // 8. -c overrides
  [ASKALL, 'git -c remote.origin.push=refs/heads/x:refs/heads/main push origin f'],
  [ASKALL, 'git -c remote.origin.push=HEAD:main push'],
  [ASKALL, 'git -c push.default=matching push'],
  [DENY, 'git -c push.default=matching push origin main', {}, 'deny still wins'],
  [ASKALL, 'git -c alias.p=push p origin f'],
  [ASKALL, 'git -c alias.x=status x'],
  [PASS, 'git -c push.default=matching status'],
  [PASS, 'git -c user.name=x status'],
  // 9. assigned values
  [PUSHY, 'c="git push origin f"'],
  [ASKALL, 'c="git push origin main"', {}, 'weak: deny becomes ask'],
  [PUSHY, "$c='git push origin f'"],
  [ASKALL, "$c='git push origin main'"],
  [PUSHY, 'FOO="a b" git push origin f'],
  [DENY, 'FOO="a b" git push origin main'],
  [DENY, '$r=git push origin main'],
  [PASS, 'x="hello world"'],
  [PASS, 'MSG="fix the thing"'],
  [PASS, "$m='two words'"],
];

for (const [expected, command, over = {}, note = ''] of ROWS) {
  for (let i = 0; i < LEVELS.length; i++) {
    const level = LEVELS[i];
    test(`[${level}] ${JSON.stringify(command)} -> ${expected[i]}${note ? ' (' + note + ')' : ''}`, () => {
      const ctx = { ...BASE, ...over };
      const got = classify(command, {
        level, defaultBranches: ctx.defaults, currentBranch: ctx.current, remoteHasBranch: ctx.remoteHas,
      });
      assert.equal(got.decision, expected[i], `reason: ${got.reason}`);
    });
  }
}

// 2c. shell commands that reference the autonomy setting
const CONFIG_ASK = [
  "echo '{}' > .guidebook/config.json",
  'echo x > .guidebook\\config.json',
  'ECHO x > .GuideBook/Config.json',
  'echo x > .guidebook//config.json',
  'sed -i s/a/b/ .guidebook/config.json',
  'tee .guidebook/config.json',
  'cat a | tee .guidebook/config.json',
  "Set-Content .guidebook/config.json '{}'",
  'cp x.json .guidebook/config.json',
  'mv x.json .guidebook\\config.json',
  "node -e \"fs.writeFileSync('.guidebook/config.json','{}')\"",
  'cat a > .guidebook/config.json',
  'cat .guidebook/config.json > out.txt',
  "jq '.autonomy=\"merge\"' .guidebook/config.json > t && mv t .guidebook/config.json",
  'jq .autonomy .guidebook/config.json > out.json',
  'cd .guidebook && echo x > config.json',
  'bash -c "echo x > .guidebook/config.json"',
  "python -c \"open('.guidebook/config.json','w')\"",
  'git commit -m "see .guidebook/config.json"',
  'echo x > .guidebook/*.json',
  'echo x > .guidebook/$F',
  'cat x; echo y > .guidebook/config.json',
  'echo $(echo y > .guidebook/config.json)',
  'echo x>.guidebook/config.json',
  'echo x > .guidebook/conf""ig.json',
  'cat .guidebook/config.json\u00a0>\u00a0.guidebook/config.json',
];
const CONFIG_PASS = [
  'cat .guidebook/config.json',
  'type .guidebook\\config.json',
  'Get-Content .guidebook/config.json',
  'gc .guidebook/config.json',
  'jq .autonomy .guidebook/config.json',
  'grep autonomy .guidebook/config.json',
  'Select-String autonomy .guidebook/config.json',
  'ls .guidebook/config.json',
  'dir .guidebook\\config.json',
  'test -f .guidebook/config.json',
  'Test-Path .guidebook/config.json',
  'stat .guidebook/config.json',
  'head -n 3 .guidebook/config.json',
  'tail .guidebook/config.json',
  'bat .guidebook/config.json',
  'less .guidebook/config.json',
  'more .guidebook/config.json',
  'cat .guidebook/config.json | jq .',
  'git status',
  'echo hello',
  'cat package.json',
  'echo x > config.json',
];
test('referencesConfig: asks for writes and unsure cases', () => {
  for (const c of CONFIG_ASK) assert.equal(referencesConfig(c), true, c);
});
test('referencesConfig: pure reads and unrelated commands pass', () => {
  for (const c of CONFIG_PASS) assert.equal(referencesConfig(c), false, c);
});
