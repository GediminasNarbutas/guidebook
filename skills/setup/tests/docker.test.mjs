import test, { after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { plan } from '../render.mjs';
import { makeProject, answers, cleanup } from './fixtures.mjs';

after(cleanup);

const D = { date: '2026-12-10' };
const PINS = JSON.parse(fs.readFileSync(path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'templates', 'pins.json'), 'utf8'));
const DIGESTS = new Set(PINS.filter((p) => p.sha?.startsWith('sha256:')).map((p) => p.sha));
const IMAGE = { image: 'yes', imageName: 'demo', startCommand: 'node server.js', port: '8080', healthEndpoint: '/health' };
const RUNTIME = { node: '26', python: '3.12' };

const render = (preset, over = {}) => plan(answers(preset, { ...IMAGE, ...over }), makeProject('empty'), undefined, D);
const find = (list, p) => list.find((e) => e.path === p);

test('node and python Dockerfiles: multi-stage, digest-pinned, non-root, healthcheck, start line', () => {
  for (const preset of ['node', 'python']) {
    for (const access of ['private', 'public']) {
      const text = find(render(preset, { access, runtime: RUNTIME[preset] }), 'Dockerfile').content;
      const from = text.split('\n').filter((l) => /^FROM /.test(l));
      assert.ok(from.length >= 2, `${preset} is multi-stage`);
      for (const l of from) {
        const m = /^FROM \S+@(sha256:[0-9a-f]{64})( AS \w+)?$/.exec(l);
        assert.ok(m, `${preset}: ${l}`);
        assert.ok(DIGESTS.has(m[1]), `${preset}: digest not in pins: ${l}`);
      }
      const user = text.split('\n').filter((l) => /^USER /.test(l)).at(-1);
      assert.ok(user && !/^USER (root|0)(:|$)/.test(user), `${preset}: ${user}`);
      const health = text.split('\n').find((l) => l.startsWith('HEALTHCHECK '));
      assert.ok(health.includes('http://127.0.0.1:8080/health'), preset);
      assert.match(text, /^EXPOSE 8080$/m, preset);
      assert.doesNotMatch(text, /pip install/, preset);
      if (preset === 'python') {
        const copy = /^COPY --from=ghcr\.io\/astral-sh\/uv@(sha256:[0-9a-f]{64}) \/uv \/bin\/uv$/m.exec(text);
        assert.ok(copy && DIGESTS.has(copy[1]), 'uv copied from a pinned image');
      }
      assert.ok(text.includes(`CMD ${JSON.stringify(['sh', '-c', 'node server.js'])}`), preset);
      assert.doesNotMatch(text, /\{\{|\$\{\{/, preset);
      assert.doesNotMatch(text, /\u2014/, preset);
    }
  }
});

test('the healthcheck uses the runtime itself and the answered port and path', () => {
  const node = find(render('node', { runtime: '26', port: '9000', healthEndpoint: '/up' }), 'Dockerfile').content;
  assert.match(node, /HEALTHCHECK .* CMD \["node","-e","fetch\('http:\/\/127\.0\.0\.1:9000\/up'\)/);
  const py = find(render('python', { runtime: '3.12', port: '9000', healthEndpoint: '/up' }), 'Dockerfile').content;
  assert.match(py, /HEALTHCHECK .* CMD \["python","-c","import sys, urllib\.request;.*http:\/\/127\.0\.0\.1:9000\/up/);
});

test('the start command is JSON quoted into the CMD line', () => {
  const cmd = 'node "a b".js $HOME; echo \'x\'';
  const text = find(render('node', { runtime: '26', startCommand: cmd }), 'Dockerfile').content;
  assert.ok(text.includes(`CMD ${JSON.stringify(['sh', '-c', cmd])}\n`));
  assert.equal(text.split('\n').filter((l) => l.startsWith('CMD ')).length, 1);
});

test('the final stage copies root-owned files and runs as a user that cannot rewrite them', () => {
  for (const preset of ['node', 'python']) {
    const text = find(render(preset, { runtime: RUNTIME[preset] }), 'Dockerfile').content;
    const last = text.slice(text.lastIndexOf('\nFROM '));
    assert.match(last, /^COPY --from=build \/app \/app$/m, preset);
    assert.doesNotMatch(last, /--chown|chmod|chown/, preset);
    assert.doesNotMatch(last, /^USER (root|0)/m, preset);
    assert.match(last, /^USER \w+$/m, preset);
  }
});

test('.dockerignore comes with the Dockerfile and keeps secrets and history out', () => {
  const list = render('node', { runtime: '26' });
  const ignore = find(list, '.dockerignore');
  assert.equal(ignore.action, 'create');
  for (const line of ['.git', '.env', '.env.*', '.npmrc', 'node_modules']) assert.ok(ignore.content.split('\n').includes(line), line);
});

test('render throws when an image is wanted and healthEndpoint, startCommand or port is empty', () => {
  for (const preset of ['node', 'python']) {
    for (const key of ['healthEndpoint', 'startCommand', 'port']) {
      assert.throws(() => render(preset, { runtime: RUNTIME[preset], [key]: '' }), new RegExp(key), `${preset} ${key}`);
    }
  }
  assert.throws(() => render('node', { runtime: '26', healthEndpoint: 'http://x/health' }), /healthEndpoint/);
  assert.throws(() => render('node', { runtime: '26', healthEndpoint: '/a b' }), /healthEndpoint/);
  assert.throws(() => render('node', { runtime: '26', port: '80; x' }), /port/);
});

test('no Dockerfile when image is no, or the preset is go, docker or other', () => {
  const none = (list) => !list.some((e) => /^(Dockerfile|\.dockerignore)$/.test(e.path));
  for (const preset of ['node', 'python']) assert.ok(none(render(preset, { runtime: RUNTIME[preset], image: 'no' })), preset);
  for (const preset of ['go', 'docker', 'other']) assert.ok(none(render(preset, { runtime: preset === 'go' ? '1.23' : '' })), preset);
});

test('an unpinned runtime gets a Dockerfile task in the plan instead of a Dockerfile', () => {
  const cases = [['node', '22'], ['node', '26.1'], ['node', ''], ['python', '3.13'], ['go', '1.23'], ['docker', ''], ['other', '']];
  for (const [preset, runtime] of cases) {
    const list = render(preset, { runtime });
    const pinned = (preset === 'node' && runtime === '26.1');
    assert.equal(Boolean(find(list, 'Dockerfile')), pinned, `${preset} ${runtime}`);
    const tasks = find(list, 'docs/PLAN.md').content;
    assert.equal(/- \[ \] \*\*Write the Dockerfile for the container image/.test(tasks), !pinned, `${preset} ${runtime}`);
    assert.equal(/then add the image scan job to CI/.test(tasks), !pinned, `${preset} ${runtime}`);
  }
  const noImage = find(render('node', { runtime: '26', image: 'no' }), 'docs/PLAN.md').content;
  assert.doesNotMatch(noImage, /Write the Dockerfile/);
  assert.doesNotMatch(find(render('node', { runtime: '26' }), 'docs/PLAN.md').content, /Write the Dockerfile/);
});

test('an existing Dockerfile means no Dockerfile task, whatever the runtime', () => {
  for (const [preset, runtime] of [['go', '1.23'], ['node', '22'], ['other', '']]) {
    const list = plan(answers(preset, { ...IMAGE, runtime }), makeProject('docker'), undefined, D);
    assert.doesNotMatch(find(list, 'docs/PLAN.md').content, /Write the Dockerfile/, `${preset} ${runtime}`);
  }
});

test('an existing Dockerfile is kept', () => {
  const dir = makeProject('docker');
  const list = plan(answers('node', { ...IMAGE, runtime: '26' }), dir, undefined, D);
  assert.equal(find(list, 'Dockerfile').action, 'exists');
});

test('the final stage applies security updates before USER, in both images', () => {
  for (const preset of ['node', 'python']) {
    const text = find(render(preset, { runtime: RUNTIME[preset] }), 'Dockerfile').content;
    const last = text.slice(text.lastIndexOf('\nFROM '));
    const upgrade = 'RUN apt-get update && apt-get upgrade -y && rm -rf /var/lib/apt/lists/*';
    assert.ok(last.includes(`\n${upgrade}\n`), preset);
    assert.ok(last.indexOf(upgrade) < last.indexOf('\nUSER '), `${preset}: upgrade before USER`);
    assert.ok(!text.slice(0, text.lastIndexOf('\nFROM ')).includes('apt-get upgrade'), `${preset}: final stage only`);
  }
});

test('the node runtime stage removes npm, npx and corepack before USER; python does not', () => {
  const rm = 'RUN rm -rf /usr/local/lib/node_modules/npm /usr/local/lib/node_modules/corepack /usr/local/bin/npm /usr/local/bin/npx /usr/local/bin/corepack';
  const node = find(render('node', { runtime: '26' }), 'Dockerfile').content;
  const last = node.slice(node.lastIndexOf('\nFROM '));
  assert.ok(last.includes(`\n${rm}\n`));
  assert.ok(last.indexOf(rm) < last.indexOf('\nUSER '));
  assert.ok(!node.slice(0, node.lastIndexOf('\nFROM ')).includes('node_modules/npm'), 'build stage keeps npm');
  assert.doesNotMatch(find(render('python', { runtime: '3.12' }), 'Dockerfile').content, /node_modules/);
});

test('a node image start command that needs a package manager is refused, naming startCommand', () => {
  for (const cmd of ['npm start', 'npx serve', 'yarn start', 'pnpm start', '  npm run serve', 'exec npm start', 'corepack enable', 'NODE_ENV=production npm start', 'A=1 B=2 exec pnpm start', 'env npm start', 'sh -c "npm start"', "bash -c 'npm start'", 'VAR="a b" npm start']) {
    assert.throws(() => render('node', { runtime: '26', startCommand: cmd }), /startCommand.*node server\.mjs/, cmd);
  }
  // The project's own Dockerfile is kept, so the answer is accepted.
  for (const cmd of ['npm start', 'exec npm start', 'corepack enable', 'NODE_ENV=production npm start']) {
    const list = plan(answers('node', { ...IMAGE, runtime: '26', startCommand: cmd }), makeProject('docker'), undefined, D);
    assert.equal(find(list, 'Dockerfile').action, 'exists', cmd);
  }
  // No skeleton is rendered (runtime not pinned): accepted too.
  assert.doesNotThrow(() => render('node', { runtime: '22', startCommand: 'npm start' }));
  for (const cmd of ['node server.mjs', 'node npm-helper.js']) assert.doesNotThrow(() => render('node', { runtime: '26', startCommand: cmd }), cmd);
  assert.doesNotThrow(() => render('python', { runtime: '3.12', startCommand: 'npm start' }));
  assert.doesNotThrow(() => render('node', { runtime: '26', image: 'no', startCommand: 'npm start' }));
});
