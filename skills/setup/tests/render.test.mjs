import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { plan, write, fill } from '../render.mjs';
import { makeProject, write as put, answers } from './fixtures.mjs';
import { detect } from '../detect.mjs';
import { positionBlock, readConfig } from '../../context-keeper/position.mjs';

const D = { date: '2026-12-10' };
const find = (list, p) => list.find((e) => e.path === p);
const paths = (list) => list.map((e) => e.path);
const created = (list) => list.filter((e) => e.action === 'create').map((e) => e.path);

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
  const again = plan(answers('node'), dir, undefined, D);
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

test('adopt project gets no plan, check, hook, CI or changelog creation', () => {
  const dir = makeProject('adopt-node');
  const list = plan(answers('node', { mode: 'adopt' }), dir);
  const made = created(list);
  for (const p of ['docs/PLAN.md', 'scripts/check.mjs', '.githooks/pre-push', 'CHANGELOG.md']) assert.ok(!made.includes(p), p);
  assert.ok(!made.some((p) => p.startsWith('.github/')));
  assert.ok(!made.some((p) => p.startsWith('tests/')));
  assert.equal(find(list, 'CLAUDE.md').action, 'propose');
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
  for (const access of ['private', 'public']) {
    const dir = makeProject('empty');
    const e = find(plan(answers('node', { access }), dir), 'SECURITY.md');
    assert.equal(e.action, 'create', access);
    assert.ok(!e.content.includes('@'), access);
    if (access === 'public') assert.match(e.content, /private vulnerability reporting/i);
    else {
      assert.match(e.content, /repository owner/i);
      assert.doesNotMatch(e.content, /private vulnerability reporting/i);
    }
    put(dir, 'SECURITY.md', 'mine\n');
    assert.equal(find(plan(answers('node', { access }), dir), 'SECURITY.md').action, 'exists');
  }
});

test('licence task only for public; no LICENSE file is ever listed', () => {
  for (const access of ['private', 'public']) {
    for (const preset of ['node', 'python', 'go', 'docker', 'other']) {
      const list = plan(answers(preset, { access }), makeProject('empty'));
      const text = find(list, 'docs/PLAN.md').content;
      assert.equal(/choose a licence/i.test(text), access === 'public', `${preset} ${access}`);
      assert.ok(!list.some((e) => /(^|\/)licen[cs]e/i.test(e.path)));
    }
  }
});

test('a rendered empty project passes its own check command', () => {
  const dir = makeProject('empty');
  write(plan(answers('docker'), dir, undefined, D), dir);
  const r = spawnSync(process.execPath, ['scripts/check.mjs'], { cwd: dir, encoding: 'utf8' });
  assert.equal(r.status, 0, r.stdout + r.stderr);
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
  assert.match(empty, /- \[ \] Decide the deployment target, trigger and rollback with the owner\./);
  assert.doesNotMatch(empty, /not decided/);
  const some = text({ deployTarget: 'Unraid', deployTrigger: '', deployRollback: 'redeploy last tag' });
  assert.match(some, /deployment to Unraid/);
  assert.match(some, /Decide the deployment trigger with the owner\./);
  assert.match(some, /rollback: redeploy last tag/);
  assert.match(text({ deployTarget: 'Unraid', deployTrigger: 'tag' }), /Decide the rollback with the owner\./);
});

test('decisions are one dated numbered entry in question order, non-empty answers only', () => {
  const dir = makeProject('empty');
  const t = find(plan(answers('node', { useCase: 'Line one\nline two' }), dir, undefined, D), 'docs/PLAN.md').content;
  const block = t.slice(t.indexOf('## Decisions'));
  assert.match(block, /\n1\. 2026-12-10, owner, guidebook:setup answers:\n {3}- type: /);
  assert.ok(block.indexOf('- type:') < block.indexOf('- useCase:') && block.indexOf('- useCase:') < block.indexOf('- access:'));
  assert.doesNotMatch(block, /- domainRules:|- cmdE2e:|- mode:/);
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
