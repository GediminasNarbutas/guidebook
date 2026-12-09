import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

export const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

export function listAgents() {
  const dir = path.join(ROOT, 'agents');
  if (!fs.existsSync(dir)) return [];
  return fs.readdirSync(dir).filter((f) => f.endsWith('.md')).sort().map((f) => path.join(dir, f));
}

export function listSkills() {
  const dir = path.join(ROOT, 'skills');
  if (!fs.existsSync(dir)) return [];
  return fs
    .readdirSync(dir, { withFileTypes: true })
    .filter((d) => d.isDirectory() && fs.existsSync(path.join(dir, d.name, 'SKILL.md')))
    .map((d) => path.join(dir, d.name, 'SKILL.md'))
    .sort();
}

// All .md files under agents/ and skills/, vendored ponytail excluded.
export function listMarkdown() {
  const out = [];
  const walk = (dir) => {
    if (!fs.existsSync(dir)) return;
    for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
      const p = path.join(dir, e.name);
      if (e.isDirectory()) {
        if (p === path.join(ROOT, 'skills', 'ponytail')) continue;
        walk(p);
      } else if (e.name.endsWith('.md')) out.push(p);
    }
  };
  walk(path.join(ROOT, 'agents'));
  walk(path.join(ROOT, 'skills'));
  return out.sort();
}

// Tiny frontmatter parser: `key: value` lines between two `---` fences.
export function parseFrontmatter(text) {
  const lines = text.replace(/\r\n/g, '\n').split('\n');
  if (lines[0] !== '---') return null;
  const end = lines.indexOf('---', 1);
  if (end < 0) return null;
  const data = {};
  let last = null;
  for (const line of lines.slice(1, end)) {
    if (!line.trim()) continue;
    if (/^\s/.test(line) && last) {
      // continuation of a folded or literal value
      data[last] = `${data[last]} ${line.trim()}`.trim();
      continue;
    }
    const m = /^([A-Za-z][\w-]*):\s*(.*)$/.exec(line);
    if (!m) return null;
    last = m[1];
    data[last] = m[2].trim().replace(/^[>|][+-]?$/, '');
  }
  return { data, body: lines.slice(end + 1).join('\n') };
}

export function findEccDir() {
  const env = process.env.GUIDEBOOK_ECC_DIR;
  if (env) return fs.existsSync(env) ? env : null;
  const base = path.join(os.homedir(), '.claude', 'plugins', 'cache', 'ecc', 'ecc');
  if (!fs.existsSync(base)) return null;
  const versions = fs
    .readdirSync(base, { withFileTypes: true })
    .filter((d) => d.isDirectory())
    .map((d) => d.name)
    .sort((a, b) => a.localeCompare(b, undefined, { numeric: true }));
  return versions.length ? path.join(base, versions[versions.length - 1]) : null;
}
