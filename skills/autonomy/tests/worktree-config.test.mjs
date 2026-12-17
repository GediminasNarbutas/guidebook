// A linked worktree without its own .guidebook/config.json takes the config of the main work tree (the parent of the git
// common dir, only when that dir is named .git). A config that exists but is broken stays ask, with no fallback. The trust
// record caps the level as before, and autoSubagents is read from the config that gave the level. A submodule does not
// take its parent's config.
import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, realpathSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { readLevel, run } from '../guard.mjs';

const skipGit = spawnSync('git', ['--version']).error ? 'git is not installed' : false;
const made = [];
const tmp = (p) => { const d = realpathSync.native(mkdtempSync(join(tmpdir(), p))); made.push(d); return d; };
after(() => { for (const d of made) rmSync(d, { recursive: true, force: true }); });
const git = (cwd, ...args) => {
  const r = spawnSync('git', ['-c', 'protocol.file.allow=always', ...args], { cwd, encoding: 'utf8' });
  assert.equal(r.status, 0, `git ${args.join(' ')}: ${r.stderr}`);
};
function repo(prefix) {
  const dir = tmp(prefix);
  git(dir, 'init', '-q', '-b', 'main');
  git(dir, 'config', 'user.email', 't@example.com');
  git(dir, 'config', 'user.name', 't');
  git(dir, 'config', 'commit.gpgsign', 'false');
  writeFileSync(join(dir, 'a.txt'), 'a');
  git(dir, 'add', '.');
  git(dir, 'commit', '-q', '-m', 'init');
  return dir;
}
const writeJson = (file, value) => {
  mkdirSync(join(file, '..'), { recursive: true });
  writeFileSync(file, typeof value === 'string' ? value : JSON.stringify(value));
};
const config = (dir, value) => writeJson(join(dir, '.guidebook', 'config.json'), value);
const trust = (dir, value) => writeJson(join(dir, '.git', 'guidebook', 'trust.json'), value);
// a main work tree and one linked worktree of it, on branch feat/x
function withWorktree() {
  const main = repo('gb-wt-main-');
  const wt = join(tmp('gb-wt-parent-'), 'linked');
  git(main, 'worktree', 'add', '-q', '-b', 'feat/x', wt);
  return { main, wt };
}
const opts = { skip: skipGit };

test('a worktree without a config takes the main work tree\'s level', opts, () => {
  const { main, wt } = withWorktree();
  config(main, { autonomy: 'push' });
  trust(main, { autonomy: 'auto' });
  assert.equal(readLevel(wt), 'push');
  assert.equal(readLevel(main), 'push');
});

test('the trust record still caps the level of a worktree', opts, () => {
  const { main, wt } = withWorktree();
  config(main, { autonomy: 'auto' });
  trust(main, { autonomy: 'push' });
  assert.equal(readLevel(wt), 'push');
});

test('a worktree with its own config uses its own', opts, () => {
  const { main, wt } = withWorktree();
  config(main, { autonomy: 'auto' });
  config(wt, { autonomy: 'push' });
  trust(main, { autonomy: 'auto' });
  assert.equal(readLevel(wt), 'push');
  config(wt, { autonomy: 'ask' });
  assert.equal(readLevel(wt), 'ask');
});

test('a broken own config of a worktree is ask, with no fallback', opts, () => {
  const { main, wt } = withWorktree();
  config(main, { autonomy: 'auto' });
  trust(main, { autonomy: 'auto' });
  for (const broken of ['{ not json', '', '[]', 'null']) {
    config(wt, broken);
    assert.equal(readLevel(wt), 'ask', JSON.stringify(broken));
  }
});

test('a dangling link as the own config is a config that cannot be read: ask, with no fallback', opts, (t) => {
  const { main, wt } = withWorktree();
  config(main, { autonomy: 'auto' });
  trust(main, { autonomy: 'auto' });
  mkdirSync(join(wt, '.guidebook'), { recursive: true });
  try { symlinkSync(join(wt, 'missing.json'), join(wt, '.guidebook', 'config.json')); } catch { t.skip('no symbolic links here'); return; }
  assert.equal(readLevel(wt), 'ask');
});

test('no config anywhere is ask', opts, () => {
  const { main, wt } = withWorktree();
  trust(main, { autonomy: 'auto' });
  assert.equal(readLevel(wt), 'ask');
  assert.equal(readLevel(main), 'ask');
});

test('no trust record is ask', opts, () => {
  const { main, wt } = withWorktree();
  config(main, { autonomy: 'auto' });
  assert.equal(readLevel(wt), 'ask');
});

test('autoSubagents is read from the config that gave the level', opts, () => {
  const { main, wt } = withWorktree();
  config(main, { autonomy: 'auto', autoSubagents: true });
  trust(main, { autonomy: 'auto', autoSubagents: true });
  assert.equal(readLevel(wt, true), 'auto');
  config(main, { autonomy: 'auto' });
  assert.equal(readLevel(wt, true), 'merge');
  // the worktree's own config decides for itself, whatever the main one says
  config(main, { autonomy: 'auto', autoSubagents: true });
  config(wt, { autonomy: 'auto' });
  assert.equal(readLevel(wt, true), 'merge');
  assert.equal(readLevel(wt, false), 'auto');
});

test('a submodule does not take its parent\'s config', opts, () => {
  const parent = repo('gb-wt-parent-');
  const inner = repo('gb-wt-inner-');
  git(parent, 'submodule', 'add', '-q', inner, 'sub');
  const sub = join(parent, 'sub');
  config(parent, { autonomy: 'auto' });
  trust(parent, { autonomy: 'auto' });
  assert.equal(readLevel(parent), 'auto');
  assert.equal(readLevel(sub), 'ask');
});

test('a common dir not named .git gives no fallback', opts, () => {
  const holder = tmp('gb-wt-bare-');
  git(holder, 'clone', '-q', '--bare', repo('gb-wt-src-'), 'store.git');
  const wt = join(tmp('gb-wt-parent-'), 'linked');
  git(join(holder, 'store.git'), 'worktree', 'add', '-q', '-b', 'feat/x', wt);
  config(holder, { autonomy: 'auto' });
  writeJson(join(holder, 'store.git', 'guidebook', 'trust.json'), { autonomy: 'auto' });
  assert.equal(readLevel(wt), 'ask');
});

test('a linked worktree takes the main level in the hook, and a push there is judged by it', opts, () => {
  const { main, wt } = withWorktree();
  config(main, { autonomy: 'push' });
  trust(main, { autonomy: 'push' });
  const bare = tmp('gb-wt-remote-');
  git(bare, 'init', '-q', '--bare', '-b', 'main');
  git(main, 'remote', 'add', 'origin', bare);
  git(main, 'update-ref', 'refs/remotes/origin/main', 'HEAD');
  const out = run(JSON.stringify({ cwd: wt, tool_name: 'Bash', tool_input: { command: 'git push origin feat/x' } }), { env: {} });
  assert.equal(out, '');
  config(wt, { autonomy: 'ask' });
  const asked = run(JSON.stringify({ cwd: wt, tool_name: 'Bash', tool_input: { command: 'git push origin feat/x' } }), { env: {} });
  assert.equal(JSON.parse(asked).hookSpecificOutput.permissionDecision, 'ask');
});
