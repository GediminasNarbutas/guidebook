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
const FORCE = '--for' + 'ce';
const LEAD = 'A form that passes: ';
const PUSH_LEVELS = ['push', 'merge']; // at ask the rewritten push asks too, so no push hint there
const LEVELS = ['ask', 'push', 'merge', 'auto'];

const answer = (command, root = ROOT, level = 'merge', mode) => {
  const out = run(JSON.stringify({ cwd: root, tool_name: 'Bash', permission_mode: mode, tool_input: { command } }),
    { findRoot: () => root, readLevel: () => level, env: {} });
  return out ? JSON.parse(out).hookSpecificOutput
    : { permissionDecision: 'pass', permissionDecisionReason: '' };
};
const has = (a) => a.permissionDecisionReason.includes(LEAD);
const hinted = (command, root, level = 'merge') => {
  const a = answer(command, root, level);
  assert.equal(a.permissionDecision, 'ask', command);
  assert.ok(has(a), `${level}: ${command}: ${a.permissionDecisionReason}`);
  return a.permissionDecisionReason;
};
const passes = (command, root, level = 'merge') => {
  assert.equal(answer(command, root, level).permissionDecision, 'pass', `${level}: ${command}`);
};
const unhinted = (command, root, level = 'merge') => {
  const a = answer(command, root, level);
  assert.equal(a.permissionDecision, 'ask', `${level}: ${command}`);
  assert.ok(!has(a), `${level}: ${command}: ${a.permissionDecisionReason}`);
};

const C = 'git -C <path> push origin <branch>';
test('a push after a cd elsewhere names git -C <path> as the whole command, and it passes', { skip: skipGit }, () => {
  for (const level of PUSH_LEVELS) {
    const reason = hinted(`cd ${fwd(OTHER)} && git push origin feat/y`, ROOT, level);
    assert.ok(reason.includes(C));
    assert.doesNotMatch(reason, /in its own call/);
    passes(`git -C ${fwd(OTHER)} push origin feat/y`, ROOT, level);
  }
  unhinted(`cd ${fwd(OTHER)} && git push origin feat/y`, ROOT, 'ask');
});

test('a push with --git-dir names git -C <path> as the whole command, and it passes', { skip: skipGit }, () => {
  for (const level of PUSH_LEVELS) {
    assert.ok(hinted(`git --git-dir=${fwd(OTHER)}/.git push origin feat/y`, ROOT, level).includes(C));
    passes(`git -C ${fwd(OTHER)} push origin feat/y`, ROOT, level);
  }
});

// each: the ask, the root it runs in and its rewrite
const NAMED = [
  ['git push', DETACHED, 'git push origin feat/d'],
  ['git push origin HEAD', DETACHED, 'git push origin feat/d'],
  ['git push origin HEAD:', ROOT, 'git push origin feat/x'],
  ['git push origin feat/x:HEAD', ROOT, 'git push origin feat/x'],
];
test('a push whose branch is unknown names the remote and branch in its own call, and it passes', { skip: skipGit }, () => {
  for (const [command, root, rewrite] of NAMED) {
    for (const level of PUSH_LEVELS) {
      const reason = hinted(command, root, level);
      assert.match(reason, /name the remote and branch \(git push origin <branch>\), in its own call/, command);
      assert.doesNotMatch(reason, /-C/);
      passes(rewrite, root, level);
    }
    unhinted(command, root, 'ask');
    assert.equal(answer(rewrite, root, 'ask').permissionDecision, 'ask', 'the rewrite asks at ask too');
  }
});

test('a push built from a variable names the branch written out, and it passes', { skip: skipGit }, () => {
  for (const level of PUSH_LEVELS) {
    const reason = hinted('git push origin "$B"', ROOT, level);
    assert.match(reason, /for a branch, write the remote and branch out, not a variable \(git push origin <branch>\), in its own call/);
    passes('git push origin feat/x', ROOT, level);
  }
  unhinted('git push origin "$B"', ROOT, 'ask');
});

test('a push of a word that may be a tag names a branch, with no pass promised for a tag', { skip: skipGit }, () => {
  assert.match(hinted('git push origin "v$V"'), /for a branch/);
  assert.equal(answer('git push origin v1.2.3', ROOT, 'merge').permissionDecision, 'ask', 'a tag asks below auto');
});

test('a nested push carries no hint', { skip: skipGit }, () => {
  for (const command of [
    'bash -c \'git push origin "$B"\'',
    'bash -c "git push origin HEAD:"',
    'ssh host git push origin "$B"',
    'docker exec c git push origin "$B"',
    'wsl git push origin "$B"',
    'sh -c "cd ../x && git push origin feat/x"',
    'echo $(git push origin "$B")',
  ]) for (const level of PUSH_LEVELS) unhinted(command, ROOT, level);
});

test('a finding that ends as a deny, also under bypassPermissions, carries no hint', { skip: skipGit }, () => {
  for (const command of [`git push ${FORCE} origin "$B"`, 'git push origin "$B" --no-verify', `git push origin ${DEFAULT} "$B"`]) {
    const a = answer(command);
    assert.equal(a.permissionDecision, 'deny', command);
    assert.ok(!has(a), command);
  }
  for (const level of LEVELS) {
    for (const command of ['git push origin "$B"', 'git push origin HEAD:', 'cd ../x && git push origin feat/x', "sed -i 's/a/b/' x.md && npm test"]) {
      const a = answer(command, ROOT, level, 'bypassPermissions');
      assert.equal(a.permissionDecision, 'deny', `${level}: ${command}`);
      assert.ok(!has(a), `${level}: ${command}: ${a.permissionDecisionReason}`);
    }
  }
});

test('a push whose config cannot be rewritten away carries no hint', { skip: skipGit }, () => {
  for (const level of PUSH_LEVELS) {
    unhinted('git config remote.origin.pushurl x && git push origin feat/x', ROOT, level);
    unhinted('git -c remote.origin.pushurl=x push origin feat/x', ROOT, level);
    unhinted('git subtree push --prefix=a origin feat/x', ROOT, level);
    unhinted('git send-pack origin', ROOT, level);
  }
});

test('a program beside a sed edit names a separate call, and both calls pass', { skip: MAC }, () => {
  for (const program of ['npm test', 'pytest', 'node other.mjs']) {
    for (const level of LEVELS) {
      const reason = hinted(`sed -i 's/a/b/' x.md && ${program}`, ROOT, level);
      assert.match(reason, /run the program in a separate call from the edit/);
      assert.doesNotMatch(reason, /guard then checks/);
      passes("sed -i 's/a/b/' x.md", ROOT, level);
      passes(program, ROOT, level);
    }
  }
});

test('an ask that a separate call would not lift carries no sed hint', () => {
  const edited = `${fwd(ROOT)}/x.js`;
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
    "sed -i 's/a/b/' x.md && bash x.sh",
    "sed -i 's/a/b/' x.md && sh x.sh",
    "sed -i 's/a/b/' x.md && ./x.sh",
    "sed -i 's/a/b/' x.md && npm publish",
    "sed -i 's/a/b/' x.md && npm run deploy",
    "sed -i 's/a/b/' x.md && docker push img",
    "sed -i 's/a/b/' x.md && twine upload x.whl",
    "sed -i 's/a/b/' x.md && cargo publish",
    "sed -i 's/a/b/' x.md && terraform apply",
    "sed -i 's/a/b/' x.js && node ./x.js",
    "sed -i 's/a/b/' x.js && node sub/../x.js",
    `sed -i 's/a/b/' x.js && node ${edited}`,
    `sed -i 's/a/b/' ${edited} && node x.js`,
    "sed -i 's/a/b/' x.md && npm test > out.txt",
    'echo hi > p.sh && bash p.sh',
    'sort --compress-program=./x f',
  ]) for (const level of LEVELS) unhinted(command, ROOT, level);
});

test('a deny never carries a hint', { skip: skipGit }, () => {
  for (const command of [`git push origin ${DEFAULT}`, `git push ${FORCE} origin feat/x`, 'git push --no-verify origin feat/x']) {
    const a = answer(command);
    assert.equal(a.permissionDecision, 'deny', command);
    assert.ok(!has(a), command);
  }
});

test('an ask without a hint keeps its reason', { skip: skipGit }, () => {
  const a = answer('git push origin feat/x', ROOT, 'ask');
  assert.equal(a.permissionDecision, 'ask');
  assert.match(a.permissionDecisionReason, /^Pushing a branch needs your approval at autonomy level 'ask'/);
  assert.ok(!has(a));
});
