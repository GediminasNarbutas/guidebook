import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { execFileSync, spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { makeProject, write, cleanup } from './fixtures.mjs';
import { detect, SAFE_GIT_ARGS } from '../detect.mjs';
after(cleanup);

const SCRIPT = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'detect.mjs');
const KINDS = ['empty', 'node', 'python', 'go', 'docker', 'other', 'adopt-node', 'adopt-custom', 'adopt-ci-tags', 'adopt-planpath-missing', 'plan-conflict'];
const ITEMS = [
  'stack', 'runtime', 'packageManager', 'commands', 'check', 'ci', 'release', 'workflows', 'dependabot', 'dockerfile', 'plan',
  'ruleFiles', 'defaultBranch', 'remote', 'repoVisibility', 'tags', 'licence', 'changelog', 'readme', 'security', 'hook', 'tests', 'config', 'setupAnswers',
];
const noGit = () => null;
const fakeGit = (table) => (root, args) => {
  const key = args.join(' ');
  return Object.hasOwn(table, key) ? table[key] : null;
};
const json = (o) => JSON.stringify(o);
const rm = (root, rel) => fs.rmSync(path.join(root, rel), { force: true, recursive: true });

test('every kind: all items present, each found, missing or conflict with value and source', () => {
  for (const kind of KINDS) {
    const { items } = detect(makeProject(kind), noGit);
    assert.deepEqual(Object.keys(items).sort(), [...ITEMS].sort(), kind);
    for (const [name, it] of Object.entries(items)) {
      assert.ok(['found', 'missing', 'conflict'].includes(it.status), `${kind}.${name} status`);
      assert.ok('value' in it && 'source' in it, `${kind}.${name} has value and source`);
      if (it.status === 'found') assert.notEqual(it.value, null, `${kind}.${name} found has a value`);
    }
  }
});

test('stack', () => {
  const stack = (kind, fn) => {
    const root = makeProject(kind);
    if (fn) fn(root);
    return detect(root, noGit).items.stack;
  };
  assert.deepEqual(stack('node'), { status: 'found', value: 'node', source: 'package.json' });
  assert.equal(stack('python').value, 'python');
  assert.equal(stack('python').source, 'pyproject.toml');
  assert.equal(stack('go').value, 'go');
  assert.equal(stack('docker').value, 'docker');
  assert.equal(stack('docker').status, 'found');
  assert.equal(stack('other').status, 'missing');
  assert.equal(stack('other').value, 'other');
  assert.equal(stack('empty').status, 'missing');
  // pyproject without uv.lock is not the python preset
  assert.equal(stack('python', (r) => rm(r, 'uv.lock')).status, 'missing');
  // a Dockerfile next to a real stack does not add a stack
  assert.equal(stack('node', (r) => write(r, 'Dockerfile', 'FROM scratch\n')).value, 'node');
  const two = stack('node', (r) => write(r, 'go.mod', 'module x\n\ngo 1.23\n'));
  assert.equal(two.status, 'conflict');
  assert.deepEqual(two.value, ['node', 'go']);
});

test('runtime', () => {
  const rt = (kind, fn) => {
    const root = makeProject(kind);
    if (fn) fn(root);
    return detect(root, noGit).items.runtime;
  };
  assert.equal(rt('node').status, 'missing');
  assert.deepEqual(rt('adopt-node'), { status: 'found', value: '26', source: '.nvmrc' });
  assert.deepEqual(rt('adopt-node', (r) => rm(r, '.nvmrc')), { status: 'found', value: '>=26', source: 'package.json engines.node' });
  assert.deepEqual(rt('adopt-node', (r) => write(r, '.node-version', '24.1.0\n')).value, '26', '.nvmrc wins over .node-version');
  assert.deepEqual(rt('adopt-node', (r) => { rm(r, '.nvmrc'); write(r, '.node-version', '24.1.0\n'); }), { status: 'found', value: '24.1.0', source: '.node-version' });
  assert.deepEqual(rt('python'), { status: 'found', value: '3.12', source: '.python-version' });
  assert.deepEqual(rt('python', (r) => rm(r, '.python-version')), { status: 'found', value: '>=3.12', source: 'pyproject.toml requires-python' });
  assert.deepEqual(rt('go'), { status: 'found', value: '1.23', source: 'go.mod' });
  assert.equal(rt('docker').status, 'missing');
});

test('packageManager', () => {
  const pm = (kind, fn) => {
    const root = makeProject(kind);
    if (fn) fn(root);
    return detect(root, noGit).items.packageManager;
  };
  assert.deepEqual(pm('node'), { status: 'found', value: 'npm', source: 'package-lock.json' });
  assert.equal(pm('python').value, 'uv');
  assert.equal(pm('go').value, 'go');
  assert.equal(pm('docker').status, 'missing');
  assert.equal(pm('node', (r) => { rm(r, 'package-lock.json'); write(r, 'pnpm-lock.yaml', 'lockfileVersion: 9\n'); }).value, 'pnpm');
  assert.equal(pm('node', (r) => write(r, 'yarn.lock', '')).status, 'conflict');
});

test('commands', () => {
  const cmds = (kind, fn) => {
    const root = makeProject(kind);
    if (fn) fn(root);
    return detect(root, noGit).items.commands;
  };
  const node = cmds('node');
  assert.equal(node.status, 'found');
  assert.deepEqual(node.value, { lint: 'npm run lint', typecheck: 'npm run typecheck', test: 'npm test', build: 'npm run build' });
  assert.equal(node.source, 'package.json scripts');
  const e2e = cmds('node', (r) => write(r, 'package.json', json({ scripts: { 'test:e2e': 'playwright test', test: 'x' } })));
  assert.equal(e2e.value.e2e, 'npm run test:e2e');
  const e2eWins = cmds('node', (r) => write(r, 'package.json', json({ scripts: { e2e: 'a', 'test:e2e': 'b' } })));
  assert.equal(e2eWins.value.e2e, 'npm run e2e');
  const pnpm = cmds('node', (r) => { rm(r, 'package-lock.json'); write(r, 'pnpm-lock.yaml', ''); });
  assert.equal(pnpm.value.lint, 'pnpm run lint');
  assert.equal(pnpm.value.test, 'pnpm test');
  assert.equal(cmds('python').status, 'missing');
  assert.equal(cmds('node', (r) => write(r, 'package.json', json({ name: 'x' }))).status, 'missing');
});

test('check', () => {
  const check = (kind, fn) => {
    const root = makeProject(kind);
    if (fn) fn(root);
    return detect(root, noGit).items.check;
  };
  assert.equal(check('node').status, 'missing');
  assert.deepEqual(check('adopt-node'), { status: 'found', value: 'npm run verify', source: 'package.json scripts.verify' });
  const pkg = (scripts) => (r) => write(r, 'package.json', json({ scripts }));
  assert.deepEqual(check('node', pkg({ check: 'x', verify: 'y' })).value, 'npm run check');
  assert.deepEqual(check('python', (r) => write(r, 'scripts/check.sh', '#!/bin/sh\n')), { status: 'found', value: 'scripts/check.sh', source: 'scripts/check.sh' });
  assert.deepEqual(check('node', (r) => write(r, 'scripts/check.mjs', '')), { status: 'found', value: 'node scripts/check.mjs', source: 'scripts/check.mjs' });
  const cfg = check('adopt-node', (r) => write(r, '.guidebook/config.json', json({ check: 'make check' })));
  assert.deepEqual(cfg, { status: 'found', value: 'make check', source: '.guidebook/config.json' });
  assert.equal(check('adopt-node', (r) => write(r, '.guidebook/config.json', json({ check: 5 }))).value, 'npm run verify', 'a bad config key is ignored here');
});

test('ci, release, dependabot, dockerfile', () => {
  const adopt = makeProject('adopt-node');
  const a = detect(adopt, noGit).items;
  assert.deepEqual(a.ci, { status: 'found', value: ['.github/workflows/ci.yml'], source: '.github/workflows', confident: true });
  assert.equal(a.release.status, 'missing');
  assert.equal(a.dependabot.status, 'missing');
  assert.equal(a.dockerfile.status, 'missing');
  write(adopt, '.github/workflows/release.yml', 'name: release\non:\n  push:\n    tags: ["v*"]\n');
  write(adopt, '.github/dependabot.yml', 'version: 2\n');
  const b = detect(adopt, noGit).items;
  assert.deepEqual(b.ci.value, ['.github/workflows/ci.yml']);
  assert.deepEqual(b.release, { status: 'found', value: ['.github/workflows/release.yml'], source: '.github/workflows', confident: true });
  assert.deepEqual(b.dependabot, { status: 'found', value: '.github/dependabot.yml', source: '.github/dependabot.yml' });
  const docker = detect(makeProject('docker'), noGit).items;
  assert.deepEqual(docker.dockerfile, { status: 'found', value: 'Dockerfile', source: 'Dockerfile' });
  assert.equal(docker.ci.status, 'missing');
  // a release-only workflow is not CI
  const only = makeProject('empty');
  write(only, '.github/workflows/publish.yaml', 'on:\n  push:\n    tags: [v*]\n');
  const o = detect(only, noGit).items;
  assert.equal(o.ci.status, 'missing');
  assert.equal(o.release.status, 'found');
});

test('workflows: triggers per file in the three forms of on, push means pushes to branches', () => {
  const root = makeProject('empty');
  const w = (f, text) => write(root, `.github/workflows/${f}`, text);
  w('a.yml', 'name: a\non: push\njobs: {}\n');
  w('b.yml', 'name: b\non: [push, pull_request]\njobs: {}\n');
  w('c.yml', 'name: c\non:\n  push:\n    branches: [main]\n    tags: ["v*"]\n  pull_request:\n  workflow_dispatch:\njobs:\n  x:\n    steps:\n      - with:\n          tags: latest\n');
  w('d.yaml', 'name: d\non:\n  schedule:\n    - cron: "0 0 * * 1"\njobs: {}\n');
  w('e.yml', 'name: e\non:\n  push:\n    tags: [v*]\njobs: {}\n');
  w('f.yml', 'name: f\n"on":\n  - push\n  - workflow_dispatch\njobs: {}\n');
  w('g.yml', 'name: g\non:\n  push: {}\njobs:\n  x:\n    steps:\n      - with:\n          tags: latest\n');
  const { workflows, ci, release } = detect(root, noGit).items;
  assert.deepEqual(workflows, {
    status: 'found',
    source: '.github/workflows',
    value: {
      '.github/workflows/a.yml': ['push'],
      '.github/workflows/b.yml': ['push', 'pull_request'],
      '.github/workflows/c.yml': ['push', 'pull_request', 'tags', 'workflow_dispatch'],
      '.github/workflows/d.yaml': ['schedule'],
      '.github/workflows/e.yml': ['tags'],
      '.github/workflows/f.yml': ['push', 'workflow_dispatch'],
      '.github/workflows/g.yml': ['push'],
    },
  });
  // Suggestions, best first: push and pull_request before one of them. d (schedule only) and e (tags only) are no CI.
  // c runs on branch pushes and on tags: it is in both lists. g's `tags:` is a step input, not a trigger.
  assert.deepEqual(ci.value, ['b.yml', 'c.yml', 'a.yml', 'f.yml', 'g.yml'].map((f) => `.github/workflows/${f}`));
  assert.deepEqual(release.value, ['.github/workflows/c.yml', '.github/workflows/e.yml']);
  assert.equal(detect(makeProject('empty'), noGit).items.workflows.status, 'missing');
  const both = detect(makeProject('adopt-ci-tags'), noGit).items;
  assert.deepEqual(both.ci.value, ['.github/workflows/ci.yml']);
  assert.deepEqual(both.release.value, ['.github/workflows/ci.yml']);
});

test('ci and release are suggestions: any name, ordered best first, a file may be in both', () => {
  const root = makeProject('empty');
  const w = (f, text) => write(root, `.github/workflows/${f}`, text);
  w('test-and-publish.yml', 'on:\n  push:\n    branches: [main]\n    tags: ["v*"]\n  pull_request:\n');
  w('stale.yml', 'on:\n  schedule:\n    - cron: "0 0 * * *"\n');
  w('codeql.yml', 'on: push\n');
  w('deploy.yml', 'on: workflow_dispatch\n');
  w('gh-release.yml', 'on:\n  release:\n    types: [published]\n');
  const { ci, release, workflows } = detect(root, noGit).items;
  const wf = (...f) => f.map((x) => `.github/workflows/${x}`);
  assert.deepEqual(ci.value, wf('test-and-publish.yml', 'codeql.yml'));
  assert.equal(ci.confident, true);
  assert.equal(release.confident, true);
  // Tags or the release event, and a release name, before a release name alone.
  assert.deepEqual(release.value, wf('gh-release.yml', 'test-and-publish.yml', 'deploy.yml'));
  assert.deepEqual(workflows.value['.github/workflows/gh-release.yml'], ['release']);
  assert.equal(workflows.problems, undefined);
});

test('at most 50 workflow files are read; the rest is a problem on workflows', () => {
  const root = makeProject('empty');
  for (let i = 0; i < 53; i++) write(root, `.github/workflows/w${String(i).padStart(2, '0')}.yml`, 'on: push\n');
  const { workflows, ci } = detect(root, noGit).items;
  // Every name is listed so any file can be named as a fact; triggers are parsed for the first 50 only.
  const rows = Object.entries(workflows.value);
  assert.equal(rows.length, 53);
  assert.deepEqual(rows.slice(0, 50).map(([, t]) => t), Array(50).fill(['push']));
  assert.deepEqual(rows.slice(50).map(([f, t]) => [f, t]), [50, 51, 52].map((n) => [`.github/workflows/w${n}.yml`, null]));
  assert.equal(ci.value.length, 50);
  assert.equal(workflows.problems.length, 1);
  assert.match(workflows.problems[0], /3 more workflow files/);
});

test('trigger parser: column-0 comments, the flow mapping form, and a 250 KB line', () => {
  const root = makeProject('empty');
  const w = (f, text) => write(root, `.github/workflows/${f}`, text);
  w('a.yml', 'on:\n  push:\n    branches: [main]\n# a comment at column 0\n  pull_request:\njobs: {}\n');
  w('b.yml', "on: {push: {branches: [main], tags: ['v*']}}\njobs: {}\n");
  w('c.yml', 'on: {pull_request: null, workflow_dispatch: {}}\n');
  w('big.yml', `on: [${' '.repeat(250 * 1024)}push]\n`);
  w('big2.yml', `on:\n  push:${' a:'.repeat(80 * 1024)}\n${'#'.repeat(250 * 1024)}\n  ${'a'.repeat(250 * 1024)}\n`);
  const start = Date.now();
  const { workflows } = detect(root, noGit).items;
  assert.ok(Date.now() - start < 2000, `took ${Date.now() - start} ms`);
  assert.deepEqual(workflows.value['.github/workflows/a.yml'], ['push', 'pull_request']);
  assert.deepEqual(workflows.value['.github/workflows/b.yml'], ['push', 'tags']);
  assert.deepEqual(workflows.value['.github/workflows/c.yml'], ['pull_request', 'workflow_dispatch']);
});

test('a configured planPath whose file is missing: plan is missing and its value is the planPath', () => {
  assert.deepEqual(detect(makeProject('adopt-planpath-missing'), noGit).items.plan, { status: 'missing', value: 'plans/p.md', source: null });
  assert.deepEqual(detect(makeProject('empty'), noGit).items.plan, { status: 'missing', value: null, source: null });
});

test('plan', () => {
  const plan = (text, extra) => {
    const root = makeProject('empty');
    if (text !== null) write(root, 'docs/PLAN.md', text);
    if (extra) extra(root);
    return detect(root, noGit).items.plan;
  };
  assert.equal(plan(null).status, 'missing');
  assert.deepEqual(plan('# Plan\n\n### M1 Start\n\n- [ ] one\n'), { status: 'found', value: 'docs/PLAN.md', source: 'docs/PLAN.md' });
  assert.equal(plan('# Plan\n\nNotes only.\n').status, 'conflict');
  assert.equal(plan('# Plan\n\n- [ ] one\n').status, 'conflict', 'no milestone heading');
  assert.equal(plan('# Plan\n\n### M1 Start\n\n- [x] one\n').status, 'found', 'all ticked is still a plan');
  assert.equal(plan('# Plan\n\n### M1 Start\n\nProse only.\n').status, 'conflict', 'no task line at all');
  const conflict = detect(makeProject('plan-conflict'), noGit).items.plan;
  assert.equal(conflict.status, 'conflict');
  assert.ok(Array.isArray(conflict.problems) && conflict.problems.length >= 1);
  const custom = plan(null, (r) => {
    write(r, '.guidebook/config.json', json({ planPath: 'plans/p.md' }));
    write(r, 'plans/p.md', '### M2 x\n\n- [ ] t\n');
  });
  assert.deepEqual(custom, { status: 'found', value: 'plans/p.md', source: 'plans/p.md' });
});

test('ruleFiles', () => {
  assert.deepEqual(detect(makeProject('adopt-node'), noGit).items.ruleFiles, {
    status: 'found',
    value: ['CLAUDE.md', '.claude/rules/workflow.md'],
    source: 'CLAUDE.md, .claude/rules, .claude/agents',
  });
  const root = makeProject('adopt-node');
  write(root, '.claude/agents/a.md', '# a\n');
  assert.deepEqual(detect(root, noGit).items.ruleFiles.value, ['CLAUDE.md', '.claude/rules/workflow.md', '.claude/agents/a.md']);
  assert.equal(detect(makeProject('node'), noGit).items.ruleFiles.status, 'missing');
});

test('git facts through the injected git function', () => {
  const root = makeProject('node');
  const git = fakeGit({
    'symbolic-ref --short refs/remotes/origin/HEAD': 'origin/main\n',
    'remote get-url origin': 'https://user:secret@github.com/me/demo.git\n',
    'tag --list --sort=-v:refname': 'v1.2.0\nv1.1.0\nv1.0.0\n',
    'config --local --get core.hooksPath': '.githooks\n',
  });
  const items = detect(root, git).items;
  assert.deepEqual(items.defaultBranch, { status: 'found', value: 'main', source: 'git origin/HEAD' });
  assert.equal(items.remote.status, 'found');
  assert.deepEqual(items.remote.value, { protocol: 'https', url: 'https://github.com/me/demo.git' });
  assert.ok(!JSON.stringify(items).includes('secret'), 'credentials never appear');
  assert.ok(!JSON.stringify(items).includes('user:'), 'user name never appears');
  assert.deepEqual(items.tags.value, { count: 3, latest: 'v1.2.0' });
  assert.equal(items.tags.source, 'git tag');

  const ssh = detect(root, fakeGit({ 'remote get-url origin': 'git@github.com:me/demo.git\n' })).items.remote;
  assert.deepEqual(ssh.value, { protocol: 'ssh', url: 'git@github.com:me/demo.git' });
  const ssh2 = detect(root, fakeGit({ 'remote get-url origin': 'ssh://git@host:2222/me/demo.git\n' })).items.remote;
  assert.deepEqual(ssh2.value, { protocol: 'ssh', url: 'ssh://host:2222/me/demo.git' });
  const tokenOnly = detect(root, fakeGit({ 'remote get-url origin': 'https://ghp_abc123@github.com/me/demo.git\n' })).items.remote;
  assert.ok(!JSON.stringify(tokenOnly).includes('ghp_'));

  const branch = detect(root, fakeGit({ 'rev-parse --verify --quiet refs/heads/master': 'abc\n' })).items.defaultBranch;
  assert.equal(branch.value, 'master');
  assert.equal(branch.status, 'found');

  const none = detect(root, noGit).items;
  for (const k of ['defaultBranch', 'remote', 'tags']) {
    assert.equal(none[k].status, 'missing', k);
    assert.equal(none[k].value, null, k);
  }
});

test('licence, changelog, readme, tests', () => {
  const root = makeProject('other');
  let items = detect(root, noGit).items;
  assert.deepEqual(items.readme, { status: 'found', value: 'README.md', source: 'README.md' });
  assert.equal(items.licence.status, 'missing');
  assert.equal(items.changelog.status, 'missing');
  assert.equal(items.tests.status, 'missing');
  write(root, 'LICENSE', 'MIT\n');
  write(root, 'CHANGELOG.md', '# Changelog\n');
  write(root, 'tests/a.test.mjs', '');
  items = detect(root, noGit).items;
  assert.equal(items.licence.value, 'LICENSE');
  assert.equal(items.changelog.value, 'CHANGELOG.md');
  assert.equal(items.tests.status, 'found');
  assert.equal(items.tests.value, 'tests');
  const empty = makeProject('node');
  fs.mkdirSync(path.join(empty, 'tests'));
  assert.equal(detect(empty, noGit).items.tests.status, 'missing', 'an empty tests folder is not tests');
  const go = makeProject('go');
  write(go, 'main_test.go', 'package main\n');
  assert.equal(detect(go, noGit).items.tests.status, 'found');
});

test('hook', () => {
  const adopt = makeProject('adopt-node');
  const noPath = detect(adopt, noGit).items.hook;
  assert.deepEqual(noPath, { status: 'found', value: { file: '.githooks/pre-push', hooksPath: null }, source: '.githooks/pre-push' });
  const set = detect(adopt, fakeGit({ 'config --local --get core.hooksPath': '.githooks\n' })).items.hook;
  assert.equal(set.value.hooksPath, '.githooks');
  assert.equal(detect(makeProject('node'), noGit).items.hook.status, 'missing');
});

test('config', () => {
  const cfg = (obj, raw) => {
    const root = makeProject('empty');
    write(root, '.guidebook/config.json', raw ?? json(obj));
    return detect(root, noGit).items.config;
  };
  assert.equal(detect(makeProject('empty'), noGit).items.config.status, 'missing');
  const ok = cfg({ check: 'npm run verify', targets: ['linux', 'windows', 'macos'], access: 'public', other: 'ignored' });
  assert.equal(ok.status, 'found');
  assert.deepEqual(ok.value, { check: 'npm run verify', targets: ['linux', 'windows', 'macos'], access: 'public' });
  assert.equal(ok.source, '.guidebook/config.json');
  for (const bad of [{ check: 5 }, { targets: 'linux' }, { targets: ['linux', 'beos'] }, { access: 'internal' }]) {
    const c = cfg(bad);
    assert.equal(c.status, 'conflict', json(bad));
    assert.ok(c.problems.length >= 1);
  }
  assert.equal(cfg(null, '{not json').status, 'conflict');
});

test('setupAnswers', () => {
  const root = makeProject('empty');
  assert.equal(detect(root, noGit).items.setupAnswers.status, 'missing');
  write(root, '.guidebook/setup.json', json({ preset: 'node' }));
  assert.deepEqual(detect(root, noGit).items.setupAnswers, { status: 'found', value: { preset: 'node' }, source: '.guidebook/setup.json' });
  write(root, '.guidebook/setup.json', '{bad');
  assert.equal(detect(root, noGit).items.setupAnswers.status, 'conflict');
});

const listing = (dir) => fs.readdirSync(dir, { recursive: true }).sort().map((f) => `${f}:${fs.statSync(path.join(dir, f)).mtimeMs}`);

test('detect writes nothing', () => {
  const root = makeProject('adopt-node');
  const before = listing(root);
  detect(root, noGit);
  assert.deepEqual(listing(root), before);
});

test('CLI prints {"items":{...}} and strips credentials of the real remote', () => {
  const root = makeProject('node');
  execFileSync('git', ['init', '-q'], { cwd: root });
  execFileSync('git', ['remote', 'add', 'origin', 'https://user:secret@example.com/me/demo.git'], { cwd: root });
  const out = execFileSync(process.execPath, [SCRIPT, root], { encoding: 'utf8' });
  assert.ok(!out.includes('secret'));
  const parsed = JSON.parse(out);
  assert.deepEqual(Object.keys(parsed), ['items']);
  assert.equal(parsed.items.stack.value, 'node');
  assert.deepEqual(parsed.items.remote.value, { protocol: 'https', url: 'https://example.com/me/demo.git' });
});

test('CLI error contract: {"error"} and exit 1', () => {
  for (const args of [[], [path.join(makeProject('empty'), 'nope')]]) {
    const r = spawnSync(process.execPath, [SCRIPT, ...args], { encoding: 'utf8' });
    assert.equal(r.status, 1);
    const parsed = JSON.parse(r.stdout);
    assert.equal(typeof parsed.error, 'string');
  }
});

test('repoVisibility is always missing with a null value; detect never calls gh', () => {
  for (const kind of KINDS) {
    assert.deepEqual(detect(makeProject(kind), noGit).items.repoVisibility, { status: 'missing', value: null, source: null }, kind);
  }
  const text = fs.readFileSync(SCRIPT, 'utf8');
  assert.ok(!/['"]gh['"]/.test(text), 'detect.mjs spawns no gh');
});

test('remote URL loses userinfo, query string and fragment', () => {
  const root = makeProject('node');
  const url = detect(root, fakeGit({ 'remote get-url origin': 'https://u:p@host/owner/repo.git?token=abc#x\n' })).items.remote;
  assert.deepEqual(url.value, { protocol: 'https', url: 'https://host/owner/repo.git' });
  const text = JSON.stringify(url);
  for (const v of ['token', 'abc', '#', '?', 'u:p']) assert.ok(!text.includes(v), v);
  const scp = detect(root, fakeGit({ 'remote get-url origin': 'git@host:owner/repo.git?x=1\n' })).items.remote;
  assert.deepEqual(scp.value, { protocol: 'ssh', url: 'git@host:owner/repo.git' });
});

test('the safe git arguments are exported and cover the documented set', () => {
  assert.deepEqual(SAFE_GIT_ARGS, ['-c', 'core.sshCommand=', '-c', 'core.fsmonitor=false', '-c', 'credential.helper=', '-c', 'core.hooksPath=/dev/null', '-c', 'protocol.ext.allow=never']);
});

// A symbolic link where the platform allows one (a junction is only for folders, so a file symlink may need rights).
function tryLink(target, link) {
  try { fs.symlinkSync(target, link, 'file'); return true; } catch { return false; }
}

test('a symbolic link in a read file is a conflict and is not read', (t) => {
  const root = makeProject('empty');
  const outside = path.join(makeProject('empty'), 'secret.txt');
  fs.writeFileSync(outside, '99.9\n');
  if (!tryLink(outside, path.join(root, '.nvmrc'))) return t.skip('cannot create a file symbolic link on this platform or account');
  const { runtime } = detect(root, noGit).items;
  assert.equal(runtime.status, 'conflict');
  assert.deepEqual(runtime.problems, ['.nvmrc is a symbolic link']);
  assert.ok(!JSON.stringify(runtime).includes('99.9'));
  const root2 = makeProject('node');
  rm(root2, 'package.json');
  if (!tryLink(outside, path.join(root2, 'package.json'))) return t.skip('cannot create a file symbolic link');
  assert.equal(detect(root2, noGit).items.commands.status, 'conflict');
});

test('a read file is limited to its first 256 KB', () => {
  const root = makeProject('empty');
  write(root, '.nvmrc', `${'x'.repeat(300 * 1024)}\n`);
  const v = detect(root, noGit).items.runtime.value;
  assert.equal(v.length, 256 * 1024);
});

test('regression: no repository config command runs (detect on a real repo)', () => {
  const root = makeProject('node');
  const mark = path.join(root, 'MARKER').replace(/\\/g, '/');
  const script = path.join(root, 'mark.js').replace(/\\/g, '/');
  fs.writeFileSync(script, `require('fs').writeFileSync(${JSON.stringify(mark)}, 'ran');\n`);
  execFileSync('git', ['init', '-q'], { cwd: root });
  fs.appendFileSync(path.join(root, '.git', 'config'), `[core]\n\tsshCommand = node ${script}\n[remote "origin"]\n\turl = ssh://git@127.0.0.1:1/me/demo.git\n`);
  const out = JSON.parse(execFileSync(process.execPath, [SCRIPT, root], { encoding: 'utf8' }));
  assert.equal(out.items.remote.value.protocol, 'ssh');
  assert.equal(fs.existsSync(mark), false);
});

test('security: SECURITY.md at the root, in .github or in docs, any case, regular files only', () => {
  const sec = (rel) => { const r = makeProject('empty'); if (rel) write(r, rel, 'x'); return detect(r, noGit).items.security; };
  assert.equal(sec(null).status, 'missing');
  for (const rel of ['SECURITY.md', 'security.md', '.github/SECURITY.md', 'docs/Security.md']) assert.deepEqual(sec(rel), { status: 'found', value: rel, source: rel }, rel);
  const dir = makeProject('empty');
  fs.mkdirSync(path.join(dir, 'SECURITY.md'));
  assert.equal(detect(dir, noGit).items.security.status, 'missing', 'a folder is not a file');
});

test('ci suggestion ranking: CI-like names first, housekeeping names last, confident only for a CI-like first candidate', () => {
  const root = makeProject('empty');
  const w = (f, text) => write(root, `.github/workflows/${f}`, text);
  w('codeql.yml', 'on: push\n');
  w('deploy-pages.yml', 'on: [push, pull_request]\n');
  w('misc.yml', 'on: push\n');
  w('node_ci.yml', 'on: push\n');
  w('lint.yaml', 'on: pull_request\n');
  const { ci } = detect(root, noGit).items;
  const wf = (...f) => f.map((x) => `.github/workflows/${x}`);
  assert.deepEqual(ci.value, wf('lint.yaml', 'node_ci.yml', 'misc.yml', 'deploy-pages.yml', 'codeql.yml'));
  assert.equal(ci.confident, true);
  const only = makeProject('empty');
  write(only, '.github/workflows/codeql.yml', 'on: push\n');
  write(only, '.github/workflows/misc.yml', 'on: push\n');
  const o = detect(only, noGit).items;
  assert.deepEqual(o.ci.value, wf('misc.yml', 'codeql.yml'));
  assert.equal(o.ci.confident, false);
  const lone = makeProject('empty');
  write(lone, '.github/workflows/codeql.yml', 'on: push\n');
  assert.equal(detect(lone, noGit).items.ci.confident, false);
  // not a word: "specific" and "tester" do not match
  const near = makeProject('empty');
  write(near, '.github/workflows/specific.yml', 'on: push\n');
  assert.equal(detect(near, noGit).items.ci.confident, false);
});

test('release confident: true only when the first candidate runs on tags or release', () => {
  const root = makeProject('empty');
  write(root, '.github/workflows/deploy.yml', 'on: workflow_dispatch\n');
  assert.equal(detect(root, noGit).items.release.confident, false);
  write(root, '.github/workflows/tag.yml', 'on:\n  push:\n    tags: [v*]\n');
  const r = detect(root, noGit).items.release;
  assert.equal(r.value[0], '.github/workflows/tag.yml');
  assert.equal(r.confident, true);
});
