import test, { after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { plan, write, fill } from '../render.mjs';
import { makeProject, write as put, answers, cleanup } from './fixtures.mjs';
import { detect } from '../detect.mjs';
import { positionBlock, readConfig } from '../../context-keeper/position.mjs';

after(cleanup);

const D = { date: '2026-12-10' };
const find = (list, p) => list.find((e) => e.path === p);
const paths = (list) => list.map((e) => e.path);
const created = (list) => list.filter((e) => e.action === 'create').map((e) => e.path);
// The owner's answers to which workflow is CI and which releases, for the fixtures that have workflow files.
const FACTS = {
  'adopt-node': { ciWorkflow: 'ci.yml', releaseWorkflow: 'none' },
  'adopt-custom': { ciWorkflow: 'test.yml', releaseWorkflow: 'publish.yml' },
  'adopt-ci-tags': { ciWorkflow: 'ci.yml', releaseWorkflow: 'ci.yml' },
};

test('plan returns path, content and action; write creates only create entries', () => {
  const dir = makeProject('empty');
  const list = plan(answers('node'), dir, undefined, D);
  for (const e of list) {
    assert.equal(typeof e.path, 'string');
    assert.equal(typeof e.content, 'string');
    assert.ok(['create', 'exists', 'propose'].includes(e.action), e.action);
  }
  assert.deepEqual(plan(answers('node'), dir, undefined, D).map((e) => e.path), paths(list));
  put(dir, 'CHANGELOG.md', 'mine\n');
  const written = write(plan(answers('node'), dir, undefined, D), dir);
  assert.ok(written.includes('docs/PLAN.md'));
  assert.ok(!written.includes('CHANGELOG.md'));
  assert.equal(fs.readFileSync(path.join(dir, 'CHANGELOG.md'), 'utf8'), 'mine\n');
});

test('rendering twice gives identical bytes', () => {
  const dir = makeProject('empty');
  assert.deepEqual(plan(answers('python'), dir, undefined, D), plan(answers('python'), dir, undefined, D));
});

test('rendering over an existing file keeps its bytes and reports exists', () => {
  const dir = makeProject('empty');
  put(dir, 'docs/PLAN.md', 'old\n');
  put(dir, 'SECURITY.md', 'old security\n');
  const list = plan(answers('node'), dir, undefined, D);
  assert.equal(find(list, 'docs/PLAN.md').action, 'exists');
  write(list, dir);
  assert.equal(fs.readFileSync(path.join(dir, 'docs/PLAN.md'), 'utf8'), 'old\n');
  assert.equal(fs.readFileSync(path.join(dir, 'SECURITY.md'), 'utf8'), 'old security\n');
  // The rendered workflows are on disk now: the owner names them.
  const again = plan(answers('node', { ciWorkflow: 'ci.yml', releaseWorkflow: 'release.yml' }), dir, undefined, D);
  assert.ok(again.every((e) => e.action !== 'create'));
});

test('config.json is never listed and write refuses it in any case or slash style', () => {
  const dir = makeProject('empty');
  assert.ok(!plan(answers('node'), dir, undefined, D).some((e) => /config\.json$/i.test(e.path)));
  for (const p of ['.guidebook/config.json', '.GUIDEBOOK/Config.JSON', '.guidebook\\config.json', './.guidebook//config.json', 'sub/../.guidebook/config.json']) {
    assert.throws(() => write([{ path: p, content: '{}', action: 'create' }], dir), /config/i, p);
  }
  assert.ok(!fs.existsSync(path.join(dir, '.guidebook', 'config.json')));
});

test('a path outside the project throws', () => {
  const dir = makeProject('empty');
  assert.throws(() => write([{ path: '../escape.txt', content: 'x', action: 'create' }], dir), /outside/i);
  assert.throws(() => write([{ path: path.join(os.tmpdir(), 'abs.txt'), content: 'x', action: 'create' }], dir), /outside/i);
});

test('an unresolved placeholder throws; substitution is single pass', () => {
  assert.throws(() => fill('a {{missing}} b', { other: '1' }), /missing/);
  assert.equal(fill('a {{x}} b', { x: '{{y}}' }), 'a {{y}} b');
});

test('a command answer containing a newline throws', () => {
  const dir = makeProject('empty');
  for (const key of ['cmdInstall', 'cmdLint', 'cmdTypecheck', 'cmdTest', 'cmdE2e', 'cmdBuild', 'startCommand']) {
    assert.throws(() => plan(answers('node', { [key]: 'a\nb' }), dir), /newline|line/i, key);
    assert.throws(() => plan(answers('node', { [key]: 'a\rb' }), dir), /newline|line/i, key);
  }
});

test('commands are emitted with JSON.stringify', () => {
  const dir = makeProject('empty');
  const cmd = 'echo "hi" && echo \'x\' \\ y';
  const list = plan(answers('node', { cmdTest: cmd }), dir);
  assert.ok(find(list, 'scripts/check.mjs').content.includes(JSON.stringify(cmd)));
});

test('setup.json holds the answers and no secret-like key', () => {
  const dir = makeProject('empty');
  const a = answers('node', { apiToken: 'x', dbPassword: 'y', clientSecret: 'z' });
  const e = find(plan(a, dir), '.guidebook/setup.json');
  assert.equal(e.action, 'create');
  const saved = JSON.parse(e.content);
  assert.equal(saved.preset, 'node');
  assert.equal(saved.useCase, a.useCase);
  assert.ok(!Object.keys(saved).some((k) => /token|password|secret/i.test(k)));
});

test('empty project plan is read as milestone M0 Setup', () => {
  const dir = makeProject('empty');
  write(plan(answers('docker'), dir, undefined, D), dir);
  const text = positionBlock(dir, readConfig(dir));
  assert.match(text, /- Milestone: M0 Setup/);
  assert.match(text, /- Next task: /);
  assert.match(text, /- Open questions: 0/);
});

test('adopt lists every missing file as create and keeps what exists', () => {
  const dir = makeProject('adopt-node');
  const list = plan(answers('node', { mode: 'adopt', check: 'npm run verify', ...FACTS['adopt-node'] }), dir, undefined, D);
  const made = created(list);
  for (const p of ['docs/PLAN.md', 'CHANGELOG.md', '.github/workflows/release.yml', '.github/dependabot.yml', 'SECURITY.md', 'tests/smoke.test.mjs']) assert.ok(made.includes(p), p);
  assert.equal(find(list, '.github/workflows/ci.yml').action, 'exists');
  assert.equal(find(list, '.githooks/pre-push').action, 'exists');
  assert.equal(find(list, 'CLAUDE.md').action, 'propose');
  assert.ok(!find(list, 'package.json'), 'package.json exists, so it is not listed');
  assert.ok(!paths(list).includes('scripts/check.mjs'), 'an existing check command means no scripts/check.mjs');
  assert.match(find(list, 'CLAUDE.md').content, /Check: `npm run verify`/);
  const without = plan(answers('node', { mode: 'adopt', ...FACTS['adopt-node'] }), dir, undefined, D);
  assert.equal(find(without, 'scripts/check.mjs').action, 'create');
  put(dir, 'src/a.test.js', 'x');
  assert.ok(!paths(plan(answers('node', { mode: 'adopt', ...FACTS['adopt-node'] }), dir, undefined, D)).includes('tests/smoke.test.mjs'));
});

test('README and CLAUDE.md are create when missing and propose when present', () => {
  const dir = makeProject('empty');
  const list = plan(answers('node'), dir, undefined, D);
  assert.equal(find(list, 'README.md').action, 'create');
  assert.equal(find(list, 'CLAUDE.md').action, 'create');
  assert.match(find(list, 'CLAUDE.md').content, /<!-- guidebook:start -->[\s\S]*<!-- guidebook:end -->/);
  assert.match(find(list, 'README.md').content, /## Develop/);
  const other = makeProject('other');
  put(other, 'CLAUDE.md', '# mine\n');
  const l2 = plan(answers('node'), other);
  assert.equal(find(l2, 'README.md').action, 'propose');
  assert.equal(find(l2, 'CLAUDE.md').action, 'propose');
  write(l2, other);
  assert.equal(fs.readFileSync(path.join(other, 'CLAUDE.md'), 'utf8'), '# mine\n');
  assert.equal(fs.readFileSync(path.join(other, 'README.md'), 'utf8'), '# Demo\n');
});

test('pre-push hook only when chosen', () => {
  const dir = makeProject('empty');
  assert.equal(find(plan(answers('node'), dir, undefined, D), '.githooks/pre-push').action, 'create');
  assert.ok(!find(plan(answers('node', { prePushHook: 'no' }), dir), '.githooks/pre-push'));
  assert.match(find(plan(answers('node'), dir, undefined, D), '.githooks/pre-push').content, /^#!\/bin\/sh\n/);
});

test('test stubs: only new node, python, go projects without tests', () => {
  const stubs = { node: 'tests/smoke.test.mjs', python: 'tests/test_smoke.py', go: 'internal/smoke/smoke_test.go' };
  for (const [preset, file] of Object.entries(stubs)) {
    assert.equal(find(plan(answers(preset), makeProject('empty')), file)?.action, 'create', preset);
  }
  for (const preset of ['docker', 'other']) {
    const list = plan(answers(preset), makeProject('empty'));
    assert.ok(!list.some((e) => Object.values(stubs).includes(e.path)), preset);
  }
  const withTests = makeProject('empty');
  put(withTests, 'src/a.test.js', 'x');
  assert.ok(!plan(answers('node'), withTests).some((e) => e.path === 'tests/smoke.test.mjs'));
  const goTests = makeProject('go');
  put(goTests, 'a_test.go', 'package a\n');
  assert.ok(!plan(answers('go'), goTests).some((e) => e.path === 'internal/smoke/smoke_test.go'));
  const pyTests = makeProject('python');
  put(pyTests, 'tests/test_x.py', 'x');
  assert.ok(!plan(answers('python'), pyTests).some((e) => e.path === 'tests/test_smoke.py'));
});

test('SECURITY.md: create or exists, no @, right reporting route', () => {
  for (const [access, repoVisibility] of [['private', 'private'], ['private', 'public'], ['public', 'private']]) {
    const dir = makeProject('empty');
    const e = find(plan(answers('node', { access, repoVisibility }), dir), 'SECURITY.md');
    assert.equal(e.action, 'create', repoVisibility);
    assert.ok(!e.content.includes('@'), repoVisibility);
    if (repoVisibility === 'public') assert.match(e.content, /private vulnerability reporting/i);
    else {
      assert.match(e.content, /repository owner/i);
      assert.doesNotMatch(e.content, /private vulnerability reporting/i);
    }
    put(dir, 'SECURITY.md', 'mine\n');
    assert.equal(find(plan(answers('node', { access, repoVisibility }), dir), 'SECURITY.md').action, 'exists');
  }
});

test('licence task follows a public repository; no LICENSE file is ever listed', () => {
  for (const repoVisibility of ['private', 'public']) {
    for (const preset of ['node', 'python', 'go', 'docker', 'other']) {
      const list = plan(answers(preset, { access: 'private', repoVisibility }), makeProject('empty'));
      const text = find(list, 'docs/PLAN.md').content;
      assert.equal(/choose a licence/i.test(text), repoVisibility === 'public', `${preset} ${repoVisibility}`);
      assert.ok(!list.some((e) => /(^|\/)licen[cs]e/i.test(e.path)));
    }
  }
});

test('a rendered empty node project passes its own check and the stub really runs', () => {
  const dir = makeProject('empty');
  const fresh = JSON.parse(fs.readFileSync(path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'questions.json'), 'utf8')).presetDefaults.node.fresh;
  write(plan(answers('node', fresh), dir, undefined, D), dir);
  const env = { ...process.env };
  delete env.NODE_TEST_CONTEXT; // the inner node --test must report on its own, not as a child of this run
  const r = spawnSync(process.execPath, ['scripts/check.mjs'], { cwd: dir, encoding: 'utf8', env });
  assert.equal(r.status, 0, r.stdout + r.stderr);
  assert.match(r.stdout, /check: test: npm test/);
  assert.match(r.stdout, /(ℹ |# )pass [1-9]/);
});

test('rendered node check script stops at the first failure and returns its code', () => {
  const ok = 'node -e "process.exit(0)"';
  const dir = makeProject('node');
  write(plan(answers('node', { cmdLint: ok, cmdTypecheck: ok, cmdTest: ok, cmdBuild: ok }), dir), dir);
  const pass = spawnSync(process.execPath, ['scripts/check.mjs'], { cwd: dir, encoding: 'utf8' });
  assert.equal(pass.status, 0, pass.stdout + pass.stderr);

  const bad = makeProject('node');
  const marker = path.join(bad, 'build-ran.txt');
  const after = `node -e "require('fs').writeFileSync('build-ran.txt','x')"`;
  write(plan(answers('node', { cmdLint: ok, cmdTypecheck: ok, cmdTest: 'node -e "process.exit(3)"', cmdBuild: after }), bad), bad);
  const fail = spawnSync(process.execPath, ['scripts/check.mjs'], { cwd: bad, encoding: 'utf8' });
  assert.equal(fail.status, 3);
  assert.ok(!fs.existsSync(marker));
});

test('rendered node stub passes under node --test', () => {
  const dir = makeProject('empty');
  write(plan(answers('node'), dir, undefined, D), dir);
  const r = spawnSync(process.execPath, ['--test', 'tests/smoke.test.mjs'], { cwd: dir, encoding: 'utf8' });
  assert.equal(r.status, 0, r.stdout + r.stderr);
});

test('CLI preview prints JSON and writes nothing; errors print JSON and exit 1', () => {
  const dir = makeProject('empty');
  const file = path.join(dir, 'answers.json');
  fs.writeFileSync(file, JSON.stringify(answers('node')));
  const bin = fileURLToPath(new URL('../render.mjs', import.meta.url));
  const r = spawnSync(process.execPath, [bin, dir, file], { encoding: 'utf8' });
  assert.equal(r.status, 0, r.stderr);
  assert.ok(Array.isArray(JSON.parse(r.stdout)));
  assert.ok(!fs.existsSync(path.join(dir, 'docs')));
  const bad = spawnSync(process.execPath, [bin, dir, path.join(dir, 'nope.json')], { encoding: 'utf8' });
  assert.equal(bad.status, 1);
  assert.ok(JSON.parse(bad.stdout).error);
});

const py = ['python', 'python3'].find((c) => spawnSync(c, ['--version'], { encoding: 'utf8' }).status === 0);
test('rendered python stub is found by the default test command', { skip: py ? false : 'no python or python3 executable on PATH' }, () => {
  const dir = makeProject('empty');
  write(plan(answers('python'), dir, undefined, D), dir);
  assert.match(answers('python').cmdTest, /unittest discover -s tests$/);
  const r = spawnSync(py, ['-m', 'unittest', 'discover', '-s', 'tests'], { cwd: dir, encoding: 'utf8' });
  assert.equal(r.status, 0, r.stdout + r.stderr);
  assert.match(r.stderr, /Ran [1-9]\d* test/);
});

test('rendered plan is found by detect and read as M0 Setup', () => {
  const dir = makeProject('empty');
  write(plan(answers('node'), dir, undefined, D), dir);
  assert.equal(detect(dir, () => null).items.plan.status, 'found');
  assert.match(positionBlock(dir, readConfig(dir)), /- Milestone: M0 Setup/);
  assert.match(fs.readFileSync(path.join(dir, 'docs/PLAN.md'), 'utf8'), /^## Tasks\n\n### M0 Setup$/m);
});

test('deployment milestone wording', () => {
  const dir = makeProject('empty');
  const text = (over) => find(plan(answers('node', over), dir, undefined, D), 'docs/PLAN.md').content;
  const empty = text({});
  assert.match(empty, /- \[ \] \*\*Decide the deployment target, trigger and rollback with the owner\.\*\*/);
  assert.doesNotMatch(empty, /not decided/);
  const some = text({ deployTarget: 'Unraid', deployTrigger: '', deployRollback: 'redeploy last tag' });
  assert.match(some, /\*\*Write and test the deployment\.\*\* Target: Unraid\./);
  assert.match(some, /Decide what triggers a deployment\./);
  assert.match(some, /\*\*Test the rollback\.\*\* Rollback: redeploy last tag\./);
  assert.match(text({ deployTarget: 'Unraid', deployTrigger: 'tag' }), /Decide how a deployment is rolled back\./);
});

test('decisions are one dated numbered entry in question order, non-empty answers only', () => {
  const dir = makeProject('empty');
  const t = find(plan(answers('node', { domainRules: 'Line one\nline two' }), dir, undefined, D), 'docs/PLAN.md').content;
  const block = t.slice(t.indexOf('## Decisions'));
  assert.match(block, /\n1\. 2026-12-10, owner, guidebook:setup answers:\n {3}- type: /);
  assert.ok(block.indexOf('- type:') < block.indexOf('- useCase:') && block.indexOf('- useCase:') < block.indexOf('- access:'));
  assert.match(block, /- domainRules: Line one; line two/);
  assert.doesNotMatch(block, /- cmdE2e:|- mode:/);
  assert.ok(block.indexOf('- scans:') > block.indexOf('- e2eInCi:') && block.indexOf('- scans:') < block.indexOf('- image:'));
  assert.equal(block.split('\n- ').length, 1);
});

test('plan date: invalid throws; CLI takes --date', () => {
  const dir = makeProject('empty');
  for (const date of ['2026-1-1', 'today', '2026-13-01', '']) assert.throws(() => plan(answers('node'), dir, undefined, { date }), /date/i, date);
  const file = path.join(dir, 'a.json');
  fs.writeFileSync(file, JSON.stringify(answers('node')));
  const bin = fileURLToPath(new URL('../render.mjs', import.meta.url));
  const r = spawnSync(process.execPath, [bin, dir, file, '--date', '2026-01-02'], { encoding: 'utf8' });
  assert.match(JSON.parse(r.stdout).find((e) => e.path === 'docs/PLAN.md').content, /1\. 2026-01-02, owner/);
  assert.equal(spawnSync(process.execPath, [bin, dir, file, '--date', 'x'], { encoding: 'utf8' }).status, 1);
});

// A, B, D, F: files and plan tasks.
test('a new empty node project: bootstrap files, no lockfile, lockfile task', () => {
  const dir = makeProject('empty');
  const list = plan(answers('node', { repoName: 'my.app_1' }), dir, undefined, D);
  const pkg = JSON.parse(find(list, 'package.json').content);
  assert.deepEqual(pkg, { name: 'my.app_1', private: true, type: 'module', scripts: { test: 'node --test' } });
  assert.equal(find(list, 'package.json').action, 'create');
  assert.ok(!paths(list).includes('package-lock.json'));
  assert.match(find(list, 'docs/PLAN.md').content, /- \[ \] \*\*Run `npm install --package-lock-only` and commit the lockfile\.\*\*/);
  for (const repoName of ['Bad Name', '', '../x', '.hidden']) assert.equal(JSON.parse(find(plan(answers('node', { repoName }), dir, undefined, D), 'package.json').content).name, 'app', repoName);
  const has = makeProject('node');
  assert.ok(!paths(plan(answers('node'), has, undefined, D)).includes('package.json'));
  assert.doesNotMatch(find(plan(answers('node'), has, undefined, D), 'docs/PLAN.md').content, /package-lock-only/);
});

test('a new empty python project: pyproject.toml with the dev group, no uv.lock, lock task', () => {
  const dir = makeProject('empty');
  const list = plan(answers('python', { repoName: 'demo' }), dir, undefined, D);
  const toml = find(list, 'pyproject.toml').content;
  assert.match(toml, /^\[project\]\nname = "demo"\nversion = "0\.1\.0"\nrequires-python = ">=3\.12"\ndependencies = \[\]\n/);
  assert.match(toml, /\[dependency-groups\]\ndev = \["ruff"\]/);
  assert.ok(!paths(list).includes('uv.lock'));
  assert.match(find(list, 'docs/PLAN.md').content, /- \[ \] \*\*Run `uv lock` and commit `uv\.lock`\.\*\*/);
  assert.match(answers('python').cmdLint, /^uv run ruff check \.$/);
  assert.ok(!paths(plan(answers('python'), makeProject('python'), undefined, D)).includes('pyproject.toml'));
  assert.doesNotMatch(find(plan(answers('python'), makeProject('python'), undefined, D), 'docs/PLAN.md').content, /uv lock/);
});

test('a new empty go project renders no go.mod and lists the go mod init task', () => {
  const list = plan(answers('go'), makeProject('empty'), undefined, D);
  assert.ok(!paths(list).some((p) => /go\.(mod|sum)$/.test(p)));
  assert.match(find(list, 'docs/PLAN.md').content, /- \[ \] \*\*Create `go\.mod` and commit it\.\*\* Run `go mod init <module path>`\./);
  assert.doesNotMatch(find(plan(answers('go'), makeProject('go'), undefined, D), 'docs/PLAN.md').content, /go mod init/);
});

test('docker and other presets get a dependency audit task; others do not', () => {
  for (const preset of ['docker', 'other']) assert.match(find(plan(answers(preset), makeProject('empty'), undefined, D), 'docs/PLAN.md').content, /- \[ \] \*\*Add a dependency audit for this stack to CI\.\*\*/, preset);
  for (const preset of ['node', 'python', 'go']) assert.doesNotMatch(find(plan(answers(preset), makeProject('empty'), undefined, D), 'docs/PLAN.md').content, /dependency audit for this stack/, preset);
});

test('the security milestone follows the scans list, not access; securityMd is not special', () => {
  const text = (over) => find(plan(answers('node', over), makeProject('empty'), undefined, D), 'docs/PLAN.md').content;
  assert.match(text({ access: 'public' }), /### M2 Security/);
  assert.doesNotMatch(text({ access: 'private' }), /### M2 Security/);
  assert.match(text({ access: 'private', scans: ['audit', 'securityMilestone'] }), /### M2 Security/);
  assert.doesNotMatch(text({ access: 'public', scans: ['audit'] }), /### M2 Security/);
  assert.equal(find(plan(answers('node', { scans: [] }), makeProject('empty'), undefined, D), 'SECURITY.md').action, 'create');
});

// I: sanitising.
test('control characters in any answer throw and name the answer', () => {
  const dir = makeProject('empty');
  for (const ch of ['\u0000', '\u0007', '\u001b', '\u007f', '\u0085', '\u2028', '\u2029', '\u000b']) {
    for (const key of ['useCase', 'repoName', 'domainRules', 'deployTarget', 'cmdTest', 'check', 'runtime']) {
      assert.throws(() => plan(answers('node', { [key]: `a${ch}b` }), dir, undefined, D), new RegExp(key), `${key} ${ch.charCodeAt(0)}`);
    }
  }
  assert.throws(() => plan(answers('node', { targets: ['linux\u0000'] }), dir, undefined, D), /targets/);
});

test('one-line fields reject a newline; domainRules may hold several lines as list items', () => {
  const dir = makeProject('empty');
  for (const key of ['useCase', 'repoName', 'deployTarget', 'deployTrigger', 'deployRollback', 'check', 'healthEndpoint']) {
    assert.throws(() => plan(answers('node', { [key]: 'a\nb' }), dir, undefined, D), new RegExp(key), key);
  }
  const claude = find(plan(answers('node', { domainRules: 'No scraping\r\n\nKeep it small' }), dir, undefined, D), 'CLAUDE.md').content;
  assert.match(claude, /- Domain rules:\n {2}- No scraping\n {2}- Keep it small\n/);
  assert.match(find(plan(answers('node'), dir, undefined, D), 'CLAUDE.md').content, /- Domain rules: none\n/);
});

test('backticks and HTML comment markers in markdown answers throw', () => {
  const dir = makeProject('empty');
  for (const key of ['useCase', 'repoName', 'domainRules', 'deployTarget', 'deployTrigger', 'deployRollback', 'cmdLint', 'cmdTest', 'cmdBuild', 'check']) {
    for (const bad of ['a `b`', 'a <!-- b', 'a --> b']) assert.throws(() => plan(answers('node', { [key]: bad }), dir, undefined, D), new RegExp(key), `${key} ${bad}`);
  }
  assert.throws(() => plan(answers('node', { domainRules: 'fine\nbad `x`' }), dir, undefined, D), /domainRules/);
});

test('the check answer gets the GitHub expression rule too', () => {
  assert.throws(() => plan(answers('node', { check: 'x ${{ secrets.T }}' }), makeProject('empty'), undefined, D), /check/);
});

// J: setup.json keys and secrets.
test('setup.json and the decisions hold only question and fact ids; secret-like values throw without echoing', () => {
  const dir = makeProject('empty');
  const list = plan(answers('node', { check: 'npm run verify', extra: 'x', notes: 'y' }), dir, undefined, D);
  const saved = JSON.parse(find(list, '.guidebook/setup.json').content);
  const Q = JSON.parse(fs.readFileSync(path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'questions.json'), 'utf8'));
  const ids = new Set([...Q.questions.map((q) => q.id), ...Q.facts.map((f) => f.id)]);
  assert.ok(Object.keys(saved).length > 5);
  for (const k of Object.keys(saved)) assert.ok(ids.has(k), k);
  assert.ok(!('check' in saved) && !('extra' in saved));
  const secrets = ['ghp_' + 'a'.repeat(24), 'github_pat_11ABC', 'gho_' + 'b'.repeat(22), 'sk-' + 'c'.repeat(20), 'AKIA' + 'D'.repeat(16), 'Bearer abc.def', '-----BEGIN RSA PRIVATE KEY-----', 'https://user:pw@host/x'];
  for (const s of secrets) {
    for (const key of ['useCase', 'deployTarget', 'domainRules']) {
      let err;
      try { plan(answers('node', { [key]: `see ${s}` }), dir, undefined, D); } catch (e) { err = e; }
      assert.ok(err, `${key}: ${s}`);
      assert.match(err.message, new RegExp(key));
      assert.ok(!err.message.includes(s), 'the error echoed the value');
    }
  }
});

// K: links.
function link(target, at) {
  try { fs.symlinkSync(target, at, process.platform === 'win32' ? 'junction' : 'dir'); return true; } catch { return false; }
}
test('write refuses to go through a symbolic link or junction and creates nothing', (t) => {
  const outside = fs.mkdtempSync(path.join(os.tmpdir(), 'gb-setup-outside-'));
  t.after(() => fs.rmSync(outside, { recursive: true, force: true }));
  const dir = makeProject('empty');
  if (!link(outside, path.join(dir, 'docs'))) return t.skip('this machine does not allow creating a link or junction');
  const list = plan(answers('node'), dir, undefined, D);
  assert.throws(() => write(list, dir), /link/i);
  assert.deepEqual(fs.readdirSync(outside), []);
  assert.ok(!fs.existsSync(path.join(dir, 'CHANGELOG.md')), 'nothing was created before the refusal');
  const deep = makeProject('empty');
  fs.mkdirSync(path.join(deep, '.github'));
  if (!link(outside, path.join(deep, '.github', 'workflows'))) return t.skip('this machine does not allow creating a link or junction');
  assert.throws(() => write(plan(answers('node'), deep, undefined, D), deep), /link/i);
  assert.deepEqual(fs.readdirSync(outside), []);
});

test('write stays inside the real project folder when the project itself is reached through a link', (t) => {
  const real = makeProject('empty');
  const via = path.join(os.tmpdir(), `gb-setup-via-${process.pid}`);
  if (!link(real, via)) return t.skip('this machine does not allow creating a link or junction');
  t.after(() => fs.rmSync(via, { recursive: true, force: true }));
  assert.ok(write(plan(answers('node'), via, undefined, D), via).includes('docs/PLAN.md'));
  assert.ok(fs.existsSync(path.join(real, 'docs', 'PLAN.md')));
});

// Own file names: render must follow detect, never the fixed paths.
const NOT_CREATED = ['docs/PLAN.md', '.github/workflows/ci.yml', '.github/workflows/release.yml', '.github/dependabot.yml', 'CHANGELOG.md', 'SECURITY.md'];

test('adopt-custom: plan, CI, release, dependabot, changelog and security are exists at their detected paths, never create', () => {
  const dir = makeProject('adopt-custom');
  const list = plan(answers('node', { mode: 'adopt', image: 'yes', imageName: 'demo', port: '3000', startCommand: 'node s.js', healthEndpoint: '/health', runtime: '26', ...FACTS['adopt-custom'] }), dir, undefined, D);
  for (const p of ['docs/plans/app.plan.md', '.github/workflows/test.yml', '.github/workflows/publish.yml', '.github/dependabot.yaml', '.github/SECURITY.md', 'changelog.md']) {
    assert.equal(find(list, p)?.action, 'exists', p);
  }
  for (const p of NOT_CREATED) assert.ok(!find(list, p), `${p} must not be listed`);
  assert.ok(!created(list).some((p) => /plan|ci\.yml|release|dependabot|changelog|security/i.test(p)), created(list).join(', '));
  assert.equal(find(list, '.github/workflows/publish.yml').content, '', 'no release workflow is rendered');
});

test('adopt-custom through the CLI: valid JSON, nothing in the kinds is create', () => {
  const dir = makeProject('adopt-custom');
  const answersFile = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'gb-setup-answers-')), 'a.json');
  fs.writeFileSync(answersFile, JSON.stringify(answers('node', { mode: 'adopt', ...FACTS['adopt-custom'] })));
  const r = spawnSync(process.execPath, [path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'render.mjs'), dir, answersFile], { encoding: 'utf8' });
  assert.equal(r.status, 0, r.stderr);
  const list = JSON.parse(r.stdout);
  for (const p of NOT_CREATED) assert.ok(!list.some((e) => e.path === p), p);
  assert.ok(!list.some((e) => e.action === 'create' && /plan|ci\.yml|release|dependabot|changelog|security/i.test(e.path)));
  fs.rmSync(path.dirname(answersFile), { recursive: true, force: true });
});

test('case and place of CHANGELOG, README and SECURITY.md do not matter', () => {
  const cases = [
    [['CHANGELOG.md'], 'CHANGELOG.md'], [['changelog.md'], 'changelog.md'], [['CHANGELOG'], 'CHANGELOG'],
    [['README.md'], 'README.md'], [['readme.md'], 'readme.md'], [['README'], 'README'],
    [['SECURITY.md'], 'SECURITY.md'], [['security.md'], 'security.md'], [['.github/SECURITY.md'], '.github/SECURITY.md'], [['docs/security.md'], 'docs/security.md'],
  ];
  for (const [[file], shown] of cases) {
    const dir = makeProject('empty');
    put(dir, file, 'mine\n');
    const list = plan(answers('node'), dir, undefined, D);
    const row = find(list, shown);
    assert.ok(row && row.action !== 'create', `${file}: ${row?.action}`);
    const kind = /^readme/i.test(file) ? /^readme/i : /^changelog/i.test(file) ? /^changelog/i : /security/i;
    assert.ok(!list.some((e) => e.action === 'create' && kind.test(path.basename(e.path))), file);
  }
});

test('release is rendered against the detected CI file, and the plan asks to confirm it', () => {
  const dir = makeProject('empty');
  put(dir, '.github/workflows/test.yml', 'name: test\non: push\n');
  const list = plan(answers('node', { ciWorkflow: 'test.yml', releaseWorkflow: 'none' }), dir, undefined, D);
  assert.equal(find(list, '.github/workflows/test.yml').action, 'exists');
  assert.ok(!find(list, '.github/workflows/ci.yml'));
  const release = find(list, '.github/workflows/release.yml');
  assert.equal(release.action, 'create');
  assert.match(release.content, /actions\/workflows\/test\.yml\/runs/);
  assert.doesNotMatch(release.content, /workflows\/ci\.yml/);
  assert.match(find(list, 'docs/PLAN.md').content, /- \[ \] \*\*Confirm the CI workflow runs on pushes to the default branch\.\*\* `test\.yml` must: the release workflow requires a successful run for the tagged commit\./);
  const fresh = plan(answers('node'), makeProject('empty'), undefined, D);
  assert.match(find(fresh, '.github/workflows/release.yml').content, /workflows\/ci\.yml\/runs/);
  assert.doesNotMatch(find(fresh, 'docs/PLAN.md').content, /Confirm the CI workflow/);
  const own = makeProject('adopt-custom');
  assert.doesNotMatch(find(plan(answers('node', FACTS['adopt-custom']), own, undefined, D), 'docs/plans/app.plan.md').content, /Confirm the CI workflow/);
});

test('a CI file name outside [A-Za-z0-9._-]+.ya?ml is refused for the release query', () => {
  const dir = makeProject('empty');
  put(dir, '.github/workflows/my ci.yml', 'name: x\non: push\n');
  assert.throws(() => plan(answers('node', { ciWorkflow: 'my ci.yml', releaseWorkflow: 'none' }), dir, undefined, D), /CI workflow file name/);
});

test('go mod init names the module path: GitHub remote owner, else a placeholder', () => {
  const task = (d, over) => find(plan(answers('go', over), makeProject('empty'), d, D), 'docs/PLAN.md').content;
  const base = { exists: () => false, hasTests: false };
  assert.match(task({ ...base, owner: 'me' }), /Create `go\.mod` and commit it\.\*\* Run `go mod init github\.com\/me\/demo`\./);
  assert.match(task({ ...base, owner: null }), /Run `go mod init <module path>`\./);
  assert.match(task({ ...base, owner: 'me' }, { repoName: 'bad name' }), /go mod init <module path>/);
  assert.match(task({ ...base, owner: 'a b' }), /go mod init <module path>/);
  const dir = makeProject('empty');
  spawnSync('git', ['init', '-q'], { cwd: dir });
  spawnSync('git', ['remote', 'add', 'origin', 'git@github.com:octo-cat/demo.git'], { cwd: dir });
  assert.match(find(plan(answers('go'), dir, undefined, D), 'docs/PLAN.md').content, /go mod init github\.com\/octo-cat\/demo`/);
  const other = makeProject('empty');
  spawnSync('git', ['init', '-q'], { cwd: other });
  spawnSync('git', ['remote', 'add', 'origin', 'https://example.com/me/demo.git'], { cwd: other });
  assert.match(find(plan(answers('go'), other, undefined, D), 'docs/PLAN.md').content, /go mod init <module path>/);
});

// The invariant: no path twice, no create for a path on disk, no second file of a kind the project has.
const KIND_NAMES = ['empty', 'node', 'python', 'go', 'docker', 'other', 'adopt-node', 'adopt-custom', 'adopt-ci-tags', 'adopt-planpath-missing', 'plan-conflict'];
const PRESET_NAMES = ['node', 'python', 'go', 'docker', 'other'];
function assertInvariant(list, dir, label) {
  const seen = new Set();
  for (const e of list) {
    const key = e.path.toLowerCase();
    assert.ok(!seen.has(key), `${label}: ${e.path} is listed twice`);
    seen.add(key);
    if (e.action === 'create') assert.ok(!fs.existsSync(path.join(dir, e.path)), `${label}: ${e.path} exists on disk but reads create`);
  }
}

test('every fixture kind and every preset: no path twice and no create for a path that exists', () => {
  for (const kind of KIND_NAMES) {
    for (const preset of PRESET_NAMES) {
      const dir = makeProject(kind);
      for (const mode of ['new', 'adopt']) assertInvariant(plan(answers(preset, { mode, ...FACTS[kind] }), dir, undefined, D), dir, `${kind} ${preset} ${mode}`);
    }
  }
});

test('a row whose own path exists reads exists or propose, even when the kind lookup misses it', () => {
  const d = { exists: (p) => ['docs/PLAN.md', 'CLAUDE.md', 'scripts/check.mjs'].includes(p), hasTests: true, found: {} };
  const list = plan(answers('node'), makeProject('empty'), d, D);
  assert.equal(find(list, 'docs/PLAN.md').action, 'exists');
  assert.equal(find(list, 'CLAUDE.md').action, 'propose');
  assert.equal(find(list, 'scripts/check.mjs').action, 'exists');
});

test('adopt-ci-tags: one workflow is CI and release, one exists row, no release.yml', () => {
  const dir = makeProject('adopt-ci-tags');
  const list = plan(answers('node', { mode: 'adopt', ...FACTS['adopt-ci-tags'] }), dir, undefined, D);
  assert.deepEqual(list.filter((e) => e.path.startsWith('.github/workflows/')).map((e) => [e.path, e.action]), [['.github/workflows/ci.yml', 'exists']]);
  assert.doesNotMatch(find(list, 'docs/PLAN.md').content, /Confirm the CI workflow/);
});

test('planPath configured and missing: the plan is created at planPath, never at an existing docs/PLAN.md', () => {
  const dir = makeProject('adopt-planpath-missing');
  const list = plan(answers('node', { mode: 'adopt' }), dir, undefined, D);
  assert.equal(find(list, 'plans/p.md')?.action, 'create');
  assert.match(find(list, 'plans/p.md').content, /### M0 Setup/);
  assert.ok(!find(list, 'docs/PLAN.md'));
  put(dir, 'docs/PLAN.md', '# Old\n');
  const again = plan(answers('node', { mode: 'adopt' }), dir, undefined, D);
  assert.equal(find(again, 'plans/p.md')?.action, 'create');
  assert.notEqual(find(again, 'docs/PLAN.md')?.action, 'create');
  assertInvariant(again, dir, 'planPath with docs/PLAN.md');
  for (const bad of ['../out.md', path.join(os.tmpdir(), 'abs.md'), '/abs/p.md', '.guidebook/config.json']) {
    const p = makeProject('empty');
    put(p, '.guidebook/config.json', JSON.stringify({ planPath: bad }));
    assert.throws(() => plan(answers('node', { mode: 'adopt' }), p, undefined, D), /planPath/, bad);
  }
});

// The owner decides which workflow is CI and which releases (ciWorkflow, releaseWorkflow); detect only suggests.
const wfRows = (list) => list.filter((e) => e.path.startsWith('.github/workflows/')).map((e) => [e.path, e.action]);

test('test-and-publish.yml on push, pull_request and tags named for both facts: one exists row, no ci.yml, no release.yml', () => {
  const dir = makeProject('empty');
  put(dir, '.github/workflows/test-and-publish.yml', 'on:\n  push:\n    branches: [main]\n    tags: ["v*"]\n  pull_request:\n');
  const list = plan(answers('node', { ciWorkflow: 'test-and-publish.yml', releaseWorkflow: 'test-and-publish.yml' }), dir, undefined, D);
  assert.deepEqual(wfRows(list), [['.github/workflows/test-and-publish.yml', 'exists']]);
  assert.doesNotMatch(find(list, 'docs/PLAN.md').content, /Confirm the CI workflow/);
  assertInvariant(list, dir, 'test-and-publish');
});

test('only stale.yml and codeql.yml with both facts none: ci.yml and release.yml are created, release queries ci.yml', () => {
  const dir = makeProject('empty');
  put(dir, '.github/workflows/stale.yml', 'on:\n  schedule:\n    - cron: "0 0 * * *"\n');
  put(dir, '.github/workflows/codeql.yml', 'on: push\n');
  const list = plan(answers('node', { ciWorkflow: 'none', releaseWorkflow: 'none' }), dir, undefined, D);
  assert.deepEqual(wfRows(list), [['.github/workflows/ci.yml', 'create'], ['.github/workflows/release.yml', 'create']]);
  assert.match(find(list, '.github/workflows/release.yml').content, /actions\/workflows\/ci\.yml\/runs/);
  assert.doesNotMatch(find(list, '.github/workflows/release.yml').content, /codeql\.yml/);
  assert.doesNotMatch(find(list, 'docs/PLAN.md').content, /Confirm the CI workflow/);
});

test('workflows present and a fact missing: the error names it and lists the files, suggestions first, then none', () => {
  const dir = makeProject('empty');
  put(dir, '.github/workflows/stale.yml', 'on:\n  schedule:\n    - cron: "0 0 * * *"\n');
  put(dir, '.github/workflows/codeql.yml', 'on: push\n');
  put(dir, '.github/workflows/test-and-publish.yml', 'on:\n  push:\n    tags: ["v*"]\n    branches: [main]\n  pull_request:\n');
  const options = (msg, fact) => new RegExp(`${fact} is not set: answer with one of \\[([^\\]]*)\\]`).exec(msg)?.[1];
  assert.throws(() => plan(answers('node'), dir, undefined, D), (err) => {
    assert.equal(options(err.message, 'ciWorkflow'), 'test-and-publish.yml, codeql.yml, stale.yml, none');
    assert.equal(options(err.message, 'releaseWorkflow'), 'test-and-publish.yml, codeql.yml, stale.yml, none');
    return true;
  });
  assert.throws(() => plan(answers('node', { ciWorkflow: 'codeql.yml' }), dir, undefined, D), (err) => /releaseWorkflow/.test(err.message) && !/ciWorkflow/.test(err.message));
  assert.throws(() => plan(answers('node', { releaseWorkflow: 'none' }), dir, undefined, D), (err) => /ciWorkflow/.test(err.message) && !/releaseWorkflow/.test(err.message));
  for (const bad of ['nope.yml', 'ci.yml', '', 'None']) {
    assert.throws(() => plan(answers('node', { ciWorkflow: bad, releaseWorkflow: 'none' }), dir, undefined, D), /ciWorkflow/, bad);
    assert.throws(() => plan(answers('node', { ciWorkflow: 'none', releaseWorkflow: bad }), dir, undefined, D), /releaseWorkflow/, bad);
  }
  // A chosen file is exists; detect's heuristics never override the answer.
  const picked = plan(answers('node', { ciWorkflow: 'stale.yml', releaseWorkflow: 'none' }), dir, undefined, D);
  assert.deepEqual(wfRows(picked), [['.github/workflows/stale.yml', 'exists'], ['.github/workflows/release.yml', 'create']]);
  assert.match(find(picked, '.github/workflows/release.yml').content, /actions\/workflows\/stale\.yml\/runs/);
  assert.match(find(picked, 'docs/PLAN.md').content, /- \[ \] \*\*Confirm the CI workflow runs on pushes to the default branch\.\*\* `stale\.yml` must:/);
  assert.ok(plan(answers('node', { ciWorkflow: '.github/workflows/codeql.yml', releaseWorkflow: 'none' }), dir, undefined, D));
});

test('no workflow files: both facts default to none and nothing is asked', () => {
  const list = plan(answers('node'), makeProject('empty'), undefined, D);
  assert.deepEqual(wfRows(list), [['.github/workflows/ci.yml', 'create'], ['.github/workflows/release.yml', 'create']]);
  const own = plan(answers('node'), makeProject('empty'), { exists: () => false, hasTests: true }, D);
  assert.deepEqual(wfRows(own), [['.github/workflows/ci.yml', 'create'], ['.github/workflows/release.yml', 'create']]);
});

const CI_TASK = (f) => `- [ ] **Add a CI workflow that runs the check command.** \`${f}\` holds the name \`ci.yml\`, so setup did not create one.`;
const REL_TASK = (f) => `- [ ] **Add a tag release workflow.** \`${f}\` holds the name \`release.yml\`, so setup did not create one.`;

test('ciWorkflow none while ci.yml exists: no second CI file, no release file, two plan tasks', () => {
  const dir = makeProject('empty');
  put(dir, '.github/workflows/ci.yml', 'on: push\n');
  const list = plan(answers('node', { ciWorkflow: 'none', releaseWorkflow: 'none' }), dir, undefined, D);
  assert.deepEqual(wfRows(list), []);
  const text = find(list, 'docs/PLAN.md').content;
  assert.ok(text.includes(CI_TASK('ci.yml')), text);
  assert.match(text, /- \[ \] \*\*Add a tag release workflow\.\*\* .*CI/);
  assertInvariant(list, dir, 'ci-none-taken');
});

test('ciWorkflow none with ci.yaml or CI.yml present: the existing name is refused, case-insensitively', () => {
  for (const name of ['ci.yaml', 'CI.yml', 'Ci.YAML']) {
    const dir = makeProject('empty');
    put(dir, `.github/workflows/${name}`, 'on: push\n');
    const list = plan(answers('node', { ciWorkflow: 'none', releaseWorkflow: 'none' }), dir, undefined, D);
    assert.deepEqual(wfRows(list), [], name);
    assert.ok(find(list, 'docs/PLAN.md').content.includes(CI_TASK(name)), name);
  }
});

test('releaseWorkflow none while release.yml exists (not a tag release): no release file, a plan task, CI still rendered', () => {
  const rel = makeProject('empty');
  put(rel, '.github/workflows/release.yml', 'on:\n  release:\n    types: [created]\n');
  const list = plan(answers('node', { ciWorkflow: 'none', releaseWorkflow: 'none' }), rel, undefined, D);
  assert.deepEqual(wfRows(list), [['.github/workflows/ci.yml', 'create']]);
  assert.ok(find(list, 'docs/PLAN.md').content.includes(REL_TASK('release.yml')));
  assert.doesNotMatch(find(list, 'docs/PLAN.md').content, /Add a CI workflow/);
  const yaml = makeProject('empty');
  put(yaml, '.github/workflows/Release.YAML', 'on: workflow_dispatch\n');
  const l2 = plan(answers('node', { ciWorkflow: 'none', releaseWorkflow: 'none' }), yaml, undefined, D);
  assert.deepEqual(wfRows(l2), [['.github/workflows/ci.yml', 'create']]);
  assert.ok(find(l2, 'docs/PLAN.md').content.includes(REL_TASK('Release.YAML')));
  const named = plan(answers('node', { ciWorkflow: 'none', releaseWorkflow: 'release.yml' }), rel, undefined, D);
  assert.deepEqual(wfRows(named), [['.github/workflows/ci.yml', 'create'], ['.github/workflows/release.yml', 'exists']]);
  assert.equal(find(named, '.github/workflows/release.yml').content, '');
  assert.doesNotMatch(find(named, 'docs/PLAN.md').content, /Add a tag release workflow/);
});

test('the old errors are gone: none with a taken name never throws', () => {
  const dir = makeProject('empty');
  put(dir, '.github/workflows/ci.yml', 'on: push\n');
  put(dir, '.github/workflows/release.yml', 'on: push\n');
  assert.doesNotThrow(() => plan(answers('node', { ciWorkflow: 'none', releaseWorkflow: 'none' }), dir, undefined, D));
});

test('the CI file name check accepts .yml and .yaml in any case', () => {
  const dir = makeProject('empty');
  put(dir, '.github/workflows/Test.YML', 'name: x\non: push\n');
  assert.match(find(plan(answers('node', { ciWorkflow: 'Test.YML', releaseWorkflow: 'none' }), dir, undefined, D), '.github/workflows/release.yml').content, /workflows\/Test\.YML\/runs/);
});

test('a check with zero steps: a plan task says so, the script says the same and still exits 0', () => {
  const dir = makeProject('empty');
  const list = plan(answers('other'), dir, undefined, D);
  const TASK = "**Add the project's check commands to `scripts/check.mjs`.** None are configured.";
  assert.ok(find(list, 'docs/PLAN.md').content.includes(`- [ ] ${TASK}`));
  assert.ok(!find(plan(answers('node'), makeProject('empty'), undefined, D), 'docs/PLAN.md').content.includes('None are configured'));
  write(list, dir);
  const r = spawnSync(process.execPath, ['scripts/check.mjs'], { cwd: dir, encoding: 'utf8' });
  assert.equal(r.status, 0, r.stdout + r.stderr);
  assert.ok(r.stdout.includes("check: Add the project's check commands to scripts/check.mjs: none are configured."), r.stdout);
});

// .gitignore: created when missing, never changed; the plan names a missing main entry.
const GI = '.gitignore';
const COMMON = ['.env', '.env.*', '!.env.example', '.DS_Store', 'Thumbs.db', '.claude/settings.local.json'];
const GI_PRESET = {
  node: ['node_modules/', 'dist/', 'coverage/', '*.log'],
  python: ['.venv/', '__pycache__/', '*.pyc', '.ruff_cache/', '.pytest_cache/', 'dist/', 'build/', '*.egg-info/'],
  go: ['bin/', '*.test', '*.out'],
  docker: [],
  other: [],
};

test('.gitignore is created for every preset with the common block and the preset block', () => {
  for (const preset of PRESET_NAMES) {
    const e = find(plan(answers(preset), makeProject('empty'), undefined, D), GI);
    assert.equal(e?.action, 'create', preset);
    const lines = e.content.split('\n');
    for (const l of [...COMMON, ...GI_PRESET[preset]]) assert.ok(lines.includes(l), `${preset}: ${l}`);
    for (const other of PRESET_NAMES.filter((p) => p !== preset)) {
      for (const l of GI_PRESET[other].filter((x) => !GI_PRESET[preset].includes(x))) assert.ok(!lines.includes(l), `${preset} must not hold ${l}`);
    }
  }
});

test('.gitignore is created in adopt mode too, and written to disk', () => {
  const dir = makeProject('empty');
  const list = plan(answers('python', { mode: 'adopt' }), dir, undefined, D);
  assert.equal(find(list, GI).action, 'create');
  assert.ok(write(list, dir).includes(GI));
  assert.match(fs.readFileSync(path.join(dir, GI), 'utf8'), /^\.venv\/$/m);
});

test('an existing .gitignore is exists and keeps its bytes', () => {
  const dir = makeProject('empty');
  put(dir, GI, 'mine\n');
  const list = plan(answers('node'), dir, undefined, D);
  assert.equal(find(list, GI).action, 'exists');
  write(list, dir);
  assert.equal(fs.readFileSync(path.join(dir, GI), 'utf8'), 'mine\n');
});

test('an existing .gitignore without the main entry adds an M0 task; with it, none', () => {
  const task = (preset, entry) => new RegExp(`- \\[ \\] \\*\\*Add \`${entry}\` to \`\\.gitignore\`\\.\\*\\*`);
  const planOf = (preset, text) => {
    const dir = makeProject('empty');
    if (text !== null) put(dir, GI, text);
    return find(plan(answers(preset), dir, undefined, D), 'docs/PLAN.md').content;
  };
  assert.match(planOf('node', 'dist/\n'), task('node', 'node_modules/'));
  assert.match(planOf('python', '*.pyc\n'), task('python', '\\.venv'));
  for (const text of ['node_modules\n', 'node_modules/\n', '/node_modules/\r\n', '# c\n  node_modules/  \n']) assert.doesNotMatch(planOf('node', text), /to `\.gitignore`/, text);
  for (const text of ['.venv\n', '.venv/\n', '/.venv\n']) assert.doesNotMatch(planOf('python', text), /to `\.gitignore`/, text);
  assert.match(planOf('node', '# node_modules\n'), /Add `node_modules\/` to/);
  assert.doesNotMatch(planOf('node', null), /to `\.gitignore`/, 'a created .gitignore needs no task');
  assert.doesNotMatch(planOf('go', 'x\n'), /to `\.gitignore`/);
  assert.doesNotMatch(planOf('other', 'x\n'), /to `\.gitignore`/);
});

test('an oversized or non-regular .gitignore is not read: it adds the task and stays exists', () => {
  const big = makeProject('empty');
  put(big, GI, `${'x'.repeat(300 * 1024)}\nnode_modules/\n`);
  const list = plan(answers('node'), big, undefined, D);
  assert.equal(find(list, GI).action, 'exists');
  assert.match(find(list, 'docs/PLAN.md').content, /Add `node_modules\/` to `\.gitignore`/);
  const dirGi = makeProject('empty');
  fs.mkdirSync(path.join(dirGi, GI));
  assert.match(find(plan(answers('node'), dirGi, undefined, D), 'docs/PLAN.md').content, /Add `node_modules\/` to/);
});

// A re-run from the stored answers: setup's own ci.yml and release.yml must read as exists, not as taken names.
const rerun = (dir, over = {}) => ({ ...JSON.parse(fs.readFileSync(path.join(dir, '.guidebook', 'setup.json'), 'utf8')), ...over });
const firstRun = (over = {}) => {
  const dir = makeProject('empty');
  write(plan(answers('node', over), dir, undefined, D), dir);
  return dir;
};

test('setup.json stores the resulting workflow state: ci.yml and release.yml when setup created them', () => {
  const dir = firstRun();
  const stored = JSON.parse(fs.readFileSync(path.join(dir, '.guidebook', 'setup.json'), 'utf8'));
  assert.equal(stored.ciWorkflow, 'ci.yml');
  assert.equal(stored.releaseWorkflow, 'release.yml');
});

test('a re-run from the stored answers: every row exists, no CI or release task, no error', () => {
  const dir = firstRun();
  const list = plan(rerun(dir), dir, undefined, D);
  for (const e of list) assert.equal(e.action, 'exists', `${e.path} is ${e.action}`);
  const m0 = find(list, 'docs/PLAN.md').content;
  assert.doesNotMatch(m0, /Add a CI workflow/);
  assert.doesNotMatch(m0, /Add a tag release workflow/);
});

test('a re-run with a changed answer makes CLAUDE.md propose again; README stays exists', () => {
  const dir = firstRun();
  const list = plan(rerun(dir, { cmdTest: 'npm run other' }), dir, undefined, D);
  assert.equal(find(list, 'CLAUDE.md').action, 'propose');
  assert.match(find(list, 'CLAUDE.md').content, /npm run other/);
  assert.equal(find(list, 'README.md').action, 'exists');
});

test('deployment wording for an undecided target, trigger and rollback, any case, and a decided one', () => {
  const dir = makeProject('empty');
  const text = (over) => find(plan(answers('node', over), dir, undefined, D), 'docs/PLAN.md').content;
  const undecided = text({ deployTarget: 'Not Decided', deployTrigger: 'NOT DECIDED', deployRollback: ' not decided ' });
  assert.match(undecided, /- \[ \] \*\*Decide where the project is deployed\.\*\*/);
  assert.match(undecided, /- \[ \] \*\*Decide what triggers a deployment\.\*\*/);
  assert.match(undecided, /- \[ \] \*\*Decide how a deployment is rolled back\.\*\*/);
  assert.doesNotMatch(undecided.split('## Decisions')[0], /not decided/i);
  const blank = text({ deployTarget: 'Unraid', deployTrigger: '', deployRollback: '' });
  assert.match(blank, /- \[ \] \*\*Decide what triggers a deployment\.\*\*/);
  assert.match(blank, /- \[ \] \*\*Decide how a deployment is rolled back\.\*\*/);
  const decided = text({ deployTarget: 'Unraid', deployTrigger: 'tag', deployRollback: 'redeploy last tag', healthEndpoint: '/health' });
  assert.match(decided, /\*\*Write and test the deployment\.\*\* Target: Unraid\./);
  assert.match(decided, /\*\*Set up the deployment trigger\.\*\* Trigger: tag\./);
  assert.match(decided, /\*\*Test the rollback\.\*\* Rollback: redeploy last tag\./);
  assert.match(decided, /\*\*Check the health endpoint after each deployment\.\*\* Endpoint: \/health\./);
});

test('the M2 Security task names only the scans chosen', () => {
  const dir = makeProject('empty');
  const text = (scans) => find(plan(answers('node', { scans }), dir, undefined, D), 'docs/PLAN.md').content;
  const without = text(['securityMilestone', 'audit', 'secrets']);
  assert.match(without, /- \[ \] \*\*Read the scan results and fix what they report\.\*\* Scans: dependency audit and secret scan\./);
  assert.doesNotMatch(without, /CodeQL/);
  assert.match(text(['securityMilestone', 'codeql', 'audit', 'imageScan', 'secrets']), /Scans: CodeQL, dependency audit, image scan and secret scan\./);
  assert.match(text(['securityMilestone', 'codeql']), /Scans: CodeQL\./);
  assert.doesNotMatch(text(['securityMilestone', 'dependabot']), /results and fix/);
});

test('every generated plan task is "- [ ] **<header>.** <details>" with a header of at most 80 characters', () => {
  const dir = makeProject('empty');
  const over = { repoVisibility: 'public', image: 'yes', imageName: 'ghcr.io/o/app', startCommand: 'node app.js', port: '3000', deployTarget: 'a long target name'.repeat(5), deployTrigger: 'tag', deployRollback: 'redeploy', healthEndpoint: '/health', scans: ['securityMilestone', 'codeql', 'audit', 'imageScan', 'secrets'] };
  let seen = 0;
  for (const preset of ['node', 'python', 'go', 'docker', 'other']) {
    const text = find(plan(answers(preset, over), dir, undefined, D), 'docs/PLAN.md').content;
    for (const line of text.split('\n').filter((l) => l.startsWith('- [ ]'))) {
      const m = /^- \[ \] \*\*(.+?\.)\*\*( .+)?$/.exec(line);
      assert.ok(m && m[1].length <= 80, line);
      seen++;
    }
  }
  assert.ok(seen > 30, `${seen} tasks checked`);
});

// The owner's files: the trust record, Claude settings, .claude.json and installed plugins.
const OWNERS = [
  '.git/guidebook/trust.json', '.GIT\\Guidebook\\Trust.JSON', '.claude/settings.json', '.claude/settings.local.json',
  'sub/../.claude/settings.json', '.Claude\\Settings.local.json', '.claude/settings.json.', '.claude.json',
  'sub/.claude.json', '.claude/plugins/p/guard.mjs', 'sub/.claude/plugins/x.json',
];

test('write refuses the trust record, Claude settings, .claude.json and installed plugins', () => {
  const dir = makeProject('empty');
  for (const p of OWNERS) assert.throws(() => write([{ path: p, content: '{}', action: 'create' }], dir), /never writes/, p);
  assert.ok(write([{ path: '.claude/agents/a.md', content: 'a', action: 'create' }], dir).length, 'other .claude files are not refused');
});

test('plan never lists an owner file, and a rendered project has no trust record and no auto level', () => {
  const dir = makeProject('empty');
  for (const planPath of ['.claude/settings.json', '.claude.json', '.claude/plugins/p.md']) {
    put(dir, '.guidebook/config.json', JSON.stringify({ planPath }));
    assert.throws(() => plan(answers('node'), dir, undefined, D), /planPath/, planPath);
  }
  const clean = makeProject('empty');
  const list = plan(answers('node'), clean, undefined, D);
  for (const p of paths(list)) assert.ok(!/trust\.json|\.claude\.json|\.claude\/(settings|plugins)/i.test(p), p);
  for (const e of list) assert.ok(!/"autonomy"\s*:\s*"auto"/.test(e.content), e.path);
  write(list, clean);
  assert.ok(!fs.existsSync(path.join(clean, '.git', 'guidebook', 'trust.json')));
  assert.ok(!fs.existsSync(path.join(clean, '.guidebook', 'config.json')));
});

test('setup.json keeps autoOffered', () => {
  const dir = makeProject('empty');
  const list = plan(answers('node', { autoOffered: true }), dir, undefined, D);
  assert.equal(JSON.parse(find(list, '.guidebook/setup.json').content).autoOffered, true);
});
