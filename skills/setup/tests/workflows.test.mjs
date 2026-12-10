import test, { after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { plan } from '../render.mjs';
import { makeProject, answers, cleanup } from './fixtures.mjs';
import { yamlProblems } from './yaml-check.mjs';

after(cleanup);

const D = { date: '2026-12-10' };
const PINS = JSON.parse(fs.readFileSync(path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'templates', 'pins.json'), 'utf8'));
const SHAS = new Set(PINS.map((p) => p.sha).filter(Boolean));
const PRESETS = ['node', 'python', 'go', 'docker', 'other'];
const TARGETS = [['linux'], ['linux', 'windows'], ['linux', 'windows', 'macos']];
const IMAGE = { imageName: 'demo', startCommand: 'node server.js', port: '3000', healthEndpoint: '/health' };

const render = (preset, over = {}, kind = 'empty') => plan(answers(preset, { ...IMAGE, ...over }), makeProject(kind), undefined, D);
const file = (list, p) => list.find((e) => e.path === p)?.content;
// The jobs of a workflow: name to block text.
function jobs(text) {
  const body = text.slice(text.indexOf('\njobs:\n') + 7);
  const out = {};
  let cur = null;
  for (const line of body.split('\n')) {
    const m = /^ {2}([\w-]+):$/.exec(line);
    if (m) { cur = m[1]; out[cur] = ''; } else if (cur) out[cur] += `${line}\n`;
  }
  return out;
}
// Every line the shell will read: single-line `run:` values and block scalar bodies.
function runLines(text) {
  const lines = text.split('\n');
  const out = [];
  for (let i = 0; i < lines.length; i++) {
    const m = /^(\s*)(?:- )?run:\s*(.*)$/.exec(lines[i]);
    if (!m) continue;
    if (/^[|>]/.test(m[2])) {
      const base = m[1].length + (lines[i].trimStart().startsWith('- ') ? 2 : 0);
      for (let j = i + 1; j < lines.length && (lines[j].trim() === '' || lines[j].length - lines[j].trimStart().length > base); j++) out.push(lines[j]);
    } else out.push(m[2]);
  }
  return out;
}

function eachCase(fn) {
  for (const preset of PRESETS) for (const repoVisibility of ['private', 'public']) for (const access of ['private', 'public']) for (const targets of TARGETS) for (const image of ['no', 'yes']) {
    fn({ preset, repoVisibility, access, targets, image }, `${preset} repo ${repoVisibility} access ${access} ${targets.join('+')} image ${image}`);
  }
}

test('every pin is at most 183 days old', () => {
  for (const p of PINS) {
    const age = (Date.now() - Date.parse(p.date)) / 86400000;
    assert.ok(age <= 183, `${p.ref} was checked ${Math.floor(age)} days ago: confirm it again`);
  }
});

test('workflows are structurally sound, pinned, least-privilege and bounded', () => {
  eachCase((c, label) => {
    const list = render(c.preset, c);
    for (const p of ['.github/workflows/ci.yml', '.github/workflows/release.yml']) {
      const text = file(list, p);
      assert.ok(text, `${label} ${p}`);
      assert.deepEqual(yamlProblems(text), [], `${label} ${p}`);
      assert.doesNotMatch(text, /pull_request_target/, label);
      assert.match(text, /^permissions:\n {2}contents: read\n(?! )/m, label);
      assert.equal(text.match(/^permissions:/gm).length, 1, label);
      assert.match(text, new RegExp(`^concurrency:\\n(?: {2}.*\\n)*? {2}cancel-in-progress: ${p.endsWith('ci.yml') ? "\\\$\\{\\{ github\\.event_name == 'pull_request' \\}\\}" : 'false'}\\n`, 'm'), `${label} ${p}`);
      for (const line of text.split('\n')) {
        const m = /^\s*(?:- )?uses: (\S+)$/.exec(line);
        if (!m) continue;
        assert.match(m[1], /^[\w.-]+\/[\w./-]+@[0-9a-f]{40} # v[\w.]+$/, `${label}: ${line}`);
        assert.ok(SHAS.has(/@([0-9a-f]{40})/.exec(m[1])[1]), `${label}: sha not in pins: ${line}`);
      }
      for (const s of text.match(/\b[0-9a-f]{40}\b|sha256:[0-9a-f]{64}/g) ?? []) assert.ok(SHAS.has(s), `${label}: ${s} not in pins`);
      const steps = text.split(/^\s*- (?=uses: actions\/checkout@)/m).slice(1);
      assert.ok(steps.length > 0, label);
      for (const s of steps) assert.match(s.split(/\n\s*- /)[0], /persist-credentials: false/, label);
      for (const [name, block] of Object.entries(jobs(text))) {
        assert.match(block, /^ {4}timeout-minutes: \d+$/m, `${label} job ${name}`);
        if (name !== 'publish') assert.doesNotMatch(block, /(contents|packages): write/, `${label} job ${name}`);
        if (name !== 'codeql') assert.doesNotMatch(block, /security-events: write/, `${label} job ${name}`);
      }
      for (const line of runLines(text)) assert.doesNotMatch(line, /\$\{\{\s*github\.(event|head_ref)/, label);
    }
  });
});

test('CI: matrix from targets, one check step, CodeQL by repository visibility, Trivy by access', () => {
  const os = { linux: 'ubuntu-latest', windows: 'windows-latest', macos: 'macos-latest' };
  eachCase((c, label) => {
    const text = file(render(c.preset, c), '.github/workflows/ci.yml');
    const j = jobs(text);
    assert.ok(text.includes(`os: [${c.targets.map((t) => os[t]).join(', ')}]`), label);
    assert.equal(text.match(/run: node scripts\/check\.mjs$/gm).length, 1, label);
    assert.ok(j.gitleaks, label);
    assert.match(text, /zricethezav\/gitleaks@sha256:[0-9a-f]{64}/, label);
    assert.equal(Boolean(j.codeql), c.repoVisibility === 'public', label);
    assert.equal(Boolean(j.trivy), c.access === 'public' && c.image === 'yes' && ['node', 'python'].includes(c.preset), label);
    assert.equal(Boolean(j.audit), ['node', 'python', 'go'].includes(c.preset), label);
    if (c.repoVisibility === 'private') assert.doesNotMatch(text, /codeql/i, label);
    if (c.access === 'private') assert.doesNotMatch(text, /trivy/i, label);
    if (c.preset === 'node') assert.match(j.audit, /run: npm audit --audit-level=high$/m, label);
    if (c.preset === 'python') assert.match(j.audit, /uvx pip-audit@2\.10\.1 /, label);
    if (c.preset === 'go') assert.match(j.audit, /govulncheck/, label);
    if (j.codeql) {
      const langs = { node: 'javascript-typescript, actions', python: 'python, actions', go: 'go, actions', docker: 'actions', other: 'actions' }[c.preset];
      assert.ok(j.codeql.includes(`language: [${langs}]`), label);
      assert.match(j.codeql, /security-events: write/, label);
    }
  });
});

test('CI: toolchain setup uses the answered runtime', () => {
  const ci = (preset, over) => file(render(preset, over), '.github/workflows/ci.yml');
  assert.match(ci('node', { runtime: '26' }), /actions\/setup-node@\w{40} # v[\w.]+\n {8}with:\n {10}node-version: "26"/);
  assert.match(ci('python', { runtime: '3.12' }), /astral-sh\/setup-uv@\w{40} # v[\w.]+\n {8}with:\n {10}python-version: "3\.12"/);
  assert.match(ci('go', { runtime: '1.23' }), /actions\/setup-go@\w{40} # v[\w.]+\n {8}with:\n {10}go-version: "1\.23"/);
  assert.match(ci('go', { runtime: '' }), /go-version-file: go\.mod/);
  for (const preset of ['docker', 'other']) assert.doesNotMatch(ci(preset, {}), /setup-(node|uv|go)/);
});

test('CI: the install step runs the answered command and is absent when empty', () => {
  for (const preset of PRESETS) {
    const a = answers(preset);
    const text = file(render(preset), '.github/workflows/ci.yml');
    if (a.cmdInstall) assert.ok(text.includes(`      - name: Install\n        run: |\n          ${a.cmdInstall}\n      - name: Check`), preset);
    else assert.doesNotMatch(text, /name: Install/, preset);
  }
  assert.doesNotMatch(file(render('node', { cmdInstall: '' }), '.github/workflows/ci.yml'), /name: Install/);
});

test('an answered command stays inside a block scalar, whatever it holds', () => {
  const cmd = 'echo "a: b" # c; $(x) | y';
  const text = file(render('node', { cmdInstall: cmd }), '.github/workflows/ci.yml');
  assert.deepEqual(yamlProblems(text), []);
  assert.ok(text.includes(`        run: |\n          ${cmd}\n`));
  assert.equal(text.split(cmd).length, 2);
});

test('an answer holding a GitHub expression or a newline throws', () => {
  const dir = makeProject('empty');
  for (const key of ['cmdInstall', 'cmdLint', 'cmdTypecheck', 'cmdTest', 'cmdE2e', 'cmdBuild', 'startCommand', 'runtime', 'imageName', 'port', 'healthEndpoint']) {
    assert.throws(() => plan(answers('node', { ...IMAGE, image: 'yes', [key]: 'x ${{ secrets.TOKEN }}' }), dir, undefined, D), /expression|image|port|runtime/i, key);
  }
  assert.throws(() => plan(answers('node', { cmdInstall: 'a\nb' }), dir, undefined, D), /newline|line/i);
});

test('runtime, image name and port are validated', () => {
  const dir = makeProject('empty');
  const p = (over) => plan(answers('go', { ...IMAGE, image: 'yes', ...over }), dir, undefined, D);
  assert.throws(() => p({ runtime: '1.23\n- run: x' }));
  assert.throws(() => p({ runtime: '1.23" }' }), /runtime/);
  for (const imageName of ['', 'Demo', 'a b', 'a;b', 'a$b', '../x']) assert.throws(() => p({ imageName }), /imageName/, imageName);
  for (const port of ['80a', '-1', '3000; x', '123456']) assert.throws(() => p({ port }), /port/, port);
  assert.ok(p({ imageName: 'my-org/app_1.x' }));
});

test('scans follow repository visibility (CodeQL) and access (image scan)', () => {
  const names = (access, repoVisibility) => Object.keys(jobs(file(render('node', { access, repoVisibility, image: 'yes' }), '.github/workflows/ci.yml')));
  assert.deepEqual(names('private', 'private'), ['check', 'gitleaks', 'audit']);
  assert.deepEqual(names('private', 'public'), ['check', 'gitleaks', 'audit', 'codeql']);
  assert.deepEqual(names('public', 'private'), ['check', 'gitleaks', 'audit', 'trivy']);
  assert.deepEqual(names('public', 'public'), ['check', 'gitleaks', 'audit', 'codeql', 'trivy']);
});

test('the image scan job needs a rendered or existing Dockerfile', () => {
  const ci = (preset, over, kind) => file(render(preset, { access: 'public', image: 'yes', ...over }, kind), '.github/workflows/ci.yml');
  assert.ok(jobs(ci('node', { runtime: '26' })).trivy);
  assert.ok(!jobs(ci('node', { runtime: '22' })).trivy);
  assert.ok(!jobs(ci('go', { runtime: '1.23' })).trivy);
  assert.ok(jobs(ci('go', { runtime: '1.23' }, 'docker')).trivy);
  assert.ok(!jobs(ci('node', { runtime: '26', image: 'no' }, 'docker')).trivy);
  assert.ok(!jobs(ci('node', { runtime: '26', scans: ['audit', 'secrets'] })).trivy);
  assert.ok(!jobs(ci('node', { runtime: '26', access: 'private' })).trivy);
});

test('the push branch is the answered default branch, main when absent', () => {
  const ci = (over) => file(render('node', over), '.github/workflows/ci.yml');
  assert.match(ci({ defaultBranch: 'master' }), /^ {4}branches: \[master\]$/m);
  assert.match(ci({}), /^ {4}branches: \[main\]$/m);
  assert.match(ci({ defaultBranch: '' }), /^ {4}branches: \[main\]$/m);
  for (const defaultBranch of ['a b', 'a;b', '../x', 'a]\nb', 'x$y']) assert.throws(() => render('node', { defaultBranch }), /defaultBranch/, defaultBranch);
  assert.match(ci({ defaultBranch: 'release/1.x' }), /branches: \[release\/1\.x\]/);
});

test('release: tag trigger, verify job with checks: read, publish job after it', () => {
  eachCase((c, label) => {
    const text = file(render(c.preset, c), '.github/workflows/release.yml');
    const j = jobs(text);
    assert.deepEqual(Object.keys(j), ['verify', 'publish'], label);
    assert.match(text, /on:\n {2}push:\n {4}tags:\n {6}- "v\[0-9\]\+\.\[0-9\]\+\.\[0-9\]\+"\n/, label);
    assert.doesNotMatch(text, /workflow_dispatch|branches:/, label);
    assert.match(j.verify, /checks: read/, label);
    assert.match(j.verify, /actions: read/, label);
    assert.match(j.verify, /fetch-depth: 0/, label);
    assert.match(j.verify, /^ {6}DEFAULT_BRANCH: "main"$/m, label);
    assert.match(j.verify, /git merge-base --is-ancestor "\$SHA" "origin\/\$DEFAULT_BRANCH"/, label);
    assert.match(j.verify, /gh api "repos\/\$REPO\/actions\/workflows\/ci\.yml\/runs\?head_sha=\$SHA&status=success&per_page=1" --jq '\.total_count'/, label);
    assert.doesNotMatch(text.split('\n  publish:')[0], /any check run/i, label);
    assert.doesNotMatch(j.publish, /^ {6}GH_TOKEN:/m, label);
    assert.match(j.publish, /^ {10}GH_TOKEN: \$\{\{ github\.token \}\}$/m, label);
    assert.match(j.verify, /RUN_ID: \$\{\{ github\.run_id \}\}/, label);
    assert.match(j.verify, /No check runs found/, label);
    assert.match(j.verify, /select\(\.status != "completed" or \(\.conclusion != "success" and \.conclusion != "skipped" and \.conclusion != "neutral"\)\)/, label);
    assert.match(j.verify, /CHANGELOG\.md has no section/, label);
    assert.match(j.publish, /needs: verify/, label);
    assert.match(j.publish, /contents: write/, label);
    const built = c.image === 'yes' && ['node', 'python'].includes(c.preset);
    assert.equal(/packages: write/.test(j.publish), built, label);
    assert.equal(/ghcr\.io\/\$\{\{ github\.repository_owner \}\}\/demo/.test(j.publish), built, label);
    assert.equal(/type=sha,format=long/.test(j.publish), built, label);
    assert.equal(/Image digest/.test(j.publish), built, label);
    assert.match(j.publish, /gh release create "\$TAG"/, label);
    assert.match(j.publish, /^ {6}TAG: \$\{\{ github\.ref_name \}\}$/m, label);
  });
});

test('release: the tag and other context reach the shell only through env', () => {
  for (const image of ['no', 'yes']) {
    const text = file(render('node', { image }), '.github/workflows/release.yml');
    for (const line of runLines(text)) assert.doesNotMatch(line, /\$\{\{/, line);
    assert.ok(runLines(text).some((l) => l.includes('"$TAG"')));
  }
});

test('dependabot: weekly, grouped, the stack ecosystem, docker only with a Dockerfile', () => {
  const eco = { node: 'npm', python: 'uv', go: 'gomod' };
  for (const preset of PRESETS) {
    for (const [kind, expectDocker] of [['empty', false], ['docker', true]]) {
      const text = file(render(preset, {}, kind), '.github/dependabot.yml');
      assert.deepEqual(yamlProblems(text, ['version', 'updates']), [], preset);
      const found = [...text.matchAll(/package-ecosystem: (\S+)/g)].map((m) => m[1]);
      assert.deepEqual(found, ['github-actions', ...(eco[preset] ? [eco[preset]] : []), ...(expectDocker ? ['docker'] : [])], `${preset} ${kind}`);
      assert.equal(text.match(/interval: weekly/g).length, found.length, preset);
      assert.equal(text.match(/^ {4}groups:$/gm).length, found.length, preset);
      assert.equal(text.match(/^ {10}- "\*"$/gm).length, found.length, preset);
    }
  }
  assert.match(file(render('node', { image: 'yes' }), '.github/dependabot.yml'), /package-ecosystem: docker/);
  assert.match(file(render('python', { image: 'yes', runtime: '3.12' }), '.github/dependabot.yml'), /package-ecosystem: docker/);
  assert.ok(!file(render('node', { scans: ['audit', 'secrets'] }), '.github/dependabot.yml'));
});

test('adopt projects get the missing workflow files, and an existing ci.yml is kept', () => {
  const list = render('node', { mode: 'adopt', image: 'yes', ciWorkflow: 'ci.yml', releaseWorkflow: 'none' }, 'adopt-node');
  const action = (p) => list.find((e) => e.path === p)?.action;
  assert.equal(action('.github/workflows/ci.yml'), 'exists');
  assert.equal(action('.github/workflows/release.yml'), 'create');
  assert.equal(action('.github/dependabot.yml'), 'create');
  assert.equal(action('Dockerfile'), 'create');
});

test('release image steps and packages: write need a rendered or existing Dockerfile', () => {
  const rel = (preset, over, kind) => file(render(preset, { image: 'yes', ...over }, kind), '.github/workflows/release.yml');
  const has = (text) => /packages: write/.test(text) && /build-push-action/.test(text) && /Image digest/.test(text);
  assert.ok(has(rel('node', { runtime: '26' })));
  assert.ok(!has(rel('node', { runtime: '22' })));
  assert.ok(!/packages: write|build-push-action|DIGEST/.test(rel('node', { runtime: '22' })));
  assert.ok(has(rel('go', { runtime: '1.23' }, 'docker')));
  assert.ok(!/packages: write/.test(rel('go', { runtime: '1.23' })));
  assert.ok(!/packages: write/.test(rel('node', { runtime: '26', image: 'no' })));
  assert.deepEqual(yamlProblems(rel('node', { runtime: '22' })), []);
});

test('pinned tools: setup-uv has a version, pip-audit is pinned, pinver gives the version only', () => {
  const uv = PINS.find((p) => p.ref === 'ghcr.io/astral-sh/uv').version;
  const audit = PINS.find((p) => p.ref === 'pypi:pip-audit');
  assert.ok(audit && !audit.sha && /^\d+\.\d+(\.\d+)?$/.test(audit.version) && audit.date, 'pip-audit pin');
  const text = file(render('python', { access: 'public' }), '.github/workflows/ci.yml');
  const setups = text.split('\n').filter((l) => /astral-sh\/setup-uv@/.test(l));
  assert.equal(setups.length, 2);
  assert.equal(text.match(new RegExp(`^ {10}version: "${uv.replaceAll('.', '\\.')}"$`, 'gm')).length, 2);
  assert.ok(text.includes(`uvx pip-audit@${audit.version} -r`));
  assert.deepEqual(yamlProblems(text), []);
  const go = file(render('go'), '.github/workflows/ci.yml');
  assert.match(go, /# govulncheck.*checksum database/);
  assert.match(go, /govulncheck@v1\.8\.0/);
  assert.doesNotMatch(text, /\{\{pinver/);
});

test('rendering twice gives identical workflow bytes', () => {
  assert.deepEqual(render('python', { access: 'public', image: 'yes' }), render('python', { access: 'public', image: 'yes' }));
});

test('yaml-check finds the faults it claims to', () => {
  const ok = 'name: x\non:\n  push:\njobs:\n  a:\n    steps:\n      - run: |\n          x: y\n  \tz\npermissions:\n  contents: read\n';
  assert.ok(yamlProblems(ok).some((p) => /tab/.test(p)));
  assert.ok(yamlProblems('name: x\n name: y\n').some((p) => /indentation/.test(p)));
  assert.ok(yamlProblems('name: x\nname: y\non:\npermissions:\njobs:\n').some((p) => /duplicate|once/.test(p)));
  assert.ok(yamlProblems('name: x\non:\njobs:\n').some((p) => /permissions/.test(p)));
  assert.ok(yamlProblems('name: {{x}}\non:\npermissions:\njobs:\n').some((p) => /\{\{/.test(p)));
  assert.ok(yamlProblems('name: x\non:\npermissions:\njobs:\n  oops\n').some((p) => /not a comment/.test(p)));
  assert.deepEqual(yamlProblems('name: x\non:\npermissions:\n  contents: read\njobs:\n  a:\n    name: ${{ matrix.os }}\n'), []);
});

test('CI cancels only pull request runs; the expression is template-authored, an answer may not carry one', () => {
  const ci = file(render('node'), '.github/workflows/ci.yml');
  assert.match(ci, /^ {2}cancel-in-progress: \$\{\{ github\.event_name == 'pull_request' \}\}$/m);
  assert.deepEqual(yamlProblems(ci), []);
  assert.throws(() => plan(answers('node', { cmdLint: 'x ${{ github.event_name }}' }), makeProject('empty'), undefined, D), /expression/i);
});
