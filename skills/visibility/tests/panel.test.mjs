import assert from 'node:assert/strict';
import { execFileSync, spawn } from 'node:child_process';
import fs from 'node:fs';
import http from 'node:http';
import net from 'node:net';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import { planFacts } from '../../context-keeper/position.mjs';
import { SAFE_GIT_ARGS } from '../../setup/detect.mjs';
import { assets, defaultRun, guard, render, serve, state } from '../panel.mjs';
import { cleanup, makeProject, worktreeOf, write } from './fixtures.mjs';

test.after(cleanup);

const HERE = path.dirname(fileURLToPath(import.meta.url));
const PANEL = path.join(HERE, '..', 'panel.mjs');
const PLUGIN = path.resolve(HERE, '..', '..', '..');
const PLAN = 'docs/plans/app.plan.md';
const PLUGIN_VERSION = JSON.parse(fs.readFileSync(path.join(PLUGIN, '.claude-plugin', 'plugin.json'), 'utf8')).version;
const same = (a, b) => fs.realpathSync(a) === fs.realpathSync(b);
const count = (text, needle) => text.split(needle).length - 1;

const PLUGIN_LIST = 'Installed plugins:\n\n  ❯ ecc@ecc\n    Version: 9.8.7\n    Scope: user\n    Status: ✔ enabled\n\n  ❯ guidebook@guidebook\n    Version: 0.0.1\n    Status: ✔ enabled\n';
const PRS = JSON.stringify([{ number: 7, title: 'Add the panel', headRefName: 'other', isDraft: false }]);
const RUNS = JSON.stringify([{ name: 'ci', status: 'completed', conclusion: 'success', headBranch: 'other' }]);

// A run double: git goes to the real git, gh and claude are answered here. Records every call.
function fakeRun({ gh = 'ok', ghOnly = null } = {}) {
  const calls = [];
  const run = (cmd, args, cwd) => {
    calls.push({ cmd, args, cwd });
    if (cmd === 'claude') return PLUGIN_LIST;
    if (cmd === 'gh') {
      if (gh !== 'ok') return null;
      if (args[0] === 'auth') return 'Logged in\n';
      if (args[0] === 'pr') return PRS;
      if (args[0] === 'run') return RUNS;
      return null;
    }
    return ghOnly ? ghOnly(cmd, args, cwd) : defaultRun(cmd, args, cwd);
  };
  run.calls = calls;
  return run;
}

const T0 = 1_000_000;
const get = (port, route = '/', headers = {}, method = 'GET') => new Promise((resolve, reject) => {
  const req = http.request({ host: '127.0.0.1', port, path: route, method, headers, setHost: !('Host' in headers) }, (res) => {
    let body = '';
    res.on('data', (d) => { body += d; });
    res.on('end', () => resolve({ status: res.statusCode, headers: res.headers, body }));
  });
  req.on('error', reject);
  req.end();
});
const closed = (s) => new Promise((resolve) => s.server.close(resolve));

const tail2 = (p) => p.split(/[\\/]+/).filter(Boolean).slice(-2).join('/');
test('state of two worktrees: path, branch, clean or dirty, ahead and behind', () => {
  const root = makeProject('two-worktrees');
  const s = state(root, fakeRun(), () => T0);
  assert.equal(s.worktrees.length, 2);
  const main = s.worktrees.find((w) => w.branch === 'main');
  const other = s.worktrees.find((w) => w.branch === 'other');
  // only the last two path segments leave the machine's process: no home folder or user name
  assert.equal(main.path, tail2(root));
  assert.equal(other.path, tail2(worktreeOf(root)));
  assert.equal(main.dirty, false);
  assert.deepEqual([main.ahead, main.behind], [0, 0]);
  assert.deepEqual([other.ahead, other.behind], [1, 0]);
  write(worktreeOf(root), 'scratch.txt', 'x');
  const after = state(root, fakeRun(), () => T0).worktrees.find((w) => w.branch === 'other');
  assert.equal(after.dirty, true);
});

test('plan position per worktree equals planFacts; the differs flag and rule sync', () => {
  const root = makeProject('two-worktrees');
  const s = state(root, fakeRun(), () => T0);
  const main = s.worktrees.find((w) => w.branch === 'main');
  const other = s.worktrees.find((w) => w.branch === 'other');
  assert.deepEqual(main.plan, planFacts(fs.readFileSync(path.join(root, PLAN), 'utf8')));
  assert.deepEqual(other.plan, planFacts(fs.readFileSync(path.join(worktreeOf(root), PLAN), 'utf8')));
  assert.equal(main.differs, false);
  assert.equal(other.differs, true);
  assert.deepEqual(main.rules, { block: 'same', config: 'same' });
  assert.deepEqual(other.rules, { block: 'differs', config: 'same' });
});

test('artifact state carries the address', () => {
  const root = makeProject('two-worktrees');
  write(root, '.guidebook/artifacts.json', JSON.stringify({ [PLAN]: { slug: 's1', url: 'https://example.invalid/a/s1' } }));
  const a = state(root, fakeRun(), () => T0).artifacts;
  assert.equal(a.length, 1);
  assert.equal(a[0].plan, PLAN);
  assert.equal(a[0].url, 'https://example.invalid/a/s1');
  assert.ok(['page stale', 'unpublished', 'behind', 'unverified', 'current'].includes(a[0].state));
});

test('the map version and the installed versions each appear once', () => {
  const root = makeProject('two-worktrees');
  write(root, 'docs/plans/harness.plan.md', `# Harness\n\n> Plugin: 7.7.7 | Input hash: \`${'a'.repeat(64)}\`\n`);
  const s = state(root, fakeRun(), () => T0);
  assert.equal(s.map.pluginVersion, '7.7.7');
  assert.equal(s.versions.guidebook, PLUGIN_VERSION);
  assert.equal(s.versions.ecc, '9.8.7');
  const text = JSON.stringify(s);
  assert.equal(count(text, '7.7.7'), 1);
  assert.equal(count(text, '9.8.7'), 1);
  assert.equal(count(text, `"${PLUGIN_VERSION}"`), 1);
});

test('state from the light fixture is served with 200', async () => {
  const root = makeProject('light');
  const s = await serve(root, { port: 0, run: fakeRun(), now: () => T0 });
  try {
    const res = await get(s.port, '/state');
    assert.equal(res.status, 200);
    const body = JSON.parse(res.body);
    assert.ok(Array.isArray(body.state.worktrees));
    const full = root.replace(/\\/g, '/');
    assert.ok(!res.body.replace(/\\\\/g, '/').includes(full), 'the full worktree path is not sent');
    assert.equal((await get(s.port, '/')).status, 200);
  } finally {
    await closed(s);
  }
});

test('gh absent or logged out gives empty pull requests and CI with a reason, no error', () => {
  const root = makeProject('two-worktrees');
  const s = state(root, fakeRun({ gh: 'absent' }), () => T0);
  assert.deepEqual(s.pulls, []);
  assert.deepEqual(s.ci, []);
  assert.equal(s.gh.available, false);
  assert.match(s.gh.reason, /\S/);
  const ok = state(root, fakeRun(), () => T0);
  assert.equal(ok.gh.available, true);
  assert.equal(ok.pulls[0].title, 'Add the panel');
  assert.equal(ok.ci[0].conclusion, 'success');
});

test('every gh call is on the fixed read-only list; every command is an argument array', () => {
  const root = makeProject('two-worktrees');
  const run = fakeRun();
  state(root, run, () => T0);
  const gh = run.calls.filter((c) => c.cmd === 'gh').map((c) => c.args);
  assert.ok(gh.length >= 3);
  for (const a of gh) {
    const ok = (a.length === 2 && a[0] === 'auth' && a[1] === 'status')
      || (a[0] === 'pr' && a[1] === 'list' && a[2] === '--json')
      || (a[0] === 'run' && a[1] === 'list' && a[2] === '--json');
    assert.ok(ok, `unexpected gh call: ${a.join(' ')}`);
  }
  for (const c of run.calls) {
    assert.ok(['git', 'gh', 'claude'].includes(c.cmd), c.cmd);
    assert.ok(Array.isArray(c.args) && c.args.every((x) => typeof x === 'string'));
    if (c.cmd === 'git') assert.deepEqual(c.args.slice(0, SAFE_GIT_ARGS.length), SAFE_GIT_ARGS);
  }
});

test('gh answers are reused for 60 seconds', () => {
  const root = makeProject('two-worktrees');
  const run = fakeRun();
  const ghCalls = () => run.calls.filter((c) => c.cmd === 'gh').length;
  state(root, run, () => T0);
  const first = ghCalls();
  state(root, run, () => T0 + 59_000);
  assert.equal(ghCalls(), first);
  state(root, run, () => T0 + 61_000);
  assert.equal(ghCalls(), first * 2);
});

test('Host: loopback names on any port pass', () => {
  for (const host of ['127.0.0.1:4519', 'localhost:9999', '[::1]:1', 'localhost', '127.0.0.1']) {
    assert.equal(guard({ host }, 'GET'), null, host);
  }
});

test('Host: missing, foreign and look-alike names get 403', () => {
  for (const host of [undefined, '', 'evil.example', '127.0.0.1.evil.example', 'localhost.evil.example:80', 'evil.example:4519', '127.0.0.1:abc', '0.0.0.0:4519']) {
    assert.equal(guard({ host }, 'GET'), 403, String(host));
  }
});

test('Origin: loopback names pass, anything else gets 403', () => {
  const host = '127.0.0.1:4519';
  for (const origin of ['http://127.0.0.1:4519', 'http://localhost:9999', 'http://[::1]:1']) {
    assert.equal(guard({ host, origin }, 'GET'), null, origin);
  }
  for (const origin of ['http://evil.example', 'https://evil.example:4519', 'null', 'http://127.0.0.1.evil.example', 'file://', 'not a url']) {
    assert.equal(guard({ host, origin }, 'GET'), 403, origin);
  }
});

test('methods other than GET get 405', () => {
  for (const method of ['POST', 'PUT', 'DELETE', 'OPTIONS', 'PATCH', 'HEAD']) {
    assert.equal(guard({ host: '127.0.0.1:1' }, method), 405, method);
  }
});

test('the server refuses over HTTP: foreign Host and Origin 403, other methods 405, unknown route 404', async () => {
  const root = makeProject('light');
  const s = await serve(root, { port: 0, run: fakeRun(), now: () => T0 });
  try {
    assert.equal((await get(s.port, '/', { Host: 'evil.example' })).status, 403);
    assert.equal((await get(s.port, '/', { Host: `127.0.0.1.evil.example:${s.port}` })).status, 403);
    assert.equal((await get(s.port, '/state', { Origin: 'http://evil.example' })).status, 403);
    assert.equal((await get(s.port, '/state', { Origin: `http://localhost:${s.port}` })).status, 200);
    for (const method of ['POST', 'PUT', 'DELETE', 'OPTIONS']) {
      const res = await get(s.port, '/state', {}, method);
      assert.equal(res.status, 405, method);
      assert.equal(res.headers.allow, 'GET');
    }
    assert.equal((await get(s.port, '/nope')).status, 404);
  } finally {
    await closed(s);
  }
});

test('a branch name and a pull request title with markup are escaped', () => {
  const evil = '<img src=x onerror=alert(1)>"\'&';
  const html = render({
    default: 'main',
    worktrees: [{ path: '/w', branch: evil, dirty: false, ahead: 0, behind: 0, plan: { milestone: 'M0', task: evil }, differs: false, rules: { block: 'same', config: 'same' } }],
    artifacts: [{ plan: evil, state: 'current', url: 'https://example.invalid/a' }],
    pulls: [{ number: 1, title: evil, headRefName: evil }],
    ci: [{ name: evil, status: 'completed', conclusion: 'success', headBranch: evil }],
    gh: { available: true },
    map: { pluginVersion: evil },
    versions: { guidebook: '1', ecc: evil },
  });
  assert.ok(!html.includes('<img'));
  assert.ok(html.includes('&lt;img src=x onerror=alert(1)&gt;'));
  assert.ok(html.includes('&quot;&#39;&amp;'));
});

test('plan position is cut to 120 characters with the full text escaped in title; path shows two segments', () => {
  const long = `<b>${'x'.repeat(200)}`;
  const html = render({ worktrees: [{ path: 'C:\\a\\b\\c\\wt', branch: 'b', dirty: false, ahead: 0, behind: 0, plan: { milestone: 'M1', task: long }, differs: false, rules: { block: 'same', config: 'same' } }] });
  assert.ok(html.includes(`title="&lt;b&gt;${'x'.repeat(200)}"`));
  assert.ok(html.includes(`M1: &lt;b&gt;${'x'.repeat(116)}\u2026</span>`));
  assert.ok(html.includes('<code>c/wt</code>'));
  assert.ok(!html.includes('C:\\a'));
  assert.ok(!html.includes('<b>'));
});

test('markup also stays escaped through the server route', async () => {
  const root = makeProject('two-worktrees');
  const evil = '<script>alert(1)</script>';
  const run = fakeRun();
  const fake = (cmd, args, cwd) => (cmd === 'gh' && args[0] === 'pr' ? JSON.stringify([{ number: 2, title: evil, headRefName: 'other' }]) : run(cmd, args, cwd));
  const s = await serve(root, { port: 0, run: fake, now: () => T0 });
  try {
    const { html } = JSON.parse((await get(s.port, '/state')).body);
    assert.ok(!html.includes('<script'));
    assert.ok(html.includes('&lt;script&gt;alert(1)&lt;/script&gt;'));
    assert.ok(!(await get(s.port, '/')).body.includes(evil));
  } finally {
    await closed(s);
  }
});

test('the content security policy names no other host', async () => {
  const root = makeProject('light');
  const s = await serve(root, { port: 0, run: fakeRun(), now: () => T0 });
  try {
    for (const route of ['/', '/state', '/panel.js', '/panel.css']) {
      const csp = (await get(s.port, route)).headers['content-security-policy'];
      assert.ok(csp, route);
      assert.ok(!/[a-z]+:\/\/|\*|\bunsafe-|\bdata:|\d+\.\d+|\blocalhost\b/i.test(csp), csp);
      for (const part of csp.split(';').map((p) => p.trim()).filter(Boolean)) {
        for (const src of part.split(/\s+/).slice(1)) assert.ok(["'self'", "'none'"].includes(src), `${part}`);
      }
      assert.match(csp, /default-src 'none'/);
    }
    const page = (await get(s.port, '/')).body;
    assert.ok(!/https?:\/\//.test(page));
    assert.ok(!/<style|<script[^>]*>[^<]/.test(page), 'no inline style or script');
  } finally {
    await closed(s);
  }
});

test('the server listens on 127.0.0.1 only', async () => {
  const root = makeProject('light');
  const s = await serve(root, { port: 0, run: fakeRun(), now: () => T0 });
  try {
    const a = s.server.address();
    assert.equal(a.address, '127.0.0.1');
    assert.equal(a.family, 'IPv4');
    assert.equal(s.url, `http://127.0.0.1:${a.port}`);
  } finally {
    await closed(s);
  }
});

test('a taken port moves to the next free one', async () => {
  const blocker = net.createServer();
  await new Promise((resolve) => blocker.listen(0, '127.0.0.1', resolve));
  const taken = blocker.address().port;
  const root = makeProject('light');
  const s = await serve(root, { port: taken, run: fakeRun(), now: () => T0 });
  try {
    assert.ok(s.port > taken && s.port <= taken + 20, `${taken} -> ${s.port}`);
  } finally {
    await closed(s);
    await new Promise((resolve) => blocker.close(resolve));
  }
});

test('it exits after 30 minutes without a request (injected clock)', async () => {
  const root = makeProject('light');
  let clock = T0;
  let idle = false;
  const s = await serve(root, { port: 0, run: fakeRun(), now: () => clock, checkMs: 5, onIdle: () => { idle = true; } });
  try {
    await get(s.port, '/state');
    clock += 29 * 60_000;
    await new Promise((r) => setTimeout(r, 40));
    assert.equal(idle, false);
    await get(s.port, '/state');
    clock += 29 * 60_000;
    await new Promise((r) => setTimeout(r, 40));
    assert.equal(idle, false, 'a request resets the timer');
    clock += 2 * 60_000;
    for (let i = 0; i < 50 && !idle; i++) await new Promise((r) => setTimeout(r, 10));
    assert.equal(idle, true);
    await assert.rejects(get(s.port, '/state'));
  } finally {
    if (s.server.listening) await closed(s);
  }
});

test('the page script asks every 5 seconds and stops when the tab is hidden', () => {
  const { js } = assets();
  const listeners = {};
  const intervals = [];
  const cleared = [];
  const fetched = [];
  const el = { innerHTML: '' };
  const document = { hidden: false, getElementById: () => el, addEventListener: (n, f) => { listeners[n] = f; } };
  const fetchFake = (url) => { fetched.push(url); return Promise.resolve({ json: () => Promise.resolve({ html: '<p>x</p>' }) }); };
  const setIntervalFake = (fn, ms) => { intervals.push({ fn, ms }); return intervals.length; };
  new Function('document', 'fetch', 'setInterval', 'clearInterval', js)(document, fetchFake, setIntervalFake, (id) => cleared.push(id));
  assert.equal(intervals.length, 1);
  assert.equal(intervals[0].ms, 5000);
  assert.deepEqual(fetched, ['/state']);
  intervals[0].fn();
  assert.equal(fetched.length, 2);
  assert.equal(typeof listeners.visibilitychange, 'function');
  document.hidden = true;
  listeners.visibilitychange();
  assert.deepEqual(cleared, [1]);
  document.hidden = false;
  listeners.visibilitychange();
  assert.equal(intervals.length, 2);
  assert.equal(intervals[1].ms, 5000);
  assert.ok(!/https?:\/\//.test(js));
});

test('the state holds no environment value and no remote address', () => {
  const root = makeProject('two-worktrees');
  const remote = 'https://user:tok3n-abc123@example.invalid/org/repo.git';
  execFileSync('git', ['remote', 'add', 'origin', remote], { cwd: root });
  process.env.GB_PANEL_SECRET = 'env-secret-value-42';
  try {
    const text = JSON.stringify(state(root, fakeRun(), () => T0));
    assert.ok(!text.includes('env-secret-value-42'));
    assert.ok(!text.includes('tok3n-abc123'));
    assert.ok(!text.includes('example.invalid/org'));
    assert.ok(!text.includes(process.env.HOME || '\u0000'));
  } finally {
    delete process.env.GB_PANEL_SECRET;
  }
});

test('CLI prints {"url"} and serves; the port flag is honoured', async () => {
  const root = makeProject('light');
  const child = spawn(process.execPath, [PANEL, root, '--port', '0'], { stdio: ['ignore', 'pipe', 'ignore'], windowsHide: true });
  try {
    const line = await new Promise((resolve, reject) => {
      let buf = '';
      child.stdout.on('data', (d) => { buf += d; if (buf.includes('\n')) resolve(buf); });
      child.on('exit', () => reject(new Error('exited')));
      setTimeout(() => reject(new Error('timeout')), 8000);
    });
    const { url } = JSON.parse(line);
    assert.match(url, /^http:\/\/127\.0\.0\.1:\d+$/);
    assert.equal((await get(Number(new URL(url).port), '/')).status, 200);
  } finally {
    child.kill();
  }
});

test('the server reads the plugin list once and answers a burst of requests from one state', async () => {
  const root = makeProject('two-worktrees');
  const run = fakeRun();
  let clock = T0;
  const s = await serve(root, { port: 0, run, now: () => clock });
  try {
    for (let i = 0; i < 5; i++) assert.equal((await get(s.port, i % 2 ? '/state' : '/')).status, 200);
    const gitCalls = run.calls.filter((c) => c.cmd === 'git').length;
    assert.equal(run.calls.filter((c) => c.cmd === 'claude').length, 1, 'plugin list is read once');
    clock += 4000;
    assert.equal((await get(s.port, '/state')).status, 200);
    assert.equal(run.calls.filter((c) => c.cmd === 'claude').length, 1, 'still once after the state is rebuilt');
    assert.ok(run.calls.filter((c) => c.cmd === 'git').length > gitCalls, 'the state is rebuilt after 3 seconds');
    assert.equal(JSON.parse((await get(s.port, '/state')).body).state.versions.ecc, '9.8.7');
  } finally {
    await closed(s);
  }
});
