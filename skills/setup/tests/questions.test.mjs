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
const PRESETS = {
  node: { runtime: '26', cmdInstall: 'npm ci', cmdLint: 'detect', cmdTypecheck: 'detect', cmdTest: 'detect', cmdBuild: 'detect', audit: 'npm audit --audit-level=high' },
  python: { runtime: '3.12', cmdInstall: 'uv sync', cmdLint: 'uv run ruff check .', cmdTypecheck: '', cmdTest: 'uv run python -m unittest discover -s tests', cmdBuild: '', audit: 'uvx pip-audit' },
  go: { runtime: null, cmdInstall: 'go mod download', cmdLint: 'go vet ./...', cmdTypecheck: '', cmdTest: 'go test ./...', cmdBuild: 'go build ./...', audit: 'govulncheck' },
  docker: { runtime: null, cmdInstall: null, cmdLint: null, cmdTypecheck: null, cmdTest: null, cmdBuild: null, audit: '' },
  other: { runtime: null, cmdInstall: null, cmdLint: null, cmdTypecheck: null, cmdTest: null, cmdBuild: null, audit: '' },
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
    'cmdInstall', 'cmdLint', 'cmdTypecheck', 'cmdTest', 'cmdE2e', 'cmdBuild', 'ciMatrix', 'e2eInCi', 'scans', 'image', 'imageName',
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

test('scans default follows the Security by access table', () => {
  const s = q(load(), 'scans');
  assert.equal(s.type, 'list');
  const priv = ['audit', 'dependabot', 'secrets', 'securityMd'];
  const pub = [...priv, 'codeql', 'imageScan', 'securityMilestone'];
  assert.deepEqual(s.default, { private: priv, public: pub });
  for (const k of pub) assert.ok(s.options.includes(k), `option ${k}`);
});

test('no prompt asks for a token, password or api key', () => {
  for (const x of load().questions) assert.ok(!/token|password|api key/i.test(x.prompt), x.id);
});
