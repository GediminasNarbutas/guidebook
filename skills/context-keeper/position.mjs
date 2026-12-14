import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';

export const MAX_POSITION = 1500;
const AUTONOMY = ['ask', 'push', 'merge', 'auto'];
const DEFAULTS = { autonomy: 'ask', planPath: 'docs/PLAN.md', questionsPath: 'docs/OPEN-QUESTIONS.md' };

export function findProjectRoot(cwd) {
  let dir = path.resolve(cwd);
  for (;;) {
    if (fs.existsSync(path.join(dir, '.git'))) return dir;
    const parent = path.dirname(dir);
    if (parent === dir) return path.resolve(cwd);
    dir = parent;
  }
}

export function readConfig(root) {
  const config = { ...DEFAULTS };
  try {
    const parsed = JSON.parse(fs.readFileSync(path.join(root, '.guidebook', 'config.json'), 'utf8'));
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return config;
    for (const key of ['planPath', 'decisionsPath', 'questionsPath']) {
      if (typeof parsed[key] === 'string' && parsed[key].trim()) config[key] = parsed[key];
    }
    if (AUTONOMY.includes(parsed.autonomy)) config.autonomy = parsed.autonomy;
  } catch {
    // defaults
  }
  return config;
}

export function mode(root, config) {
  if (fs.existsSync(path.join(root, '.guidebook'))) return 'full';
  if (fs.existsSync(path.join(root, config.planPath))) return 'full';
  return 'light';
}

function git(root, args) {
  try {
    return execFileSync('git', args, { cwd: root, timeout: 2000, encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] });
  } catch {
    return null;
  }
}

function readText(file) {
  try { return fs.readFileSync(file, 'utf8'); } catch { return null; }
}

// Lines outside fenced code blocks (backtick or tilde fences).
function proseLines(text) {
  const out = [];
  let fence = null;
  for (const line of text.split(/\r?\n/)) {
    const m = /^ {0,3}(`{3,}|~{3,})/.exec(line);
    if (fence) {
      if (m && m[1][0] === fence[0] && m[1].length >= fence.length && /^ {0,3}[`~]+\s*$/.test(line)) fence = null;
      continue;
    }
    if (m) { fence = m[1]; continue; }
    out.push(line);
  }
  return out;
}

export function planFacts(text) {
  let milestone = null;
  for (const line of proseLines(text)) {
    const h = /^#{1,6}\s+(.*\S)\s*$/.exec(line);
    if (h) {
      if (/^M\d+\b/.test(h[1])) milestone = h[1];
      continue;
    }
    const t = /^\s*[-*]\s+\[ \]\s+(.*\S)\s*$/.exec(line);
    if (t) return { milestone, task: t[1] };
  }
  return null;
}

// what this clone's trust record grants: a config above ask holds only up to it (the guard enforces this)
function levelLine(root, level) {
  const want = AUTONOMY.indexOf(level);
  if (want <= 0) return null;
  const dir = git(root, ['rev-parse', '--git-common-dir']);
  const file = dir ? path.join(path.resolve(root, dir.trim()), 'guidebook', 'trust.json') : '<git common dir>/guidebook/trust.json';
  let granted = 0;
  try { granted = Math.max(AUTONOMY.indexOf(JSON.parse(readText(file)).autonomy), 0); } catch { /* no record */ }
  if (granted >= want) return null;
  return `- Autonomy: the config says '${level}', but this clone has no trust record granting it, so the project acts as '${AUTONOMY[granted]}' here. `
    + `To grant it, re-run guidebook setup or write ${file} (the guard asks).`;
}

export function positionBlock(root, config) {
  const lines = ['Position (computed from disk):'];

  let branch = git(root, ['rev-parse', '--abbrev-ref', 'HEAD']);
  branch = branch ? branch.trim() : '';
  if (branch === 'HEAD') {
    const sha = (git(root, ['rev-parse', '--short', 'HEAD']) || '').trim();
    branch = sha ? `detached at ${sha}` : 'detached';
  }
  lines.push(`- Branch: ${branch || 'unknown'}`);
  const status = git(root, ['status', '--porcelain']);
  if (status === null) lines.push('- Tree: unknown');
  else {
    const n = status.split('\n').filter((l) => l.trim()).length;
    lines.push(n === 0 ? '- Tree: clean' : `- Tree: dirty (${n} changed file${n === 1 ? '' : 's'})`);
  }

  const grant = levelLine(root, config.autonomy);
  if (grant) lines.push(grant);

  const plan = readText(path.join(root, config.planPath));
  if (plan === null) lines.push(`- Plan: no plan file at ${config.planPath}`);
  else {
    const f = planFacts(plan);
    if (!f) lines.push('- Plan: all tasks ticked');
    else {
      lines.push(`- Milestone: ${f.milestone ?? 'unknown'}`);
      lines.push(`- Next task: ${f.task}`);
    }
  }

  const q = readText(path.join(root, config.questionsPath));
  const open = q === null ? 0 : proseLines(q).filter((l) => /^###\s+Q\d+/.test(l)).length;
  lines.push(`- Open questions: ${open}`);

  const text = lines.join('\n');
  return text.length <= MAX_POSITION ? text : text.slice(0, MAX_POSITION - 3) + '...';
}
