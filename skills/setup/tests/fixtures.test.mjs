import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { write, makeProject, answers, cleanup } from './fixtures.mjs';

after(cleanup);

const FILES = {
  empty: [],
  node: ['package.json', 'package-lock.json'],
  python: ['pyproject.toml', 'uv.lock', '.python-version'],
  go: ['go.mod'],
  docker: ['Dockerfile'],
  other: ['README.md'],
  'adopt-node': [
    'package.json', 'package-lock.json', '.nvmrc', '.githooks/pre-push',
    '.github/workflows/ci.yml', 'CLAUDE.md', '.claude/rules/workflow.md',
  ],
  'adopt-custom': [
    'package.json', '.github/workflows/test.yml', '.github/workflows/publish.yml', '.github/dependabot.yaml',
    '.github/SECURITY.md', 'changelog.md', '.guidebook/config.json', 'docs/plans/app.plan.md',
  ],
  'adopt-ci-tags': ['package.json', 'package-lock.json', '.github/workflows/ci.yml'],
  'adopt-planpath-missing': ['package.json', 'package-lock.json', '.guidebook/config.json'],
  'plan-conflict': ['docs/PLAN.md'],
};

test('write creates parent folders', () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'gb-fx-'));
  write(root, 'a/b/c.txt', 'x');
  assert.equal(fs.readFileSync(path.join(root, 'a', 'b', 'c.txt'), 'utf8'), 'x');
});

for (const [kind, files] of Object.entries(FILES)) {
  test(`makeProject(${kind}) builds a temp project with its files`, () => {
    const root = makeProject(kind);
    assert.ok(root.startsWith(os.tmpdir()));
    for (const f of files) assert.ok(fs.existsSync(path.join(root, f)), `${kind}: ${f}`);
    if (kind === 'empty') assert.deepEqual(fs.readdirSync(root), []);
  });
}

test('adopt-node carries the project-a facts', () => {
  const root = makeProject('adopt-node');
  const pkg = JSON.parse(fs.readFileSync(path.join(root, 'package.json'), 'utf8'));
  assert.ok(pkg.workspaces);
  assert.ok(pkg.scripts.verify);
  assert.match(fs.readFileSync(path.join(root, '.nvmrc'), 'utf8'), /^26/);
});

test('plan-conflict plan has no milestone heading', () => {
  const root = makeProject('plan-conflict');
  assert.doesNotMatch(fs.readFileSync(path.join(root, 'docs', 'PLAN.md'), 'utf8'), /^### M\d/m);
});

test('makeProject rejects an unknown kind', () => {
  assert.throws(() => makeProject('nope'), /unknown/);
});

const IDS = [
  'type', 'useCase', 'access', 'repoName', 'repoVisibility', 'domainRules', 'devEnv', 'targets',
  'preset', 'runtime', 'cmdInstall', 'cmdLint', 'cmdTypecheck', 'cmdTest', 'cmdE2e', 'cmdBuild',
  'e2eInCi', 'scans', 'image', 'imageName', 'startCommand', 'port', 'deployTarget',
  'deployTrigger', 'deployRollback', 'healthEndpoint', 'mergeStyle', 'prePushHook', 'autonomy',
  'ruleFiles',
];

test('answers returns every question id for every preset', () => {
  for (const p of ['node', 'python', 'go', 'docker', 'other']) {
    const a = answers(p);
    assert.deepEqual(Object.keys(a).sort(), [...IDS, 'mode', 'defaultBranch'].sort());
    assert.equal(a.preset, p);
  }
});

test('answers applies overrides', () => {
  const a = answers('node', { access: 'private', port: '8080' });
  assert.equal(a.access, 'private');
  assert.equal(a.port, '8080');
  assert.equal(a.cmdInstall, 'npm ci');
  assert.equal(answers('python').cmdInstall, 'uv sync');
});

const Q = JSON.parse(fs.readFileSync(path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'questions.json'), 'utf8'));

test('answers keys are the question ids plus fact ids, and values fit the options', () => {
  for (const p of ['node', 'python', 'go', 'docker', 'other']) {
    const a = answers(p);
    // A fact with neither values nor a default (ciWorkflow, releaseWorkflow) is set only when render asks for it.
    const always = Q.facts.filter((f) => 'values' in f || 'default' in f).map((f) => f.id);
    assert.deepEqual(Object.keys(a).sort(), [...Q.questions.map((q) => q.id), ...always].sort());
    assert.ok(['new', 'adopt'].includes(a.mode));
    for (const q of Q.questions) {
      if (q.type === 'choice') assert.ok(q.options.includes(a[q.id]), `${p}.${q.id}=${a[q.id]}`);
      if (q.type === 'list') {
        assert.ok(Array.isArray(a[q.id]), q.id);
        for (const v of a[q.id]) assert.ok(q.options.includes(v), `${p}.${q.id} has ${v}`);
      }
    }
  }
});

test('scans default is a function of repository visibility and access', () => {
  const d = Q.questions.find((q) => q.id === 'scans').default;
  const scans = (access, repoVisibility) => answers('node', { access, repoVisibility }).scans;
  assert.deepEqual(scans('private', 'private'), d.base);
  assert.deepEqual(scans('private', 'public'), [...d.base, ...d.publicRepo]);
  assert.deepEqual(scans('public', 'private'), [...d.base, ...d.publicAccess]);
  assert.deepEqual(scans('public', 'public'), [...d.base, ...d.publicRepo, ...d.publicAccess]);
});

test('temp projects are removed when the process exits', () => {
  const here = path.dirname(fileURLToPath(import.meta.url));
  const code = `import { makeProject } from './fixtures.mjs'; process.stdout.write(makeProject('node'));`;
  const r = spawnSync(process.execPath, ['--input-type=module', '-e', code], { cwd: here, encoding: 'utf8' });
  assert.equal(r.status, 0, r.stderr);
  assert.ok(r.stdout.startsWith(os.tmpdir()), r.stdout);
  assert.ok(!fs.existsSync(r.stdout), 'the temp project survived the process');
});
