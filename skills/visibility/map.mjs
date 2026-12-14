// Harness map: plugin and project facts -> docs/plans/harness.plan.md. Same inputs, same bytes.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { mode as detectMode, readConfig } from '../context-keeper/position.mjs';
import { parseRules } from '../standing-rules/inject.mjs';
import { findCredential, textHash } from './status.mjs';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const OUT = 'docs/plans/harness.plan.md';
export const BLOCK = /<!-- guidebook:start -->[\s\S]*?<!-- guidebook:end -->/;
// Keys of .guidebook/config.json; the first three are the ones a project is expected to set.
export const CONFIG_KEYS = ['autonomy', 'planPath', 'check', 'decisionsPath', 'questionsPath', 'targets', 'access', 'approvalSuggest', 'ping', 'autoSubagents', 'lessonRemind'];
const EXPECTED = ['autonomy', 'planPath', 'check'];
const GROUPS = [['Session start', ['SessionStart', 'SubagentStart']], ['Guard and tool hooks', null]];

export const lf = (s) => s.replace(/^﻿/, '').replace(/\r\n/g, '\n');
export const read = (file) => lf(fs.readFileSync(file, 'utf8'));
export const readOr = (file) => (fs.existsSync(file) ? read(file) : null);
const label = (s) => String(s).replace(/["|\n]/g, ' ').trim();
const names = (dir, keep) => fs.readdirSync(dir, { withFileTypes: true }).filter(keep).map((d) => d.name).sort();

function frontmatter(text) {
  const m = /^---\n([\s\S]*?)\n---/.exec(text);
  const out = {};
  for (const line of m ? m[1].split('\n') : []) {
    const kv = /^(\w+):\s*(.*)$/.exec(line);
    if (kv) out[kv[1]] = kv[2].trim();
  }
  return out;
}

function hookList(hooksJson) {
  const out = [];
  for (const [event, groups] of Object.entries(hooksJson.hooks)) {
    for (const g of groups) {
      for (const h of g.hooks) {
        const m = /([\w-]+\.mjs)"?\s*(\w*)/.exec(h.command);
        out.push({ event, script: m ? `${m[1]} ${m[2]}`.trim() : h.command });
      }
    }
  }
  return out;
}

function harnessDiagram(hooks, agents) {
  let n = 0;
  const id = () => `n${n++}`;
  const lines = [];
  for (const [title, events] of GROUPS) {
    const list = hooks.filter((h) => (events ? events.includes(h.event) : !GROUPS[0][1].includes(h.event)));
    lines.push(`  subgraph ${id()}["${title}"]`);
    for (const h of list) lines.push(`    ${id()}["${label(h.event)}: ${label(h.script)}"]`);
    lines.push('  end');
  }
  lines.push(`  subgraph ${id()}["Agents by model"]`);
  for (const model of [...new Set(agents.map((a) => a.model))].sort()) {
    lines.push(`    subgraph ${id()}["${label(model)}"]`);
    for (const a of agents.filter((x) => x.model === model)) lines.push(`      ${id()}["${label(a.name)}"]`);
    lines.push('    end');
  }
  lines.push('  end');
  return lines.join('\n');
}

function ruleRows(coreText) {
  return parseRules(coreText).map((r) => {
    const body = r.line.replace(/^\d+\. \[[^\]]*\] /, '');
    const title = (/\*\*(.+?)\*\*/.exec(body) || [])[1] || '';
    const skill = (/See guidebook:([a-z-]+)/.exec(body) || [])[1] || '-';
    return `| ${r.n} | ${r.scope}${r.light ? ',light' : ''} | ${label(title.replace(/\.$/, ''))} | ${skill} |`;
  }).join('\n');
}

// The autonomy skill's table, cut down to the Action column and this project's level.
function autonomyTable(skillText, level) {
  const rows = skillText.split('\n').filter((l) => l.startsWith('|')).map((l) => l.split('|').slice(1, -1).map((c) => c.trim()));
  const col = rows[0].findIndex((c) => c.startsWith(`\`${level}\``));
  const cell = (r) => r[col].replace(/`/g, '');
  const body = rows.slice(2).map((r) => `| ${r[0]} | ${cell(r)} |`);
  return [`| Action | ${level} |`, '|---|---|', ...body].join('\n');
}

function gaps(rawConfig, isLight) {
  const rows = [];
  if (isLight) rows.push('| light mode | No plan found; guidebook writes nothing into the project unless asked |');
  for (const key of EXPECTED) {
    if (rawConfig && key in rawConfig) continue;
    rows.push(`| \`${key}\` | ${key === 'check' ? 'No check command set; the gate has nothing to run' : 'Not set in `.guidebook/config.json`; the default applies'} |`);
  }
  return rows.length ? ['| Gap | Effect |', '|---|---|', ...rows].join('\n') : 'No gaps.';
}

// What the map is made from: plugin files and the project's config and CLAUDE.md block, and their input hash.
export function mapInputs(pluginDir, projectDir) {
  const core = read(path.join(pluginDir, 'skills', 'standing-rules', 'core.md'));
  const hooksText = read(path.join(pluginDir, 'hooks', 'hooks.json'));
  const agentFiles = names(path.join(pluginDir, 'agents'), (d) => d.isFile() && d.name.endsWith('.md'))
    .map((f) => [`agents/${f}`, read(path.join(pluginDir, 'agents', f))]);
  const skillFiles = names(path.join(pluginDir, 'skills'), (d) => d.isDirectory() && fs.existsSync(path.join(pluginDir, 'skills', d.name, 'SKILL.md')))
    .map((d) => [`skills/${d}/SKILL.md`, read(path.join(pluginDir, 'skills', d, 'SKILL.md'))]);
  const version = JSON.parse(read(path.join(pluginDir, '.claude-plugin', 'plugin.json'))).version;
  const template = readOr(path.join(pluginDir, 'skills', 'visibility', 'templates', 'map.md.tmpl'));
  const configText = readOr(path.join(projectDir, '.guidebook', 'config.json'));
  const claudeText = readOr(path.join(projectDir, 'CLAUDE.md'));
  const block = claudeText && BLOCK.exec(claudeText);
  const hash = textHash([['core', core], ['hooks', hooksText], ...agentFiles, ...skillFiles, ['template', template], ['config', configText || ''], ['block', block ? block[0] : '']]
    .map(([k, t]) => `${k}\n${textHash(t)}`).join('\n'));
  return { core, hooksText, agentFiles, skillFiles, version, hash };
}

// Returns {path, action} with action created, updated, unchanged, skipped (light mode without force)
// or stopped (a credential: also kind, line, file; never the value).
export function build(pluginDir, projectDir, { force = false } = {}) {
  const config = readConfig(projectDir);
  const configText = readOr(path.join(projectDir, '.guidebook', 'config.json'));
  const claudeText = readOr(path.join(projectDir, 'CLAUDE.md'));
  const block = claudeText && BLOCK.exec(claudeText);
  const checks = [['.guidebook/config.json', configText]];
  // Blank lines in front keep reported line numbers those of CLAUDE.md.
  if (block) checks.push(['CLAUDE.md', '\n'.repeat(claudeText.slice(0, block.index).split('\n').length - 1) + block[0]]);
  for (const [file, text] of checks) {
    const hit = text && findCredential(text);
    if (hit) return { path: OUT, action: 'stopped', kind: hit.kind, line: hit.line, file };
  }

  const isLight = detectMode(projectDir, config) === 'light';
  if (isLight && !force) return { path: OUT, action: 'skipped' };

  const { core, hooksText, agentFiles, skillFiles, version, hash } = mapInputs(pluginDir, projectDir);
  const hooks = hookList(JSON.parse(hooksText));
  const agents = agentFiles.map(([, t]) => frontmatter(t)).map((f) => ({ name: f.name, model: f.model || 'inherit' }));
  let rawConfig = null;
  try { rawConfig = JSON.parse(configText); } catch { /* gaps list every key */ }
  if (!rawConfig || typeof rawConfig !== 'object' || Array.isArray(rawConfig)) rawConfig = null;

  const values = {
    project: path.basename(path.resolve(projectDir)),
    mode: isLight ? 'light' : 'full',
    autonomy: config.autonomy,
    version,
    hash,
    ruleCount: parseRules(core).length,
    skillCount: skillFiles.length,
    agentCount: agentFiles.length,
    hookCount: hooks.length,
    keyCount: CONFIG_KEYS.length,
    harness: harnessDiagram(hooks, agents),
    rules: ruleRows(core),
    autonomyTable: autonomyTable(read(path.join(pluginDir, 'skills', 'autonomy', 'SKILL.md')), config.autonomy),
    gaps: gaps(rawConfig, isLight),
  };
  const content = read(path.join(HERE, 'templates', 'map.md.tmpl')).replace(/\{\{(\w+)\}\}/g, (_, k) => values[k]);

  const file = path.join(projectDir, OUT);
  const before = readOr(file);
  if (before === content) return { path: OUT, action: 'unchanged' };
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, content);
  return { path: OUT, action: before === null ? 'created' : 'updated' };
}

export function main(argv) {
  try {
    const args = argv.filter((a) => a !== '--force');
    if (args.length !== 1) throw new Error('usage: node map.mjs <projectDir> [--force]');
    if (!fs.statSync(args[0]).isDirectory()) throw new Error(`not a folder: ${args[0]}`);
    const result = build(path.resolve(HERE, '..', '..'), path.resolve(args[0]), { force: argv.includes('--force') });
    console.log(JSON.stringify(result));
    return result.action === 'stopped' ? 1 : 0;
  } catch (e) {
    console.log(JSON.stringify({ error: String(e.message || e) }));
    return 1;
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) process.exitCode = main(process.argv.slice(2));
