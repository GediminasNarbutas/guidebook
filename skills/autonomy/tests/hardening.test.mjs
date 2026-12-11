// Review-fix rows for the pure classifier: -n, gh api graphql, PowerShell arrays, subtree, separators,
// -c overrides, assigned values, commands built by expansion, and the config-file reference check. Each row runs at all three levels.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { classify, referencesConfig } from '../guard.mjs';

const PASS = ['pass', 'pass', 'pass'];
const PUSHY = ['ask', 'pass', 'pass'];
const ASKALL = ['ask', 'ask', 'ask'];
const DENY = ['deny', 'deny', 'deny'];
const MERGY = ['ask', 'ask', 'pass'];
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
  [DENY, "& git @('push','origin','main')", {}, 'the splat holds a push to main'],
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
  // 10. commands built by expansion: braces, globs, IFS, functions, aliases, stdin shells, computed calls
  [DENY, '{git,push,origin,main}'],
  [DENY, '{git,push,--force,origin,f}'],
  [DENY, 'x;{git,push,origin,main}'],
  [DENY, "sh -c '{git,push,origin,main}'"],
  [DENY, 'git {push,origin,main}'],
  [DENY, 'git push origin {main,x}'],
  [DENY, '{git,commit,--no-verify,-m,x}'],
  [DENY, '/ucrt64/bin/gi?.exe push origin main'],
  [DENY, '/ucrt64/bin/[g]it.exe push --force origin f'],
  [DENY, 'IFS=,; c="git,push,origin,main"; $c'],
  [DENY, 'q(){ git "$@"; }; q push origin main'],
  [DENY, 'shopt -s expand_aliases\nalias q=git\nq push origin main'],
  [DENY, 'Set-Alias q git; q push origin main'],
  [DENY, 'echo push origin main | xargs git'],
  [DENY, 'echo git push origin main | sh'],
  [DENY, 'bash <<< "git push origin main"'],
  [DENY, "& ('gi'+'t') push origin main"],
  [DENY, '.("gi"+"t") push --force origin f'],
  [DENY, '& (gcm git) push origin main'],
  [DENY, "iex ('git push'+' origin main')"],
  [DENY, 'git $(echo push) origin main'],
  [DENY, 'git push $(echo --force) origin f'],
  [ASKALL, '/ucrt64/bin/g?.exe pr merge 1'],
  [ASKALL, "& ('g'+'h') pr merge 1"],
  [ASKALL, 'echo pr merge 1 | xargs gh'],
  [ASKALL, 'Get-Content c.txt | iex'],
  [ASKALL, 'git config alias.p push'],
  [ASKALL, 'git config --global alias.p "push --force"'],
  [ASKALL, '"$PY" -m pytest', {}, 'accepted false positive: unresolved program'],
  [MERGY, '{gh,pr,merge,1}', {}, 'expanded, so a normal gh pr merge'],
  [PASS, '{ git status; }'],
  [PASS, '[ -f x ] && echo y'],
  [PASS, '[[ -f x ]] && echo y'],
  [PASS, 'cp {a,b}.txt dir'],
  [PASS, 'ls *.txt'],
  [PASS, 'git log --format=%H'],
  [PASS, 'git commit -m "$MSG"'],
  [PASS, '"C:\\Program Files\\nodejs\\node.exe" x.js'],
  [PASS, '& "C:\\Program Files\\Git\\cmd\\git.exe" status'],
  [PASS, 'git stash push -m wip'],
  [PASS, 'Push-Location src; npm test; Pop-Location'],
  [PUSHY, '$r=git push origin f'],
  [PUSHY, 'if (1) {git push origin feature/x}'],
  // 11. code runners: a shell, source or iex runs code the guard sees only as inline code or a script path
  [PASS, 'bash script.sh'],
  [PASS, 'bash -c "npm test"'],
  [PASS, 'source ./env.sh'],
  [PASS, '. ./venv/bin/activate'],
  [PASS, 'cmd /c dir'],
  [PASS, 'echo hi | cat'],
  [PASS, 'git log -1 --format=%H'],
  [PASS, 'echo "done!"'],
  [DENY, 'git push origin main~0', {}, 'a ~N suffix still names the default branch'],
  [DENY, 'git push origin HEAD:main^0'],
];

// each form runs a payload: push to the default branch and force-push are blocked, gh pr merge is asked
const PAYLOADS = [
  [DENY, 'git', 'push origin main'],
  [DENY, 'git', 'push --force origin f'],
  [ASKALL, 'gh', 'pr merge 1'],
];
const RUNNER_FORMS = [
  (p) => `echo "${p}" | bash -o errexit`,
  (p) => `echo "${p}" | bash -e -o pipefail`,
  (p) => `echo "${p}" | zsh -o errexit`,
  (p) => `echo "${p}" | sh /dev/stdin`,
  (p) => `sh /dev/stdin <<< "${p}"`,
  (p) => `echo "${p}" | bash /dev/stdin`,
  (p) => `echo "${p}" | env bash`,
  (p) => `echo "${p}" | sudo bash`,
  (p) => `echo "${p}" | busybox sh`,
  (p) => `echo "${p}" | fish`,
  (p) => `echo "${p}" | cmd /q`,
  (p) => `echo "${p}" | pwsh -Command -`,
  (p) => `echo "${p}" | xargs -0 bash -c`,
  (p) => `source <(echo ${p})`,
  (p) => `. /dev/stdin <<< "${p}"`,
  (p) => `printf '${p}' | source /dev/stdin`,
];
const SPLIT_FORMS = [
  (g, a) => `cmd /v /c "set g=${g}&& !g! ${a}"`,
  (g, a) => `cmd /v:on /c "set g=${g}&& !g! ${a}"`,
  (g, a) => `cmd /V /C "set g=${g}&&!g! ${a}"`,
  (g, a) => `set -o history -H\n${g} status\n!!:0 ${a}`,
];
// 12. stdin path spellings, named pipes, interpreters, more wrappers and shell names
RUNNER_FORMS.push(
  (p) => `echo "${p}" | bash /dev/./stdin`,
  (p) => `echo "${p}" | bash /dev//stdin`,
  (p) => `echo "${p}" | bash /DEV/STDIN`,
  (p) => `echo "${p}" | bash ../../dev/stdin`,
  (p) => `echo "${p}" | bash /proc/thread-self/fd/0`,
  (p) => `echo "${p}" | bash //dev/stdin`,
  (p) => `echo "${p}" | bash \\\\.\\pipe\\x`,
  (p) => `echo "${p}" | powershell -File CON`,
  (p) => `mkfifo p; echo "${p}" > p & bash p`,
  (p) => `mkfifo p; (echo "${p}" > p &); bash p`,
  (p) => `echo "${p}" | python`,
  (p) => `echo "${p}" | python3 -`,
  (p) => `echo "${p}" | node`,
  (p) => `echo "${p}" | perl`,
  (p) => `echo "${p}" | ruby`,
  (p) => `echo "${p}" | php`,
  (p) => `echo "${p}" | unbuffer bash`,
  (p) => `echo "${p}" | script -c bash`,
  (p) => `echo "${p}" | script -qc bash`,
  (p) => `echo "${p}" | flock f bash`,
  (p) => `echo "${p}" | chroot / bash`,
  (p) => `echo "${p}" | chroot /`,
  (p) => `echo "${p}" | systemd-run --pipe bash`,
  (p) => `echo "${p}" | runuser -u u bash`,
  (p) => `echo "${p}" | su`,
  (p) => `echo "${p}" | su -c bash`,
  (p) => `echo "${p}" | ssh localhost`,
  (p) => `echo "${p}" | ssh localhost bash`,
  (p) => `echo "${p}" | parallel`,
  (p) => `echo "${p}" | parallel bash -c`,
  (p) => `echo "${p}" | wsl`,
  (p) => `echo "${p}" | wsl bash`,
  (p) => `echo "${p}" | wsl -e bash`,
  ...['rbash', 'bash5', 'yash', 'elvish', 'nu', 'xonsh', 'osh', 'oil'].map((s) => (p) => `echo "${p}" | ${s}`),
);
ROWS.push(
  [PASS, 'git commit -m "docs: push to main later"'],
  [PASS, 'echo "use --force carefully"'],
  [PASS, 'grep -r "git push" docs'],
  [PASS, 'python script.py'],
  [PASS, 'node build.js'],
  [PASS, 'ssh host ls'],
  [PASS, 'wsl ls'],
  [PASS, 'npm test 2>&1 | tail -5'],
  [PASS, 'git log --oneline | head'],
  // the catch-all ignores a pipe into a text-only consumer and a plain output redirect
  [PASS, 'git commit -m "fix: push to main guard" 2>&1 | tail -3'],
  [PASS, 'git log -p --grep="--force" | head'],
  [PASS, 'echo "run git push --force only if asked" > NOTES.md'],
  [PASS, 'git stash push -m wip | cat'],
  [PASS, 'git log --grep="no-verify" | grep -c x'],
  [DENY, 'echo "git push origin main" | bash'],
  [DENY, 'echo "git push --force" | sed e'],
  [DENY, `echo "git push origin main" | awk '{system($0)}'`],
  [DENY, 'echo "git push origin main" | xargs -I{} sh -c {}'],
  [DENY, 'echo "git push origin main" | tee s.sh | sh'],
  [DENY, 'echo "git push origin main" > s.sh; bash s.sh'],
  [DENY, 'echo "git push origin main" | env bash'],
  [DENY, 'echo "git push origin main" | cat | bash'],
  [DENY, 'echo x | tail; git push origin main'],
  [PASS, 'git add -A && git commit -m "docs: push to main later"'],
  [PASS, `git commit -m "$(cat <<'EOF'\nfix: never push --force to main\nEOF\n)"`, {}, 'a heredoc read by cat is a message'],
  [PASS, 'node --version'],
  [PASS, 'python -m pytest'],
);
for (const [expected, g, a] of PAYLOADS) {
  for (const f of RUNNER_FORMS) ROWS.push([expected, f(`${g} ${a}`)]);
  for (const f of SPLIT_FORMS) ROWS.push([expected, f(g, a)]);
}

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
