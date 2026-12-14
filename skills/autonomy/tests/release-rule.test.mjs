import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
const skill = fs.readFileSync(path.join(here, '..', 'SKILL.md'), 'utf8');

test('the autonomy skill tells the agent to fetch before a tag or release and tag the merge commit by its SHA', () => {
  const at = skill.indexOf('## Before a tag or release');
  assert.ok(at >= 0, 'rule missing');
  const text = skill.slice(at);
  for (const n of ['git fetch', 'refused', 'stop', 'merge commit', 'SHA', 'printed by a command', 'points at it']) {
    assert.ok(text.includes(n), `rule lacks "${n}"`);
  }
});
