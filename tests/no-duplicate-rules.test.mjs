import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { ROOT, listMarkdown, parseFrontmatter } from './helpers.mjs';

const MIN = 60;

function sentences(text) {
  const fm = parseFrontmatter(text);
  const body = fm ? fm.body : text;
  return body
    .replace(/```[\s\S]*?```/g, ' ')
    .split(/(?<=[.!?:])\s+|\n+/)
    .map((s) =>
      s
        .replace(/^[\s>*#|\-\d.)]+/, '')
        .replace(/\s+/g, ' ')
        .trim()
        .toLowerCase(),
    )
    .filter((s) => s.length >= MIN);
}

test('no sentence of 60+ characters appears in two different files', () => {
  const seen = new Map();
  const dupes = [];
  for (const file of listMarkdown()) {
    const rel = path.relative(ROOT, file);
    for (const s of new Set(sentences(fs.readFileSync(file, 'utf8')))) {
      if (seen.has(s) && seen.get(s) !== rel) dupes.push(`"${s}" in ${seen.get(s)} and ${rel}`);
      else seen.set(s, rel);
    }
  }
  assert.deepEqual(dupes, []);
});
