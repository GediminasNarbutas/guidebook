import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { ROOT, listMarkdown, findEccDir } from './helpers.mjs';

// Skills owned by other pieces of work that may not exist yet.
// MUST BE EMPTY at the gate: every guidebook: name then resolves in the repo.
const EXPECTED_LATER = ['standing-rules', 'autonomy', 'context-keeper', 'ponytail'];

const REF = /\b(guidebook|ecc):([a-z][a-z0-9-]*[a-z0-9])/g;

function collect(prefix) {
  const found = new Map();
  for (const file of listMarkdown()) {
    const text = fs.readFileSync(file, 'utf8');
    for (const m of text.matchAll(REF)) {
      if (m[1] !== prefix) continue;
      if (!found.has(m[2])) found.set(m[2], []);
      found.get(m[2]).push(path.relative(ROOT, file));
    }
  }
  return found;
}

test('every guidebook: name resolves to an agent or skill in the repo', () => {
  const missing = [];
  for (const [name, files] of collect('guidebook')) {
    const ok =
      fs.existsSync(path.join(ROOT, 'agents', `${name}.md`)) ||
      fs.existsSync(path.join(ROOT, 'skills', name, 'SKILL.md'));
    if (!ok && !EXPECTED_LATER.includes(name)) missing.push(`guidebook:${name} (in ${files[0]})`);
  }
  assert.deepEqual(missing, []);
});

const ecc = findEccDir();
test(
  'every ecc: name resolves to an agent, skill or command in the installed ECC',
  { skip: ecc ? false : 'ECC not found: set GUIDEBOOK_ECC_DIR or install ecc under ~/.claude/plugins/cache/ecc/ecc/' },
  () => {
    const missing = [];
    for (const [name, files] of collect('ecc')) {
      const ok =
        fs.existsSync(path.join(ecc, 'agents', `${name}.md`)) ||
        fs.existsSync(path.join(ecc, 'skills', name, 'SKILL.md')) ||
        fs.existsSync(path.join(ecc, 'commands', `${name}.md`));
      if (!ok) missing.push(`ecc:${name} (in ${files[0]})`);
    }
    assert.deepEqual(missing, []);
  },
);
