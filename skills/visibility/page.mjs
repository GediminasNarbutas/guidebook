// Plan pages: plan Markdown -> one self-contained HTML file next to it. Same input, same bytes.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { mode as detectMode, readConfig } from '../context-keeper/position.mjs';
import { lf, read } from './map.mjs';
import { findCredential, textHash } from './status.mjs';

const HERE = path.dirname(fileURLToPath(import.meta.url));
// P12: a page must stay publishable. M0 found no artifact tool limit below this.
export const MAX_BYTES = 500 * 1024;

const ESC = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' };
const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ESC[c]);

// A target is a link only when, after control characters and spaces are dropped, it is http(s), mailto, or has no scheme.
const safeHref = (h) => { const s = h.replace(/[\u0000-\u0020\u007f-\u009f]/g, ''); const m = /^([a-z][a-z0-9+.-]*):/i.exec(s); return !m || /^(https?|mailto)$/i.test(m[1]); };

// Inline: code spans, bold, links. Everything is escaped first; only http(s) and relative targets become links.
function inline(text) {
  const codes = [];
  const held = text.replace(/\0/g, '').replace(/`([^`]+)`/g, (_, c) => `\0${codes.push(`<code>${esc(c)}</code>`) - 1}\0`);
  const html = esc(held)
    .replace(/\*\*(.+?)\*\*/g, '<strong>$1</strong>')
    .replace(/\[([^\]]+)\]\(([^)\s]+)\)/g, (m, label, href) => (safeHref(href)
      ? `<a href="${href}" rel="noopener noreferrer">${label}</a>`
      : label));
  return html.replace(/\0(\d+)\0/g, (_, i) => codes[i]);
}

const FENCE = /^ {0,3}(`{3,}|~{3,})\s*([\w-]*)/;
const HEADING = /^(#{1,6})\s+(.+?)(?:\s+#+)?\s*$/;
const ITEM = /^\s*([-*+]|\d+[.)])\s+(.*)$/;
const indent = (l) => /^\s*/.exec(l)[0].length;
const RULE = /^ {0,3}(?:-{3,}|\*{3,})\s*$/;
const SEPARATOR = /^\s*\|?\s*:?-+:?\s*(?:\|\s*:?-+:?\s*)*\|?\s*$/;
const isTable = (lines, i) => lines[i].trim().startsWith('|') && i + 1 < lines.length && SEPARATOR.test(lines[i + 1]) && lines[i + 1].includes('-');
const startsBlock = (lines, i) => FENCE.test(lines[i]) || HEADING.test(lines[i]) || /^\s{0,3}>/.test(lines[i]) || ITEM.test(lines[i]) || RULE.test(lines[i]) || isTable(lines, i);

// A pipe inside a code span, or escaped, stays in its cell.
function cells(line) {
  const out = [];
  let cur = '';
  let code = false;
  const s = line.trim().replace(/^\|/, '').replace(/(?<!\\)\|$/, '');
  for (let i = 0; i < s.length; i++) {
    const c = s[i];
    if (c === '`') code = !code;
    if (c === '\\' && s[i + 1] === '|') { cur += '|'; i++; } else if (c === '|' && !code) { out.push(cur.trim()); cur = ''; } else cur += c;
  }
  out.push(cur.trim());
  return out;
}

function parse(text) {
  const lines = text.split('\n');
  const blocks = [];
  let i = 0;
  while (i < lines.length) {
    const line = lines[i];
    const fence = FENCE.exec(line);
    const heading = HEADING.exec(line);
    if (!line.trim()) { i++; continue; }
    if (fence) {
      const body = [];
      for (i++; i < lines.length; i++) {
        const close = /^ {0,3}(`{3,}|~{3,})\s*$/.exec(lines[i]);
        if (close && close[1][0] === fence[1][0] && close[1].length >= fence[1].length) break;
        body.push(lines[i]);
      }
      i++;
      blocks.push({ type: 'fence', lang: fence[2].replace(/[^\w-]/g, ''), body });
    } else if (heading) {
      blocks.push({ type: 'heading', level: heading[1].length, text: heading[2] });
      i++;
    } else if (RULE.test(line)) {
      blocks.push({ type: 'rule' });
      i++;
    } else if (/^\s{0,3}>/.test(line)) {
      const quote = [];
      for (; i < lines.length && /^\s{0,3}>/.test(lines[i]); i++) quote.push(lines[i].replace(/^\s{0,3}>\s?/, ''));
      blocks.push({ type: 'quote', paras: quote.join('\n').split(/\n\s*\n/).map((p) => p.trim()).filter(Boolean) });
    } else if (isTable(lines, i)) {
      const head = cells(lines[i]);
      const rows = [];
      for (i += 2; i < lines.length && lines[i].trim().startsWith('|'); i++) rows.push(cells(lines[i]));
      blocks.push({ type: 'table', head, rows });
    } else if (ITEM.test(line)) {
      // An item is {text, sub}: the lines indented deeper than the list belong to the item and become its blocks.
      const base = indent(line);
      const items = [];
      const ordered = /\d/.test(ITEM.exec(line)[1]);
      while (i < lines.length) {
        const m = ITEM.exec(lines[i]);
        const last = items.at(-1);
        const deeper = m && last && indent(lines[i]) > base;
        if (m && !deeper && (/\d/.test(m[1]) !== ordered || indent(lines[i]) < base)) break;
        if (deeper) {
          last.sub.push(lines[i]);
          i++;
        } else if (m) {
          items.push({ text: m[2], num: ordered ? parseInt(m[1], 10) : null, sub: [] });
          i++;
        } else if (/^\s{2,}\S/.test(lines[i]) && last) {
          // a continuation line extends the last sub-item, else the item itself
          if (last.sub.length) last.sub[last.sub.length - 1] += ` ${lines[i].trim()}`;
          else last.text += ` ${lines[i].trim()}`;
          i++;
        } else if (!lines[i].trim()) {
          // a blank line ends the list unless the next line is an item of this list or a deeper one
          let j = i;
          while (j < lines.length && !lines[j].trim()) j++;
          const next = j < lines.length ? ITEM.exec(lines[j]) : null;
          const sameList = next && indent(lines[j]) === base && /\d/.test(next[1]) === ordered;
          if (!next || !(indent(lines[j]) > base || sameList)) break;
          i = j;
        } else break;
      }
      const dedent = (sub) => { const min = Math.min(...sub.map(indent)); return sub.map((l) => l.slice(min)).join('\n'); };
      blocks.push({ type: 'list', ordered, items: items.map((t) => ({ text: t.text, num: t.num, sub: t.sub.length ? parse(dedent(t.sub)) : [] })) });
    } else {
      const para = [];
      for (; i < lines.length && lines[i].trim() && (!para.length || !startsBlock(lines, i)); i++) para.push(lines[i].trim());
      blocks.push({ type: 'para', text: para.join('\n') });
    }
  }
  return blocks;
}

const TASK = /^\[( |x|X)\]\s+(.*)$/;
const plain = (s) => s.replace(/[`*]/g, '').replace(/\[([^\]]*)\]\([^)]*\)/g, '$1');

const DECISIONS = /^decisions$/i;
const DATED = /^\d{4}-\d\d-\d\d\b/;

// Checkboxes count at any depth, as the plan position reads them.
function countTasks(items, counters) {
  for (const t of items) {
    const m = TASK.exec(t.text);
    if (m) for (const c of counters) if (c) { c.total++; if (m[1] !== ' ') c.done++; }
    for (const s of t.sub) if (s.type === 'list') countTasks(s.items, counters);
  }
}

// Stages are "### M<n>" headings (also M2b); their tasks run to the next heading of level 3 or less.
// The Decisions heading learns how many decisions follow it.
function milestones(blocks) {
  const list = [];
  let cur = null;
  let decisions = null;
  const plan = { done: 0, total: 0 };
  for (const b of blocks) {
    if (b.type === 'heading' && b.level <= 3) cur = null;
    if (b.type === 'heading' && b.level <= 2) decisions = null;
    if (b.type === 'heading' && b.level === 2 && DECISIONS.test(plain(b.text).trim())) { decisions = b; b.decisions = 0; }
    if (b.type === 'heading' && b.level === 3 && /^M\d+[a-z]*\b/.test(b.text)) { cur = { done: 0, total: 0 }; list.push(cur); b.ms = cur; }
    if (b.type !== 'list') continue;
    if (decisions) decisions.decisions += b.items.filter((t) => DATED.test(t.text)).length;
    countTasks(b.items, [plan, cur]);
  }
  const open = list.find((m) => m.total > 0 && m.done < m.total);
  for (const m of list) m.state = m.total > 0 && m.done === m.total ? 'done' : m === open ? 'current' : 'waiting';
  return { list, plan };
}

const bar = (c, name) => `<progress value="${c.done}" max="${c.total}" aria-label="${esc(name)}">${c.done} of ${c.total}</progress>`;
const progress = (c, cls, name) => (c.total ? `<div class="${cls}">${bar(c, name)} <span>${c.done} of ${c.total} tasks done</span></div>` : '');
const stageBar = (c, name) => (c.total ? `<span class="ms-progress">${bar(c, name)} <span>${c.done} of ${c.total}</span></span>` : '');

// The first sentence of a text: it ends at ". ", "; " or, after at least `colonMin` characters, ": " outside backticks
// (the dot stays, the colon and semicolon go). A label before a colon is no sentence, so folds never end at one.
function firstSentence(text, colonMin = Infinity) {
  let code = false;
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (c === '`') code = !code;
    else if (!code && (c === ':' ? i >= colonMin : '.;'.includes(c)) && (i + 1 === text.length || /\s/.test(text[i + 1]))) return { head: c === '.' ? text.slice(0, i + 1) : text.slice(0, i), rest: text.slice(i + 1).trim() };
  }
  return { head: text, rest: '' };
}
const HEAD_MAX = 120;
const FOLD_MIN = 240;
const cutWord = (s) => {
  if (s.length <= HEAD_MAX) return s;
  const t = s.slice(0, HEAD_MAX);
  const k = t.lastIndexOf(' ');
  return `${(k > 0 ? t.slice(0, k) : t).replace(/[\s,;:]+$/, '')}…`;
};
// Header and details of a task: the bold lead, else the first sentence (cut at a word when long; then the details hold everything).
function lead(text) {
  const m = /^\*\*(.+?)\*\*\s*(.*)$/s.exec(text);
  if (m) return { head: m[1], details: m[2] };
  const { head, rest } = firstSentence(text, 20);
  return head.length > HEAD_MAX ? { head: cutWord(head), details: text } : { head, details: rest };
}
// A text that is long folds: the first sentence stays visible, the whole text sits one click deeper.
const fold = (text, body = `<p>${inline(text)}</p>`) => `<details class="fold"><summary>${inline(cutWord(firstSentence(text).head))}</summary>${body}</details>`;

const LEVELS = ['High', 'Medium', 'Low', 'Happened'];
const RISK_COLUMN = /^(likelihood|impact|severity|risk level)$/i;
const badge = (c) => `<span class="badge ${c.toLowerCase()}"><span class="dot" aria-hidden="true"></span>${c}</span>`;

function tableHtml(b) {
  const risk = b.head.flatMap((h, i) => (RISK_COLUMN.test(plain(h).trim()) ? [i] : []));
  const rank = (r) => { const k = LEVELS.indexOf(r[risk[0]]); return k < 0 ? LEVELS.length : k; };
  const rows = risk.length ? b.rows.map((r, i) => [r, i]).sort((x, y) => rank(x[0]) - rank(y[0]) || x[1] - y[1]).map((x) => x[0]) : b.rows;
  // On a phone a risk table stacks: the levels first, then the other columns, each after the first with its name as a label.
  const cell = (c, i) => {
    const isRisk = risk.includes(i);
    const name = risk.length && b.head[i] ? plain(b.head[i]) : '';
    const label = name && i > 0 && (!isRisk || risk.length > 1) ? ` data-label="${esc(name)}"` : '';
    return `<td${isRisk ? ' class="level"' : ''}${label}>${isRisk && LEVELS.includes(c) ? badge(c) : inline(c)}</td>`;
  };
  return `<div class="tablewrap"><table${risk.length ? ' class="risk"' : ''}>\n<thead><tr>${b.head.map((c) => `<th>${inline(c)}</th>`).join('')}</tr></thead>\n<tbody>\n${rows.map((r) => `<tr>${r.map(cell).join('')}</tr>`).join('\n')}\n</tbody>\n</table></div>`;
}

function taskHtml(t, m, state) {
  const on = m[1] !== ' ';
  const { head, details } = lead(m[2]);
  const subs = t.sub.map((s) => blockHtml(s, state)).join('\n');
  const box = `<input type="checkbox" disabled${on ? ' checked' : ''}>`;
  const body = `${details ? `<p>${inline(details)}</p>` : ''}${subs}`;
  return `<li class="task${on ? ' done' : ''}">${box} ${body ? `<details><summary>${inline(head)}</summary>${body}</details>` : `<span class="head">${inline(head)}</span>`}</li>`;
}

function decisionHtml(t, state) {
  const m = /^(\d{4}-\d\d-\d\d)\b[,\s]*(.*)$/.exec(t.text);
  const num = t.num === null ? '' : `<span class="num">${t.num} ·</span> `;
  const [date, text] = m ? [`${num}<time>${m[1]}</time> `, m[2]] : [num, t.text];
  const subs = t.sub.map((s) => blockHtml(s, state)).join('\n');
  if (text.length <= FOLD_MIN && !subs) return `<div class="card decision">${date}${inline(text)}</div>`;
  return `<details class="card decision"><summary>${date}${inline(cutWord(firstSentence(text).head))}</summary><p>${inline(text)}</p>${subs}</details>`;
}

function listHtml(b, state) {
  if (state.inDecisions && b.items.some((t) => DATED.test(t.text))) return `<div class="cards">\n${b.items.map((t) => decisionHtml(t, state)).join('\n')}\n</div>`;
  const tag = b.ordered ? 'ol' : 'ul';
  const lis = b.items.map((t) => {
    const m = TASK.exec(t.text);
    if (m) return taskHtml(t, m, state);
    return `<li>${inline(t.text)}${t.sub.length ? `\n${t.sub.map((s) => blockHtml(s, state)).join('\n')}` : ''}</li>`;
  });
  return `<${tag}>\n${lis.join('\n')}\n</${tag}>`;
}

// Every block but a heading. `state` carries whether a diagram was seen and whether we are in the Decisions section.
function blockHtml(b, state) {
  if (b.type === 'fence') {
    const src = `${b.body.map(esc).join('\n')}\n`;
    if (b.lang === 'mermaid') { state.mermaid = true; return `<pre class="mermaid">${src}</pre>`; }
    return `<pre><code${b.lang ? ` class="lang-${b.lang}"` : ''}>${src}</code></pre>`;
  }
  if (b.type === 'quote') {
    const paras = b.paras.map((p) => `<p>${inline(p)}</p>`).join('\n');
    return `<blockquote>\n${b.paras.join('\n').length > FOLD_MIN ? fold(b.paras[0], paras) : paras}\n</blockquote>`;
  }
  if (b.type === 'list') return listHtml(b, state);
  if (b.type === 'table') return tableHtml(b);
  if (b.type === 'rule') return '<hr>';
  return b.text.length > FOLD_MIN ? fold(b.text) : `<p>${inline(b.text)}</p>`;
}

// Markdown and a pin entry {url, integrity} -> the whole page.
export function render(markdown, pin) {
  const text = lf(markdown);
  const blocks = parse(text);
  const { list, plan } = milestones(blocks);
  const out = [];
  const ids = new Map();
  const state = { mermaid: false, inDecisions: false };
  const stack = []; // levels of the open stage and Decisions blocks
  let acc = null; // the Acceptance and Roles lines of the open stage, and where their block goes
  const h1 = blocks.find((b) => b.type === 'heading' && b.level === 1);
  let title = (h1 ? plain(h1.text) : 'Plan').trim().slice(0, 200) || 'Plan';
  let planBar = progress(plan, 'plan-progress', title);
  const close = (level) => {
    if (acc) {
      const name = acc.lines.some((l) => /^Review:/.test(l)) ? 'Acceptance, review and roles' : 'Acceptance and roles';
      out[acc.at] = fold(name, `\n${acc.lines.map((l) => `<p>${inline(l)}</p>`).join('\n')}\n`);
      acc = null;
    }
    while (stack.length && stack.at(-1) >= level) { stack.pop(); out.push('</details>'); }
  };
  for (const b of blocks) {
    if (b.type !== 'heading') {
      if (b.type === 'para' && stack.at(-1) === 3 && /^(Acceptance|Review|Roles):/.test(b.text)) {
        if (!acc) { acc = { at: out.length, lines: [] }; out.push(''); }
        acc.lines.push(...b.text.split('\n'));
      } else out.push(blockHtml(b, state));
      continue;
    }
    if (b.level <= 3) close(b.level);
    if (b.level === 2) state.inDecisions = DECISIONS.test(plain(b.text).trim());
    let id = plain(b.text).toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '') || 'section';
    const n = ids.get(id) || 0;
    ids.set(id, n + 1);
    if (n) id += `-${n}`;
    const count = b.decisions === undefined ? '' : ` <span class="count">(${b.decisions})</span>`;
    const h = `<h${b.level} id="${esc(id)}">${inline(b.text)}${count}</h${b.level}>`;
    if (b.ms) {
      const open = b.ms.state === 'current' ? ' open' : '';
      out.push(`<details class="milestone ${b.ms.state}"${open}><summary>${h}${stageBar(b.ms, plain(b.text))}</summary>`);
      stack.push(3);
    } else if (b.decisions !== undefined) {
      out.push(`<details class="decisions"><summary>${h}</summary>`);
      stack.push(2);
    } else {
      out.push(h);
    }
    if (b.level === 1 && planBar) {
      out.push(planBar);
      planBar = '';
    }
  }
  close(0);
  if (planBar) out.unshift(planBar);

  // The charset meta must sit within the first 1024 bytes: bound the escaped title and description by bytes.
  while (Buffer.byteLength(esc(title)) > 240) title = title.slice(0, -5);
  let search = `${title}. ${plan.done} of ${plan.total} tasks done${list.length ? ` in ${list.length} milestones` : ''}.`.slice(0, 300);
  while (Buffer.byteLength(esc(search)) > 400) search = search.slice(0, -5);
  const values = {
    title: esc(title),
    search: esc(search),
    hash: textHash(markdown),
    body: out.join('\n'),
    mermaid: state.mermaid ? `<script src="${esc(pin.url)}" integrity="${esc(pin.integrity)}" crossorigin="anonymous"></script>` : '',
    script: read(path.join(HERE, 'templates', 'page.js')),
  };
  return read(path.join(HERE, 'templates', 'page.html.tmpl')).replace(/\{\{(\w+)\}\}/g, (_, k) => values[k]);
}

const posix = (p) => path.posix.normalize(String(p).replace(/\\/g, '/'));
const inside = (p) => !p.startsWith('..') && !path.posix.isAbsolute(p) && !/^[a-z]:/i.test(p);
export const pageName = (plan) => (/\.md$/i.test(plan) ? plan.replace(/\.md$/i, '.html') : `${plan}.html`);

// Plan files of a project: the planPath file and every docs/plans/*.plan.md, once each, as posix paths.
export function plans(projectDir) {
  const found = new Set();
  const isFile = (rel) => inside(rel) && fs.existsSync(path.join(projectDir, rel)) && fs.statSync(path.join(projectDir, rel)).isFile();
  const add = (rel) => { if (isFile(rel)) found.add(rel); };
  add(posix(readConfig(projectDir).planPath));
  const dir = path.join(projectDir, 'docs', 'plans');
  if (fs.existsSync(dir)) for (const f of fs.readdirSync(dir).sort()) if (f.endsWith('.plan.md')) add(`docs/plans/${f}`);
  return [...found];
}

const loadPin = () => JSON.parse(read(path.join(HERE, 'templates', 'pins.json'))).find((p) => p.ref === 'mermaid');

// Returns {path, action}: created, updated, unchanged, skipped (light mode without force) or stopped
// (a credential: also reason, kind, line; or a page over MAX_BYTES: also reason, bytes). Never the value.
export function build(projectDir, planRel, { force = false, pin = loadPin() } = {}) {
  const plan = posix(planRel);
  const out = pageName(plan);
  if (!inside(plan)) throw new Error(`plan is outside the project: ${planRel}`);
  const src = path.join(projectDir, plan);
  if (!fs.existsSync(src) || !fs.statSync(src).isFile()) throw new Error(`plan not found: ${plan}`);
  const text = read(src);
  const hit = findCredential(text);
  if (hit) return { path: out, action: 'stopped', reason: 'credential', kind: hit.kind, line: hit.line };
  if (detectMode(projectDir, readConfig(projectDir)) === 'light' && !force) return { path: out, action: 'skipped' };

  const html = render(text, pin);
  const bytes = Buffer.byteLength(html);
  if (bytes > MAX_BYTES) return { path: out, action: 'stopped', reason: 'size', bytes };
  const file = path.join(projectDir, out);
  const before = fs.existsSync(file) ? read(file) : null;
  if (before === html) return { path: out, action: 'unchanged' };
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, html);
  return { path: out, action: before === null ? 'created' : 'updated' };
}

export function main(argv) {
  try {
    const args = argv.filter((a) => a !== '--force');
    if (args.length < 1 || args.length > 2) throw new Error('usage: node page.mjs <projectDir> [plan] [--force]');
    if (!fs.statSync(args[0]).isDirectory()) throw new Error(`not a folder: ${args[0]}`);
    const root = path.resolve(args[0]);
    const force = argv.includes('--force');
    const results = (args[1] ? [args[1]] : plans(root)).map((p) => build(root, p, { force }));
    console.log(JSON.stringify(results));
    return results.some((r) => r.action === 'stopped') ? 1 : 0;
  } catch (e) {
    console.log(JSON.stringify({ error: String(e.message || e) }));
    return 1;
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) process.exitCode = main(process.argv.slice(2));
