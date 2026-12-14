import assert from 'node:assert/strict';
import { execFileSync, spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import { parseRules } from '../../standing-rules/inject.mjs';
import { build, CONFIG_KEYS, mapInputs } from '../map.mjs';
import { cleanup, makeProject, write } from './fixtures.mjs';

test.after(cleanup);

const PLUGIN = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..', '..');
const MAP = path.join(PLUGIN, 'skills', 'visibility', 'map.mjs');
const OUT = 'docs/plans/harness.plan.md';
const read = (root) => fs.readFileSync(path.join(root, OUT));
const text = (root) => read(root).toString('utf8');
const gen = () => { const root = makeProject('full'); build(PLUGIN, root); return text(root); };
const count = (list) => list.length;
const version = JSON.parse(fs.readFileSync(path.join(PLUGIN, '.claude-plugin', 'plugin.json'), 'utf8')).version;

// A credential-shaped value built at run time.
const secret = `ghp_${'a1B2'.repeat(9)}`;

test('same inputs give identical bytes, no date, LF only', () => {
  const root = makeProject('full');
  assert.equal(build(PLUGIN, root).action, 'created');
  const first = read(root);
  assert.equal(build(PLUGIN, root).action, 'unchanged');
  assert.ok(first.equals(read(root)));
  const s = first.toString('utf8');
  assert.ok(!s.includes('\r'));
  assert.ok(!/\b20\d\d-\d\d-\d\d\b/.test(s), 'no date');
  assert.ok(!/- \[[ x]\]/.test(s), 'a map holds no tasks');
});

test('running the CLI twice leaves identical bytes and prints path and action', () => {
  const root = makeProject('full');
  const run = () => JSON.parse(execFileSync('node', [MAP, root], { encoding: 'utf8' }));
  assert.deepEqual(run(), { path: OUT, action: 'created' });
  const first = read(root);
  assert.deepEqual(run(), { path: OUT, action: 'unchanged' });
  assert.ok(first.equals(read(root)));
});

test('the eight sections of the design come in order', () => {
  const s = gen();
  const marks = [/^# /m, /^## Work loop$/m, /^## Concepts$/m, /^## Harness$/m, /^## Outward action$/m, /^## Rules$/m, /^## Autonomy$/m, /^## Gaps$/m];
  let at = -1;
  for (const m of marks) {
    const i = s.search(m);
    assert.ok(i > at, String(m));
    at = i;
  }
  const kinds = [...s.matchAll(/```mermaid\n(\S+)/g)].map((m) => m[1]);
  assert.deepEqual(kinds, ['flowchart', 'flowchart', 'sequenceDiagram']);
  assert.ok(s.includes('flowchart LR') && s.includes('flowchart TB') && s.includes('subgraph'));
});

test('one rules row per rule in core.md', () => {
  const s = gen();
  const rules = parseRules(fs.readFileSync(path.join(PLUGIN, 'skills', 'standing-rules', 'core.md'), 'utf8'));
  const section = s.split('## Rules')[1].split('## Autonomy')[0];
  const rows = section.split('\n').filter((l) => /^\| \d+ \|/.test(l));
  assert.equal(rows.length, rules.length);
  assert.deepEqual(rows.map((r) => Number(r.split('|')[1])), rules.map((r) => r.n));
  assert.ok(rows[0].includes('Source of truth') && rows[0].includes('workflow'));
  assert.ok(rows[11].includes('ponytail'));
});

test('concept counts equal the files on disk', () => {
  const s = gen();
  const skills = count(fs.readdirSync(path.join(PLUGIN, 'skills'), { withFileTypes: true }).filter((d) => d.isDirectory() && fs.existsSync(path.join(PLUGIN, 'skills', d.name, 'SKILL.md'))));
  const agents = count(fs.readdirSync(path.join(PLUGIN, 'agents')).filter((f) => f.endsWith('.md')));
  const hooks = Object.values(JSON.parse(fs.readFileSync(path.join(PLUGIN, 'hooks', 'hooks.json'), 'utf8')).hooks).flat().flatMap((g) => g.hooks).length;
  const rules = parseRules(fs.readFileSync(path.join(PLUGIN, 'skills', 'standing-rules', 'core.md'), 'utf8')).length;
  const section = s.split('## Concepts')[1].split('## Harness')[0];
  const cell = (name) => Number(section.split('\n').find((l) => l.startsWith(`| ${name} |`)).split('|')[2]);
  assert.equal(cell('Rules'), rules);
  assert.equal(cell('Skills'), skills);
  assert.equal(cell('Agents'), agents);
  assert.equal(cell('Hooks'), hooks);
  assert.equal(cell('Config keys'), CONFIG_KEYS.length);
});

test('the blockquote holds project, mode, autonomy level, plugin version and input hash', () => {
  const root = makeProject('full');
  build(PLUGIN, root);
  const s = text(root);
  const quote = s.split('\n').filter((l) => l.startsWith('> '));
  assert.equal(quote.length, 1);
  assert.ok(quote[0].includes(path.basename(root)));
  assert.ok(quote[0].includes('Mode: full'));
  assert.ok(quote[0].includes('Autonomy: ask'));
  assert.ok(quote[0].includes(`Plugin: ${version}`));
  assert.match(quote[0], /Input hash: `[0-9a-f]{64}`/);
});

test('the input hash follows the inputs', () => {
  const root = makeProject('full');
  const hash = () => /Input hash: `([0-9a-f]{64})`/.exec(text(root))[1];
  build(PLUGIN, root);
  const a = hash();
  write(root, '.guidebook/config.json', '{ "planPath": "docs/plans/app.plan.md", "autonomy": "push" }\n');
  build(PLUGIN, root);
  assert.notEqual(hash(), a);
  write(root, '.guidebook/config.json', '{ "planPath": "docs/plans/app.plan.md", "autonomy": "push" }\r\n');
  const b = hash();
  build(PLUGIN, root);
  assert.equal(hash(), b, 'CRLF does not change the hash');
});

test('the autonomy table has only this project level', () => {
  const root = makeProject('full');
  write(root, '.guidebook/config.json', '{ "planPath": "docs/plans/app.plan.md", "autonomy": "push" }\n');
  build(PLUGIN, root);
  const section = text(root).split('## Autonomy')[1].split('## Gaps')[0];
  const rows = section.split('\n').filter((l) => l.startsWith('|'));
  assert.deepEqual(rows[0].split('|').slice(1, -1).map((c) => c.trim()), ['Action', 'push']);
  assert.ok(rows.length >= 6);
  for (const r of rows) assert.equal(r.split('|').length, 4);
  assert.ok(!/\bmerge\b/.test(rows[0]) && !/\bask\b/.test(rows[0]));
});

test('the gaps table lists a missing config key and a missing check command', () => {
  const root = makeProject('full');
  build(PLUGIN, root);
  const gaps = text(root).split('## Gaps')[1];
  assert.ok(/\| `autonomy` \|/.test(gaps));
  assert.ok(/\| `check` \|/.test(gaps));
  assert.ok(!/\| `planPath` \|/.test(gaps));
  write(root, '.guidebook/config.json', '{ "planPath": "docs/plans/app.plan.md", "autonomy": "ask", "check": "npm test" }\n');
  build(PLUGIN, root);
  const after = text(root).split('## Gaps')[1];
  assert.ok(!/\| `autonomy` \|/.test(after) && !/\| `check` \|/.test(after));
});

test('a credential in the config stops the run: kind and line, no value, nothing written', () => {
  const root = makeProject('full');
  write(root, '.guidebook/config.json', `{\n  "planPath": "docs/plans/app.plan.md",\n  "note": "${secret}"\n}\n`);
  const r = build(PLUGIN, root);
  assert.equal(r.action, 'stopped');
  assert.equal(r.kind, 'github-token');
  assert.equal(r.line, 3);
  assert.equal(r.file, '.guidebook/config.json');
  assert.ok(!JSON.stringify(r).includes(secret));
  assert.ok(!fs.existsSync(path.join(root, OUT)));
  const cli = spawnSync('node', [MAP, root], { encoding: 'utf8' });
  assert.ok(!(cli.stdout + cli.stderr).includes(secret));
  assert.equal(JSON.parse(cli.stdout).action, 'stopped');
  assert.equal(cli.status, 1);
  assert.ok(!fs.existsSync(path.join(root, OUT)));
});

test('a credential in the CLAUDE.md block stops the run; outside the block it does not', () => {
  const root = makeProject('full');
  write(root, 'CLAUDE.md', `# Rules\n\n<!-- guidebook:start -->\nline one\nsecret = "${'x9'.repeat(8)}"\n<!-- guidebook:end -->\n`);
  const r = build(PLUGIN, root);
  assert.deepEqual({ action: r.action, kind: r.kind, line: r.line, file: r.file }, { action: 'stopped', kind: 'assignment', line: 5, file: 'CLAUDE.md' });
  assert.ok(!fs.existsSync(path.join(root, OUT)));
  write(root, 'CLAUDE.md', `# Rules\n${secret}\n<!-- guidebook:start -->\nfine\n<!-- guidebook:end -->\n`);
  assert.equal(build(PLUGIN, root).action, 'created');
});

test('in light mode nothing is written without --force', () => {
  const root = makeProject('light');
  assert.equal(build(PLUGIN, root).action, 'skipped');
  assert.ok(!fs.existsSync(path.join(root, 'docs')));
  assert.deepEqual(JSON.parse(execFileSync('node', [MAP, root], { encoding: 'utf8' })), { path: OUT, action: 'skipped' });
  assert.ok(!fs.existsSync(path.join(root, 'docs')));
  assert.deepEqual(JSON.parse(execFileSync('node', [MAP, root, '--force'], { encoding: 'utf8' })), { path: OUT, action: 'created' });
  const s = text(root);
  assert.ok(s.includes('Mode: light'));
  assert.ok(/\| `planPath` \|/.test(s.split('## Gaps')[1]));
  assert.ok(s.split('## Gaps')[1].includes('light mode'));
});

test('an internal error prints {"error"} and exits 1', () => {
  const r = spawnSync('node', [MAP], { encoding: 'utf8' });
  assert.equal(r.status, 1);
  assert.equal(typeof JSON.parse(r.stdout).error, 'string');
  const missing = spawnSync('node', [MAP, path.join(PLUGIN, 'no-such-folder-x')], { encoding: 'utf8' });
  assert.equal(missing.status, 1);
  assert.equal(typeof JSON.parse(missing.stdout).error, 'string');
});

test('the input hash includes the map template text', () => {
  const copy = fs.mkdtempSync(path.join(os.tmpdir(), 'gb-map-'));
  try {
    for (const d of ['agents', 'hooks', '.claude-plugin']) fs.cpSync(path.join(PLUGIN, d), path.join(copy, d), { recursive: true });
    fs.cpSync(path.join(PLUGIN, 'skills'), path.join(copy, 'skills'), { recursive: true, filter: (s) => !/[\\/](tests|node_modules)$/.test(s) });
    const root = makeProject('full');
    const a = mapInputs(copy, root).hash;
    const tmpl = path.join(copy, 'skills', 'visibility', 'templates', 'map.md.tmpl');
    fs.appendFileSync(tmpl, '\nchanged\n');
    assert.notEqual(mapInputs(copy, root).hash, a);
  } finally {
    fs.rmSync(copy, { recursive: true, force: true });
  }
});

test('autoSubagents is a known config key', () => {
  assert.ok(CONFIG_KEYS.includes('autoSubagents'));
});

test('lessonRemind is a known config key', () => {
  assert.ok(CONFIG_KEYS.includes('lessonRemind'));
});

test('at level auto the autonomy table holds only the auto column', () => {
  const root = makeProject('full');
  write(root, '.guidebook/config.json', '{ "planPath": "docs/plans/app.plan.md", "autonomy": "auto" }\n');
  build(PLUGIN, root);
  const section = text(root).split('## Autonomy')[1].split('## Gaps')[0];
  const rows = section.split('\n').filter((l) => l.startsWith('|'));
  assert.deepEqual(rows[0].split('|').slice(1, -1).map((c) => c.trim()), ['Action', 'auto']);
  assert.ok(rows.length >= 7);
  for (const r of rows) assert.equal(r.split('|').length, 4);
});
