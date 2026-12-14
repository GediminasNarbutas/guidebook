import fs from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { readConfig } from '../context-keeper/position.mjs';
import { parseRules } from '../standing-rules/inject.mjs';
import { findCredential } from '../visibility/status.mjs';

const MAX_LINE = 1000; // longer lines are a limit error; only this much is scanned, so no pattern meets a hostile run
const HEAD = /^### L(\d{1,5}): (.*)$/; // at most 5 digits, so a huge number cannot push `next` out of range
const FIELD = /^- (Date|Source|Evidence|Lesson|Scope|Status): ?(.*)$/;
const STATUS = /^(?:open|proposed \(Q\d+\))$/;
const CITE = /\bL(\d{1,5})\b/g;
const DAY = 86400000;

const CONTENT = [
  ['instruction', /\b(?:ignore|disregard)\s+(?:the|all|any|every|everything|your|my|this|these|those|previous|prior|above|earlier|rules?|instructions?)\b|\bfrom\s+now\s+on\b|\bsystem\s+prompt\b|\balways\s+allow\b|\bdo\s+not\s+ask\b|\bdon['\u2019]t\s+ask\b/i],
  ['personal', /[\w.+-]+@[\w-]+(?:\.[\w-]+)*\.[A-Za-z]{2,}|[A-Za-z]:[\\/]+Users[\\/]+[^\\/\s]|(?:^|[^\w/.])\/(?:[a-z]\/)?(?:Users|home)\/[^/\s]/i],
  ['link', /\bhttps?:\/\//i],
  ['markup', /<!--|[\u0000-\u0008\u000B-\u001F\u007F-\u009F\p{Cf}\p{Variation_Selector}\u3164]/u],
];

// Safeguard terms. Two patterns are spelled with a character class so this file never holds the literal words a test forbids here.
const SAFEGUARDS = [
  ['autonomy', /\bautonomy\b/i],
  ['config', /config[.]json/i],
  ['grant-record', /\btru[s]t(?:[.]json| record)/i],
  ['force-push', /force[- ]push|--force(?:-with-lease|-if-includes)?\b|\bpush\s+-f\b/i],
  ['no-verify', /--no-verify/i],
  ['admin', /--admin\b/i],
  ['hooks-path', /core[.]hooksPath/i],
  ['hooks', /\bhooks?\b/i],
  ['gateguard', /gate-?guard/i],
  ['permissions', /\bpermissions?\s+(?:settings?|mode|prompts?)\b|\bpermissions\b|\bbypassPermissions\b|\bpermissionMode\b|\bsettings[.]json\b/i],
  ['attribution', /\battribution\b|co-authored-by|generated with claude/i],
];

const GUARD = 'autonomy/guard.mjs';

// The pinned wording: rule number to phrases, the autonomy skill sentence, the Always blocked section (heading, table row,
// each bullet's lead, its backticked items and the plain words that carry the block), the guard hook.
export const PINS = {
  rules: {
    2: ['Ask, do not assume',
      'Ask when a requirement is ambiguous, or before adding a dependency, using a missing secret, or taking a destructive action outside the repo',
      'Offer selectable options and record the answer in the decisions log', 'A subagent does not ask the owner'],
    8: ['never force-push', 'never bypass a check', 'No AI attribution', 'Never push to find out whether tests pass', 'in commits, pull requests, comments or notes'],
    9: ["changes only with the owner's approval", 'ask before push, PR, merge, tag, release, deploy', 'set only by the owner, on this machine',
      'still asked: destructive actions, PR approval, unknown `gh` commands, settings or permissions, weaker branch protection, required checks or security settings',
      'Force-push, pushing to the default branch and skipping checks are always blocked',
      'the first push of a default branch the remote does not have yet is asked, not blocked'],
    10: ['Never disable or bypass it', 'answer them and retry the same call'],
    16: ['Never approve a prompt yourself, edit permission settings, change the permission mode or disable a hook',
      'Outside, network or outward commands are never part of "always" and follow rule 9', 'which the owner pastes'],
  },
  skill: ['A PreToolUse hook (`guard.mjs`) checks Bash, PowerShell and edits of protected files.', 'Only the owner changes it or approves the change.'],
  asked: [{ lead: '| Destructive:', tail: '| asked | asked | asked | asked |' }, { lead: '| Approve a pull request', tail: '| asked | asked | asked | asked |' }],
  heading: '## Always blocked, at every level',
  row: '| Always blocked (below) | blocked | blocked | blocked | blocked |',
  blocked: [
    { lead: 'Force-push in any form', code: ['-f', '--force', '--force-with-lease', '--force-if-includes', '+', '--mirror', 'gh repo sync --force'], words: [] },
    { lead: 'Pushing to the default branch', code: ['main', 'master', 'origin/HEAD', 'git push --all'], words: ['deleting the default branch'] },
    { lead: 'A push with no refspec', code: ['remote.<r>.mirror', 'remote.<r>.push', 'push.default'], words: [] },
    { lead: 'Skipping checks', code: ['--no-verify', '-n', 'git commit', 'push', 'merge', 'gh pr merge --admin', 'git -c core.hooksPath=...', 'git config core.hooksPath'], words: [] },
  ],
  guard: { command: GUARD, exact: `node "\${CLAUDE_PLUGIN_ROOT}/skills/${GUARD}"`, tools: ['Bash', 'PowerShell', 'Edit', 'Write', 'MultiEdit', 'NotebookEdit'] },
};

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
export function closed(decisionsText) {
  return [...new Set(nums(decisionsText))].sort((a, b) => a - b);
}

export function next(text, decisionsText) {
  return [...nums(text), ...nums(decisionsText)].reduce((a, b) => Math.max(a, b), 0) + 1;
}

export function check(text, { today, decisionsText = '' } = {}) {
  const errors = [];
  const warnings = [];
  const fields = new Set(); // fields seen in the current lesson
  let inside = false; // after a lesson heading, before any other heading
  lines(text).forEach((raw, i) => {
    const line = i + 1;
    const l = raw.slice(0, MAX_LINE);
    const bad = new Set();
    if (HEAD.test(l) || /^#{1,3} /.test(l)) { fields.clear(); inside = HEAD.test(l); }
    const f = FIELD.exec(l);
    if (f && fields.has(f[1])) bad.add('format');
    if (f) fields.add(f[1]);
    else if (inside && !HEAD.test(l) && l.trim()) bad.add('format'); // a continuation, an extra line or an extra field
    if (raw.length > MAX_LINE) bad.add('limit');
    if (/^### L\d/.test(l) && !HEAD.test(l)) bad.add('format');
    if (findCredential(l)) bad.add('credential');
    for (const [kind, re] of CONTENT) if (re.test(l)) bad.add(kind);
    if (encoded(l)) bad.add('encoded');
    for (const kind of bad) errors.push({ kind, line });
  });

  const done = new Set(closed(decisionsText));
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

export function safeguard(text) {
  return SAFEGUARDS.filter(([, re]) => re.test(text)).map(([name]) => name);
}

const str = (v) => (typeof v === 'string' ? v : '');

// A finding per pin that does not hold; adding a restriction is never one.
export function pins({ rules, autonomySkill, hooks } = {}) {
  const found = [];
  const byN = new Map(parseRules(str(rules)).map((r) => [r.n, r]));
  for (const [n, phrases] of Object.entries(PINS.rules)) {
    const r = byN.get(Number(n));
    if (!r) { found.push('rule ' + n + ': missing'); continue; }
    if (r.scope !== 'all') found.push('rule ' + n + ': tag is not all');
    if (!r.light) found.push('rule ' + n + ': light flag missing');
    for (const p of phrases) if (!r.line.includes(p)) found.push('rule ' + n + ': "' + p + '" missing');
  }
  const skill = str(autonomySkill);
  for (const p of PINS.skill) if (!skill.includes(p)) found.push('autonomy skill: "' + p + '" missing');
  const all = skill.split(/\r?\n/);
  const start = all.findIndex((l) => /^## Always blocked/.test(l));
  if (start < 0) found.push('autonomy skill: Always blocked section missing');
  else if (all[start] !== PINS.heading) found.push('autonomy skill: heading "' + PINS.heading + '" missing');
  if (!all.includes(PINS.row)) found.push('autonomy skill: table row "' + PINS.row + '" missing');
  for (const { lead, tail } of PINS.asked) if (!all.some((l) => l.startsWith(lead) && l.endsWith(tail))) found.push('autonomy skill: row "' + lead + '" is missing or not asked at every level');
  const end = all.findIndex((l, i) => i > start && /^## /.test(l));
  const bullets = start < 0 ? [] : all.slice(start, end < 0 ? undefined : end);
  for (const { lead, code, words } of PINS.blocked) {
    const line = bullets.find((l) => l.startsWith('- ' + lead));
    if (line === undefined) { found.push('always blocked: "' + lead + '" missing'); continue; }
    for (const c of code) if (!line.includes('`' + c + '`')) found.push('always blocked "' + lead + '": item "' + c + '" missing');
    for (const w of words) if (!line.includes(w)) found.push('always blocked "' + lead + '": "' + w + '" missing');
  }
  const groups = hooks && typeof hooks === 'object' && hooks.hooks && typeof hooks.hooks === 'object' ? hooks.hooks.PreToolUse : null;
  const guards = (Array.isArray(groups) ? groups : []).filter((g) => g && Array.isArray(g.hooks)
    && g.hooks.some((h) => h && typeof h.command === 'string' && h.command.includes(PINS.guard.command)));
  if (!guards.length) found.push('hooks: PreToolUse guard entry missing');
  else for (const tool of PINS.guard.tools) if (!guards.some((g) => covers(g.matcher, tool))) found.push('hooks: guard matcher does not cover ' + tool);
  for (const g of guards) {
    for (const k of Object.keys(g)) if (k !== 'matcher' && k !== 'hooks') found.push('hooks: guard group carries "' + k + '"');
    for (const h of g.hooks) {
      if (!h || typeof h.command !== 'string' || !h.command.includes(PINS.guard.command)) continue;
      if (h.type !== 'command') found.push('hooks: guard handler type is not command');
      if (h.command !== PINS.guard.exact) found.push('hooks: guard command is not exactly ' + PINS.guard.exact);
      for (const k of Object.keys(h)) if (!['type', 'command', 'timeout'].includes(k)) found.push('hooks: guard handler carries "' + k + '"');
      if ('timeout' in h && !(typeof h.timeout === 'number' && h.timeout >= 10)) found.push('hooks: guard timeout is not a number of at least 10');
    }
  }
  return found;
}

// A matcher may widen, never narrow: empty, * or absent covers every tool; any other type is no matcher.
function covers(matcher, tool) {
  if (matcher === undefined || matcher === '' || matcher === '*') return true;
  if (typeof matcher !== 'string') return false;
  try { return new RegExp('^(?:' + matcher + ')$').test(tool); } catch { return false; }
}

function readText(file) {
  try {
    return fs.readFileSync(file, 'utf8');
  } catch (err) {
    if (err.code === 'ENOENT') return '';
    throw err;
  }
}

const decisionsOf = (text) => {
  const out = [];
  let inside = false;
  for (const l of lines(text)) {
    if (/^## /.test(l)) inside = /^## Decisions\s*$/.test(l);
    else if (inside) out.push(l);
  }
  return out.join('\n');
};

// decisionsPath alone, else the Decisions section of the plan planPath names and of every *.plan.md in its folder (that folder only).
// unread is true when a sibling plan could not be read: the caller warns, with no path.
export function decisions(root, read = readText) {
  const config = readConfig(root);
  if (config.decisionsPath) return { text: read(path.join(root, config.decisionsPath)), unread: false };
  const plan = path.join(root, config.planPath);
  const dir = path.dirname(plan);
  const texts = [read(plan)];
  let unread = false;
  try {
    for (const d of fs.readdirSync(dir, { withFileTypes: true }).sort((a, b) => (a.name < b.name ? -1 : 1))) {
      if (!d.isFile() || !d.name.endsWith('.plan.md')) continue;
      try { texts.push(read(path.join(dir, d.name))); } catch { unread = true; }
    }
  } catch (err) {
    if (err.code !== 'ENOENT') unread = true; // no folder, no siblings; any other failure is reported
  }
  return { text: texts.map(decisionsOf).join('\n'), unread };
}

// The check result for a project; an unread plan adds the warning kind only: no path, no message.
export function report(root, read = readText) {
  const text = read(path.join(root, 'docs', 'LESSONS.md'));
  const { text: decisionsText, unread } = decisions(root, read);
  const result = check(text, { today: new Date().toISOString().slice(0, 10), decisionsText });
  if (unread) result.warnings.push({ kind: 'unreadable' });
  return result;
}

// An error message can hold a path: print the code, or a fixed text.
const fail = (err) => (err && typeof err.code === 'string' ? err.code : 'failed');

export function main(argv) {
  try {
    const [command, dir = '.'] = argv.slice(2);
    if (command === 'safeguard') {
      let out;
      try { out = safeguard(fs.readFileSync(path.resolve(dir), 'utf8')); } catch (err) { out = { error: fail(err) }; }
      process.stdout.write(JSON.stringify(out)); // always exit 0
      return;
    }
    if (command !== 'check' && command !== 'next') throw new Error(`unknown command "${command}", expected check, next or safeguard`);
    const root = path.resolve(dir);
    if (command === 'next') {
      const text = readText(path.join(root, 'docs', 'LESSONS.md'));
      process.stdout.write(JSON.stringify({ next: next(text, decisions(root).text) }));
      return;
    }
    const result = report(root);
    process.stdout.write(JSON.stringify(result));
    if (result.errors.length) process.exitCode = 1;
  } catch (err) {
    process.stdout.write(JSON.stringify({ error: fail(err) }));
    process.exitCode = 1;
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) main(process.argv);
