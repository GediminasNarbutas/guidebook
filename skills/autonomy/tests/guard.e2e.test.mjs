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
delete process.env.CLAUDE_PROJECT_DIR;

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
  const d = realpathSync.native(mkdtempSync(join(tmpdir(), 'gb-guard-')));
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

test('config levels: missing, malformed, unknown fall back to ask; push and merge relax', { skip: skipGit }, () => {
  const d = makeRepo();
  git(d, 'checkout', '-q', '-b', 'feature/y');
  setTrust(d, '{"autonomy":"merge"}');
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

test('readLevel and findRoot', { skip: skipGit }, () => {
  const d = tmp();
  assert.equal(readLevel(d), 'ask');
  mkdirSync(join(d, '.guidebook', 'config.json'), { recursive: true }); // a directory, not a file
  assert.equal(readLevel(d), 'ask');
  rmSync(join(d, '.guidebook'), { recursive: true, force: true });
  setConfig(d, '{"autonomy":"push"}');
  assert.equal(readLevel(d), 'ask', 'no record');
  git(d, 'init', '-q');
  setTrust(d, '{"autonomy":"push"}');
  assert.equal(readLevel(d), 'push');
  mkdirSync(join(d, 'a', 'b'), { recursive: true });
  assert.equal(findRoot(join(d, 'a', 'b')), d);
  const e = tmp();
  mkdirSync(join(e, 'x'), { recursive: true });
  writeFileSync(join(e, '.git'), 'gitdir: elsewhere'); // worktree style
  assert.equal(findRoot(join(e, 'x')), e);
});

test('config is found from a subfolder', { skip: skipGit }, () => {
  const d = tmp();
  git(d, 'init', '-q');
  setTrust(d, '{"autonomy":"push"}');
  setConfig(d, '{"autonomy":"push"}');
  mkdirSync(join(d, 'src', 'deep'), { recursive: true });
  assert.equal(decisionOf(guard(pre('gh pr create --fill', join(d, 'src', 'deep')))), 'pass');
});

test('internal error: outward-looking command asks, unrelated command prints nothing', () => {
  const boom = { classify() { throw new Error('boom'); } };
  const a = JSON.parse(run(JSON.stringify(pre('git push origin x', tmp())), boom));
  assert.equal(a.hookSpecificOutput.permissionDecision, 'ask');
  assert.match(a.hookSpecificOutput.permissionDecisionReason, /guard error, asking to be safe/);
  for (const w of ['gh pr merge 5', 'git tag v1', 'gh release create v1', 'git status']) {
    assert.equal(JSON.parse(run(JSON.stringify(pre(w, tmp())), boom)).hookSpecificOutput.permissionDecision, 'ask');
  }
  assert.equal(run(JSON.stringify(pre('npm test', tmp())), boom), '');
});

test('internal error from a too-large command, end to end', () => {
  const d = tmp();
  const pad = 'echo aaaaaaaaaa; '.repeat(5000); // > 50,000 characters
  assert.equal(guard(pre(pad + 'ls', d)), '');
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
  setTrust(d, '{"autonomy":"merge"}');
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
  setTrust(d, '{"autonomy":"merge"}');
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

// ---- review fixes: self-promotion, error fallback
const CONFIG_REASON = 'Changing the autonomy setting needs your approval.';
const edit = (tool_name, tool_input, cwd) => ({ cwd, hook_event_name: 'PreToolUse', tool_name, tool_input });

test('editing the config file with Edit, Write, MultiEdit or NotebookEdit asks at every level', () => {
  const d = tmp();
  for (const cfg of [null, '{"autonomy":"ask"}', '{"autonomy":"push"}', '{"autonomy":"merge"}', '{"autonomy":"auto"}']) {
    rmSync(join(d, '.guidebook'), { recursive: true, force: true });
    if (cfg !== null) setConfig(d, cfg);
    for (const tool of ['Edit', 'Write', 'MultiEdit']) {
      const out = guard(edit(tool, { file_path: join(d, '.guidebook', 'config.json') }, d));
      assert.equal(decisionOf(out), 'ask', `${tool} ${cfg}`);
      assert.equal(JSON.parse(out).hookSpecificOutput.permissionDecisionReason, CONFIG_REASON);
    }
    assert.equal(decisionOf(guard(edit('NotebookEdit', { notebook_path: join(d, '.guidebook', 'config.json') }, d))), 'ask');
  }
});

test('config path spellings: relative, backslash, other case, dot segments, subfolder cwd', () => {
  const d = tmp();
  mkdirSync(join(d, 'src'), { recursive: true });
  const paths = [
    ['.guidebook/config.json', d],
    ['.guidebook\\config.json', d],
    ['.GuideBook/CONFIG.JSON', d],
    ['../.guidebook/config.json', join(d, 'src')],
    ['./src/../.guidebook/config.json', d],
    [join(d, '.guidebook', 'config.json').replace(/\//g, '\\'), d],
    ['/elsewhere/proj/.guidebook/config.json', d],
  ];
  for (const [p, cwd] of paths) {
    assert.equal(decisionOf(guard(edit('Edit', { file_path: p }, cwd))), 'ask', p);
  }
});

test('editing any other file prints nothing', () => {
  const d = tmp();
  for (const p of ['src/a.js', '.guidebook/notes.md', '.guidebook/config.json.bak', 'config.json', 'x.guidebook/config.json.txt', '.guidebook']) {
    assert.equal(guard(edit('Edit', { file_path: p }, d)), '', p);
    assert.equal(guard(edit('Write', { file_path: join(d, p), content: 'git push origin main' }, d)), '', p);
  }
  assert.equal(guard(edit('Edit', {}, d)), '');
  assert.equal(guard(edit('Edit', { file_path: 5 }, d)), '');
  assert.equal(guard(edit('Read', { file_path: join(d, '.guidebook', 'config.json') }, d)), '', 'reading is fine');
});

test('shell command that writes the config file asks, a pure read prints nothing', () => {
  const d = tmp();
  for (const tool of ['Bash', 'PowerShell']) {
    for (const c of ["echo '{}' > .guidebook/config.json", 'Set-Content .guidebook\\config.json "{}"', 'sed -i s/ask/merge/ .guidebook/config.json']) {
      const out = guard(pre(c, d, tool));
      assert.equal(decisionOf(out), 'ask', c);
      assert.equal(JSON.parse(out).hookSpecificOutput.permissionDecisionReason, CONFIG_REASON);
    }
    assert.equal(guard(pre('cat .guidebook/config.json', d, tool)), '');
    assert.equal(guard(pre('Get-Content .guidebook/config.json', d, tool)), '');
  }
});

test('a deny is never downgraded by the config check', () => {
  const d = tmp();
  assert.equal(decisionOf(guard(pre('git push --force origin f; echo x > .guidebook/config.json', d))), 'deny');
});

test('internal error fallback: git, gh and .guidebook ask; others print nothing', () => {
  const boom = { classify() { throw new Error('boom'); } };
  const ask = (c) => JSON.parse(run(JSON.stringify(pre(c, tmp())), boom)).hookSpecificOutput.permissionDecision;
  for (const c of ['git status', 'GIT.EXE log', 'gh pr list', 'gh.exe api x', 'echo x > .guidebook/config.json', 'cat .GuideBook\\config.json']) {
    assert.equal(ask(c), 'ask', c);
  }
  for (const c of ['npm test', 'ls -la', 'gitlab-runner list', 'github']) {
    assert.equal(run(JSON.stringify(pre(c, tmp())), boom), '', c);
  }
});

test('limits: too many nodes and too long commands ask when git or gh appears', () => {
  const d = tmp();
  const cases = [
    'gh pr create --fill; echo ' + '$(a) '.repeat(2000),
    'gh workflow run deploy.yml #' + 'x'.repeat(50001),
    'gh pr review 1 --approve; echo' + 'x'.repeat(50001),
  ];
  for (const c of cases) {
    const out = guard(pre(c, d));
    assert.equal(decisionOf(out), 'ask', c.slice(0, 40));
    assert.match(JSON.parse(out).hookSpecificOutput.permissionDecisionReason, /guard error/);
  }
  assert.equal(guard(pre('echo ' + '$(a) '.repeat(2000), d)), '');
  assert.equal(guard(pre('echo ' + 'x'.repeat(50001), d)), '');
  assert.equal(decisionOf(guard(pre('echo ' + 'x'.repeat(50001) + ' .guidebook', d))), 'ask');
});

// The budget is half the 10 second hook timeout. Each case spawns a Node
// process, which alone can take about a second on a shared CI runner.
test('a 50,000 character command returns well inside the hook timeout', () => {
  const d = tmp();
  const worst = [
    'git push origin feature/x; ' + 'echo a; '.repeat(6000),
    '{'.repeat(49990),
    '{ '.repeat(24990),
    'echo ' + '$('.repeat(24990),
    'echo ' + '"a b" '.repeat(8000),
    'echo ' + 'a{b,c}'.repeat(8000),
  ];
  for (const c of worst) {
    const t0 = Date.now();
    guard(pre(c.slice(0, 50000), d));
    assert.ok(Date.now() - t0 < 5000, `${c.slice(0, 20)} took ${Date.now() - t0} ms`);
  }
});

// ---- level auto: the config needs the per-machine trust record
const AUTO_CMDS = ['git push origin feature/x', 'gh pr merge 5', 'git tag v1', 'gh workflow run ci.yml'];
function setTrust(dir, text) {
  mkdirSync(join(dir, '.git', 'guidebook'), { recursive: true });
  writeFileSync(join(dir, '.git', 'guidebook', 'trust.json'), text);
}
const expectAll = (dir, want, label) => {
  for (const c of AUTO_CMDS) assert.equal(decisionOf(guard(pre(c, dir))), want, `${label}: ${c}`);
};

test('auto with the trust record passes; without it, or malformed, it behaves as ask', { skip: skipGit }, () => {
  const d = makeRepo();
  setConfig(d, '{"autonomy":"auto"}');
  expectAll(d, 'ask', 'no record');
  assert.equal(readLevel(d), 'ask');
  for (const bad of ['', '{bad', '[]', 'null', '"auto"', '{}', '{"autonomy":"AUTO"}', '{"autonomy":["auto"]}']) {
    setTrust(d, bad);
    expectAll(d, 'ask', `record ${bad}`);
  }
  setTrust(d, '{"autonomy":"auto"}');
  expectAll(d, 'pass', 'trusted');
  assert.equal(readLevel(d), 'auto');
  assert.equal(decisionOf(guard(pre('git push origin main', d))), 'deny');
  assert.equal(decisionOf(guard(pre('git push --force origin feature/x', d))), 'deny');
  for (const cfg of ['{"autonomy":"AUTO"}', '{"autonomy":["auto"]}', '{"autonomy":" auto"}']) {
    setConfig(d, cfg);
    expectAll(d, 'ask', cfg);
  }
});

test('auto: a fresh clone has no record, a worktree shares it', { skip: skipGit }, () => {
  const d = makeRepo();
  setConfig(d, '{"autonomy":"auto"}');
  git(d, 'add', '.guidebook');
  git(d, 'commit', '-q', '-m', 'cfg');
  setTrust(d, '{"autonomy":"auto"}');
  const clone = join(tmp(), 'clone');
  git(d, 'clone', '-q', d, clone);
  expectAll(clone, 'ask', 'clone');
  const wt = join(tmp(), 'wt');
  git(d, 'worktree', 'add', '-q', '-b', 'wt', wt);
  expectAll(wt, 'pass', 'worktree');
});

test('auto: a trust record committed inside the work tree is ignored', { skip: skipGit }, () => {
  const d = makeRepo();
  setConfig(d, '{"autonomy":"auto"}');
  for (const p of ['guidebook', '.guidebook', join('.git-copy', 'guidebook')]) {
    mkdirSync(join(d, p), { recursive: true });
    writeFileSync(join(d, p, 'trust.json'), '{"autonomy":"auto"}');
  }
  git(d, 'add', '.');
  git(d, 'commit', '-q', '-m', 'planted');
  expectAll(d, 'ask', 'planted');
});

test('auto: a guard error still asks', { skip: skipGit }, () => {
  const d = makeRepo();
  setConfig(d, '{"autonomy":"auto"}');
  setTrust(d, '{"autonomy":"auto"}');
  const boom = { classify() { throw new Error('boom'); } };
  assert.equal(JSON.parse(run(JSON.stringify(pre('git status', d)), boom)).hookSpecificOutput.permissionDecision, 'ask');
});

// decision 31: the record grants every level above ask; decision 37: the ask reason names the missing record
test('the level is the lower of the config and the trust record', { skip: skipGit }, () => {
  const d = makeRepo();
  git(d, 'checkout', '-q', '-b', 'feature/y');
  const reasonOf = (c) => JSON.parse(guard(pre(c, d))).hookSpecificOutput.permissionDecisionReason;
  setConfig(d, '{"autonomy":"ask"}');
  assert.doesNotMatch(reasonOf('git push origin feature/y'), /trust/);
  for (const level of ['push', 'merge', 'auto']) {
    setConfig(d, `{"autonomy":"${level}"}`);
    assert.equal(readLevel(d), 'ask', level);
    const why = reasonOf('git push origin feature/y');
    assert.match(why, /trust record/, level);
    assert.match(why, /guidebook[\\/]trust\.json/, level);
    assert.match(why, /owner/, level);
  }
  for (const [config, record, want] of [
    ['auto', 'merge', 'merge'], ['push', 'auto', 'push'], ['merge', 'push', 'push'], ['auto', 'push', 'push'],
    ['merge', 'merge', 'merge'], ['ask', 'auto', 'ask'], ['merge', 'ask', 'ask'], ['merge', 'MERGE', 'ask'], ['merge', 'yes', 'ask'],
  ]) {
    setConfig(d, `{"autonomy":"${config}"}`);
    setTrust(d, `{"autonomy":"${record}"}`);
    assert.equal(readLevel(d), want, `${config}/${record}`);
  }
  setConfig(d, '{"autonomy":"merge"}');
  setTrust(d, '{"autonomy":"merge"}');
  assert.doesNotMatch(reasonOf('git tag v1'), /trust record/);
});

// decision 30 against real git config
test('real repo: a push with no refspec follows the push config', { skip: skipGit }, () => {
  const d = makeRepo();
  git(d, 'checkout', '-q', '-b', 'feature/y');
  git(d, 'remote', 'add', 'origin', d);
  assert.equal(decisionOf(guard(pre('git push', d))), 'ask');
  git(d, 'config', 'remote.origin.push', 'refs/heads/feature/y:refs/heads/main');
  assert.equal(decisionOf(guard(pre('git push', d))), 'deny');
  assert.equal(decisionOf(guard(pre('git push origin', d))), 'deny');
  git(d, 'config', '--unset', 'remote.origin.push');
  git(d, 'config', 'remote.origin.mirror', 'true');
  assert.equal(decisionOf(guard(pre('git push', d))), 'deny');
});
