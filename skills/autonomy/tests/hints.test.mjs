// An ask names a form that passes, so the agent reworks the command instead of asking. Every hint is proven here:
// the test applies it and the rewritten command passes. A deny never carries a hint, and an ask that no rewrite
// can lift carries none. Only the reason text changes: the decisions are pinned by the other test files.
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
function repo(branch, detached = false) {
  const bare = tmp('gb-hint-bare-');
  git(bare, 'init', '-q', '--bare', '-b', 'main');
  const dir = tmp('gb-hint-');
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
  git(dir, 'branch', 'feat/other');
  mkdirSync(join(dir, 'sub'));
  if (detached) git(dir, 'checkout', '-q', '--detach');
  return dir;
}
const ROOT = skipGit ? '' : repo('feat/x');
const OTHER = skipGit ? '' : repo('feat/y');
const DETACHED = skipGit ? '' : repo('feat/d', true);
const fwd = (p) => p.replace(/\\/g, '/');
const MAC = process.platform === 'darwin';
const DEFAULT = 'ma' + 'in'; // spelled apart so a shell hook reading this file does not mistake it for a push
const LEAD = 'A form that passes: ';

const answer = (command, root = ROOT, level = 'merge') => {
  const out = run(JSON.stringify({ cwd: root, tool_name: 'Bash', tool_input: { command } }),
    { findRoot: () => root, readLevel: () => level, env: {} });
  return out ? JSON.parse(out).hookSpecificOutput
    : { permissionDecision: 'pass', permissionDecisionReason: '' };
};
const hinted = (command, root) => {
  const a = answer(command, root);
  assert.equal(a.permissionDecision, 'ask', command);
  assert.ok(a.permissionDecisionReason.includes(LEAD), `${command}: ${a.permissionDecisionReason}`);
  return a.permissionDecisionReason;
};
const passes = (command, root) => assert.equal(answer(command, root).permissionDecision, 'pass', command);
const unhinted = (command, root) => {
  const a = answer(command, root);
  assert.equal(a.permissionDecision, 'ask', command);
  assert.ok(!a.permissionDecisionReason.includes(LEAD), `${command}: ${a.permissionDecisionReason}`);
};

test('a push after a cd elsewhere names git -C <path> as the whole command, and it passes', { skip: skipGit }, () => {
  const reason = hinted(`cd ${fwd(OTHER)} && git push origin feat/y`);
  assert.match(reason, /git -C <path> push origin <branch>/);
  assert.doesNotMatch(reason, /in its own call/);
  passes(`git -C ${fwd(OTHER)} push origin feat/y`);
});

test('a push with --git-dir names git -C <path> as the whole command, and it passes', { skip: skipGit }, () => {
  const reason = hinted(`git --git-dir=${fwd(OTHER)}/.git push origin feat/y`);
  assert.match(reason, /git -C <path> push origin <branch>/);
  passes(`git -C ${fwd(OTHER)} push origin feat/y`);
});

test('a push whose current branch is unknown names the remote and branch in its own call, and it passes', { skip: skipGit }, () => {
  const reason = hinted('git push', DETACHED);
  assert.match(reason, /name the remote and branch \(git push origin <branch>\), in its own call/);
  assert.doesNotMatch(reason, /-C/);
  passes('git push origin feat/d', DETACHED);
});

test('a push built from a variable names the branch written out, and it passes', { skip: skipGit }, () => {
  const reason = hinted('git push origin "$B"');
  assert.match(reason, /write the remote and branch out, not a variable \(git push origin <branch>\), in its own call/);
  passes('git push origin feat/x');
});

test('a push whose config cannot be rewritten away carries no hint', { skip: skipGit }, () => {
  unhinted('git config remote.origin.pushurl x && git push origin feat/x');
  unhinted('git -c remote.origin.pushurl=x push origin feat/x');
  unhinted('git subtree push --prefix=a origin feat/x');
  unhinted('git send-pack origin');
});

test('a program beside a sed edit names a separate call, and both calls pass', { skip: MAC }, () => {
  for (const program of ['npm test', 'pytest', 'node x.js']) {
    const reason = hinted(`sed -i 's/a/b/' x.md && ${program}`);
    assert.match(reason, /run the program in a separate call from the edit/);
    assert.doesNotMatch(reason, /guard then checks/);
    passes("sed -i 's/a/b/' x.md");
    passes(program);
  }
});

test('an ask that a separate call would not lift carries no sed hint', () => {
  for (const command of [
    "sed -i.bak 's/a/b/' x.md",
    'sed -i "s/a/$X/" x.md',
    "sed -i 's/a/b/' *.md",
    "sed -i 's/a/b/' ../x.md",
    "sed -i '1i foo' x.md",
    "sed -i.bak 's/a/b/' x.md && npm test",
    'sed -i "s/a/$X/" x.md && npm test',
    "sed -i 's/a/b/' x.md && make -f x.md",
    "sed -i 's/a/b/' x.md && just --justfile x.md",
    "sed -i 's/a/b/' x.md && gh extension install ./x",
    "sed -i 's/a/b/' x.md && git push origin feat/x",
    "sed -i 's/a/b/' x.sh && bash x.sh",
    "sed -i 's/a/b/' x.md && npm test > out.txt",
    "echo hi > p.sh && bash p.sh",
    'sort --compress-program=./x f',
  ]) unhinted(command);
});

test('a deny never carries a hint', { skip: skipGit }, () => {
  for (const command of [`git push origin ${DEFAULT}`, 'git push --force origin feat/x', 'git push --no-verify origin feat/x']) {
    const a = answer(command);
    assert.equal(a.permissionDecision, 'deny', command);
    assert.ok(!a.permissionDecisionReason.includes(LEAD), command);
  }
});

test('an ask without a hint keeps its reason', { skip: skipGit }, () => {
  const a = answer('git push origin feat/x', ROOT, 'ask');
  assert.equal(a.permissionDecision, 'ask');
  assert.match(a.permissionDecisionReason, /^Pushing a branch needs your approval at autonomy level 'ask'/);
  assert.ok(!a.permissionDecisionReason.includes(LEAD));
});
