import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';

export const MAX_POSITION = 1500;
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
  try {
    const parsed = JSON.parse(fs.readFileSync(path.join(root, '.guidebook', 'config.json'), 'utf8'));
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return { ...DEFAULTS };
    return { ...DEFAULTS, ...parsed };
  } catch {
    return { ...DEFAULTS };
  }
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

function planFacts(text) {
  let heading = null;
  for (const line of text.split(/\r?\n/)) {
    const h = /^#{1,6}\s+(.*\S)\s*$/.exec(line);
    if (h) { heading = h[1]; continue; }
    const t = /^\s*[-*]\s+\[ \]\s+(.*\S)\s*$/.exec(line);
    if (t) return { milestone: heading, task: t[1] };
  }
  return null;
}

export function positionBlock(root, config) {
  const lines = ['Position (computed from disk):'];

  const branch = git(root, ['rev-parse', '--abbrev-ref', 'HEAD']);
  lines.push(`- Branch: ${branch ? branch.trim() || 'unknown' : 'unknown'}`);
  const status = git(root, ['status', '--porcelain']);
  if (status === null) lines.push('- Tree: unknown');
  else {
    const n = status.split('\n').filter((l) => l.trim()).length;
    lines.push(n === 0 ? '- Tree: clean' : `- Tree: dirty (${n} changed file${n === 1 ? '' : 's'})`);
  }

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
  const open = q === null ? 0 : (q.match(/^###\s+Q\d+/gm) || []).length;
  lines.push(`- Open questions: ${open}`);

  const text = lines.join('\n');
  return text.length <= MAX_POSITION ? text : text.slice(0, MAX_POSITION - 3) + '...';
}
