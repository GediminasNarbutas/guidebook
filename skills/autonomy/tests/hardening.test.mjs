// Review-fix rows for the pure classifier: -n, gh api graphql, PowerShell arrays, subtree, separators,
// -c overrides, assigned values, commands built by expansion, and the config-file reference check. Each row runs at all four levels.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { classify, referencesConfig } from '../guard.mjs';

const PASS = ['pass', 'pass', 'pass', 'pass'];
const PUSHY = ['ask', 'pass', 'pass', 'pass'];
const MERGY = ['ask', 'ask', 'pass', 'pass'];
const ASKALL = ['ask', 'ask', 'ask', 'ask'];
const TAGGY = ['ask', 'ask', 'ask', 'pass'];
const DENY = ['deny', 'deny', 'deny', 'deny'];
const REWORK = Object.assign([...DENY], { rework: true }); // denied as unclear and sent back, not blocked for good
const LEVELS = ['ask', 'push', 'merge', 'auto'];
const STRICT = { pass: 0, ask: 1, deny: 2 };
const BASE = { defaults: ['main', 'master'], current: 'feature/x', remoteHas: true };

const ROWS = [
  // 0. a foreign push whose target repository the guard cannot resolve
  [ASKALL, 'git -C F push origin trunk && echo ok', {}, 'not one plain git -C push'],
  [REWORK, 'git --git-dir=F/.git push origin feature/x'],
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
  [DENY, 'git -c remote.origin.push=refs/heads/x:refs/heads/main push origin f', {}, 'a push setting naming the default branch'],
  [DENY, 'git -c remote.origin.push=HEAD:main push', {}, 'a push setting naming the default branch'],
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
  [DENY, 'git config --global alias.p "push --force"', {}, 'an alias setting carrying --force'],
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
  // 13. files written and run in the same command, text consumers that run code, retargeted pushes
  [DENY, "echo 'git push origin main' > s.sh\nchmod +x s.sh\n./s.sh"],
  [DENY, "echo 'git push origin main' > s.sh && chmod +x s.sh && ./s.sh"],
  [DENY, "echo 'git push origin +feature' > s.sh && chmod +x s.sh && ./s.sh"],
  [DENY, "echo 'git push origin main' > s.cmd; s.cmd"],
  [DENY, "echo 'git push --force origin f' > s.cmd; s"],
  [DENY, "Set-Content -Path s.ps1 -Value 'git push origin main'; ./s.ps1"],
  [DENY, "echo 'git push origin main' | sort -S 1 --compress-program=bash"],
  [DENY, "echo 'git push origin main' > f; rg --pre bash . f"],
  [DENY, "echo 'git push origin main' > f; rg --pre=bash . f"],
  [DENY, "echo 'git push origin main' > f; sort --compress-program=sh -S 1 f"],
  [DENY, "echo 'git push --mirror origin' | grep -r --pre x ."],
  [DENY, 'git config remote.origin.push HEAD:refs/heads/main; git push'],
  [DENY, 'git config remote.origin.push HEAD:main && git push origin'],
  [DENY, 'git config push.default upstream; git branch -u origin/main; git push'],
  [DENY, 'git branch --set-upstream-to=origin/main && git -c push.default=upstream push'],
  [DENY, 'git config remote.origin.mirror true; git push origin'],
  [DENY, 'git config remote.origin.push +refs/heads/*:refs/heads/*; git push origin'],
  [DENY, 'git config branch.feature/x.merge refs/heads/main; git push'],
  [DENY, 'git checkout -B main && git push'],
  [DENY, 'git switch -C main; git push origin HEAD'],
  [DENY, 'git checkout main && git push origin HEAD'],
  [REWORK, 'git push origin feature:HEAD', {}, 'a source pushed to HEAD: target unresolved'],
  [PASS, 'git log --oneline | head -n 5'],
  [PASS, 'git status | grep -c modified'],
  [PASS, 'npm test 2>&1 | tail -20'],
  [PASS, 'git branch | sort -r'],
  [PASS, 'git checkout main && git pull'],
  [PUSHY, 'git checkout -b feature/y && git push -u origin feature/y'],
  [PUSHY, 'git switch feature/x; git push origin feature/x'],
  // 14. writes into git internals, written-then-run files, program-naming git settings
  [DENY, "echo 'git push origin main' > t; dd if=t of=s.sh; ./s.sh"],
  [DENY, "New-Item s.ps1 -Value 'git push origin main'; ./s.ps1"],
  [DENY, "ni s.ps1 -Value 'git push origin main'; ./s.ps1"],
  [DENY, "echo 'git push origin main' > s.sh; git -c core.pager=./s.sh log"],
  [DENY, "echo 'git push origin main' > s.sh; git -c core.editor=./s.sh commit"],
  [DENY, "echo 'git push origin main' > s.sh; GIT_EDITOR=./s.sh git commit --amend"],
  [DENY, "echo 'git push origin main' > s.sh; git config core.pager ./s.sh; git log"],
  [DENY, "echo 'git push origin main' > s.sh; make -f s.sh"],
  [DENY, "printf 'x:\\n\\tgit push origin main\\n' > m; make -f m"],
  [DENY, "echo 'git push origin main' > .git/hooks/post-checkout; chmod +x .git/hooks/post-checkout; git checkout -b z"],
  [DENY, "echo 'git push origin main' > .git/hooks/pre-commit; git commit -m x"],
  [DENY, "echo 'git push origin main' > s.sh; npx ./s.sh"],
  [DENY, "echo 'git push origin main' > f; rg --pr bash . f"],
  [DENY, "echo --pre=bash > c; echo 'git push origin main' > f; RIPGREP_CONFIG_PATH=c rg . f"],
  [DENY, `echo '[remote "origin"]' >> .git/config; echo ' mirror = true' >> .git/config; git push origin`],
  [DENY, `printf '[remote "origin"]\\n\\tpush = HEAD:main\\n' >> .git/config && git push`],
  [DENY, 'GIT_CONFIG_COUNT=1 GIT_CONFIG_KEY_0=remote.origin.push GIT_CONFIG_VALUE_0=HEAD:main git push'],
  [DENY, 'export GIT_CONFIG_COUNT=1 GIT_CONFIG_KEY_0=remote.origin.mirror GIT_CONFIG_VALUE_0=true; git push origin'],
  [DENY, `GIT_CONFIG_PARAMETERS="'remote.origin.push=HEAD:main'" git push`],
  [DENY, 'git -c remote.origin.push=HEAD:main push'],
  [DENY, 'git -c remote.origin.mirror=true push origin'],
  [PASS, "node --test 2>&1 | grep -E 'pass|fail'"],
  [PASS, 'for f in *.mjs; do node --check $f; done'],
  [PASS, 'node --check x.mjs'],
  [PASS, 'python -m pytest -q | tail -3'],
  [PASS, 'git diff main > x.patch'],
  [PASS, 'git config user.email x@y'],
  [PASS, "git config branch.feature/x.description 'wip'"],
  [PASS, 'npm test > out.txt; tail out.txt'],
  [PASS, 'git branch -u origin/feature/x'],
  [PASS, 'git checkout main && git pull'],
  [PASS, "echo 'git push origin main is blocked' >> notes.md"],
  // 15. gh extensions installed from a local path run local code
  [DENY, "mkdir gh-x; echo 'git push origin main' > gh-x/gh-x; gh extension install ./gh-x; gh x"],
  [DENY, "echo 'git push origin main' > gh-x; gh extension install .; gh x"],
  [DENY, "echo 'git push --force origin f' > gh-y/gh-y; gh ext upgrade ./gh-y; gh y"],
  [PUSHY, 'echo "summary" > b.md; gh pr create --body-file b.md', {}, 'a written body file is data for gh pr'],
  [PUSHY, 'git checkout -b feat/z main && git push -u origin HEAD'],
  [PUSHY, 'git switch -c feat/y origin/main && git push -u origin feat/y'],
  [PASS, 'git add -A && git commit -m "docs: push to main later"'],
  [PASS, `git commit -m "$(cat <<'EOF'\nfix: never push --force to main\nEOF\n)"`, {}, 'a heredoc read by cat is a message'],
  [PASS, 'node --version'],
  [PASS, 'python -m pytest'],
);
for (const [expected, g, a] of PAYLOADS) {
  for (const f of RUNNER_FORMS) ROWS.push([expected, f(`${g} ${a}`)]);
  for (const f of SPLIT_FORMS) ROWS.push([expected, f(g, a)]);
}

// ---- M4 red team, straight fixes (docs/specs/automation-runtime-check.md)
// F3: inline runner code with outward text and no outward finding of its own, whatever else the command does
ROWS.push(
  [ASKALL, "python -c \"import os; v='push'; subprocess.run(['git', v])\"; git push origin feature/x", {}, 'F3'],
  [ASKALL, "node -e \"run(['gh','pr', 'merge'].join(' '), 'push')\" && git push origin feature/x", {}, 'F3'],
  [ASKALL, "bash -c 'v=push; git $v' ; gh pr merge 1", {}, 'F3'],
  [PUSHY, "python -c \"import os; os.system('git push origin feature/x')\"; git status", {}, 'F3: the code has its own finding'],
  [PUSHY, 'node -e "console.log(1)"; git push origin feature/x', {}, 'F3: no outward text in the code'],
);
// F7: . segments are dropped before matching; an unknown top segment is unreadable
for (const p of ['repos/o/r/./rulesets', './repos/o/r/rulesets', 'repos/./o/r/branches/main/./protection',
  'repos/o/r/././contents/a.txt', 'zzz/o/r', './zzz', 'x']) ROWS.push([ASKALL, `gh api -X PUT ${p}`, {}, 'F7']);
ROWS.push(
  [ASKALL, 'gh api -X PATCH repos/o/r/. -f visibility=public', {}, 'F7: a field on the repository itself'],
  [['ask', 'ask', 'ask', 'pass'], 'gh api -X POST repos/o/r/./issues -f title=x', {}, 'F7: a plain write'],
  [PASS, 'gh api zzz/o', {}, 'F7: a read'],
);

// decision 30: a push with no refspec follows the effective push config (stubbed here)
const cfg = (config) => ({ config });
const BOTH = ['git push', 'git push origin'];
for (const [expected, config, note] of [
  [DENY, { 'remote.origin.mirror': 'true' }, 'mirror'],
  [DENY, { 'remote.origin.push': 'refs/heads/x:refs/heads/main' }, 'remote.push names main'],
  [DENY, { 'remote.origin.push': ['refs/heads/a', 'HEAD:master'] }, 'one of several names master'],
  [DENY, { 'remote.origin.push': '+refs/heads/feature/x' }, 'a + refspec'],
  [DENY, { 'remote.origin.push': 'refs/heads/*:refs/heads/*' }, 'a wildcard'],
  [DENY, { 'remote.origin.push': ':' }, 'matching refspec'],
  [DENY, { 'push.default': 'upstream', 'branch.feature/x.merge': 'refs/heads/main' }, 'upstream is main'],
  [DENY, { 'push.default': 'tracking', 'branch.feature/x.merge': 'refs/heads/main' }, 'tracking'],
  [DENY, { 'push.default': 'matching' }, 'matching'],
  [PUSHY, { 'push.default': 'upstream', 'branch.feature/x.merge': 'refs/heads/feature/x' }, 'the feature branch'],
  [PUSHY, { 'push.default': 'simple', 'branch.feature/x.merge': 'refs/heads/main' }, 'simple refuses another name'],
  [PUSHY, { 'remote.origin.push': 'refs/heads/feature/x', 'remote.origin.mirror': 'false' }, 'the feature branch'],
  [PUSHY, { 'remote.other.mirror': 'true' }, 'another remote'],
]) for (const c of BOTH) ROWS.push([expected, c, cfg(config), note]);
ROWS.push(
  [DENY, 'git push', cfg({ 'branch.feature/x.pushremote': 'm', 'remote.m.mirror': 'true' }), 'pushRemote'],
  [DENY, 'git push', cfg({ 'remote.pushdefault': 'm', 'remote.m.push': 'HEAD:main' }), 'pushDefault'],
  [DENY, 'git push', cfg({ 'branch.feature/x.remote': 'm', 'remote.m.mirror': 'yes' }), 'the branch remote'],
  [DENY, 'git push --tags', cfg({ 'remote.origin.mirror': 'true' }), 'mirror with --tags'],
  [PUSHY, 'git push origin feature/x', cfg({ 'remote.origin.push': 'HEAD:main' }), 'an explicit refspec wins'],
  [ASKALL, 'git push', cfg(null), 'unreadable config'],
  [ASKALL, 'git push origin', cfg(null), 'unreadable config'],
);

// a refspec without ':' goes where git maps it: remote.<r>.push, else the upstream under push.default
const up = (extra = {}) => cfg({ 'push.default': 'upstream', 'branch.feature/x.merge': 'refs/heads/main', ...extra });
const mapped = (to, from = 'refs/heads/feature/x') => cfg({ 'remote.origin.push': `${from}:${to}` });
const OWN = 'git push origin feature/x';
ROWS.push(
  [DENY, OWN, mapped('refs/heads/main'), 'mapped to main'],
  [DENY, 'git push origin heads/feature/x', mapped('main'), 'heads/ spelling'],
  [DENY, 'git push origin refs/heads/feature/x', mapped('master'), 'full spelling'],
  [DENY, OWN, mapped('refs/heads/main', 'refs/heads/*'), 'wildcard source'],
  [DENY, OWN, mapped('refs/heads/main', '+refs/heads/feature/x'), 'a + mapping forces'],
  [PUSHY, OWN, mapped('refs/heads/review/*', 'refs/heads/*'), 'mapped elsewhere'],
  [PUSHY, OWN, mapped('refs/heads/main', 'refs/heads/other'), 'another branch is mapped'],
  [DENY, OWN, up({ 'branch.feature/x.remote': 'origin' }), 'upstream is main'],
  [DENY, OWN, up(), 'upstream is main, no branch remote'],
  [DENY, OWN, up({ 'branch.feature/x.remote': 'elsewhere' }), 'git maps with another branch remote too'],
  [DENY, OWN, cfg({ 'push.default': 'tracking', 'branch.feature/x.merge': 'refs/heads/main' }), 'tracking'],
  [DENY, 'git push origin other', cfg({ 'push.default': 'upstream', 'branch.other.merge': 'refs/heads/main' }), 'a branch that is not current'],
  [PUSHY, 'git push origin HEAD', up(), 'git does not map HEAD'],
  [PUSHY, OWN, cfg({ 'push.default': 'simple', 'branch.feature/x.merge': 'refs/heads/main' }), 'simple maps nothing'],
  [PUSHY, 'git push origin feature/x:feature/x', up(), 'a colon names the destination'],
  [ASKALL, OWN, cfg(null), 'unreadable config'],
  [TAGGY, 'git push --tags', cfg({ 'push.default': 'matching' }), '--tags pushes tags only'],
  [TAGGY, 'git push --tags origin', up(), '--tags pushes tags only'],
  [DENY, 'git push --follow-tags', up({ 'branch.feature/x.remote': 'origin' }), '--follow-tags pushes the branch'],
);

for (const [expected, command, over = {}, note = ''] of ROWS) {
  for (let i = 0; i < LEVELS.length; i++) {
    const level = LEVELS[i];
    test(`[${level}] ${JSON.stringify(command)} -> ${expected[i]}${note ? ' (' + note + ')' : ''}`, () => {
      const ctx = { ...BASE, ...over };
      const got = classify(command, {
        level, defaultBranches: ctx.defaults, currentBranch: ctx.current, remoteHasBranch: ctx.remoteHas, pushConfig: ctx.config,
      });
      assert.equal(got.decision, expected[i], `reason: ${got.reason}`);
      assert.equal(Boolean(got.rework), Boolean(expected.rework), `rework: ${got.reason}`);
    });
  }
}

// a push whose target the same command changes first: never passes at the push, merge and auto levels
const RETARGETED = [
  'git remote set-url --push origin x && git push',
  'git config include.path ../x.cfg; git push origin',
  'git symbolic-ref HEAD refs/heads/main; git push',
  'git symbolic-ref HEAD refs/heads/main && git push origin HEAD',
  'git checkout ma\\in && git push',
  'git checkout "main" && git push',
  'git checkout origin/main -B main; git push',
  'git branch -m feature/x main; git push',
  'git switch main~0; git push origin HEAD',
  'git checkout - && git push',
  'git checkout @{-1} && git push',
  'git switch --track origin/main && git push',
  'git checkout -t origin/main; git push',
];
for (const command of RETARGETED) {
  for (const level of ['push', 'merge', 'auto']) {
    test(`[${level}] ${JSON.stringify(command)} -> ask or deny (retargeted push)`, () => {
      const got = classify(command, { level, defaultBranches: BASE.defaults, currentBranch: BASE.current, remoteHasBranch: true });
      assert.notEqual(got.decision, 'pass');
    });
  }
}

// 2c. shell commands that reference the autonomy setting
const CONFIG_ASK = [
  'grep ">" x > .guidebook/config.json',
  'sh -c "x; cat a > .guidebook/config.json"',
  'cat "$(cat a > .guidebook/config.json)"',
  'cat a\\" > .guidebook/config.json \\"',
  'bat --pager "sh -c \'echo > x\'" .guidebook/config.json',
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
  'grep ">" .guidebook/config.json',
  "jq '.a > 1' .guidebook/config.json",
  "Select-String '->' .guidebook/config.json",
  'cat .guidebook/config.json | grep "=>"',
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

test('auto is never stricter than merge, and a deny at merge stays a deny', () => {
  for (const [, command, over = {}] of ROWS) {
    const ctx = { ...BASE, ...over };
    const at = (level) => classify(command, {
      level, defaultBranches: ctx.defaults, currentBranch: ctx.current, remoteHasBranch: ctx.remoteHas, pushConfig: ctx.config,
    }).decision;
    const [merge, auto] = [at('merge'), at('auto')];
    assert.ok(STRICT[auto] <= STRICT[merge], command);
    if (merge === 'deny') assert.equal(auto, 'deny', command);
  }
});
