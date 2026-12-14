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

// The allow lines of section 6 of docs/specs/2026-12-12-automation-design.md.
const ALLOW_RULES = [
  'git push', 'git tag', 'gh pr create', 'gh pr edit', 'gh pr ready', 'gh pr comment', 'gh pr merge', 'gh pr review',
  'gh pr view', 'gh pr checks', 'gh run list', 'gh run view', 'gh run watch', 'gh release create', 'gh release edit',
  'gh release upload', 'gh workflow run', 'gh api', 'gh repo create', 'gh repo edit',
  'git fetch', 'git pull', 'git switch', 'git status', 'git diff', 'git log', 'git add', 'git commit',
].map((c) => `Bash(${c} *)`);

test('autoOffer has a prompt and two options, keep asking first', () => {
  const offer = load().autoOffer;
  assert.ok(offer, 'autoOffer missing');
  assert.ok(typeof offer.prompt === 'string' && offer.prompt.length > 0);
  assert.deepEqual(offer.options, ['keep asking', 'run fully automatic']);
});

test('autoOffer.allowRules are the design note lines, none forcing, skipping checks or destructive', () => {
  const rules = load().autoOffer.allowRules;
  assert.deepEqual(rules, ALLOW_RULES);
  for (const r of rules) {
    assert.ok(!/--force|(^|\s)-f(\s|\)|$)|--no-verify|--admin/.test(r), r);
    assert.ok(!/^Bash\((gh repo delete|gh release delete|gh secret|gh variable)/.test(r), r);
  }
});

test('autoOffer.confirmation names what auto does, blocks, asks and how to turn it back', () => {
  const offer = load().autoOffer;
  const text = offer.confirmation;
  assert.ok(typeof text === 'string' && text.length <= 900, `${text?.length} characters`);
  const needles = [
    'pull requests', 'merge after green CI', 'tag', 'release', 'deploy', 'publish pages',
    'force-push', 'default branch', 'skipping checks',
    'destructive actions', 'weakening branch protection or security settings', 'Claude settings and permissions',
    'new dependencies', 'missing secret', 'pull request approval', 'unknown gh commands',
    'this machine only', 'bypassPermissions', 'config line', 'trust record', 'by hand', 'setup prints', 'remove them',
    'set autonomy to ask, push or merge', '.guidebook/config.json', 'lower the trust record', 'delete the trust record', 'guard asks', 'you approve',
  ];
  for (const n of needles) assert.ok(text.toLowerCase().includes(n.toLowerCase()), `confirmation lacks "${n}"`);
  for (const t of [offer.prompt, text]) assert.ok(!/token|password|api key/i.test(t), t);
});

// decisions 31, 36 and 37
test('setup grants push and merge in the trust record, on a re-run too, and commits what the auto offer changed', () => {
  const read = (n) => fs.readFileSync(path.join(here, '..', n), 'utf8');
  const skill = read('SKILL.md');
  assert.match(skill, /`push` or `merge`.*re-run.*\[auto\.md\]\(auto\.md\)/);
  const auto = read('auto.md');
  for (const n of ['`push` or `merge`', 'trust record', '{ "autonomy": "<level>" }', 'do not ask the level again', 'bypassPermissions',
    '`.guidebook/config.json` and `.guidebook/setup.json`', 'setup pull request', 'watch CI again', 'merged already', 'never commit the trust record']) {
    assert.ok(auto.includes(n), `auto.md lacks "${n}"`);
  }
});

test('ciWorkflow and releaseWorkflow are facts without a default', () => {
  for (const id of ['ciWorkflow', 'releaseWorkflow']) {
    const f = load().facts.find((x) => x.id === id);
    assert.ok(f, `${id} fact missing`);
    assert.ok(!('default' in f), id);
  }
});

test('setup re-run at auto writes the record after the confirmation, and lowers it with the level', () => {
  const auto = fs.readFileSync(path.join(here, '..', 'auto.md'), 'utf8');
  assert.match(auto, /re-run where the config is at `auto` and no record grants it.*`confirmation`.*`autoSubagents`/);
  assert.match(auto, /lowers the level.*lower the trust record/i);
  assert.match(fs.readFileSync(path.join(here, '..', 'SKILL.md'), 'utf8'), /`auto` on a re-run.*\[auto\.md\]/);
});

test('rule 9 names pull request approval and unknown gh commands as still asked', () => {
  const rules = fs.readFileSync(path.join(here, '..', '..', 'standing-rules', 'core.md'), 'utf8');
  const rule = rules.split('\n').find((l) => l.startsWith('9. '));
  assert.match(rule, /still asked:.*PR approval.*unknown `gh` commands/);
});
