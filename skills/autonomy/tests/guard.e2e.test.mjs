// End to end: spawn guard.mjs with PreToolUse JSON on stdin, config files, real git repos.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdtempSync, mkdirSync, writeFileSync, rmSync, realpathSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { findRoot, readLevel, run } from '../guard.mjs';

const GUARD = join(dirname(fileURLToPath(import.meta.url)), '..', 'guard.mjs');
const HAS_GIT = !spawnSync('git', ['--version']).error;
const skipGit = HAS_GIT ? false : 'git is not installed: skipping git-dependent cases';
const made = [];

function guard(input, raw) {
  const r = spawnSync(process.execPath, [GUARD], {
    input: raw !== undefined ? raw : JSON.stringify(input),
    encoding: 'utf8',
  });
  assert.equal(r.status, 0, `exit ${r.status} ${r.stderr}`);
  return r.stdout;
}
const pre = (command, cwd, tool_name = 'Bash') => ({
  cwd, hook_event_name: 'PreToolUse', tool_name, tool_input: { command },
});
const decisionOf = (out) => {
  if (out === '') return 'pass';
  const j = JSON.parse(out);
  assert.deepEqual(Object.keys(j), ['hookSpecificOutput']);
  assert.deepEqual(Object.keys(j.hookSpecificOutput), ['hookEventName', 'permissionDecision', 'permissionDecisionReason']);
  assert.equal(j.hookSpecificOutput.hookEventName, 'PreToolUse');
  assert.ok(['ask', 'deny'].includes(j.hookSpecificOutput.permissionDecision), 'never emits allow');
  assert.equal(typeof j.hookSpecificOutput.permissionDecisionReason, 'string');
  return j.hookSpecificOutput.permissionDecision;
};

function tmp() {
  const d = realpathSync(mkdtempSync(join(tmpdir(), 'gb-guard-')));
  made.push(d);
  return d;
}
test.after(() => { for (const d of made) rmSync(d, { recursive: true, force: true }); });

function git(cwd, ...args) {
  const r = spawnSync('git', args, { cwd, encoding: 'utf8' });
  assert.equal(r.status, 0, `git ${args.join(' ')}: ${r.stderr}`);
  return r.stdout.trim();
}
function makeRepo({ remoteMain = true } = {}) {
  const dir = tmp();
  git(dir, 'init', '-q', '-b', 'main');
  git(dir, 'config', 'user.email', 't@example.com');
  git(dir, 'config', 'user.name', 't');
  git(dir, 'config', 'commit.gpgsign', 'false');
  writeFileSync(join(dir, 'a.txt'), 'a');
  git(dir, 'add', '.');
  git(dir, 'commit', '-q', '-m', 'init');
  if (remoteMain) git(dir, 'update-ref', 'refs/remotes/origin/main', 'HEAD');
  return dir;
}
function setConfig(dir, text) {
  mkdirSync(join(dir, '.guidebook'), { recursive: true });
  writeFileSync(join(dir, '.guidebook', 'config.json'), text);
}

test('empty and invalid stdin print nothing and exit 0', () => {
  assert.equal(guard(null, ''), '');
  assert.equal(guard(null, '   \n'), '');
  assert.equal(guard(null, '{not json'), '');
  assert.equal(guard(null, 'null'), '');
  assert.equal(guard(null, '[]'), '');
  assert.equal(guard(null, '{}'), '');
});

test('non-string command and other tools print nothing', () => {
  const d = tmp();
  assert.equal(guard({ cwd: d, tool_name: 'Bash', tool_input: { command: 5 } }), '');
  assert.equal(guard({ cwd: d, tool_name: 'Bash', tool_input: {} }), '');
  assert.equal(guard({ cwd: d, tool_name: 'Read', tool_input: { command: 'git push origin main' } }), '');
});

test('a pass prints nothing, an ask and a deny print the contract shape', () => {
  const d = tmp();
  assert.equal(decisionOf(guard(pre('git status', d))), 'pass');
  assert.equal(decisionOf(guard(pre('git push origin feature/x', d))), 'ask');
  assert.equal(decisionOf(guard(pre('git push --force origin feature/x', d))), 'deny');
  assert.equal(decisionOf(guard(pre('git push --force origin feature/x', d, 'PowerShell'))), 'deny');
});

test('config levels: missing, malformed, unknown fall back to ask; push and merge relax', () => {
  const d = tmp();
  const cmdPush = 'gh pr create --fill';
  const cmdMerge = 'gh pr merge 5';
  const cases = [
    [null, 'ask', 'ask'],
    ['{bad json', 'ask', 'ask'],
    ['', 'ask', 'ask'],
    ['[]', 'ask', 'ask'],
    ['null', 'ask', 'ask'],
    ['{"autonomy":"yolo"}', 'ask', 'ask'],
    ['{"autonomy":"PUSH"}', 'ask', 'ask'],
    ['{"autonomy":["merge"]}', 'ask', 'ask'],
    ['{"autonomy":"ask"}', 'ask', 'ask'],
    ['{"autonomy":"push"}', 'pass', 'ask'],
    ['{"autonomy":"merge"}', 'pass', 'pass'],
    ['﻿{"autonomy":"merge"}', 'pass', 'pass'],
  ];
  for (const [cfg, p, m] of cases) {
    rmSync(join(d, '.guidebook'), { recursive: true, force: true });
    if (cfg !== null) setConfig(d, cfg);
    assert.equal(decisionOf(guard(pre(cmdPush, d))), p, `push with ${JSON.stringify(cfg)}`);
    assert.equal(decisionOf(guard(pre(cmdMerge, d))), m, `merge with ${JSON.stringify(cfg)}`);
  }
  // deny and tags are independent of the level
  setConfig(d, '{"autonomy":"merge"}');
  assert.equal(decisionOf(guard(pre('git commit --no-verify -m x', d))), 'deny');
  assert.equal(decisionOf(guard(pre('git tag v1', d))), 'ask');
});

test('readLevel and findRoot', () => {
  const d = tmp();
  assert.equal(readLevel(d), 'ask');
  mkdirSync(join(d, '.guidebook', 'config.json'), { recursive: true }); // a directory, not a file
  assert.equal(readLevel(d), 'ask');
  rmSync(join(d, '.guidebook'), { recursive: true, force: true });
  setConfig(d, '{"autonomy":"push"}');
  assert.equal(readLevel(d), 'push');
  mkdirSync(join(d, '.git'));
  mkdirSync(join(d, 'a', 'b'), { recursive: true });
  assert.equal(findRoot(join(d, 'a', 'b')), d);
  const e = tmp();
  mkdirSync(join(e, 'x'), { recursive: true });
  writeFileSync(join(e, '.git'), 'gitdir: elsewhere'); // worktree style
  assert.equal(findRoot(join(e, 'x')), e);
});

test('config is found from a subfolder', () => {
  const d = tmp();
  mkdirSync(join(d, '.git'));
  setConfig(d, '{"autonomy":"push"}');
  mkdirSync(join(d, 'src', 'deep'), { recursive: true });
  assert.equal(decisionOf(guard(pre('gh pr create --fill', join(d, 'src', 'deep')))), 'pass');
});

test('internal error: outward-looking command asks, unrelated command prints nothing', () => {
  const boom = { classify() { throw new Error('boom'); } };
  const a = JSON.parse(run(JSON.stringify(pre('git push origin x', tmp())), boom));
  assert.equal(a.hookSpecificOutput.permissionDecision, 'ask');
  assert.match(a.hookSpecificOutput.permissionDecisionReason, /guard error, asking to be safe/);
  for (const w of ['gh pr merge 5', 'git tag v1', 'gh release create v1']) {
    assert.equal(JSON.parse(run(JSON.stringify(pre(w, tmp())), boom)).hookSpecificOutput.permissionDecision, 'ask');
  }
  assert.equal(run(JSON.stringify(pre('npm test', tmp())), boom), '');
  assert.equal(run(JSON.stringify(pre('git status', tmp())), boom), '');
});

test('internal error from a too-large command, end to end', () => {
  const d = tmp();
  const pad = 'echo aaaaaaaaaa; '.repeat(5000); // > 50,000 characters
  assert.equal(guard(pre(pad + 'git status', d)), '');
  const out = guard(pre(pad + 'git push origin main', d));
  assert.equal(decisionOf(out), 'ask');
  assert.match(JSON.parse(out).hookSpecificOutput.permissionDecisionReason, /guard error/);
});

test('a throwing config reader still fails safe', () => {
  const boom = { readLevel() { throw new Error('x'); } };
  assert.equal(JSON.parse(run(JSON.stringify(pre('git tag v1', tmp())), boom)).hookSpecificOutput.permissionDecision, 'ask');
  assert.equal(run(JSON.stringify(pre('ls', tmp())), boom), '');
});

test('real repo: default branch and current branch', { skip: skipGit }, () => {
  const d = makeRepo();
  assert.equal(decisionOf(guard(pre('git push origin main', d))), 'deny');
  assert.equal(decisionOf(guard(pre('git push', d))), 'deny', 'current branch is main');
  assert.equal(decisionOf(guard(pre('git push origin HEAD', d))), 'deny');
  assert.equal(decisionOf(guard(pre('git push origin feature/x', d))), 'ask');
  setConfig(d, '{"autonomy":"merge"}');
  assert.equal(decisionOf(guard(pre('git push origin main', d))), 'deny', 'deny at every level');
  git(d, 'checkout', '-q', '-b', 'feature/x');
  assert.equal(decisionOf(guard(pre('git push', d))), 'pass');
  assert.equal(decisionOf(guard(pre('git push origin HEAD', d))), 'pass');
  assert.equal(decisionOf(guard(pre('git push origin HEAD:main', d))), 'deny');
  assert.equal(decisionOf(guard(pre('git push -u origin feature/x', d))), 'pass');
});

test('real repo: detected default branch via origin/HEAD', { skip: skipGit }, () => {
  const d = makeRepo({ remoteMain: false });
  git(d, 'checkout', '-q', '-b', 'feature/x');
  git(d, 'update-ref', 'refs/remotes/origin/trunk', 'HEAD');
  git(d, 'symbolic-ref', 'refs/remotes/origin/HEAD', 'refs/remotes/origin/trunk');
  assert.equal(decisionOf(guard(pre('git push origin trunk', d))), 'deny');
  assert.equal(decisionOf(guard(pre('git push origin feature/x', d))), 'ask');
});

test('real repo: first push of the default branch asks instead of deny', { skip: skipGit }, () => {
  const d = makeRepo({ remoteMain: false });
  setConfig(d, '{"autonomy":"merge"}');
  const out = guard(pre('git push -u origin main', d));
  assert.equal(decisionOf(out), 'ask');
  assert.match(JSON.parse(out).hookSpecificOutput.permissionDecisionReason, /first push of the default branch/);
  assert.equal(decisionOf(guard(pre('git push', d))), 'ask');
  assert.equal(decisionOf(guard(pre('git push --force -u origin main', d))), 'deny');
  // once the remote ref exists it is a deny again
  git(d, 'update-ref', 'refs/remotes/origin/main', 'HEAD');
  assert.equal(decisionOf(guard(pre('git push -u origin main', d))), 'deny');
});

test('outside a git repo: bare push asks, default-branch push denies', { skip: skipGit }, () => {
  const d = tmp();
  assert.equal(decisionOf(guard(pre('git push', d))), 'ask');
  assert.equal(decisionOf(guard(pre('git push origin main', d))), 'deny'); // cannot verify a first push: stays deny
});
