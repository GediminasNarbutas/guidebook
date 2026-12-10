// Approval suggestions: request/done/mute modes against real git repos in os.tmpdir(), injected clock.
import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdtempSync, mkdirSync, writeFileSync, readFileSync, readdirSync, existsSync, rmSync, realpathSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { handle } from '../approvals.mjs';

const SCRIPT = join(dirname(fileURLToPath(import.meta.url)), '..', 'approvals.mjs');
const made = [];
after(() => { for (const d of made) rmSync(d, { recursive: true, force: true }); });

const git = (cwd, ...args) => {
  const r = spawnSync('git', args, { cwd, encoding: 'utf8' });
  assert.equal(r.status, 0, r.stderr);
  return r.stdout;
};
function project(config) {
  const dir = realpathSync(mkdtempSync(join(tmpdir(), 'gb-appr-')));
  made.push(dir);
  git(dir, 'init', '-q');
  if (config !== undefined) {
    mkdirSync(join(dir, '.guidebook'));
    writeFileSync(join(dir, '.guidebook', 'config.json'), typeof config === 'string' ? config : JSON.stringify(config));
  }
  return dir;
}
const stateFile = (dir) => join(dir, '.git', 'guidebook', 'approvals.json');
const state = (dir) => JSON.parse(readFileSync(stateFile(dir), 'utf8'));

let clock = 1_000_000;
const now = () => clock;
const MIN = 60_000;

const sugg = (rule, tool = 'Bash') => [{ type: 'addRules', behavior: 'allow', destination: 'localSettings', rules: [{ toolName: tool, ruleContent: rule }] }];
function ev(dir, tool, tool_input, extra = {}) {
  return JSON.stringify({ cwd: dir, tool_name: tool, tool_input, ...extra });
}
const bash = (dir, command, extra) => ev(dir, 'Bash', { command }, extra);
const done = (dir, raw, extra = {}) => handle('done', raw, { now, ...extra });
// one approved cycle: request, then done with the same input
function approve(dir, raw) {
  assert.equal(handle('request', raw, { now }), '');
  return handle('done', raw, { now });
}
const KEY = 'Bash(npm test *)';
const npm = (dir) => bash(dir, 'npm test --silent', { permission_suggestions: sugg('npm test *') });

test('request records a pending hash and no raw input; prints nothing', () => {
  const dir = project();
  const out = handle('request', bash(dir, 'npm test --silent SECRETWORD', { permission_suggestions: sugg('npm test *') }), { now });
  assert.equal(out, '');
  const st = state(dir);
  assert.match(st.pending[KEY].hash, /^[0-9a-f]{64}$/);
  assert.equal(st.pending[KEY].at, clock);
  assert.ok(!readFileSync(stateFile(dir), 'utf8').includes('SECRETWORD'));
});

test('a matching done raises the count by 1 and clears the pending entry', () => {
  const dir = project();
  const raw = npm(dir);
  approve(dir, raw);
  const st = state(dir);
  assert.equal(st.counts[KEY], 1);
  assert.deepEqual(st.pending, {});
});

test('a non-matching done changes nothing', () => {
  const dir = project();
  handle('request', npm(dir), { now });
  const before = readFileSync(stateFile(dir), 'utf8');
  assert.equal(done(dir, bash(dir, 'ls -la')), '');
  assert.equal(readFileSync(stateFile(dir), 'utf8'), before);
});

test('key comes from the first allow addRules entry', () => {
  const dir = project();
  const raw = bash(dir, 'foo bar baz', {
    permission_suggestions: [
      { type: 'setMode', mode: 'acceptEdits' },
      { type: 'addRules', behavior: 'deny', rules: [{ toolName: 'Bash', ruleContent: 'nope' }] },
      ...sugg('foo bar *'),
      ...sugg('other *'),
    ],
  });
  handle('request', raw, { now });
  assert.deepEqual(Object.keys(state(dir).pending), ['Bash(foo bar *)']);
});

test('fallback keys: Bash, PowerShell, Edit, Write', () => {
  const dir = project();
  const cases = [
    [bash(dir, 'npm run build --prod'), 'Bash(npm run *)'],
    [ev(dir, 'PowerShell', { command: 'Get-ChildItem -Recurse x' }), 'PowerShell(Get-ChildItem -Recurse *)'],
    [ev(dir, 'Edit', { file_path: join(dir, 'src', 'lib', 'a.js') }), 'Edit src/lib'],
    [ev(dir, 'Write', { file_path: join(dir, 'b.txt') }), 'Write .'],
  ];
  for (const [raw, key] of cases) {
    handle('request', raw, { now });
    assert.ok(key in state(dir).pending, `${key} in ${JSON.stringify(state(dir).pending)}`);
  }
});

test('a pending entry past 10 minutes resets the count', () => {
  const dir = project();
  const raw = npm(dir);
  approve(dir, raw);
  approve(dir, raw);
  assert.equal(state(dir).counts[KEY], 2);
  handle('request', raw, { now });
  clock += 11 * MIN;
  assert.equal(done(dir, raw), '');
  assert.equal(state(dir).counts[KEY], 0);
  assert.deepEqual(state(dir).pending, {});
});

test('a second request for the same key while one is pending resets the count', () => {
  const dir = project();
  const raw = npm(dir);
  approve(dir, raw);
  approve(dir, raw);
  handle('request', raw, { now });
  handle('request', bash(dir, 'npm test other', { permission_suggestions: sugg('npm test *') }), { now });
  assert.equal(state(dir).counts[KEY], 0);
  assert.ok(state(dir).pending[KEY]);
});

test('a stale pending entry of another key is swept as a denial on the next request', () => {
  const dir = project();
  const raw = npm(dir);
  approve(dir, raw);
  handle('request', raw, { now });
  clock += 11 * MIN;
  handle('request', bash(dir, 'ls x', { permission_suggestions: sugg('ls *') }), { now });
  assert.equal(state(dir).counts[KEY], 0);
  assert.ok(!(KEY in state(dir).pending));
});

test('context is printed at N and 2N and not at N+1', () => {
  const dir = project();
  const raw = npm(dir);
  const outs = [];
  for (let i = 1; i <= 21; i++) outs.push(approve(dir, raw));
  outs.forEach((o, i) => {
    const n = i + 1;
    if (n === 10 || n === 20) assert.notEqual(o, '', `output at ${n}`);
    else assert.equal(o, '', `no output at ${n}`);
  });
  const j = JSON.parse(outs[9]);
  assert.deepEqual(Object.keys(j), ['hookSpecificOutput']);
  assert.equal(j.hookSpecificOutput.hookEventName, 'PostToolUse');
  const text = j.hookSpecificOutput.additionalContext;
  assert.match(text, /10 times/);
  assert.ok(text.includes(KEY));
  assert.ok(text.includes(`"${KEY}"`), 'rule line quoted');
  assert.ok(text.includes('.claude/settings.local.json') && text.includes('permissions.allow'));
  for (const b of ["I'll pick 'don't ask again' next time", 'Show me the line to paste', 'Not now', 'Never suggest for this']) {
    assert.ok(text.includes(b), b);
  }
  assert.match(text, /approvals\.mjs" mute "Bash\(npm test \*\)"/);
  assert.ok(text.includes(SCRIPT), 'absolute script path');
  assert.ok(!text.includes('\r'));
});

test('a subagent approval tells the subagent to pass the suggestion up', () => {
  const dir = project({ approvalSuggest: 1 });
  const raw = bash(dir, 'npm test --silent', { agent_id: 'a1', permission_suggestions: sugg('npm test *') });
  handle('request', raw, { now });
  const withAgent = JSON.parse(done(dir, raw)).hookSpecificOutput.additionalContext;
  assert.match(withAgent, /report/);
  assert.match(withAgent, /do not ask the owner/i);
});

test('the Edit and Write fallback key offers the dialog only, no line to paste', () => {
  const dir = project({ approvalSuggest: 1 });
  const raw = ev(dir, 'Edit', { file_path: join(dir, 'src', 'a.js') });
  const text = JSON.parse(approve(dir, raw)).hookSpecificOutput.additionalContext;
  assert.match(text, /no line to paste/i);
  assert.ok(!text.includes('permissions.allow'));
});

test('approvalSuggest 3 triggers at 3', () => {
  const dir = project({ approvalSuggest: 3 });
  const raw = npm(dir);
  assert.equal(approve(dir, raw), '');
  assert.equal(approve(dir, raw), '');
  assert.notEqual(approve(dir, raw), '');
});

test('approvalSuggest 0 records nothing and prints nothing', () => {
  const dir = project({ approvalSuggest: 0 });
  const raw = npm(dir);
  assert.equal(handle('request', raw, { now }), '');
  assert.equal(handle('done', raw, { now }), '');
  assert.ok(!existsSync(stateFile(dir)));
});

test('a bad approvalSuggest value reads as 10', () => {
  for (const bad of ['x', -1, 2.5, '3', null, true, [3], {}]) {
    const dir = project({ approvalSuggest: bad });
    const raw = npm(dir);
    const outs = [];
    for (let i = 0; i < 10; i++) outs.push(approve(dir, raw));
    assert.deepEqual(outs.slice(0, 9).filter(Boolean), [], `silent before 10 for ${JSON.stringify(bad)}`);
    assert.notEqual(outs[9], '', `prints at 10 for ${JSON.stringify(bad)}`);
  }
  const dir = project('{not json');
  const raw = npm(dir);
  for (let i = 0; i < 9; i++) assert.equal(approve(dir, raw), '');
  assert.notEqual(approve(dir, raw), '');
});

test('a muted key counts but prints nothing', () => {
  const dir = project({ approvalSuggest: 2 });
  const raw = npm(dir);
  handle('mute', '', { arg: KEY, cwd: dir });
  for (let i = 0; i < 4; i++) assert.equal(approve(dir, raw), '');
  assert.equal(state(dir).counts[KEY], 4);
});

test('mute adds the key once and prints nothing', () => {
  const dir = project();
  assert.equal(handle('mute', '', { arg: KEY, cwd: dir }), '');
  handle('mute', '', { arg: KEY, cwd: dir });
  assert.deepEqual(state(dir).muted, [KEY]);
});

test('malformed and missing state files read as empty and are repaired on the next write', () => {
  const dir = project();
  mkdirSync(join(dir, '.git', 'guidebook'), { recursive: true });
  for (const junk of ['{oops', '[]', '"x"', '{"counts":5,"pending":"a","muted":{}}', '']) {
    writeFileSync(stateFile(dir), junk);
    approve(dir, npm(dir));
    assert.equal(state(dir).counts[KEY], 1, `repaired from ${junk}`);
    assert.deepEqual(state(dir).muted, []);
  }
});

test('a hostile state file is cleaned on read', () => {
  const dir = project();
  mkdirSync(join(dir, '.git', 'guidebook'), { recursive: true });
  writeFileSync(stateFile(dir), '{"counts":{"__proto__":5,"a":"x","b":-1,"Bash(npm test *)":2},"pending":{"p":{"hash":"zz","at":1}},"muted":[1,"m"]}');
  approve(dir, npm(dir));
  const st = state(dir);
  assert.equal(st.counts[KEY], 3);
  assert.equal(st.counts.a, undefined);
  assert.equal(st.counts.b, undefined);
  assert.deepEqual(st.pending, {});
  assert.deepEqual(st.muted, ['m']);
  assert.equal(Object.getPrototypeOf(JSON.parse('{}')).polluted, undefined);
});

test('outside a git repository every mode prints nothing and writes nothing', () => {
  const dir = realpathSync(mkdtempSync(join(tmpdir(), 'gb-appr-nogit-')));
  made.push(dir);
  const raw = npm(dir);
  assert.equal(handle('request', raw, { now }), '');
  assert.equal(handle('done', raw, { now }), '');
  assert.equal(handle('mute', '', { arg: KEY, cwd: dir }), '');
  assert.deepEqual(readdirSync(dir), []);
  for (const mode of ['request', 'done', 'mute']) {
    const r = spawnSync(process.execPath, [SCRIPT, mode, KEY], { cwd: dir, input: raw, encoding: 'utf8' });
    assert.equal(r.status, 0);
    assert.equal(r.stdout, '');
  }
  assert.deepEqual(readdirSync(dir), []);
});

test('two worktrees share one state file', () => {
  const dir = project();
  git(dir, '-c', 'user.name=t', '-c', 'user.email=t@t', 'commit', '-q', '--allow-empty', '-m', 'init');
  const wt = join(dir, '..', `${dir.split(/[\\/]/).pop()}-wt`);
  git(dir, 'worktree', 'add', '-q', '-b', 'wt', wt);
  made.push(wt);
  const inMain = bash(dir, 'npm test a', { permission_suggestions: sugg('npm test *') });
  handle('request', inMain, { now });
  const inWt = JSON.stringify({ ...JSON.parse(inMain), cwd: wt });
  handle('done', inWt, { now });
  assert.equal(state(dir).counts[KEY], 1);
  assert.ok(!existsSync(join(wt, '.git', 'guidebook')));
});

test('a command the guard asks about or blocks is not recorded', () => {
  const dir = project();
  const cmds = ['git push origin feat/x', 'git push origin main', 'git push --force', 'git tag v1', 'gh pr merge 3',
    'git commit --no-verify -m x', 'echo hi > .guidebook/config.json'];
  for (const c of cmds) {
    assert.equal(handle('request', bash(dir, c, { permission_suggestions: sugg('x *') }), { now }), '');
    assert.equal(done(dir, bash(dir, c)), '');
  }
  assert.ok(!existsSync(stateFile(dir)), 'nothing written');
  const cfg = ev(dir, 'Write', { file_path: join(dir, '.guidebook', 'config.json') });
  handle('request', cfg, { now });
  assert.ok(!existsSync(stateFile(dir)));
});

test('a key with a newline, quote, backtick or shell character is cleaned', () => {
  const dir = project();
  const raw = bash(dir, 'x', { permission_suggestions: sugg('evil "q" `b` $(x) \\ \nline; rm -rf *') });
  handle('request', raw, { now });
  const [key] = Object.keys(state(dir).pending);
  assert.ok(!/["'`$\\\n\r;|&<>!]/.test(key), key);
  assert.ok(key.length <= 80);
  const long = bash(dir, 'x', { permission_suggestions: sugg('a'.repeat(300)) });
  handle('request', long, { now });
  assert.ok(Object.keys(state(dir).pending).every((k) => k.length <= 80));
});

test('no mode prints a permission decision; the state holds no command text beyond the key', () => {
  const dir = project({ approvalSuggest: 1 });
  const raw = bash(dir, 'npm test --token=hunter2hunter2', { permission_suggestions: sugg('npm test *') });
  const outs = [handle('request', raw, { now }), handle('done', raw, { now }), handle('mute', '', { arg: KEY, cwd: dir })];
  assert.equal(outs[0], '');
  for (const o of outs) assert.ok(!/decision|updatedPermissions|permissionDecision/i.test(o), o);
  const saved = readFileSync(stateFile(dir), 'utf8');
  assert.ok(!saved.includes('hunter2'));
  assert.ok(!saved.includes('--token'));
});

test('the entry point exits 0 on garbage and writes the state file with the real clock', () => {
  const dir = project();
  for (const input of ['', 'not json', '{"tool_name":5}', 'null']) {
    const r = spawnSync(process.execPath, [SCRIPT, 'request'], { cwd: dir, input, encoding: 'utf8' });
    assert.equal(r.status, 0);
    assert.equal(r.stdout, '');
  }
  const raw = npm(dir);
  const run = (mode) => spawnSync(process.execPath, [SCRIPT, mode], { cwd: dir, input: raw, encoding: 'utf8' });
  assert.equal(run('request').stdout, '');
  assert.equal(run('done').status, 0);
  assert.equal(state(dir).counts[KEY], 1);
  const m = spawnSync(process.execPath, [SCRIPT, 'mute', KEY], { cwd: dir, encoding: 'utf8' });
  assert.equal(m.status, 0);
  assert.deepEqual(state(dir).muted, [KEY]);
  assert.ok(!readFileSync(stateFile(dir), 'utf8').includes('\r'));
});
