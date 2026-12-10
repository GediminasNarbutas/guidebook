import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
const file = path.join(here, '..', 'questions.json');
const load = () => JSON.parse(fs.readFileSync(file, 'utf8'));
const q = (data, id) => data.questions.find((x) => x.id === id);

const GROUPS = [
  'Project', 'Project rules', 'Environment', 'Stack', 'CI', 'Security',
  'Release', 'Deployment', 'Git', 'Autonomy', 'Existing rules',
];

// The design's "Preset defaults" table. "detect" = detected from package.json
// scripts, null = asked, "" = none.
// `fresh` holds the command defaults for a project with no stack files yet.
const NONE = { cmdLint: null, cmdTypecheck: null, cmdTest: null, cmdBuild: null };
const PRESETS = {
  node: { runtime: '26', cmdInstall: 'npm ci', cmdLint: 'detect', cmdTypecheck: 'detect', cmdTest: 'detect', cmdBuild: 'detect', audit: 'npm audit --audit-level=high', fresh: { cmdLint: '', cmdTypecheck: '', cmdTest: 'npm test', cmdBuild: '' } },
  python: { runtime: '3.12', cmdInstall: 'uv sync', cmdLint: 'uv run ruff check .', cmdTypecheck: '', cmdTest: 'uv run python -m unittest discover -s tests', cmdBuild: '', audit: 'uvx pip-audit', fresh: { cmdLint: 'uv run ruff check .', cmdTypecheck: '', cmdTest: 'uv run python -m unittest discover -s tests', cmdBuild: '' } },
  go: { runtime: null, cmdInstall: 'go mod download', cmdLint: 'go vet ./...', cmdTypecheck: '', cmdTest: 'go test ./...', cmdBuild: 'go build ./...', audit: 'govulncheck', fresh: { cmdLint: 'go vet ./...', cmdTypecheck: '', cmdTest: 'go test ./...', cmdBuild: 'go build ./...' } },
  docker: { runtime: null, cmdInstall: null, cmdLint: null, cmdTypecheck: null, cmdTest: null, cmdBuild: null, audit: '', fresh: NONE },
  other: { runtime: null, cmdInstall: null, cmdLint: null, cmdTypecheck: null, cmdTest: null, cmdBuild: null, audit: '', fresh: NONE },
};

test('questions.json exists and parses', () => {
  assert.ok(fs.existsSync(file), 'questions.json missing');
  const data = load();
  assert.ok(Array.isArray(data.groups) && Array.isArray(data.questions));
});

test('eleven groups in the design order', () => {
  assert.deepEqual(load().groups, GROUPS);
});

test('every question has unique id, known group, prompt, type; choice has options', () => {
  const data = load();
  const seen = new Set();
  for (const x of data.questions) {
    assert.equal(typeof x.id, 'string');
    assert.ok(!seen.has(x.id), `duplicate id ${x.id}`);
    seen.add(x.id);
    assert.ok(GROUPS.includes(x.group), `${x.id} group ${x.group}`);
    assert.ok(typeof x.prompt === 'string' && x.prompt.length > 0, `${x.id} prompt`);
    assert.ok(['choice', 'text', 'list'].includes(x.type), `${x.id} type ${x.type}`);
    if (x.type === 'choice') {
      assert.ok(Array.isArray(x.options) && x.options.length > 0, `${x.id} options`);
    }
  }
});

test('every design group has at least one question', () => {
  const data = load();
  for (const g of GROUPS) assert.ok(data.questions.some((x) => x.group === g), `group ${g} empty`);
});

test('the listed ids all exist', () => {
  const data = load();
  const ids = ['type', 'useCase', 'access', 'repoName', 'repoVisibility', 'domainRules', 'devEnv', 'targets', 'preset', 'runtime',
    'cmdInstall', 'cmdLint', 'cmdTypecheck', 'cmdTest', 'cmdE2e', 'cmdBuild', 'e2eInCi', 'scans', 'image', 'imageName',
    'startCommand', 'port', 'deployTarget', 'deployTrigger', 'deployRollback', 'healthEndpoint', 'mergeStyle', 'prePushHook',
    'autonomy', 'ruleFiles'];
  assert.deepEqual(data.questions.map((x) => x.id).sort(), [...ids].sort());
});

test('every when names an existing question or fact id', () => {
  const data = load();
  const known = new Set([...data.questions.map((x) => x.id), ...(data.facts || []).map((f) => f.id)]);
  for (const x of data.questions) {
    if (!x.when) continue;
    assert.ok(known.has(x.when.id), `${x.id} when ${x.when.id}`);
  }
});

test('autonomy has exactly ask, push, merge', () => {
  assert.deepEqual(q(load(), 'autonomy').options, ['ask', 'push', 'merge']);
});

test('targets and preset options', () => {
  const data = load();
  assert.deepEqual(q(data, 'targets').options, ['linux', 'windows', 'macos']);
  assert.deepEqual(q(data, 'preset').options, ['node', 'python', 'go', 'docker', 'other']);
});

test('image is asked only for service or website', () => {
  const w = q(load(), 'image').when;
  assert.equal(w.id, 'type');
  assert.deepEqual([...w.in].sort(), ['service', 'website']);
});

test('ruleFiles is asked only in adopt mode', () => {
  assert.deepEqual(q(load(), 'ruleFiles').when, { id: 'mode', in: ['adopt'] });
});

test('startCommand and port are asked only when an image is wanted', () => {
  const data = load();
  for (const id of ['startCommand', 'port']) {
    assert.deepEqual(q(data, id).when, { id: 'image', in: ['yes'] }, id);
  }
});

test('presetDefaults equals the design table for all five presets', () => {
  assert.deepEqual(load().presetDefaults, PRESETS);
});

test('scans default is base plus public repository plus public access, and securityMd is gone', () => {
  const s = q(load(), 'scans');
  assert.equal(s.type, 'list');
  assert.deepEqual(s.default, { base: ['audit', 'dependabot', 'secrets'], publicRepo: ['codeql'], publicAccess: ['imageScan', 'securityMilestone'] });
  assert.ok(!s.options.includes('securityMd'));
  for (const k of [...s.default.base, ...s.default.publicRepo, ...s.default.publicAccess]) assert.ok(s.options.includes(k), `option ${k}`);
});

test('repoVisibility is always asked and access means who reaches the running app', () => {
  const data = load();
  assert.equal(q(data, 'repoVisibility').when, undefined);
  assert.match(q(data, 'access').prompt, /app/i);
  assert.match(q(data, 'repoVisibility').prompt, /repository/i);
});

test('the fresh node default runs the generated test script; python and go keep their defaults', () => {
  const d = load().presetDefaults;
  assert.equal(d.node.fresh.cmdTest, 'npm test');
  assert.equal(d.python.fresh.cmdLint, 'uv run ruff check .');
  assert.equal(d.python.fresh.cmdTest, d.python.cmdTest);
  assert.equal(d.go.fresh.cmdTest, d.go.cmdTest);
});

test('no prompt asks for a token, password or api key', () => {
  for (const x of load().questions) assert.ok(!/token|password|api key/i.test(x.prompt), x.id);
});

test('ciWorkflow and releaseWorkflow are facts without a default', () => {
  for (const id of ['ciWorkflow', 'releaseWorkflow']) {
    const f = load().facts.find((x) => x.id === id);
    assert.ok(f, `${id} fact missing`);
    assert.ok(!('default' in f), id);
  }
});
