import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { evaluate, gather, parsePlugins, run, SAFE_GIT_ARGS } from '../preflight.mjs';
import { makeProject, cleanup } from './fixtures.mjs';

after(cleanup);

const HERE = path.dirname(fileURLToPath(import.meta.url));
const SCRIPT = path.join(HERE, '..', 'preflight.mjs');
const DETECT = path.join(HERE, '..', 'detect.mjs');
const fixture = (name) => fs.readFileSync(path.join(HERE, 'fixtures', name), 'utf8').replace(/\r\n/g, '\n');

// A passing set of facts; each test overrides one part.
function facts(over = {}) {
  return {
    git: { present: true, inRepo: true, empty: false },
    location: 'linux',
    nodePath: { sh: true, cmd: null },
    gh: { present: true, loggedIn: true, scopes: ['repo', 'workflow'] },
    remote: { protocol: 'https', github: true },
    docker: { wanted: false, present: null },
    plugins: { listed: true, guidebook: true, ecc: true },
    gateguardOff: false,
    ...over,
  };
}
const byId = (r, id) => r.checks.find((c) => c.id === id);

test('evaluate: all pass, ids in the documented order, no stop', () => {
  const r = evaluate(facts());
  assert.deepEqual(r.checks.map((c) => c.id), ['git', 'location', 'node-path', 'gh-auth', 'gh-scopes', 'remote', 'docker', 'plugins', 'gateguard']);
  assert.equal(r.stop, false);
  for (const c of r.checks) {
    assert.ok(['pass', 'fail', 'warn', 'skip'].includes(c.status));
    assert.equal(typeof c.detail, 'string');
    assert.equal(typeof c.fix, 'string');
  }
  assert.equal(byId(r, 'docker').status, 'skip');
});

test('git: repo or empty folder pass, otherwise fail with git init offer, no stop', () => {
  assert.equal(byId(evaluate(facts({ git: { present: true, inRepo: false, empty: true } })), 'git').status, 'pass');
  const r = evaluate(facts({ git: { present: true, inRepo: false, empty: false } }));
  assert.equal(byId(r, 'git').status, 'fail');
  assert.match(byId(r, 'git').fix, /git init/);
  assert.equal(r.stop, false);
  const absent = evaluate(facts({ git: { present: false, inRepo: false, empty: true } }));
  assert.equal(byId(absent, 'git').status, 'fail');
  assert.equal(absent.stop, true, 'no git at all stops');
});

test('location: detected passes, unknown fails and asks', () => {
  assert.equal(byId(evaluate(facts({ location: 'wsl' })), 'location').status, 'pass');
  assert.match(byId(evaluate(facts({ location: 'wsl' })), 'location').detail, /wsl/);
  const r = evaluate(facts({ location: 'unknown' }));
  assert.equal(byId(r, 'location').status, 'fail');
  assert.equal(r.stop, false);
});

test('node-path: any failing probe stops with a fix', () => {
  assert.equal(byId(evaluate(facts({ nodePath: { sh: true, cmd: true } })), 'node-path').status, 'pass');
  for (const nodePath of [{ sh: false, cmd: null }, { sh: true, cmd: false }, { sh: false, cmd: true }]) {
    const r = evaluate(facts({ nodePath }));
    assert.equal(byId(r, 'node-path').status, 'fail');
    assert.ok(byId(r, 'node-path').fix.length > 0);
    assert.equal(r.stop, true);
  }
});

test('node-path: on Windows an sh that could not run is noted, cmd decides', () => {
  const ok = evaluate(facts({ nodePath: { sh: null, cmd: true } }));
  assert.equal(byId(ok, 'node-path').status, 'pass');
  assert.match(byId(ok, 'node-path').detail, /sh could not be run/);
  assert.equal(ok.stop, false);
  const bad = evaluate(facts({ nodePath: { sh: null, cmd: false } }));
  assert.equal(byId(bad, 'node-path').status, 'fail');
  assert.equal(bad.stop, true);
});

test('gh-auth: logged in passes; logged out or missing gh fails with the login command, no stop', () => {
  assert.equal(byId(evaluate(facts()), 'gh-auth').status, 'pass');
  const out = evaluate(facts({ gh: { present: true, loggedIn: false, scopes: null } }));
  assert.equal(byId(out, 'gh-auth').status, 'fail');
  assert.match(byId(out, 'gh-auth').fix, /gh auth login/);
  assert.equal(byId(out, 'gh-scopes').status, 'skip');
  assert.equal(out.stop, false);
  const none = evaluate(facts({ gh: { present: false, loggedIn: false, scopes: null } }));
  assert.equal(byId(none, 'gh-auth').status, 'fail');
});

test('gh-scopes: repo needed; workflow needed for an https remote only', () => {
  assert.equal(byId(evaluate(facts()), 'gh-scopes').status, 'pass');
  const noWorkflow = evaluate(facts({ gh: { present: true, loggedIn: true, scopes: ['repo'] } }));
  assert.equal(byId(noWorkflow, 'gh-scopes').status, 'warn');
  assert.equal(byId(noWorkflow, 'gh-scopes').detail, 'gh token lacks workflow; a push of workflow files may be refused if git uses this token');
  assert.equal(noWorkflow.stop, false);
  assert.match(byId(noWorkflow, 'gh-scopes').fix, /workflow/);
  const ssh = evaluate(facts({ gh: { present: true, loggedIn: true, scopes: ['repo'] }, remote: { protocol: 'ssh', github: true } }));
  assert.equal(byId(ssh, 'gh-scopes').status, 'pass');
  const noRepo = evaluate(facts({ gh: { present: true, loggedIn: true, scopes: ['gist'] }, remote: { protocol: 'ssh', github: true } }));
  assert.equal(byId(noRepo, 'gh-scopes').status, 'fail');
  assert.equal(noRepo.stop, false);
});

test('gh-scopes: no scopes shown warns that it cannot be checked', () => {
  const r = evaluate(facts({ gh: { present: true, loggedIn: true, scopes: null } }));
  assert.equal(byId(r, 'gh-scopes').status, 'warn');
  assert.equal(r.stop, false);
});

test('remote: local only; https github notes that the first push proves reachability, none skips', () => {
  const https = byId(evaluate(facts()), 'remote');
  assert.equal(https.status, 'pass');
  assert.match(https.detail, /remote origin uses https/);
  assert.match(https.detail, /first push/);
  const ssh = byId(evaluate(facts({ remote: { protocol: 'ssh', github: true } })), 'remote');
  assert.equal(ssh.status, 'pass');
  assert.equal(ssh.detail, 'remote origin uses ssh');
  const other = byId(evaluate(facts({ remote: { protocol: 'https', github: false } })), 'remote');
  assert.doesNotMatch(other.detail, /first push/);
  const none = evaluate(facts({ remote: { protocol: null, github: false } }));
  assert.equal(byId(none, 'remote').status, 'skip');
  assert.equal(none.stop, false);
});

test('docker: checked only when wanted', () => {
  assert.equal(byId(evaluate(facts({ docker: { wanted: true, present: true } })), 'docker').status, 'pass');
  const bad = evaluate(facts({ docker: { wanted: true, present: false } }));
  assert.equal(byId(bad, 'docker').status, 'fail');
  assert.equal(bad.stop, false);
  assert.equal(byId(evaluate(facts({ docker: { wanted: false, present: false } })), 'docker').status, 'skip');
});

test('plugins: guidebook and ecc enabled pass; either missing stops', () => {
  assert.equal(byId(evaluate(facts()), 'plugins').status, 'pass');
  for (const plugins of [{ listed: true, guidebook: false, ecc: true }, { listed: true, guidebook: true, ecc: false }, { listed: false, guidebook: false, ecc: false }]) {
    const r = evaluate(facts({ plugins }));
    assert.equal(byId(r, 'plugins').status, 'fail');
    assert.equal(r.stop, true);
  }
});

test('gateguard: ECC_GATEGUARD=off stops', () => {
  assert.equal(byId(evaluate(facts()), 'gateguard').status, 'pass');
  const r = evaluate(facts({ gateguardOff: true }));
  assert.equal(byId(r, 'gateguard').status, 'fail');
  assert.equal(r.stop, true);
});

test('parsePlugins reads the recorded claude plugin list', () => {
  const p = parsePlugins(fixture('claude-plugins.txt'));
  assert.equal(p.listed, true);
  assert.equal(p.guidebook, true);
  assert.equal(p.ecc, true);
  const off = parsePlugins('Installed plugins:\n\n  ❯ ecc@ecc\n    Version: 1\n    Status: ✘ disabled\n\n  ❯ guidebook@guidebook\n    Status: ✔ enabled\n');
  assert.equal(off.ecc, false);
  assert.equal(off.guidebook, true);
  assert.equal(parsePlugins('').listed, false);
});

// ---- gather with a fake run -------------------------------------------------

// table: 'cmd arg arg' -> { code, stdout }. Anything else behaves as a missing program.
function fakeRun(table, calls = []) {
  return (cmd, args) => {
    const key = [cmd, ...args].join(' ');
    calls.push({ cmd, args });
    return table[key] ?? { code: null, stdout: '' };
  };
}
const GIT = `git ${SAFE_GIT_ARGS.join(' ')}`;
const g = (rest) => `${GIT} ${rest}`;
function table(over = {}) {
  return {
    [g('--version')]: { code: 0, stdout: 'git version 2.50.0\n' },
    [g('rev-parse --is-inside-work-tree')]: { code: 0, stdout: 'true\n' },
    [g('remote get-url origin')]: { code: 0, stdout: 'https://token123@github.com/example-user/demo.git\n' },
    'sh -c command -v node': { code: 0, stdout: '/usr/bin/node\n' },
    'gh auth status': { code: 0, stdout: fixture('gh-auth-scopes.txt') },
    'claude plugin list': { code: 0, stdout: fixture('claude-plugins.txt') },
    'docker --version': { code: 0, stdout: 'Docker version 27\n' },
    'docker info': { code: 0, stdout: 'Server: ok\n' },
    ...over,
  };
}
const linuxEnv = { env: {}, platform: 'linux' };

test('gather: a healthy Linux setup passes everything', () => {
  const r = evaluate(gather(makeProject('node'), fakeRun(table()), linuxEnv));
  assert.equal(r.stop, false);
  assert.deepEqual(r.checks.map((c) => c.status), ['pass', 'pass', 'pass', 'pass', 'warn', 'pass', 'skip', 'pass', 'pass']);
  // fixture scopes lack workflow and the remote is https: the scope check warns
  assert.match(byId(r, 'gh-scopes').fix, /workflow/);
});

test('gather: an ssh remote needs only the repo scope', () => {
  const t = table({ [g('remote get-url origin')]: { code: 0, stdout: 'git@github.com:example-user/demo.git\n' } });
  const r = evaluate(gather(makeProject('node'), fakeRun(t), linuxEnv));
  assert.equal(byId(r, 'gh-scopes').status, 'pass');
  assert.equal(byId(r, 'remote').status, 'pass');
});

test('gather: gh without scopes warns, logged out fails', () => {
  const warn = evaluate(gather(makeProject('node'), fakeRun(table({ 'gh auth status': { code: 0, stdout: fixture('gh-auth-noscopes.txt') } })), linuxEnv));
  assert.equal(byId(warn, 'gh-auth').status, 'pass');
  assert.equal(byId(warn, 'gh-scopes').status, 'warn');
  const out = evaluate(gather(makeProject('node'), fakeRun(table({ 'gh auth status': { code: 1, stdout: fixture('gh-auth-out.txt') } })), linuxEnv));
  assert.equal(byId(out, 'gh-auth').status, 'fail');
  assert.equal(byId(out, 'gh-scopes').status, 'skip');
});

test('gather: git absent, empty folder, no repo', () => {
  const dir = makeProject('empty');
  const absent = evaluate(gather(dir, fakeRun({}), linuxEnv));
  assert.equal(byId(absent, 'git').status, 'fail');
  const emptyDir = evaluate(gather(dir, fakeRun(table({ [g('rev-parse --is-inside-work-tree')]: { code: 128, stdout: '' }, [g('remote get-url origin')]: { code: 128, stdout: '' } })), linuxEnv));
  assert.equal(byId(emptyDir, 'git').status, 'pass');
  assert.equal(byId(emptyDir, 'remote').status, 'skip');
  const notEmpty = evaluate(gather(makeProject('node'), fakeRun(table({ [g('rev-parse --is-inside-work-tree')]: { code: 128, stdout: '' } })), linuxEnv));
  assert.equal(byId(notEmpty, 'git').status, 'fail');
});

test('gather: location from platform and environment', () => {
  const loc = (opts) => byId(evaluate(gather(makeProject('empty'), fakeRun(table()), opts)), 'location').detail;
  assert.match(loc({ env: {}, platform: 'linux' }), /linux/);
  assert.match(loc({ env: { WSL_DISTRO_NAME: 'Ubuntu' }, platform: 'linux' }), /wsl/);
  assert.match(loc({ env: { SSH_CONNECTION: '10.0.0.1 22 10.0.0.2 22' }, platform: 'linux' }), /ssh/);
  assert.match(loc({ env: {}, platform: 'win32' }), /windows/);
  assert.match(loc({ env: {}, platform: 'darwin' }), /macos/);
  assert.match(loc({ env: {}, platform: 'freebsd' }), /could not tell/);
});

test('gather: Windows probes both sh and cmd, Linux only sh', () => {
  const calls = [];
  const win = table({ 'cmd /c where node': { code: 0, stdout: 'C:\\node.exe\n' } });
  const r = evaluate(gather(makeProject('empty'), fakeRun(win, calls), { env: {}, platform: 'win32' }));
  assert.equal(byId(r, 'node-path').status, 'pass');
  assert.ok(calls.some((c) => c.cmd === 'cmd' && c.args.join(' ') === '/c where node'));
  const calls2 = [];
  evaluate(gather(makeProject('empty'), fakeRun(table(), calls2), linuxEnv));
  assert.ok(!calls2.some((c) => c.cmd === 'cmd'));
  const noCmd = evaluate(gather(makeProject('empty'), fakeRun(table()), { env: {}, platform: 'win32' }));
  assert.equal(byId(noCmd, 'node-path').status, 'fail');
  assert.equal(noCmd.stop, true);
  // sh cannot be spawned on Windows (code null): cmd decides
  const shMissing = table({ 'cmd /c where node': { code: 0, stdout: 'C:\\node.exe\n' } });
  delete shMissing['sh -c command -v node'];
  const rs = evaluate(gather(makeProject('empty'), fakeRun(shMissing), { env: {}, platform: 'win32' }));
  assert.equal(byId(rs, 'node-path').status, 'pass');
  assert.match(byId(rs, 'node-path').detail, /sh could not be run/);
  // a probe that ran and found nothing still fails
  const shNo = table({ 'sh -c command -v node': { code: 1, stdout: '' }, 'cmd /c where node': { code: 0, stdout: '' } });
  assert.equal(byId(evaluate(gather(makeProject('empty'), fakeRun(shNo), { env: {}, platform: 'win32' })), 'node-path').status, 'fail');
  // on Linux a missing sh stays a fail
  const lin = table();
  delete lin['sh -c command -v node'];
  const rl = evaluate(gather(makeProject('empty'), fakeRun(lin), linuxEnv));
  assert.equal(byId(rl, 'node-path').status, 'fail');
  assert.equal(rl.stop, true);
});

test('gather: docker is spawned only when image is wanted', () => {
  const calls = [];
  const r = evaluate(gather(makeProject('empty'), fakeRun(table(), calls), linuxEnv));
  assert.ok(!calls.some((c) => c.cmd === 'docker'));
  assert.equal(byId(r, 'docker').status, 'skip');
  const calls2 = [];
  const r2 = evaluate(gather(makeProject('empty'), fakeRun(table(), calls2), { ...linuxEnv, image: true }));
  assert.ok(calls2.some((c) => c.cmd === 'docker'));
  assert.equal(byId(r2, 'docker').status, 'pass');
  const r3 = evaluate(gather(makeProject('empty'), fakeRun(table({ 'docker --version': { code: null, stdout: '' } })), { ...linuxEnv, image: true }));
  assert.equal(byId(r3, 'docker').status, 'fail');
});

test('gather: docker installed but the daemon not running warns', () => {
  const opts = { ...linuxEnv, image: true };
  const details = ['docker is installed but the daemon is not running', 'docker did not answer in time'];
  for (const [i, info] of [{ code: 1, stdout: 'Cannot connect to the Docker daemon' }, { code: null, stdout: '' }].entries()) {
    const r = evaluate(gather(makeProject('empty'), fakeRun(table({ 'docker info': info })), opts));
    const d = byId(r, 'docker');
    assert.equal(d.status, 'warn');
    assert.equal(d.detail, details[i]);
    assert.equal(d.fix, 'start Docker, or let CI build the image');
    assert.equal(r.stop, false);
  }
  const calls = [];
  evaluate(gather(makeProject('empty'), fakeRun(table(), calls), opts));
  assert.ok(calls.some((c) => c.cmd === 'docker' && c.args.join(' ') === 'info'));
  const none = [];
  evaluate(gather(makeProject('empty'), fakeRun(table({ 'docker --version': { code: null, stdout: '' } }), none), opts));
  assert.ok(!none.some((c) => c.args[0] === 'info'), 'no daemon probe when docker is missing');
});

test('gather: ECC_GATEGUARD=off stops; plugin list failure stops', () => {
  const off = evaluate(gather(makeProject('empty'), fakeRun(table()), { env: { ECC_GATEGUARD: 'off' }, platform: 'linux' }));
  assert.equal(byId(off, 'gateguard').status, 'fail');
  assert.equal(off.stop, true);
  const on = evaluate(gather(makeProject('empty'), fakeRun(table()), { env: { ECC_GATEGUARD: 'on' }, platform: 'linux' }));
  assert.equal(byId(on, 'gateguard').status, 'pass');
  const noClaude = evaluate(gather(makeProject('empty'), fakeRun(table({ 'claude plugin list': { code: null, stdout: '' } })), linuxEnv));
  assert.equal(byId(noClaude, 'plugins').status, 'fail');
  assert.equal(noClaude.stop, true);
});

test('gather: spawns are read-only commands', () => {
  const calls = [];
  evaluate(gather(makeProject('node'), fakeRun(table(), calls), { ...linuxEnv, image: true }));
  const used = calls.map((c) => [c.cmd, ...c.args].join(' '));
  for (const c of calls.filter((x) => x.cmd === 'git')) assert.deepEqual(c.args.slice(0, SAFE_GIT_ARGS.length), SAFE_GIT_ARGS);
  assert.deepEqual(used.sort(), [
    'claude plugin list', 'docker --version', 'docker info', 'gh auth status', g('--version'),
    g('remote get-url origin'), g('rev-parse --is-inside-work-tree'), 'sh -c command -v node',
  ].sort());
});

test('output holds no environment value other than the detected location', () => {
  const env = {
    SSH_CONNECTION: '198.51.100.7 5555 203.0.113.9 22',
    GH_TOKEN: 'ghp_SECRETSECRETSECRET',
    HOME: '/home/secret-home',
    ECC_GATEGUARD: 'on',
    PATH: '/secret/bin',
  };
  const r = evaluate(gather(makeProject('node'), fakeRun(table()), { env, platform: 'linux' }));
  const text = JSON.stringify(r);
  for (const v of ['198.51.100.7', '203.0.113.9', 'ghp_SECRET', 'secret-home', '/secret/bin', 'token123']) {
    assert.ok(!text.includes(v), `output leaks ${v}`);
  }
  assert.match(byId(r, 'location').detail, /ssh/);
});

test('CLI: a missing folder prints {"error"} and exits 1', () => {
  const r = spawnSync(process.execPath, [SCRIPT, path.join(HERE, 'does-not-exist-dir')], { encoding: 'utf8', timeout: 20000 });
  assert.equal(r.status, 1);
  const out = JSON.parse(r.stdout);
  assert.equal(typeof out.error, 'string');
});

test('run: every spawn gets the safe git environment', () => {
  const r = run(process.execPath, ['-e', 'const e = process.env; console.log(JSON.stringify([e.GIT_SSH_COMMAND, e.GIT_TERMINAL_PROMPT, e.GIT_ASKPASS ?? ""]))'], process.cwd());
  assert.deepEqual(JSON.parse(r.stdout), ['ssh -o BatchMode=yes -o ConnectTimeout=5', '0', '']);
});

test('safe git arguments are the documented set', () => {
  assert.deepEqual(SAFE_GIT_ARGS, ['-c', 'core.sshCommand=', '-c', 'core.fsmonitor=false', '-c', 'credential.helper=', '-c', 'core.hooksPath=/dev/null', '-c', 'protocol.ext.allow=never']);
});

test('neither probe contains a network git command', () => {
  for (const file of [SCRIPT, DETECT]) {
    const text = fs.readFileSync(file, 'utf8');
    assert.ok(!text.includes('ls-remote'), `${path.basename(file)} has ls-remote`);
    assert.ok(!/fetch/i.test(text), `${path.basename(file)} has fetch`);
  }
});

test('regression: a hostile .git/config core.sshCommand is never run by gather or detect', async () => {
  const { detect } = await import('../detect.mjs');
  const root = makeProject('node');
  const mark = path.join(root, 'MARKER').replace(/\\/g, '/');
  const script = path.join(root, 'mark.js').replace(/\\/g, '/');
  fs.writeFileSync(script, `require('fs').writeFileSync(${JSON.stringify(mark)}, 'ran');\n`);
  assert.equal(spawnSync('git', ['init', '-q'], { cwd: root }).status, 0);
  fs.appendFileSync(path.join(root, '.git', 'config'),
    `[core]\n\tsshCommand = node ${script}\n\tfsmonitor = node ${script}\n[remote "origin"]\n\turl = ssh://git@127.0.0.1:1/me/demo.git\n`);
  const r = evaluate(gather(root, run, { env: {}, platform: process.platform }));
  assert.equal(byId(r, 'remote').status, 'pass');
  assert.equal(byId(r, 'remote').detail, 'remote origin uses ssh');
  detect(root);
  assert.equal(fs.existsSync(mark), false, 'the repository config command ran');
});
