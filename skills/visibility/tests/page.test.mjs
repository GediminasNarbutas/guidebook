import assert from 'node:assert/strict';
import { execFileSync, spawnSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import { planFacts } from '../../context-keeper/position.mjs';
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
  assert.match(h, /<li class="task done"><input type="checkbox" disabled checked> <span class="head">done task<\/span><\/li>/);
  assert.match(h, /<li class="task"><input type="checkbox" disabled> <span class="head">open task<\/span><\/li>/);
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

// Runs the page's own script against a stand-in for the browser. Returns the stand-in's parts to look at.
async function browser(markdown, { source = '', naturalWidth = () => 900, width = 800, dark = false, dataTheme, hash = '', blockStorage = false } = {}) {
  const script = /<script>(\(\(\) =>[\s\S]*?)<\/script>/.exec(page(markdown))[1];
  const texts = [];
  const themes = [];
  const stored = {};
  const opened = [];
  const listeners = {};
  let svg = null;
  const pre = { textContent: `${source}\n`, clientWidth: width, removeAttribute() {}, querySelector: () => svg };
  const button = { hidden: true, textContent: '', addEventListener(t, f) { this.click = f; }, setAttribute(k, v) { this[k] = v; } };
  const root = { dataset: dataTheme ? { theme: dataTheme } : {} };
  const target = { tagName: 'H3', parentElement: { tagName: 'DETAILS', set open(v) { opened.push(v); }, parentElement: null } };
  const mermaid = {
    initialize(o) { themes.push(o.theme); },
    async run() { texts.push(pre.textContent); svg = { viewBox: { baseVal: { width: naturalWidth(pre.textContent) } }, style: {} }; },
  };
  const state = { dark };
  const mq = { get matches() { return state.dark; }, addEventListener(t, f) { this.change = f; } };
  const observers = [];
  const win = {
    mermaid: source ? mermaid : undefined,
    matchMedia: () => mq,
    MutationObserver: class { constructor(f) { observers.push(f); } observe() {} },
    localStorage: { setItem(k, v) { if (blockStorage) throw new Error('blocked'); stored[k] = v; } },
    location: { hash },
    addEventListener(t, f) { listeners[t] = f; },
  };
  const doc = {
    documentElement: root,
    getElementById: (id) => (id === 'theme' ? button : id === 'target' ? target : null),
    querySelectorAll: () => [pre],
    addEventListener(t, f) { listeners[t] = f; },
  };
  const ready = await new Function('window', 'document', `return ${script}`)(win, doc);
  return { texts, themes, stored, opened, listeners, button, root, pre, ready, state, mq, observers, get minWidth() { return svg.style.minWidth; }, set width(w) { pre.clientWidth = w; } };
}
const drawn = async (source, naturalWidth) => {
  const b = await browser(`# T\n\n\`\`\`mermaid\n${source}\n\`\`\`\n`, { source, naturalWidth });
  return { texts: b.texts, minWidth: b.minWidth };
};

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
  const states = [...h.matchAll(/<details class="milestone (done|current|waiting)"/g)].map((m) => m[1]);
  assert.deepEqual(states, ['done', 'current', 'waiting']);
  const allDone = page('# T\n\n### M0 A\n\n- [x] a\n\n### M1 B\n\n- [x] b\n');
  assert.deepEqual([...allDone.matchAll(/class="milestone (\w+)"/g)].map((m) => m[1]), ['done', 'done']);
  const first = page('# T\n\n### M0 A\n\n- [ ] a\n\n### M1 B\n\n- [ ] b\n');
  assert.deepEqual([...first.matchAll(/class="milestone (\w+)"/g)].map((m) => m[1]), ['current', 'waiting']);
});

test('decisions render as dated cards', () => {
  const h = page(SAMPLE);
  const cards = [...h.matchAll(/<div class="card decision"><span class="num">(\d+) ·<\/span> <time>(\d{4}-\d\d-\d\d)<\/time>/g)].map((m) => [m[1], m[2]]);
  assert.deepEqual(cards, [['1', '2026-12-10'], ['2', '2026-12-11']]);
  const numbered = page('# T\n\n## Decisions\n\n23. 2026-12-12, owner: kept.\n24. 2026-12-13, owner: next.\n\n- 2026-12-14, owner: bullet.\n');
  assert.deepEqual([...numbered.matchAll(/<span class="num">(\d+) ·/g)].map((m) => m[1]), ['23', '24'], 'the source number, and none for a bullet');
  assert.ok(numbered.includes('<div class="card decision"><time>2026-12-14</time>'));
});

test('the Decisions count is the dated items only', () => {
  const h = page('# T\n\n## Decisions\n\n1. 2026-12-10, owner: a.\n2. 2026-12-11, owner: b.\n\nOther:\n\n- not a decision\n- nor this\n');
  assert.match(h, /<span class="count">\(2\)<\/span>/);
});

test('a stage summary lines its bar up in a right column on wide screens, with the triangle kept', () => {
  const h = page(STAGES);
  assert.match(h, /@media \(min-width: 48rem\) \{[^@]*\.milestone > summary \{[^}]*display: flex/);
  assert.match(h, /\.milestone > summary::before \{[^}]*content/);
  assert.match(h, /\.milestone\[open\] > summary::before \{[^}]*content/);
  assert.match(h, /\.ms-progress \{[^}]*width: 16rem/);
});

test('a system theme change with no stored choice, or a data-theme change from outside, updates the label and the diagrams', async () => {
  const md = '# T\n\n```mermaid\nflowchart TB\n  A --> B\n```\n';
  const b = await browser(md, { source: 'flowchart TB\n  A --> B' });
  assert.deepEqual([b.button.textContent, b.themes], ['Dark', ['default']]);
  b.state.dark = true;
  await b.mq.change();
  assert.deepEqual([b.button.textContent, b.themes], ['Light', ['default', 'dark']]);
  b.root.dataset.theme = 'light';
  await b.observers[0]();
  assert.deepEqual([b.button.textContent, b.themes], ['Dark', ['default', 'dark', 'default']]);
  await b.mq.change();
  assert.equal(b.themes.length, 3, 'an unchanged theme is not redrawn');
  await b.button.click();
  assert.deepEqual([b.themes.length, b.button.textContent], [4, 'Light'], 'a click redraws once');
  await b.observers[0]();
  assert.equal(b.themes.length, 4, 'the observer after a click does nothing more');
});

test('a table with a risk column stacks on a phone: level first, then the risk, other columns labelled', () => {
  const h = page('# T\n\n| Risk | Likelihood | Mitigation |\n|---|---|---|\n| a | High | fix it |\n');
  assert.match(h, /<table class="risk">/);
  assert.match(h, /<tr><td>a<\/td><td class="level"><span class="badge high">[^]*?<\/span><\/td><td data-label="Mitigation">fix it<\/td><\/tr>/);
  assert.match(h, /@media \(max-width: 480px\) \{[^@]*table\.risk tr \{[^}]*display: flex/);
  assert.match(h, /table\.risk td\.level \{[^}]*order: -1/);
  assert.match(h, /table\.risk td\[data-label\]::before \{[^}]*content: attr\(data-label\)/);
  assert.ok(!page('# T\n\n| A | B |\n|---|---|\n| 1 | 2 |\n').includes('class="risk"'));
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

const STAGES = '# T\n\n### M0 Done\n\n- [x] a\n\n### M1 Now\n\nAcceptance: checks green.\nRoles: Sonnet.\n\n- [x] one\n- [ ] two\n\n### M2b Later part\n\n- [ ] x\n';

test('a stage is a details block with name, progress bar and done of total; only the current one is open', () => {
  const h = page(STAGES);
  const blocks = [...h.matchAll(/<details class="milestone (\w+)"( open)?><summary>(.*?)<\/summary>/g)];
  assert.deepEqual(blocks.map((m) => [m[1], Boolean(m[2])]), [['done', false], ['current', true], ['waiting', false]]);
  assert.match(blocks[1][3], /<h3 id="m1-now">M1 Now<\/h3>/);
  assert.match(blocks[1][3], /<progress value="1" max="2"[^>]*>[^<]*<\/progress>[\s\S]*1 of 2/);
  assert.match(blocks[2][3], /<h3 id="m2b-later-part">M2b Later part<\/h3>[\s\S]*<progress value="0" max="1"/, 'M2b has a bar');
  assert.equal((h.match(/<\/details>/g) || []).length, (h.match(/<details/g) || []).length, 'every block is closed');
});

test('a task shows its header; the details sit in a nested details block', () => {
  const h = page('# T\n\n### M0 S\n\n- [ ] **Do the thing.** Edit `a.mjs` and run the test.\n- [x] **Only a header.**\n- [ ] plain short task\n');
  assert.match(h, /<li class="task"><input type="checkbox" disabled> <details><summary>Do the thing\.<\/summary><p>Edit <code>a\.mjs<\/code> and run the test\.<\/p><\/details><\/li>/);
  assert.match(h, /<li class="task done"><input type="checkbox" disabled checked> <span class="head">Only a header\.<\/span><\/li>/);
  assert.match(h, /<li class="task"><input type="checkbox" disabled> <span class="head">plain short task<\/span><\/li>/);
});

test('a task without a bold lead uses its first sentence, ending at ". ", ": " or "; " outside backticks', () => {
  const sum = (md) => /<li class="task"><input type="checkbox" disabled> <details><summary>(.*?)<\/summary>(.*?)<\/details>/.exec(page(`# T\n\n- [ ] ${md}\n`));
  assert.deepEqual(sum('Run `a. b` now. Then stop.').slice(1), ['Run <code>a. b</code> now.', '<p>Then stop.</p>']);
  assert.deepEqual(sum('Add a workflow file for CI: it holds x.').slice(1), ['Add a workflow file for CI', '<p>it holds x.</p>']);
  assert.equal(sum('Add a file: it holds x. More.')[1], 'Add a file: it holds x.', 'a colon after under 20 characters is no end');
  assert.deepEqual(sum('Do one; do two.').slice(1), ['Do one', '<p>do two.</p>']);
  const long = `${'word '.repeat(40)}end. Next.`;
  const m = sum(long);
  assert.ok(m[1].endsWith('…') && m[1].length <= 121 && !m[1].includes('end.'), m[1]);
  assert.ok(m[2].includes('end. Next.'), 'the whole text is in the details');
});

test('an indented list under a task belongs to its details, bulleted or numbered', () => {
  const h = page('# T\n\n### M0 S\n\n- [ ] **Head.** Do:\n  1. first\n  2. second\n  - third\n- [ ] **Next.**\n');
  assert.match(h, /<summary>Head\.<\/summary><p>Do:<\/p>\n?<ol>\n<li>first<\/li>\n<li>second<\/li>\n<\/ol>\n<ul>\n<li>third<\/li>\n<\/ul><\/details>/);
  assert.deepEqual([...h.matchAll(/<progress value="(\d+)" max="(\d+)"/g)].map((m) => [m[1], m[2]]), [['0', '2'], ['0', '2']], 'only the two tasks count');
  const plain = page('# T\n\n- one\n  - nested\n- two\n');
  assert.match(plain, /<ul>\n<li>one\n<ul>\n<li>nested<\/li>\n<\/ul><\/li>\n<li>two<\/li>\n<\/ul>/);
});

test('a long paragraph, quote and decision fold to their first sentence; short ones stay', () => {
  const long = `First part. ${'more words '.repeat(30)}`;
  const h = page(`# T\n\n${long}\n\n> ${long}\n\n## Decisions\n\n1. 2026-12-10, owner: ${long}\n2. 2026-12-11, owner: short.\n`);
  assert.match(h, /<details class="fold"><summary>First part\.<\/summary><p>First part\. more words/);
  assert.match(h, /<blockquote>\n?<details class="fold"><summary>First part\.<\/summary>/);
  assert.match(h, /<details class="card decision"><summary><span class="num">1 ·<\/span> <time>2026-12-10<\/time> owner: First part\.<\/summary>/);
  assert.match(h, /<div class="card decision"><span class="num">2 ·<\/span> <time>2026-12-11<\/time> owner: short\.<\/div>/);
  const label = page(`# T\n\n${'Goal: '}${'word '.repeat(60)}end. Next.\n`);
  assert.ok(label.includes('<summary>Goal: word word'), 'a fold does not end at a colon');
  const semi = page(`# T\n\n${'Part one; '}${'word '.repeat(60)}\n`);
  assert.ok(semi.includes('<summary>Part one</summary>'), 'a fold ends at a semicolon');
  assert.ok(!/<details class="fold">/.test(page('# T\n\nA short paragraph.\n')));
});

test('Acceptance and Roles paragraphs in a stage become one folded block', () => {
  const h = page(STAGES);
  assert.equal((h.match(/Acceptance and roles/g) || []).length, 1);
  assert.match(h, /<details class="fold"><summary>Acceptance and roles<\/summary>\n<p>Acceptance: checks green\.<\/p>\n<p>Roles: Sonnet\.<\/p>\n<\/details>/);
  assert.ok(!page('# T\n\nAcceptance: outside a stage.\n').includes('Acceptance and roles'));
});

test('the Decisions section is a collapsed details block whose summary carries the heading and the count', () => {
  const h = page(SAMPLE);
  assert.match(h, /<details class="decisions"><summary><h2 id="decisions">Decisions <span class="count">\(2\)<\/span><\/h2><\/summary>/);
  assert.ok(!/<details class="decisions" open/.test(h));
  assert.ok(h.indexOf('2026-12-10') > h.indexOf('class="decisions"'));
});

test('risk levels get a dot and the word, and rows are ordered High, Medium, Low, Happened', () => {
  const h = page('# T\n\n| Risk | Likelihood | Impact |\n|---|---|---|\n| a | Low | High |\n| b | Happened | Low |\n| c | High | Low |\n| d | Medium | Medium |\n| e | High | High |\n| f | soon | x |\n');
  const rows = [...h.matchAll(/<tr><td>(\w)<\/td>/g)].map((m) => m[1]);
  assert.deepEqual(rows, ['c', 'e', 'd', 'a', 'b', 'f']);
  assert.match(h, /<td class="level" data-label="Likelihood"><span class="badge high"><span class="dot" aria-hidden="true"><\/span>High<\/span><\/td>/);
  for (const level of ['medium', 'low', 'happened']) assert.ok(h.includes(`class="badge ${level}"`), level);
  assert.ok(h.includes('data-label="Likelihood">soon</td>'), 'an unknown value stays plain');
  const other = page('# T\n\n| Name | Note |\n|---|---|\n| z | High |\n| a | Low |\n');
  assert.ok(!other.includes('class="badge') && other.indexOf('<td>z</td>') < other.indexOf('<td>a</td>'));
});

const hex = (c) => [1, 3, 5].map((i) => parseInt(c.slice(i, i + 2), 16) / 255).map((v) => (v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4));
const lum = (c) => { const [r, g, b] = hex(c); return 0.2126 * r + 0.7152 * g + 0.0722 * b; };
const ratio = (a, b) => { const [x, y] = [lum(a), lum(b)].sort((p, q) => q - p); return (x + 0.05) / (y + 0.05); };
const vars = (css) => Object.fromEntries([...css.matchAll(/--([\w-]+):\s*(#[0-9a-f]{6})/gi)].map((m) => [m[1], m[2]]));

test('text colours reach 4.5:1 on the page and card in light, dark, and system dark', () => {
  const h = page('# T\n');
  const light = vars(/:root \{([^}]*)\}/.exec(h)[1]);
  const dark = vars(/:root\[data-theme="dark"\] \{([^}]*)\}/.exec(h)[1]);
  const system = vars(/@media \(prefers-color-scheme: dark\) \{ :root:not\(\[data-theme="light"\]\) \{([^}]*)\}/.exec(h)[1]);
  assert.deepEqual(system, dark, 'system dark and chosen dark are the same colours');
  for (const [name, set] of [['light', light], ['dark', dark]]) {
    for (const fg of ['fg', 'muted', 'accent']) {
      for (const bg of ['bg', 'card', 'code']) assert.ok(ratio(set[fg], set[bg]) >= 4.5, `${name} ${fg} on ${bg}: ${ratio(set[fg], set[bg]).toFixed(2)}`);
    }
  }
});

test('the theme switch is a hidden-until-script button of at least 44px; the theme is set before first paint', () => {
  const h = page('# T\n');
  assert.match(h, /<button[^>]*id="theme"[^>]*type="button"[^>]*hidden|<button[^>]*type="button"[^>]*id="theme"[^>]*hidden/);
  assert.match(h, /\.theme \{[^}]*min-height: 44px/);
  assert.match(h, /\.theme:focus-visible[^{]*\{/);
  assert.ok(h.indexOf('id="theme"') < h.indexOf('<main>'), 'top of the page');
  const early = /<script>(try\{[^<]*)<\/script>/.exec(h);
  assert.ok(early && h.indexOf(early[0]) < h.indexOf('<body>'), 'a script in the head');
  const root = { dataset: {} };
  new Function('document', 'localStorage', early[1])({ documentElement: root }, { getItem: () => 'dark' });
  assert.equal(root.dataset.theme, 'dark');
  const kept = { dataset: { theme: 'light' } };
  new Function('document', 'localStorage', early[1])({ documentElement: kept }, { getItem: () => null });
  assert.equal(kept.dataset.theme, 'light', 'no stored choice keeps the viewer\'s data-theme');
  new Function('document', 'localStorage', early[1])({ documentElement: root }, { getItem() { throw new Error('blocked'); } });
});

test('the switch names what it switches to, flips data-theme, stores the choice and survives blocked storage', async () => {
  const b = await browser('# T\n');
  assert.equal(b.button.hidden, false);
  assert.equal(b.button.textContent, 'Dark');
  assert.equal(b.button['aria-label'], 'Switch to dark theme');
  assert.match(page('# T\n'), /<button[^>]*aria-label="Switch to dark theme"/);
  await b.button.click();
  assert.equal(b.button['aria-label'], 'Switch to light theme');
  assert.deepEqual([b.root.dataset.theme, b.button.textContent, b.stored['guidebook-theme']], ['dark', 'Light', 'dark']);
  await b.button.click();
  assert.deepEqual([b.root.dataset.theme, b.button.textContent], ['light', 'Dark']);
  const sys = await browser('# T\n', { dark: true });
  assert.equal(sys.button.textContent, 'Light', 'the system setting is the start');
  const set = await browser('# T\n', { dark: true, dataTheme: 'light' });
  assert.equal(set.button.textContent, 'Dark', 'data-theme set by the viewer wins over the system');
  const blocked = await browser('# T\n', { blockStorage: true });
  await blocked.button.click();
  assert.equal(blocked.root.dataset.theme, 'dark', 'the switch works without storage');
});

test('diagrams are redrawn from their source in the new theme, and drawn when their block opens', async () => {
  const md = '# T\n\n```mermaid\nflowchart TB\n  A --> B\n```\n';
  const b = await browser(md, { source: 'flowchart TB\n  A --> B' });
  assert.deepEqual([b.themes, b.texts.length], [['default'], 1]);
  await b.button.click();
  assert.deepEqual(b.themes, ['default', 'dark']);
  assert.deepEqual(b.texts.map((t) => t.trim()), ['flowchart TB\n  A --> B', 'flowchart TB\n  A --> B'], 'drawn again from the source text');
  const closed = await browser(md, { source: 'flowchart TB\n  A --> B', width: 0 });
  assert.equal(closed.texts.length, 0, 'no width, no drawing');
  closed.width = 800;
  await closed.listeners.toggle();
  assert.equal(closed.texts.length, 1, 'drawn when the block opens');
});

test('a link to a heading inside a closed block opens every block around it', async () => {
  const b = await browser('# T\n', { hash: '#target' });
  assert.deepEqual(b.opened, [true]);
  b.opened.length = 0;
  assert.equal(typeof b.listeners.hashchange, 'function');
  const none = await browser('# T\n', { hash: '#missing' });
  assert.deepEqual(none.opened, []);
});

test('a malformed hash does not throw', async () => {
  const b = await browser('# T\n', { hash: '#%' });
  assert.deepEqual(b.opened, []);
});

test('a table row with more cells than the header renders, and a later plan is still built', () => {
  const md = '# T\n\n| a | b |\n|---|---|\n| 1 | 2 | 3 |\n\n| Risk | Likelihood |\n|---|---|\n| x | High | extra |\n';
  const h = page(md);
  assert.ok(h.includes('<td>3</td>') && h.includes('extra'));
  const root = makeProject('full');
  write(root, 'docs/plans/a.plan.md', md);
  write(root, 'docs/plans/b.plan.md', '# B\n');
  const run = JSON.parse(execFileSync('node', [PAGE, root], { encoding: 'utf8' }));
  assert.ok(run.length >= 2 && run.every((r) => r.action === 'created'), JSON.stringify(run));
  assert.ok(fs.existsSync(path.join(root, 'docs/plans/b.plan.html')));
});

test('tasks in a task\'s sub-list count for the stage and the plan, as planFacts sees them, and render as tasks', () => {
  const md = '# T\n\n### M0 A\n\n- [x] **Top.** Done:\n  - [x] sub done\n  - [ ] sub open\n\n### M1 B\n\n- [ ] later\n';
  const bars = [...page(md).matchAll(/<progress value="(\d+)" max="(\d+)"/g)].map((m) => [Number(m[1]), Number(m[2])]);
  assert.deepEqual(bars, [[2, 4], [2, 3], [0, 1]]);
  assert.equal(planFacts(md).milestone, 'M0 A', 'planFacts finds the open sub-task in the same stage');
  assert.deepEqual(planFacts(md).task, 'sub open');
  assert.match(page(md), /<li class="task"><input type="checkbox" disabled> <span class="head">sub open<\/span><\/li>/);
  assert.match(page(md), /<details class="milestone current" open>/);
});

test('an undated item in a numbered Decisions list keeps its number', () => {
  const h = page('# T\n\n## Decisions\n\n1. 2026-12-10, owner: a.\n2. no date here.\n');
  assert.ok(h.includes('<div class="card decision"><span class="num">2 ·</span> no date here.</div>'));
});

test('a Review paragraph folds with Acceptance and Roles', () => {
  const h = page('# T\n\n### M0 S\n\nAcceptance: ok.\nRoles: me.\n\nReview: you.\n\n- [ ] a\n');
  assert.match(h, /<summary>Acceptance, review and roles<\/summary>\n<p>Acceptance: ok\.<\/p>\n<p>Roles: me\.<\/p>\n<p>Review: you\.<\/p>/);
  assert.ok(page(STAGES).includes('<summary>Acceptance and roles</summary>'));
});

test('progress elements and the theme button carry a name', () => {
  const h = page(STAGES);
  assert.match(h, /<progress value="1" max="2" aria-label="M1 Now">/);
  assert.match(h, /<div class="plan-progress"><progress value="\d+" max="\d+" aria-label="T">/);
});

test('a task without details keeps its header in one flexible element', () => {
  const h = page('# T\n\n- [ ] Tag `a` on `main` and push\n');
  assert.ok(h.includes('<span class="head">Tag <code>a</code> on <code>main</code> and push</span>'));
  assert.match(h, /li\.task > \.head \{[^}]*flex: 1[^}]*min-width: 0/);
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
