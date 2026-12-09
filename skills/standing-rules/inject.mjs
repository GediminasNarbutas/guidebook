import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { findProjectRoot, readConfig, mode as detectMode, positionBlock } from '../context-keeper/position.mjs';

const here = path.dirname(fileURLToPath(import.meta.url));
const LINE = /^(\d+)\. \[(all|main)(,light)?\] (.*)$/;

export function parseRules(text) {
  const rules = [];
  for (const line of text.split(/\r?\n/)) {
    const m = LINE.exec(line);
    if (m) rules.push({ n: Number(m[1]), scope: m[2], light: Boolean(m[3]), line });
  }
  return rules;
}

export function stripTags(line) {
  return line.replace(/^(\d+\. )\[(?:all|main)(?:,light)?\] /, '$1');
}

export function buildContext({ kind, mode, rulesText, position, model }) {
  const rules = parseRules(rulesText);
  const render = (list) => list.map((r) => stripTags(r.line));
  let parts;
  if (kind === 'subagent') {
    const list = rules.filter((r) => r.scope === 'all' && (mode !== 'light' || r.light));
    parts = ['Guidebook rules for this agent', ...render(list)];
  } else if (mode === 'light') {
    parts = [
      'Guidebook standing rules (light mode: no plan found in this project)',
      ...render(rules.filter((r) => r.light)),
      'No plan found in this project. Offer the owner to set one up; do not invent a setup command.',
    ];
  } else {
    parts = ['Guidebook standing rules (full mode)', ...render(rules)];
    if (position) parts.push('', position);
    if (typeof model === 'string' && model && !/opus|fable/i.test(model)) {
      parts.push('', `Note: these rules expect Opus for orchestration and Fable for planning; the current model is ${model}.`);
    }
  }
  return parts.join('\n');
}

function readStdin() {
  try { return fs.readFileSync(0, 'utf8'); } catch { return ''; }
}

function readInput() {
  try {
    const raw = readStdin().trim();
    const parsed = raw ? JSON.parse(raw) : {};
    if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) return parsed;
  } catch (err) {
    process.stderr.write(`guidebook inject: stdin ignored: ${err.message}\n`);
  }
  return {};
}

export function safePosition(root, config, compute = positionBlock) {
  try {
    return compute(root, config);
  } catch (err) {
    process.stderr.write(`guidebook inject: position failed: ${err && err.message ? err.message : err}\n`);
    return 'Position: unavailable';
  }
}

export function main(argv) {
  try {
    const kind = argv[2];
    if (kind !== 'session' && kind !== 'subagent') throw new Error(`unknown kind "${kind}", expected session or subagent`);
    const input = readInput();
    const rulesText = fs.readFileSync(path.join(here, 'core.md'), 'utf8');
    const root = findProjectRoot(typeof input.cwd === 'string' && input.cwd ? input.cwd : process.cwd());
    const config = readConfig(root);
    const mode = detectMode(root, config);
    const position = kind === 'session' && mode === 'full' ? safePosition(root, config) : '';
    const additionalContext = buildContext({ kind, mode, rulesText, position, model: input.model });
    const hookEventName = kind === 'session' ? 'SessionStart' : 'SubagentStart';
    process.stdout.write(JSON.stringify({ hookSpecificOutput: { hookEventName, additionalContext } }));
  } catch (err) {
    process.stderr.write(`guidebook inject: ${err && err.message ? err.message : err}\n`);
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) main(process.argv);
