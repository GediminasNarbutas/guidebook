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
      const items = [];
      const ordered = /\d/.test(ITEM.exec(line)[1]);
      while (i < lines.length) {
        const m = ITEM.exec(lines[i]);
        if (m && /\d/.test(m[1]) !== ordered) break;
        if (m) { items.push(m[2]); i++; } else if (/^\s{2,}\S/.test(lines[i]) && items.length) { items[items.length - 1] += ` ${lines[i].trim()}`; i++; } else if (!lines[i].trim()) {
          let j = i;
          while (j < lines.length && !lines[j].trim()) j++;
          if (j < lines.length && ITEM.test(lines[j]) && /\d/.test(ITEM.exec(lines[j])[1]) === ordered) i = j; else break;
        } else break;
      }
      blocks.push({ type: 'list', ordered, items });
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

// Milestones are "### M<n> ..." headings; their tasks run to the next heading of level 3 or less.
function milestones(blocks) {
  const list = [];
  let cur = null;
  const plan = { done: 0, total: 0 };
  for (const b of blocks) {
    if (b.type === 'heading' && b.level <= 3) cur = null;
    if (b.type === 'heading' && b.level === 3 && /^M\d+\b/.test(b.text)) { cur = { done: 0, total: 0 }; list.push(cur); b.ms = cur; }
    if (b.type !== 'list') continue;
    for (const t of b.items) {
      const m = TASK.exec(t);
      if (!m) continue;
      for (const c of [plan, cur]) if (c) { c.total++; if (m[1] !== ' ') c.done++; }
    }
  }
  const open = list.find((m) => m.total > 0 && m.done < m.total);
  for (const m of list) m.state = m.total > 0 && m.done === m.total ? 'done' : m === open ? 'current' : 'waiting';
  return { list, plan };
}

const progress = (c, cls) => (c.total ? `<div class="${cls}"><progress value="${c.done}" max="${c.total}">${c.done} of ${c.total}</progress> <span>${c.done} of ${c.total} tasks done</span></div>` : '');

function listHtml(b, inDecisions) {
  if (inDecisions && b.items.some((t) => /^\d{4}-\d\d-\d\d\b/.test(t))) {
    return `<div class="cards">\n${b.items.map((t) => {
      const m = /^(\d{4}-\d\d-\d\d)\b[,\s]*(.*)$/.exec(t);
      return m ? `<div class="card decision"><time>${m[1]}</time> ${inline(m[2])}</div>` : `<div class="card decision">${inline(t)}</div>`;
    }).join('\n')}\n</div>`;
  }
  const tag = b.ordered ? 'ol' : 'ul';
  const lis = b.items.map((t) => {
    const m = TASK.exec(t);
    if (!m) return `<li>${inline(t)}</li>`;
    const on = m[1] !== ' ';
    return `<li class="task${on ? ' done' : ''}"><input type="checkbox" disabled${on ? ' checked' : ''}> ${inline(m[2])}</li>`;
  });
  return `<${tag}>\n${lis.join('\n')}\n</${tag}>`;
}

// The page's diagram script. Mermaid shrinks a wide diagram until it fits, text included. Here no diagram goes below
// 3/4 of its size (16px text stays 12px): a left-to-right flowchart that would is drawn top to bottom, any other scrolls.
const DRAW = `if (window.mermaid) (async () => {
  const MIN = 0.75, PADDING = 24;
  mermaid.initialize({ startOnLoad: false, theme: matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'default' });
  for (const pre of document.querySelectorAll('pre.mermaid')) {
    const source = pre.textContent;
    const draw = async (text) => {
      pre.removeAttribute('data-processed');
      pre.textContent = text;
      await mermaid.run({ nodes: [pre], suppressErrors: true });
      return pre.querySelector('svg');
    };
    const least = (svg) => svg.viewBox.baseVal.width * MIN;
    let svg = await draw(source);
    if (svg && least(svg) > pre.clientWidth - PADDING && /^\\s*(flowchart|graph)\\s+LR\\b/.test(source)) svg = await draw(source.replace('LR', 'TB'));
    if (svg) svg.style.minWidth = least(svg) + 'px';
  }
})();`;

// Markdown and a pin entry {url, integrity} -> the whole page.
export function render(markdown, pin) {
  const text = lf(markdown);
  const blocks = parse(text);
  const { list, plan } = milestones(blocks);
  const out = [];
  const ids = new Map();
  let mermaid = false;
  let inDecisions = false;
  let open = false;
  let planBar = progress(plan, 'plan-progress');
  const close = () => { if (open) out.push('</section>'); open = false; };
  for (const b of blocks) {
    if (b.type === 'heading') {
      if (b.level <= 3) close();
      if (b.level === 2) inDecisions = /^decisions$/i.test(plain(b.text).trim());
      let id = plain(b.text).toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '') || 'section';
      const n = ids.get(id) || 0;
      ids.set(id, n + 1);
      if (n) id += `-${n}`;
      if (b.ms) { out.push(`<section class="milestone ${b.ms.state}">`); open = true; }
      out.push(`<h${b.level} id="${esc(id)}">${inline(b.text)}</h${b.level}>`);
      if (b.ms) out.push(progress(b.ms, 'ms-progress'));
      if (b.level === 1 && planBar) { out.push(planBar); planBar = ''; }
    } else if (b.type === 'fence') {
      const src = `${b.body.map(esc).join('\n')}\n`;
      if (b.lang === 'mermaid') { mermaid = true; out.push(`<pre class="mermaid">${src}</pre>`); } else out.push(`<pre><code${b.lang ? ` class="lang-${b.lang}"` : ''}>${src}</code></pre>`);
    } else if (b.type === 'quote') out.push(`<blockquote>\n${b.paras.map((p) => `<p>${inline(p)}</p>`).join('\n')}\n</blockquote>`);
    else if (b.type === 'list') out.push(listHtml(b, inDecisions));
    else if (b.type === 'table') {
      out.push(`<div class="tablewrap"><table>\n<thead><tr>${b.head.map((c) => `<th>${inline(c)}</th>`).join('')}</tr></thead>\n<tbody>\n${b.rows.map((r) => `<tr>${r.map((c) => `<td>${inline(c)}</td>`).join('')}</tr>`).join('\n')}\n</tbody>\n</table></div>`);
    } else if (b.type === 'rule') out.push('<hr>');
    else out.push(`<p>${inline(b.text)}</p>`);
  }
  close();
  if (planBar) out.unshift(planBar);

  const h1 = blocks.find((b) => b.type === 'heading' && b.level === 1);
  let title = (h1 ? plain(h1.text) : 'Plan').trim().slice(0, 200) || 'Plan';
  // The charset meta must sit within the first 1024 bytes: bound the escaped title and description by bytes.
  while (Buffer.byteLength(esc(title)) > 240) title = title.slice(0, -5);
  let search = `${title}. ${plan.done} of ${plan.total} tasks done${list.length ? ` in ${list.length} milestones` : ''}.`.slice(0, 300);
  while (Buffer.byteLength(esc(search)) > 400) search = search.slice(0, -5);
  const values = {
    title: esc(title),
    search: esc(search),
    hash: textHash(markdown),
    body: out.join('\n'),
    mermaid: mermaid
      ? `<script src="${esc(pin.url)}" integrity="${esc(pin.integrity)}" crossorigin="anonymous"></script>\n<script>${DRAW}</script>`
      : '',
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
