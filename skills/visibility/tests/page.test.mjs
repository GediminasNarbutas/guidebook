import assert from 'node:assert/strict';
import { execFileSync, spawnSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import { build, MAX_BYTES, plans, render } from '../page.mjs';
import { textHash } from '../status.mjs';
import { cleanup, makeProject, write } from './fixtures.mjs';

test.after(cleanup);

const HERE = path.dirname(fileURLToPath(import.meta.url));
const PAGE = path.join(HERE, '..', 'page.mjs');
const PIN = JSON.parse(fs.readFileSync(path.join(HERE, '..', 'templates', 'pins.json'), 'utf8')).find((p) => p.ref === 'mermaid');
const PLAN = 'docs/plans/app.plan.md';
const OUT = 'docs/plans/app.plan.html';
const page = (md) => render(md, PIN);
const readPage = (root) => fs.readFileSync(path.join(root, OUT), 'utf8');

// A credential-shaped value built at run time.
const secret = `ghp_${'a1B2'.repeat(9)}`;

const SAMPLE = `# Sample plan

> Quoted **note** here

## Intro

Plain text with \`inline code\`, **bold** and [a link](https://example.invalid/x?a=1&b=2).

- first item
- second item

1. one
2. two

| Name | Value |
|---|---|
| a | \`x|y\` |

\`\`\`js
const a = 1;
\`\`\`

### M0 Done milestone

- [x] finished one
- [x] finished two

### M1 Current milestone

- [x] finished
- [ ] open

### M2 Waiting milestone

- [ ] later one
- [ ] later two

## Decisions

1. 2026-12-10, owner, first: "Yes".
2. 2026-12-11, owner, second: "No".
`;

test('headings, blockquotes, lists, tables, code, inline code, bold and links render', () => {
  const h = page(SAMPLE);
  assert.match(h, /<h1[^>]*>Sample plan<\/h1>/);
  assert.match(h, /<h2[^>]*>Intro<\/h2>/);
  assert.match(h, /<h3[^>]*>M0 Done milestone<\/h3>/);
  assert.match(h, /<blockquote>[\s\S]*Quoted <strong>note<\/strong> here[\s\S]*<\/blockquote>/);
  assert.match(h, /<ul>[\s\S]*<li>first item<\/li>[\s\S]*<\/ul>/);
  assert.match(h, /<ol>[\s\S]*<li>one<\/li>[\s\S]*<li>two<\/li>[\s\S]*<\/ol>/);
  assert.match(h, /<table>[\s\S]*<th>Name<\/th>[\s\S]*<td>a<\/td>/);
  assert.ok(h.includes('<code>x|y</code>'), 'a pipe inside a code span stays in its cell');
  assert.match(h, /<pre><code class="lang-js">const a = 1;\n<\/code><\/pre>/);
  assert.ok(h.includes('<code>inline code</code>'));
  assert.ok(h.includes('<strong>bold</strong>'));
  assert.match(h, /<a href="https:\/\/example\.invalid\/x\?a=1&amp;b=2"[^>]*>a link<\/a>/);
});

test('task lines render as checked and unchecked boxes', () => {
  const h = page('# T\n\n- [x] done task\n- [ ] open task\n');
  assert.match(h, /<li class="task done"><input type="checkbox" disabled checked> done task<\/li>/);
  assert.match(h, /<li class="task"><input type="checkbox" disabled> open task<\/li>/);
});

test('markup in plan text, in a code fence and in a link target is escaped', () => {
  const h = page('# T\n\nA <script>alert(1)</script> & <b>x</b> `<i>`\n\n```html\n<script>alert(2)</script>\n```\n\n[bad](javascript:alert(3)) [q](https://e.invalid/"onmouseover="x)\n');
  assert.ok(!h.includes('<script>alert'));
  assert.ok(!/<b>x<\/b>/.test(h));
  assert.ok(h.includes('&lt;script&gt;alert(1)&lt;/script&gt; &amp; &lt;b&gt;x&lt;/b&gt;'));
  assert.ok(h.includes('<code>&lt;i&gt;</code>'));
  assert.ok(h.includes('&lt;script&gt;alert(2)&lt;/script&gt;'));
  assert.ok(!h.includes('href="javascript:'), 'unsafe scheme is not a link');
  assert.ok(!h.includes('"onmouseover="'), 'quotes in a link target are escaped');
});

test('only http, https, mailto, fragment and relative targets become links', () => {
  const bad = ['\u0001javascript:alert(1)', 'java\tscript:alert(1)', ' javascript:alert(1)', 'JAVASCRIPT:alert(1)', 'data:text/html,x', 'vbscript:x', '\u0000java\u200bscript:x'];
  for (const b of bad) {
    const h = page('# T\n\n[click](' + b + ')\n');
    assert.ok(!/<a href="[^"]*(javascript|data|vbscript)/i.test(h), 'no link for ' + JSON.stringify(b));
  }
  const ok = page('# T\n\n[a](https://e.invalid/x) [b](HTTP://e.invalid) [m](mailto:a@e.invalid) [f](#sec) [r](docs/x.md) [u](../x.md)\n');
  assert.equal((ok.match(/<a href=/g) || []).length, 6);
});

test('a mermaid fence keeps its source and the page loads only the pinned url with its integrity value', () => {
  const h = page('# T\n\n```mermaid\nflowchart LR\n  A[Start] --> B\n```\n');
  assert.match(h, /<pre class="mermaid">flowchart LR\n {2}A\[Start\] --&gt; B\n<\/pre>/);
  const scripts = [...h.matchAll(/<script[^>]*\bsrc="([^"]+)"[^>]*>/g)];
  assert.equal(scripts.length, 1);
  assert.equal(scripts[0][1], PIN.url);
  assert.ok(scripts[0][0].includes(`integrity="${PIN.integrity}"`));
  assert.ok(scripts[0][0].includes('crossorigin="anonymous"'));
});

// runs the page's own diagram script against a stand-in for the browser and returns what was drawn
async function drawn(source, naturalWidth) {
  const script = /<script>(if \(window\.mermaid\)[\s\S]*?)<\/script>/.exec(page(`# T\n\n\`\`\`mermaid\n${source}\n\`\`\`\n`))[1];
  const texts = [];
  let svg = null;
  const pre = { textContent: `${source}\n`, clientWidth: 800, removeAttribute() {}, querySelector: () => svg };
  const mermaid = {
    initialize() {},
    async run() { texts.push(pre.textContent); svg = { viewBox: { baseVal: { width: naturalWidth(pre.textContent) } }, style: {} }; },
  };
  await new Function('window', 'mermaid', 'document', 'matchMedia', `return ${script.replace('if (window.mermaid) ', '')}`)(
    { mermaid }, mermaid, { querySelectorAll: () => [pre] }, () => ({ matches: false }));
  return { texts, minWidth: svg.style.minWidth };
}

test('a left-to-right diagram too wide to read is drawn top to bottom', async () => {
  const { texts, minWidth } = await drawn('flowchart LR\n  A --> B', (t) => (t.includes('LR') ? 1600 : 300));
  assert.deepEqual(texts.map((t) => t.split('\n')[0]), ['flowchart LR', 'flowchart TB']);
  assert.equal(minWidth, '225px');
});

test('a diagram that fits keeps its direction, and one that stays wide scrolls instead of shrinking', async () => {
  assert.deepEqual((await drawn('flowchart LR\n  A --> B', () => 900)).texts.length, 1);
  const wide = await drawn('flowchart TB\n  A --> B', () => 2000);
  assert.deepEqual([wide.texts.length, wide.minWidth], [1, '1500px']);
});

test('a plan without a mermaid fence loads no script from anywhere', () => {
  assert.ok(!/<script[^>]*\bsrc=/.test(page('# T\n\ntext\n')));
});

test('no address outside the pinned CDN is loaded', () => {
  const h = page(`${SAMPLE}\n\`\`\`mermaid\nflowchart LR\n  A --> B\n\`\`\`\n`);
  const loaded = [...h.matchAll(/\b(?:src|action|data|poster)="([^"]+)"|<link[^>]*\bhref="([^"]+)"|url\(([^)]+)\)|@import/g)];
  for (const m of loaded) assert.equal(m[1], PIN.url, m[0]);
  const plain = page('# T\n\ntext only\n');
  assert.deepEqual([...plain.matchAll(/https?:\/\/[^\s"'<>]+/g)].map((m) => m[0]), [], 'no address at all without links or mermaid');
  const withMermaid = page('# T\n\n```mermaid\nA --> B\n```\n');
  assert.deepEqual([...withMermaid.matchAll(/https?:\/\/[^\s"'<>]+/g)].map((m) => m[0]), [PIN.url]);
});

test('progress per milestone and for the plan equals the checkbox counts', () => {
  const h = page(SAMPLE);
  const bars = [...h.matchAll(/<progress value="(\d+)" max="(\d+)"/g)].map((m) => [Number(m[1]), Number(m[2])]);
  assert.deepEqual(bars, [[3, 6], [2, 2], [1, 2], [0, 2]]);
});

test('milestone state is done, current or waiting', () => {
  const h = page(SAMPLE);
  const states = [...h.matchAll(/<section class="milestone (done|current|waiting)">/g)].map((m) => m[1]);
  assert.deepEqual(states, ['done', 'current', 'waiting']);
  const allDone = page('# T\n\n### M0 A\n\n- [x] a\n\n### M1 B\n\n- [x] b\n');
  assert.deepEqual([...allDone.matchAll(/class="milestone (\w+)"/g)].map((m) => m[1]), ['done', 'done']);
  const first = page('# T\n\n### M0 A\n\n- [ ] a\n\n### M1 B\n\n- [ ] b\n');
  assert.deepEqual([...first.matchAll(/class="milestone (\w+)"/g)].map((m) => m[1]), ['current', 'waiting']);
});

test('decisions render as dated cards', () => {
  const h = page(SAMPLE);
  const cards = [...h.matchAll(/<div class="card decision"><time>(\d{4}-\d\d-\d\d)<\/time>/g)].map((m) => m[1]);
  assert.deepEqual(cards, ['2026-12-10', '2026-12-11']);
});

test('title comes first, then the claude:search meta under 600 characters', () => {
  const h = page(SAMPLE);
  const head = h.slice(h.indexOf('<head>') + 6);
  assert.ok(head.startsWith('<title>Sample plan</title>\n<meta name="claude:search" content="'), head.slice(0, 120));
  const search = /<meta name="claude:search" content="([^"]*)">/.exec(h)[1];
  assert.ok(search.length < 600);
  assert.ok(search.includes('Sample plan'));
  assert.ok(search.includes('3 of 6'), 'counts in the description');
  const long = page(`# ${'x'.repeat(2000)}\n\n- [ ] a\n`);
  assert.ok(/<meta name="claude:search" content="([^"]*)">/.exec(long)[1].length < 600);
  assert.ok(long.indexOf('<title>') < long.indexOf('claude:search'));
});

test('the charset meta stays within the first 1024 bytes for a long title of wide and escaped characters', () => {
  for (const c of ['\u00e9\u4e2d', '&<"']) {
    const h = page(`# ${c.repeat(300)}\n\n- [ ] a\n`);
    assert.ok(Buffer.from(h).indexOf('<meta charset="utf-8">') < 1024);
  }
});

test('the hash meta equals textHash of the plan, also for CRLF and a BOM', () => {
  const h = page(SAMPLE);
  assert.ok(h.includes(`<meta name="guidebook:hash" content="${textHash(SAMPLE)}">`));
  const crlf = `﻿${SAMPLE.replace(/\n/g, '\r\n')}`;
  assert.ok(page(crlf).includes(`content="${textHash(SAMPLE)}"`));
});

test('CRLF input gives LF output, the same as LF input', () => {
  const crlf = page(SAMPLE.replace(/\n/g, '\r\n'));
  assert.ok(!crlf.includes('\r'));
  assert.equal(crlf, page(SAMPLE));
});

test('same input gives identical bytes and no date', () => {
  const a = Buffer.from(page(SAMPLE));
  assert.ok(a.equals(Buffer.from(page(SAMPLE))));
  assert.ok(!/\b2026-12-1[2-9]\b/.test(page('# T\n')), 'no generation date');
});

test('a tiny page, a plan with no tasks and one with no heading still render', () => {
  assert.ok(page('').includes('<title>'));
  assert.ok(page('no heading, no tasks').includes('no heading, no tasks'));
});

test('build writes the page next to the plan with LF and reports created, unchanged, updated', () => {
  const root = makeProject('full');
  assert.deepEqual(build(root, PLAN, { pin: PIN }), { path: OUT, action: 'created' });
  const first = fs.readFileSync(path.join(root, OUT));
  assert.ok(!first.toString('utf8').includes('\r'));
  assert.deepEqual(build(root, PLAN, { pin: PIN }), { path: OUT, action: 'unchanged' });
  write(root, PLAN, '# App plan\n\n### M0 Start\n\n- [x] First task\n');
  assert.deepEqual(build(root, PLAN, { pin: PIN }), { path: OUT, action: 'updated' });
  assert.ok(readPage(root).includes(`content="${textHash('# App plan\n\n### M0 Start\n\n- [x] First task\n')}"`));
});

test('a page over the size cap is not written', () => {
  assert.equal(MAX_BYTES, 500 * 1024);
  const root = makeProject('full');
  write(root, PLAN, `# Big\n\n${'word '.repeat(110000)}\n`);
  const r = build(root, PLAN, { pin: PIN });
  assert.equal(r.action, 'stopped');
  assert.equal(r.reason, 'size');
  assert.ok(r.bytes > MAX_BYTES);
  assert.ok(!fs.existsSync(path.join(root, OUT)));
});

test('a credential hit is not written and not echoed', () => {
  const root = makeProject('full');
  write(root, PLAN, `# App plan\n\nkey: ${secret}\n`);
  const r = build(root, PLAN, { pin: PIN });
  assert.deepEqual(r, { path: OUT, action: 'stopped', reason: 'credential', kind: 'github-token', line: 3 });
  assert.ok(!JSON.stringify(r).includes(secret));
  assert.ok(!fs.existsSync(path.join(root, OUT)));
  const run = spawnSync('node', [PAGE, root], { encoding: 'utf8' });
  assert.equal(run.status, 1);
  assert.ok(!run.stdout.includes(secret) && !run.stderr.includes(secret));
  assert.ok(!fs.existsSync(path.join(root, OUT)));
});

test('in light mode nothing is written without --force', () => {
  const root = makeProject('light');
  write(root, 'docs/plans/x.plan.md', '# X\n\n- [ ] a\n');
  assert.deepEqual(build(root, 'docs/plans/x.plan.md', { pin: PIN }), { path: 'docs/plans/x.plan.html', action: 'skipped' });
  assert.ok(!fs.existsSync(path.join(root, 'docs/plans/x.plan.html')));
  const run = JSON.parse(execFileSync('node', [PAGE, root], { encoding: 'utf8' }));
  assert.deepEqual(run, [{ path: 'docs/plans/x.plan.html', action: 'skipped' }]);
  assert.ok(!fs.existsSync(path.join(root, 'docs/plans/x.plan.html')));
  const forced = JSON.parse(execFileSync('node', [PAGE, root, '--force'], { encoding: 'utf8' }));
  assert.deepEqual(forced, [{ path: 'docs/plans/x.plan.html', action: 'created' }]);
  assert.ok(fs.existsSync(path.join(root, 'docs/plans/x.plan.html')));
});

test('plans lists the planPath file and every docs/plans/*.plan.md once each', () => {
  const root = makeProject('full');
  write(root, 'docs/plans/b.plan.md', '# B\n');
  write(root, 'docs/plans/notes.md', '# not a plan\n');
  write(root, 'docs/plans/c.plan.html', '<p>no</p>');
  assert.deepEqual(plans(root), [PLAN, 'docs/plans/b.plan.md']);
  write(root, '.guidebook/config.json', '{ "planPath": "docs/PLAN.md" }\n');
  write(root, 'docs/PLAN.md', '# P\n');
  assert.deepEqual(plans(root), ['docs/PLAN.md', PLAN, 'docs/plans/b.plan.md']);
  write(root, '.guidebook/config.json', '{ "planPath": "./docs/plans/b.plan.md" }\n');
  assert.deepEqual(plans(root), ['docs/plans/b.plan.md', PLAN]);
  write(root, '.guidebook/config.json', '{ "planPath": "../outside.md" }\n');
  assert.deepEqual(plans(root), [PLAN, 'docs/plans/b.plan.md']);
  assert.deepEqual(plans(makeProject('light')), []);
});

test('the CLI writes a page per plan, or only the named plan, and prints path and action', () => {
  const root = makeProject('full');
  write(root, 'docs/plans/b.plan.md', '# B\n');
  const run = (...args) => JSON.parse(execFileSync('node', [PAGE, root, ...args], { encoding: 'utf8' }));
  assert.deepEqual(run(), [{ path: OUT, action: 'created' }, { path: 'docs/plans/b.plan.html', action: 'created' }]);
  assert.deepEqual(run(), [{ path: OUT, action: 'unchanged' }, { path: 'docs/plans/b.plan.html', action: 'unchanged' }]);
  write(root, 'docs/plans/b.plan.md', '# B2\n');
  assert.deepEqual(run('docs/plans/b.plan.md'), [{ path: 'docs/plans/b.plan.html', action: 'updated' }]);
});

test('the CLI follows the error contract of map.mjs', () => {
  const noArgs = spawnSync('node', [PAGE], { encoding: 'utf8' });
  assert.equal(noArgs.status, 1);
  assert.ok(JSON.parse(noArgs.stdout).error.includes('usage'));
  const missing = spawnSync('node', [PAGE, path.join(HERE, 'no-such-folder')], { encoding: 'utf8' });
  assert.equal(missing.status, 1);
  assert.ok(JSON.parse(missing.stdout).error);
  const root = makeProject('full');
  const plan = spawnSync('node', [PAGE, root, 'docs/plans/none.plan.md'], { encoding: 'utf8' });
  assert.equal(plan.status, 1);
  assert.ok(JSON.parse(plan.stdout).error);
  const outside = spawnSync('node', [PAGE, root, '../x.plan.md'], { encoding: 'utf8' });
  assert.equal(outside.status, 1);
  assert.ok(JSON.parse(outside.stdout).error);
});
