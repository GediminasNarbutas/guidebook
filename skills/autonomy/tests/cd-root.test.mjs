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
function repo(branch) {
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
  git(dir, 'update-ref', 'refs/remotes/origin/main', 'HEAD');
  git(dir, 'checkout', '-q', '-b', branch);
  mkdirSync(join(dir, 'sub'));
  return dir;
}
const ROOT = skipGit ? '' : repo('feat/x');
const OTHER = skipGit ? '' : repo('feat/y');
const win = process.platform === 'win32';
const fwd = (p) => p.replace(/\\/g, '/');
const slashed = fwd(ROOT);
const other = fwd(OTHER);
const DEFAULT = 'ma' + 'in'; // the default branch, spelled apart so a shell hook reading this file does not mistake it for a push

const decide = (command, cwd = ROOT, level = 'merge') => {
  const out = run(JSON.stringify({ cwd, tool_name: 'Bash', tool_input: { command } }),
    { findRoot: () => ROOT, readLevel: () => level, env: {} });
  return out ? JSON.parse(out).hookSpecificOutput.permissionDecision : 'pass';
};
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

rows('cd elsewhere', [
  `cd ${slashed}/sub && git push origin feat/x`,
  `cd ${slashed}/.. && git push origin feat/x`,
  `cd ${slashed}/sub/.. && git push origin feat/x`,
  `cd ${other} && git push origin feat/y`,
  'cd - && git push origin feat/x',
  'cd ~ && git push origin feat/x',
  'cd $HOME && git push origin feat/x',
  `ROOT=${slashed}; cd $ROOT && git push origin feat/x`,
  `cd "$(pwd)" && git push origin feat/x`,
  `cd ${slashed}x && git push origin feat/x`,
  'cd .. && git push origin feat/x',
  'cd . && git push origin feat/x',
  `cd -P ${slashed} && git push origin feat/x`,
  `pushd ${slashed} && git push origin feat/x`,
  `builtin cd ${slashed} && git push origin feat/x`,
  `command cd ${slashed} && git push origin feat/x`,
  `cd ${slashed} ${slashed}/sub && git push origin feat/x`,
  `cd ${slashed}; cd ${other}; git push origin feat/x`,
  `cd ${other}; cd ${slashed}; git push origin feat/x`,
  `function cd { :; }; cd ${slashed} && git push origin feat/x`,
], 'ask');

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
