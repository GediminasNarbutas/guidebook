// A `cd` to exactly the repository root leaves a push resolvable (the repository does not change);
// a cd anywhere else keeps the push unresolved. The blocks (default branch, force, skipped checks) stand either way.
import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdtempSync, mkdirSync, realpathSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { run } from '../guard.mjs';

const skipGit = spawnSync('git', ['--version']).error ? 'git is not installed' : false;
const made = [];
const tmp = (p) => { const d = realpathSync.native(mkdtempSync(join(tmpdir(), p))); made.push(d); return d; };
after(() => { for (const d of made) rmSync(d, { recursive: true, force: true }); });
const git = (cwd, ...args) => {
  const r = spawnSync('git', args, { cwd, encoding: 'utf8' });
  assert.equal(r.status, 0, `git ${args.join(' ')}: ${r.stderr}`);
};
function repo(branch, track = true) {
  const bare = tmp('gb-cdr-bare-');
  git(bare, 'init', '-q', '--bare', '-b', 'main');
  const dir = tmp('gb-cdr-');
  git(dir, 'init', '-q', '-b', 'main');
  git(dir, 'config', 'user.email', 't@example.com');
  git(dir, 'config', 'user.name', 't');
  git(dir, 'config', 'commit.gpgsign', 'false');
  writeFileSync(join(dir, 'a.txt'), 'a');
  git(dir, 'add', '.');
  git(dir, 'commit', '-q', '-m', 'init');
  git(dir, 'remote', 'add', 'origin', bare);
  if (track) git(dir, 'update-ref', 'refs/remotes/origin/main', 'HEAD');
  git(dir, 'checkout', '-q', '-b', branch);
  mkdirSync(join(dir, 'sub'));
  return dir;
}
const ROOT = skipGit ? '' : repo('feat/x');
const OTHER = skipGit ? '' : repo('feat/y');
const FRESH = skipGit ? '' : repo('feat/z', false); // no remote-tracking ref of the default branch
const win = process.platform === 'win32';
const fwd = (p) => p.replace(/\\/g, '/');
const slashed = fwd(ROOT);
const other = fwd(OTHER);
const DEFAULT = 'ma' + 'in'; // the default branch, spelled apart so a shell hook reading this file does not mistake it for a push

const answer = (command, cwd = ROOT, level = 'merge', tool = 'Bash', root = ROOT) => {
  const out = run(JSON.stringify({ cwd, tool_name: tool, tool_input: { command } }),
    { findRoot: () => root, readLevel: () => level, env: {} });
  return out ? JSON.parse(out).hookSpecificOutput : { permissionDecision: 'pass', permissionDecisionReason: '' };
};
const decide = (...args) => answer(...args).permissionDecision;
const rows = (title, commands, expected, cwd) => {
  for (const command of commands) {
    test(`${title}: ${JSON.stringify(command)} -> ${expected}`, { skip: skipGit }, () => {
      assert.equal(decide(command, cwd), expected);
    });
  }
};

const same = [
  `cd "${ROOT}" && git push origin feat/x`,
  `cd ${slashed} && git push origin feat/x`,
  `cd ${slashed}/ && git push origin feat/x`,
  `cd "${slashed}" && git push origin feat/x`,
  `cd '${slashed}'; git push -u origin feat/x`,
  `cd ${slashed} && git push`,
  `cd ${slashed} && git push origin HEAD`,
];
if (win) {
  same.push(
    `cd ${slashed.replace(/^([A-Za-z]):/, (_, d) => `/${d.toLowerCase()}`)} && git push origin feat/x`,
    `cd ${slashed.toUpperCase()} && git push origin feat/x`,
    `cd ${slashed.toLowerCase()} && git push origin feat/x`,
  );
}
rows('cd to the root', same, 'pass');
rows('cd to the root, from a subfolder', [`cd ${slashed} && git push origin feat/x`], 'pass', join(ROOT, 'sub'));

test('cd to the root at level ask asks as a plain push does', { skip: skipGit }, () => {
  assert.equal(decide(`cd ${slashed} && git push origin feat/x`, ROOT, 'ask'), 'ask');
  assert.equal(decide('git push origin feat/x', ROOT, 'ask'), 'ask');
});

test('cd to the root, then the push in a group, is judged as the push alone', { skip: skipGit }, () => {
  const grouped = (push) => `cd ${slashed} && (${push})`;
  for (const [level, expected] of [['ask', 'ask'], ['push', 'pass'], ['merge', 'pass']]) {
    assert.equal(decide(grouped('git push origin feat/x'), ROOT, level), expected, level);
    assert.equal(decide(grouped(`git push origin ${DEFAULT}`), ROOT, level), 'deny', level);
    assert.equal(decide(grouped('git push --force origin feat/x'), ROOT, level), 'deny', level);
  }
});

// sent back, not blocked: the deny is the send-back (it says unclear and names git -C <path>), so a real block cannot pass as one
for (const command of [
  `cd ${slashed}/sub && git push origin feat/x`,
  `cd ${other} && git push origin feat/y`,
  `cd ${slashed}x && git push origin feat/x`,
  'cd .. && git push origin feat/x',
  'cd . && git push origin feat/x',
]) {
  test(`cd elsewhere: ${JSON.stringify(command)} -> sent back`, { skip: skipGit }, () => {
    const a = answer(command);
    assert.equal(a.permissionDecision, 'deny');
    assert.match(a.permissionDecisionReason, /This command is unclear, not always blocked/);
    assert.match(a.permissionDecisionReason, /git -C <path> push/);
    assert.doesNotMatch(a.permissionDecisionReason, /is always blocked by guidebook/);
  });
}
// a path that starts with a dash or goes back up after a named folder, and a second cd, are not a shape
// that is sent back either: they ask, as on main
rows('cd elsewhere, a dash path, a path back up after a folder, or two cds', [
  `cd ${slashed}/.. && git push origin feat/x`,
  `cd ${slashed}/sub/.. && git push origin feat/x`,
  'cd - && git push origin feat/x',
  `cd ${slashed}; cd ${other}; git push origin feat/x`,
  `cd ${other}; cd ${slashed}; git push origin feat/x`,
], 'ask');
// a cd that is not a plain cd (a variable, a substitution, pushd, builtin, command) is not a shape that is sent back: it asks
rows('cd elsewhere, not a plain cd', [
  'cd ~ && git push origin feat/x',
  'cd $HOME && git push origin feat/x',
  `cd -P ${slashed} && git push origin feat/x`,
  `cd ${slashed} ${slashed}/sub && git push origin feat/x`,
  `ROOT=${slashed}; cd $ROOT && git push origin feat/x`,
  'cd "$(pwd)" && git push origin feat/x',
  `pushd ${slashed} && git push origin feat/x`,
  `builtin cd ${slashed} && git push origin feat/x`,
  `command cd ${slashed} && git push origin feat/x`,
], 'ask');
// something else in the command needs the owner, so it is not sent back: it asks, as without the rework
rows('cd elsewhere beside a redefined cd', [`function cd { :; }; cd ${slashed} && git push origin feat/x`], 'ask');

rows('cd to the root, still blocked', [
  `cd ${slashed} && git push origin ${DEFAULT}`,
  `cd ${slashed} && git push origin HEAD:${DEFAULT}`,
  `cd ${slashed} && git push origin feat/x:${DEFAULT}`,
  `cd ${slashed} && git push --force origin feat/x`,
  `cd ${slashed} && git push -f origin feat/x`,
  `cd ${slashed} && git push --force-with-lease origin feat/x`,
  `cd ${slashed} && git push origin +feat/x`,
  `cd ${slashed} && git push --mirror origin`,
  `cd ${slashed} && git push --all origin`,
  `cd ${slashed} && git push --delete origin ${DEFAULT}`,
  `cd ${slashed} && git push --no-verify origin feat/x`,
  `cd ${slashed} && git commit --no-verify -m x && git push origin feat/x`,
  `cd ${slashed} && git -c core.hooksPath=/dev/null push origin feat/x`,
], 'deny');

const R = slashed;
const O = other;
// the tokenizer ends a word at an unquoted } or CR, bash does not: the raw text decides. A path outside the literal list is
// not a shape that is sent back either: all of these ask, as without the rework
rows('cd to the root, a word outside the literal path list, asks', [
  `cd ${R}\u00a0 && git push origin feat/x`,
  `cd ${R}\u212a && git push origin feat/x`,
  `cd ${R}\u0001 && git push origin feat/x`,
  `cd ${R}\u00e9 && git push origin feat/x`,
  `cd ${R}* && git push origin feat/x`,
  `cd ${R}% && git push origin feat/x`,
  `cd ${R}\\\\ && git push origin feat/x`,
], 'ask');
rows('cd to the root, a word the tokenizer cuts short, asks', [
  `cd ${R}}/../other && git push origin feat/x`,
  `cd "${R}"}/../other && git push origin feat/x`,
  `cd ${R}\r/../other && git push origin feat/x`,
  `cd ${R}}x && git push origin feat/x`,
  `cd ${R}{,} && git push origin feat/x`,
], 'ask');
rows('cd to the root, not the first command, in another program', [
  `ssh host "cd ${R} && git push origin feat/x"`,
  `docker exec c sh -c "cd ${R} && git push origin feat/x"`,
  `wsl sh -c "cd ${R} && git push origin feat/x"`,
  `bash -c "cd ${R} && git push origin feat/x"`,
  `bash -c 'cd ${R} && git push origin feat/x'`,
], 'ask');
rows('cd to the root, not the first command, unclear', [
  `cd ${R} && cd ${R} && git push origin feat/x`,
  `cd ${R} && cd sub && git push origin feat/x`,
], 'ask');
// only one cd and the push may stand in the text: a group around the cd or another program asks
rows('cd to the root, not the first command, another program or a group', [
  `(cd ${R} && git push origin feat/x)`,
  `{ cd ${R} && git push origin feat/x; }`,
  `mv ${R}/sub ${R}/sub2 && ln -s ${O} ${R}/sub && cd ${R} && git push origin feat/x`,
  `mount --bind ${O} ${R}/sub && cd ${R} && git push origin feat/x`,
  `echo hi && cd ${R} && git push origin feat/x`,
], 'ask');
rows('cd to the root beside an alias for git', [`alias git=true; cd ${R} && git push origin feat/x`], 'ask');
// a push that already leads with git -C is its own clear form: it asks, not sent back
rows('cd to the root, then another repository by -C', [`cd ${R} && git -C ../x push origin feat/x`], 'ask', join(ROOT, 'sub'));
rows('cd to the root, then cd sub', [`cd ${R} && cd sub && git push origin feat/x`], 'ask', join(ROOT, 'sub'));
test('cd to the root in PowerShell asks: PowerShell is not a shape that is sent back', { skip: skipGit }, () => {
  assert.equal(decide(`cd ${R}; git push origin feat/x`, ROOT, 'merge', 'PowerShell'), 'ask');
});
// the case and the /c/ form are Windows rules: elsewhere they name another folder
const winOnly = [`cd ${R.toUpperCase()} && git push origin feat/x`, `cd ${win ? R.replace(/^([A-Za-z]):/, (_, d) => `/${d.toLowerCase()}`) : `/c${R}`} && git push origin feat/x`];
rows(win ? 'cd to the root, Windows forms' : 'cd to the root, a Windows form elsewhere', winOnly, win ? 'pass' : 'deny');

// a push of the default branch whose remote ref is missing is asked as a first push; behind a cd it stays blocked
test('cd to the root before a first push of the default branch denies', { skip: skipGit }, () => {
  const F = fwd(FRESH);
  assert.equal(decide(`git push -u origin ${DEFAULT}`, FRESH, 'merge', 'Bash', FRESH), 'ask');
  for (const c of [`cd ${F} && git push -u origin ${DEFAULT}`, `cd ${F}; git push origin HEAD:${DEFAULT}`]) {
    assert.equal(decide(c, FRESH, 'merge', 'Bash', FRESH), 'deny', c);
  }
});
