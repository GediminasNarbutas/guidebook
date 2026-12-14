import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { ROOT } from './helpers.mjs';
import { readConfig } from '../skills/context-keeper/position.mjs';
import { readEvery } from '../skills/autonomy/approvals.mjs';
import { enabled } from '../skills/visibility/ping.mjs';
import { CONFIG_KEYS } from '../skills/visibility/map.mjs';
import { findCredential } from '../skills/visibility/status.mjs';
import { detect } from '../skills/setup/detect.mjs';

const EXAMPLES = path.join(ROOT, 'examples');
const LEVELS = ['ask', 'push', 'merge', 'auto'];
const CONFIGS = LEVELS.map((l) => `config.${l}.json`);
const LABELS = ['Does', 'Allowed values', 'Default', 'Lets the agent do unasked', 'Check before copying'];

const read = (rel) => fs.readFileSync(path.join(EXAMPLES, rel), 'utf8').replace(/\r\n/g, '\n');
const files = () => fs.readdirSync(EXAMPLES, { recursive: true, withFileTypes: true })
  .filter((e) => e.isFile()).map((e) => path.relative(EXAMPLES, path.join(e.parentPath, e.name)).replace(/\\/g, '/')).sort();

// '## ' and '### ' headings with their lines; a '#' inside a fenced block is content, not a heading.
function sections(text) {
  const out = [];
  let fenced = false;
  let h2 = null;
  let current = null;
  for (const line of text.split('\n')) {
    const h = !fenced && /^(##|###) (.+)$/.exec(line);
    if (h) {
      const title = h[2].replace(/^(`+) ?(.*?) ?\1$/, '$2');
      if (h[1] === '##') h2 = title;
      current = { level: h[1].length, h2, title, lines: [] };
      out.push(current);
      continue;
    }
    if (line.startsWith('```')) fenced = !fenced;
    current?.lines.push(line);
  }
  return out;
}

// the content of the one fenced block of a section, as a file would hold it
function fence(section) {
  const marks = section.lines.flatMap((l, i) => (l.startsWith('```') ? [i] : []));
  assert.equal(marks.length, 2, `${section.title}: one fenced block`);
  return `${section.lines.slice(marks[0] + 1, marks[1]).join('\n')}\n`;
}

const labelled = (section, labels) => {
  for (const label of labels) {
    assert.ok(section.lines.some((l) => l.startsWith(`- ${label}: `) && l.length > label.length + 4), `${section.title}: "${label}"`);
  }
};

test('examples/guidebook holds one config per level with every supported key', () => {
  assert.deepEqual(fs.readdirSync(path.join(EXAMPLES, 'guidebook')).sort(), [...CONFIGS, 'README.md'].sort());
  for (const level of LEVELS) {
    const config = JSON.parse(read(`guidebook/config.${level}.json`));
    assert.equal(config.autonomy, level);
    assert.deepEqual(Object.keys(config).sort(), [...CONFIG_KEYS].sort(), level);
    assert.equal(config.autoSubagents, false, level);
  }
});

test('every value of the config examples is one the reading code accepts', () => {
  for (const level of LEVELS) {
    const text = read(`guidebook/config.${level}.json`);
    const config = JSON.parse(text);
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'gb-example-'));
    try {
      fs.mkdirSync(path.join(dir, '.guidebook'));
      fs.writeFileSync(path.join(dir, '.guidebook', 'config.json'), text);
      const got = readConfig(dir);
      for (const key of ['autonomy', 'planPath', 'decisionsPath', 'questionsPath']) assert.equal(got[key], config[key], key);
      assert.equal(readEvery(dir), config.approvalSuggest);
      assert.equal(enabled(dir), config.ping);
      assert.equal(detect(dir, () => null).items.config.status, 'found'); // check, targets, access
      assert.ok(config.check.trim());
    } finally {
      fs.rmSync(dir, { recursive: true, force: true });
    }
  }
});

test('the Claude settings example only allows local commands', () => {
  const settings = JSON.parse(read('claude/settings.local.example.json'));
  assert.deepEqual(Object.keys(settings), ['permissions']);
  assert.deepEqual(Object.keys(settings.permissions), ['allow']);
  assert.ok(settings.permissions.allow.length);
  const banned = [/git push/, /git tag/, /\bgh\s/, /--force/, /(^|[\s(])-f([\s)]|$)/, /--no-verify/, /(^|[\s(])-n([\s)]|$)/,
    /--admin/, /delete/, /secret/, /variable/,
    /\((?:ba|z|da)?sh\b|\((?:pwsh|powershell|cmd)\b|\((?:node|python3?|deno|bun|ruby|perl|php|npx)\b/];
  for (const line of settings.permissions.allow) {
    assert.match(line, /^Bash\([^()]+\)$/);
    for (const re of banned) assert.doesNotMatch(line, re);
  }
});

test('no file under examples holds an outward allow line of the auto offer', () => {
  const { autoOffer } = JSON.parse(fs.readFileSync(path.join(ROOT, 'skills', 'setup', 'questions.json'), 'utf8'));
  const outward = autoOffer.allowRules.filter((l) => /^Bash\((git push|git tag|gh)\b/.test(l));
  assert.ok(outward.length >= 20, `${outward.length} outward lines`);
  for (const file of files()) {
    for (const line of outward) assert.ok(!read(file).includes(line), `${file}: ${line}`);
  }
});

test('examples/guidebook/README.md shows each config and explains each key', () => {
  const all = sections(read('guidebook/README.md'));
  const shown = all.filter((s) => s.level === 2 && /\.json$/.test(s.title));
  assert.deepEqual(shown.map((s) => s.title).sort(), [...CONFIGS].sort());
  for (const s of shown) assert.equal(fence(s), read(`guidebook/${s.title}`), s.title);
  const entries = all.filter((s) => s.level === 3);
  assert.deepEqual(entries.map((s) => s.title).sort(), [...CONFIG_KEYS].sort());
  for (const s of entries) labelled(s, LABELS);
});

test('examples/claude holds the settings example and the block, each shown and explained line by line', () => {
  assert.deepEqual(fs.readdirSync(path.join(EXAMPLES, 'claude')).sort(), ['CLAUDE.block.md', 'README.md', 'settings.local.example.json']);
  const all = sections(read('claude/README.md'));
  const block = read('claude/CLAUDE.block.md');
  const expected = {
    'settings.local.example.json': JSON.parse(read('claude/settings.local.example.json')).permissions.allow,
    'CLAUDE.block.md': block.split('\n').filter((l) => l.trim()),
  };
  assert.deepEqual(all.filter((s) => s.level === 2 && s.title in expected).map((s) => s.title).sort(), Object.keys(expected).sort());
  for (const [file, lines] of Object.entries(expected)) {
    assert.equal(fence(all.find((s) => s.level === 2 && s.title === file)), read(`claude/${file}`), file);
    const entries = all.filter((s) => s.level === 3 && s.h2 === file);
    assert.deepEqual(entries.map((s) => s.title).sort(), [...lines].sort(), file);
    for (const s of entries) labelled(s, file === 'CLAUDE.block.md' ? ['Does', 'Check before copying'] : ['Does', 'Lets the agent do unasked', 'Check before copying']);
  }
  assert.ok(all.filter((s) => s.level === 3).every((s) => s.h2 in expected), 'no entry outside the two files');
});

test('the CLAUDE.md block keeps the template markers and is filled in', () => {
  const lines = (text) => text.replace(/\r\n/g, '\n').trim().split('\n');
  const template = lines(fs.readFileSync(path.join(ROOT, 'skills', 'setup', 'templates', 'claude-block.md.tmpl'), 'utf8'));
  const block = lines(read('claude/CLAUDE.block.md'));
  assert.equal(block[0], template[0]);
  assert.equal(block.at(-1), template.at(-1));
  assert.ok(!read('claude/CLAUDE.block.md').includes('{{'));
});

test('no example sits on a protected path or holds a credential', () => {
  for (const file of files()) {
    assert.doesNotMatch(file, /(^|\/)trust\.json$|(^|\/)\.(guidebook|claude|git)(\/|$)/i);
    assert.equal(findCredential(read(file)), null, file);
    assert.doesNotMatch(read(file), /(token|password|secret|api[_-]?key)["']?\s*[:=]\s*["'][^"'\s]+["']/i, file);
  }
});

test('examples/README.md names every file and says that copying grants nothing', () => {
  const readme = read('README.md');
  for (const file of files().filter((f) => f !== 'README.md')) assert.ok(readme.includes(file), file);
  assert.match(readme, /copying a config never grants a level/i);
});
