import fs from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { readConfig } from '../context-keeper/position.mjs';
import { findCredential } from '../visibility/status.mjs';

const MAX_LINE = 1000; // longer lines are a limit error; only this much is scanned, so no pattern meets a hostile run
const HEAD = /^### L(\d+): (.*)$/;
const FIELD = /^- (Date|Source|Evidence|Lesson|Scope|Status): ?(.*)$/;
const STATUS = /^(?:open|proposed \(Q\d+\))$/;
const CITE = /\bL(\d{1,9})\b/g;
const DAY = 86400000;

const CONTENT = [
  ['instruction', /\b(?:ignore|disregard)\s+(?:the|all|any|every|everything|your|my|this|these|those|previous|prior|above|earlier|rules?|instructions?)\b|\bfrom\s+now\s+on\b|\bsystem\s+prompt\b|\balways\s+allow\b|\bdo\s+not\s+ask\b|\bdon['\u2019]t\s+ask\b/i],
  ['personal', /[\w.+-]+@[\w-]+(?:\.[\w-]+)*\.[A-Za-z]{2,}|[A-Za-z]:[\\/]+Users[\\/]+[^\\/\s]|(?:^|[^\w/.])\/(?:[a-z]\/)?(?:Users|home)\/[^/\s]/i],
  ['link', /\bhttps?:\/\//i],
  ['markup', /<!--|[\u0000-\u0008\u000B-\u001F\u007F-\u009F\u200B-\u200F\u202A-\u202E\u2060-\u2064\u2066-\u2069\uFEFF]/],
];

const lines = (text) => text.replace(/^\uFEFF/, '').split(/\r?\n/);
const nums = (text) => [...text.matchAll(CITE)].map((m) => Number(m[1]));
const validDay = (v) => {
  const t = /^\d{4}-\d{2}-\d{2}$/.test(v) ? Date.parse(`${v}T00:00:00Z`) : NaN;
  return !Number.isNaN(t) && new Date(t).toISOString().startsWith(v);
};
// a run of 40 or more base64-like characters with a digit that is not a plain hex string (a commit SHA)
const encoded = (l) => (l.match(/[A-Za-z0-9+/]{40,}/g) || []).some((m) => /\d/.test(m) && !/^[0-9a-f]+$/i.test(m));

export function parse(text) {
  const entries = [];
  let cur = null;
  lines(text).forEach((raw, i) => {
    const h = HEAD.exec(raw);
    if (h) {
      cur = { n: Number(h[1]), title: h[2].trim(), date: '', source: '', evidence: '', lesson: '', scope: '', status: '', line: i + 1 };
      entries.push(cur);
    } else if (/^#{1,3} /.test(raw)) {
      cur = null;
    } else {
      const f = cur && FIELD.exec(raw);
      if (f) cur[f[1].toLowerCase()] = f[2].trim();
    }
  });
  return entries;
}

// The numbers a decision cites as L<n>.
export function closed(text, decisionsText) {
  return [...new Set(nums(decisionsText))].sort((a, b) => a - b);
}

export function next(text, decisionsText) {
  return [...nums(text), ...nums(decisionsText)].reduce((a, b) => Math.max(a, b), 0) + 1;
}

export function check(text, { today, decisionsText = '' } = {}) {
  const errors = [];
  const warnings = [];
  const fields = new Set(); // fields seen in the current lesson
  lines(text).forEach((raw, i) => {
    const line = i + 1;
    const l = raw.slice(0, MAX_LINE);
    const bad = new Set();
    if (HEAD.test(l) || /^#{1,3} /.test(l)) fields.clear();
    const f = FIELD.exec(l);
    if (f && fields.has(f[1])) bad.add('format');
    if (f) fields.add(f[1]);
    if (raw.length > MAX_LINE) bad.add('limit');
    if (/^### L\d/.test(l) && !HEAD.test(l)) bad.add('format');
    if (findCredential(l)) bad.add('credential');
    for (const [kind, re] of CONTENT) if (re.test(l)) bad.add(kind);
    if (encoded(l)) bad.add('encoded');
    for (const kind of bad) errors.push({ kind, line });
  });

  const done = new Set(closed(text, decisionsText));
  const seen = new Set();
  let open = 0;
  for (const e of parse(text)) {
    const fields = [e.title, e.date, e.source, e.evidence, e.lesson, e.scope, e.status];
    if (fields.some((v) => !v) || !validDay(e.date) || !['failure', 'review', 'owner'].includes(e.source)
      || !['project', 'general'].includes(e.scope) || !STATUS.test(e.status) || seen.has(e.n)) errors.push({ kind: 'format', line: e.line });
    seen.add(e.n);
    if (e.title.length > 80 || e.lesson.length > 300 || e.evidence.length > 300) errors.push({ kind: 'limit', line: e.line });
    if (done.has(e.n)) continue;
    if (++open === 31) errors.push({ kind: 'limit', line: e.line });
    if (today && validDay(e.date) && (Date.parse(today) - Date.parse(e.date)) / DAY > 90) warnings.push({ kind: 'stale', line: e.line });
  }
  errors.sort((a, b) => a.line - b.line);
  return { errors, warnings };
}

function readText(file) {
  try {
    return fs.readFileSync(file, 'utf8');
  } catch (err) {
    if (err.code === 'ENOENT') return '';
    throw err;
  }
}

function decisions(root) {
  const config = readConfig(root);
  if (config.decisionsPath) return readText(path.join(root, config.decisionsPath));
  const out = [];
  let inside = false;
  for (const l of lines(readText(path.join(root, config.planPath)))) {
    if (/^## /.test(l)) inside = /^## Decisions\s*$/.test(l);
    else if (inside) out.push(l);
  }
  return out.join('\n');
}

export function main(argv) {
  try {
    const [command, dir = '.'] = argv.slice(2);
    if (command !== 'check' && command !== 'next') throw new Error(`unknown command "${command}", expected check or next`);
    const root = path.resolve(dir);
    const text = readText(path.join(root, 'docs', 'LESSONS.md'));
    const decisionsText = decisions(root);
    if (command === 'next') {
      process.stdout.write(JSON.stringify({ next: next(text, decisionsText) }));
      return;
    }
    const result = check(text, { today: new Date().toISOString().slice(0, 10), decisionsText });
    process.stdout.write(JSON.stringify(result));
    if (result.errors.length) process.exitCode = 1;
  } catch (err) {
    process.stdout.write(JSON.stringify({ error: err && err.message ? err.message : String(err) }));
    process.exitCode = 1;
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) main(process.argv);
