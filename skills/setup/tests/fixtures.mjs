// Test helper, not a test: temp projects and a complete answers object for setup tests.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const QUESTIONS = JSON.parse(fs.readFileSync(path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'questions.json'), 'utf8'));

export function write(root, rel, text) {
  const p = path.join(root, rel);
  fs.mkdirSync(path.dirname(p), { recursive: true });
  fs.writeFileSync(p, text);
}

const json = (o) => `${JSON.stringify(o, null, 2)}\n`;

const KINDS = {
  empty: () => ({}),
  node: () => ({
    'package.json': json({ name: 'demo', version: '1.0.0', scripts: { lint: 'eslint .', typecheck: 'tsc --noEmit', test: 'node --test', build: 'tsc' } }),
    'package-lock.json': json({ name: 'demo', lockfileVersion: 3 }),
  }),
  python: () => ({
    'pyproject.toml': '[project]\nname = "demo"\nversion = "0.1.0"\nrequires-python = ">=3.12"\n',
    'uv.lock': 'version = 1\n',
    '.python-version': '3.12\n',
  }),
  go: () => ({ 'go.mod': 'module example.com/demo\n\ngo 1.23\n' }),
  docker: () => ({ Dockerfile: 'FROM scratch\n' }),
  other: () => ({ 'README.md': '# Demo\n' }),
  'adopt-node': () => ({
    'package.json': json({
      name: 'adopt', version: '1.0.0', private: true, workspaces: ['packages/*'],
      engines: { node: '>=26' },
      scripts: { lint: 'eslint .', typecheck: 'tsc --noEmit', test: 'node --test', build: 'tsc', verify: 'npm run lint && npm run typecheck && npm test' },
    }),
    'package-lock.json': json({ name: 'adopt', lockfileVersion: 3 }),
    '.nvmrc': '26\n',
    '.githooks/pre-push': '#!/bin/sh\nnpm run verify\n',
    '.github/workflows/ci.yml': 'name: ci\non: [push]\njobs:\n  check:\n    runs-on: ubuntu-latest\n    steps:\n      - run: npm run verify\n',
    'CLAUDE.md': '# Rules\n\nUse npm run verify.\n',
    '.claude/rules/workflow.md': '# Workflow\n\nSmall commits.\n',
  }),
  // Own file names everywhere: detect finds them, render must not create a second copy of any.
  'adopt-custom': () => ({
    'package.json': json({ name: 'custom', version: '1.0.0', private: true, scripts: { lint: 'eslint .', test: 'node --test' } }),
    'package-lock.json': json({ name: 'custom', lockfileVersion: 3 }),
    '.github/workflows/test.yml': 'name: test\non:\n  push:\n    branches: [main]\njobs:\n  check:\n    runs-on: ubuntu-latest\n    steps:\n      - run: npm test\n',
    '.github/workflows/publish.yml': 'name: publish\non:\n  push:\n    tags: ["v*"]\njobs:\n  publish:\n    runs-on: ubuntu-latest\n    steps:\n      - run: echo publish\n',
    '.github/dependabot.yaml': 'version: 2\nupdates: []\n',
    '.github/SECURITY.md': '# Security\n\nMail the owner.\n',
    'changelog.md': '# Changelog\n',
    '.guidebook/config.json': json({ planPath: 'docs/plans/app.plan.md' }),
    'docs/plans/app.plan.md': '# Plan\n\n### M0 Start\n\n- [ ] First task\n',
  }),
  // One CI workflow that also runs on tags: it is both the CI and the release workflow.
  'adopt-ci-tags': () => ({
    'package.json': json({ name: 'tags', version: '1.0.0', private: true, scripts: { test: 'node --test' } }),
    'package-lock.json': json({ name: 'tags', lockfileVersion: 3 }),
    '.github/workflows/ci.yml': 'name: ci\non:\n  push:\n    branches: [main]\n    tags: ["v*"]\njobs:\n  check:\n    runs-on: ubuntu-latest\n    steps:\n      - run: npm test\n',
  }),
  // planPath is configured, its file is missing, and there is no docs/PLAN.md.
  'adopt-planpath-missing': () => ({
    'package.json': json({ name: 'pp', version: '1.0.0', private: true, scripts: { test: 'node --test' } }),
    'package-lock.json': json({ name: 'pp', lockfileVersion: 3 }),
    '.guidebook/config.json': json({ planPath: 'plans/p.md' }),
  }),
  'plan-conflict': () => ({ 'docs/PLAN.md': '# Plan\n\nSome notes without milestones.\n' }),
};

// Temp projects live under os.tmpdir(). cleanup() removes the ones this process made; the exit hook does it too.
// Only a folder makeProject created, directly inside the OS temp folder and named gb-setup-*, is ever removed.
const made = [];
export function cleanup() {
  const tmp = fs.realpathSync(os.tmpdir());
  while (made.length) {
    const root = made.pop();
    try {
      if (path.dirname(fs.realpathSync(root)) === tmp && path.basename(root).startsWith('gb-setup-')) fs.rmSync(root, { recursive: true, force: true });
    } catch { /* already gone */ }
  }
}
process.on('exit', cleanup);

export function makeProject(kind) {
  if (!KINDS[kind]) throw new Error(`unknown project kind: ${kind}`);
  const root = fs.mkdtempSync(path.join(os.tmpdir(), `gb-setup-${kind}-`));
  made.push(root);
  for (const [rel, text] of Object.entries(KINDS[kind]())) write(root, rel, text);
  return root;
}

// Preset defaults from the design's table; '' where the design says asked or none.
const PRESETS = {
  node: { runtime: '26', cmdInstall: 'npm ci', cmdLint: 'npm run lint', cmdTypecheck: 'npm run typecheck', cmdTest: 'npm test', cmdBuild: 'npm run build' },
  python: { runtime: '3.12', cmdInstall: 'uv sync', cmdLint: 'uv run ruff check .', cmdTypecheck: '', cmdTest: 'uv run python -m unittest discover -s tests', cmdBuild: '' },
  go: { runtime: '1.23', cmdInstall: 'go mod download', cmdLint: 'go vet ./...', cmdTypecheck: '', cmdTest: 'go test ./...', cmdBuild: 'go build ./...' },
  docker: { runtime: '', cmdInstall: '', cmdLint: '', cmdTypecheck: '', cmdTest: '', cmdBuild: '' },
  other: { runtime: '', cmdInstall: '', cmdLint: '', cmdTypecheck: '', cmdTest: '', cmdBuild: '' },
};

export function answers(preset, over = {}) {
  if (!PRESETS[preset]) throw new Error(`unknown preset: ${preset}`);
  const access = over.access ?? 'private';
  const repoVisibility = over.repoVisibility ?? 'private';
  const d = QUESTIONS.questions.find((q) => q.id === 'scans').default;
  const scans = [...d.base, ...(repoVisibility === 'public' ? d.publicRepo : []), ...(access === 'public' ? d.publicAccess : [])];
  return {
    mode: 'new',
    defaultBranch: 'main',
    scans,
    type: 'service',
    useCase: 'A demo project',
    access,
    repoName: 'demo',
    repoVisibility,
    domainRules: '',
    devEnv: 'local',
    targets: ['linux'],
    preset,
    ...PRESETS[preset],
    cmdE2e: '',
    e2eInCi: 'local',
    image: 'no',
    imageName: '',
    startCommand: '',
    port: '',
    deployTarget: '',
    deployTrigger: '',
    deployRollback: '',
    healthEndpoint: '',
    mergeStyle: 'squash',
    prePushHook: 'yes',
    autonomy: 'ask',
    ruleFiles: [],
    ...over,
  };
}
