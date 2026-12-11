// First push of a default branch from a repository other than the session's project:
// the remote check runs in the target repository (-C path or cd path).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdtempSync, writeFileSync, rmSync, realpathSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const GUARD = join(dirname(fileURLToPath(import.meta.url)), '..', 'guard.mjs');
const skipGit = spawnSync('git', ['--version']).error ? 'git is not installed' : false;
const made = [];
const tmp = (p) => { const d = realpathSync(mkdtempSync(join(tmpdir(), p))); made.push(d); return d; };
test.after(() => { for (const d of made) rmSync(d, { recursive: true, force: true }); });

function git(cwd, ...args) {
  const r = spawnSync('git', args, { cwd, encoding: 'utf8' });
  assert.equal(r.status, 0, `git ${args.join(' ')}: ${r.stderr}`);
}
function repo(dir, bare) {
  git(dir, 'init', '-q', '-b', 'main');
  git(dir, 'config', 'user.email', 't@example.com');
  git(dir, 'config', 'user.name', 't');
  git(dir, 'config', 'commit.gpgsign', 'false');
  writeFileSync(join(dir, 'a.txt'), 'a');
  git(dir, 'add', '.');
  git(dir, 'commit', '-q', '-m', 'init');
  git(dir, 'remote', 'add', 'origin', bare);
  return dir;
}
const fwd = (p) => p.replace(/\\/g, '/');
// a project (session cwd) and a foreign repository with an empty bare remote
function setup() {
  const bare = tmp('gb-bare-');
  git(bare, 'init', '-q', '--bare', '-b', 'main');
  const project = repo(tmp('gb-proj-'), bare);
  git(project, 'update-ref', 'refs/remotes/origin/main', 'HEAD'); // project already has main
  const other = repo(tmp('gb-other-'), bare);
  return { project, other };
}
function decide(command, cwd) {
  const r = spawnSync(process.execPath, [GUARD], {
    input: JSON.stringify({ cwd, hook_event_name: 'PreToolUse', tool_name: 'Bash', tool_input: { command } }),
    encoding: 'utf8',
  });
  assert.equal(r.status, 0, r.stderr);
  return r.stdout === '' ? 'pass' : JSON.parse(r.stdout).hookSpecificOutput.permissionDecision;
}

test('foreign repo: first push of main asks, with -C and with cd', { skip: skipGit }, () => {
  const { project, other } = setup();
  const o = fwd(other);
  assert.equal(decide(`git -C ${o} push -u origin main`, project), 'ask');
  assert.equal(decide(`git -C "${o}" push -u origin main`, project), 'ask');
  assert.equal(decide(`cd ${o} && git push -u origin main`, project), 'ask');
});

test('foreign repo: a remote that already has the branch stays deny', { skip: skipGit }, () => {
  const { project, other } = setup();
  git(other, 'push', '-q', 'origin', 'main'); // creates refs/remotes/origin/main in other
  const o = fwd(other);
  assert.equal(decide(`git -C ${o} push origin main`, project), 'deny');
  assert.equal(decide(`cd ${o} && git push origin main`, project), 'deny');
});

test('foreign repo: force push still denies', { skip: skipGit }, () => {
  const { project, other } = setup();
  const o = fwd(other);
  assert.equal(decide(`git -C ${o} push --force -u origin main`, project), 'deny');
  assert.equal(decide(`cd ${o} && git push -f origin main`, project), 'deny');
  assert.equal(decide(`git -C ${o} push origin +main`, project), 'deny');
});

test('foreign repo: an unresolvable target keeps deny', { skip: skipGit }, () => {
  const { project, other } = setup();
  const o = fwd(other);
  assert.equal(decide('git -C "$REPO" push origin main', project), 'deny');
  assert.equal(decide(`git -C ${o}/missing push origin main`, project), 'deny');
  assert.equal(decide('cd "$REPO" && git push origin main', project), 'deny');
  assert.equal(decide('cd - && git push origin main', project), 'deny');
  assert.equal(decide(`git --git-dir=${o}/.git push origin main`, project), 'deny');
});

test('foreign repo: popd, groups and a cd that can fail keep deny', { skip: skipGit }, () => {
  const { project, other } = setup();
  const o = fwd(other);
  assert.equal(decide(`pushd ${o} && popd && git push origin main`, project), 'deny');
  assert.equal(decide(`(cd ${o}); git push origin main`, project), 'deny');
  assert.equal(decide(`\$(cd ${o}); git push origin main`, project), 'deny');
  assert.equal(decide(`{ cd ${o}; }; git push origin main`, project), 'deny');
  assert.equal(decide(`cd ${o} || git push origin main`, project), 'deny');
  assert.equal(decide(`cd ${o}; git push origin main`, project), 'deny');
  assert.equal(decide(`cd ${o}/missing; git push origin main`, project), 'deny');
});
