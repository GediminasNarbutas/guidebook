import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';

const PINS = JSON.parse(fs.readFileSync(path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'templates', 'pins.json'), 'utf8'));
const MAX_DAYS = 183;

export function ageDays(date, now = Date.now()) {
  return (now - Date.parse(date)) / 86400000;
}

const mermaid = PINS.find((p) => p.ref === 'mermaid');

test('pins.json has a mermaid entry with version, cdn url, sha384 integrity and date', () => {
  assert.ok(mermaid, 'mermaid entry');
  assert.match(mermaid.version, /^\d+\.\d+\.\d+$/);
  assert.ok(mermaid.url.startsWith('https://cdn.jsdelivr.net/npm/'), mermaid.url);
  assert.ok(mermaid.url.includes(`@${mermaid.version}/`), 'url names the pinned version');
  assert.match(mermaid.integrity, /^sha384-[A-Za-z0-9+/]{64}$/);
  assert.match(mermaid.date, /^\d{4}-\d{2}-\d{2}$/);
});

test('the mermaid pin is at most 183 days old', () => {
  const age = ageDays(mermaid.date);
  assert.ok(age <= MAX_DAYS, `mermaid was checked ${Math.floor(age)} days ago: confirm it again`);
});

test('a date more than 183 days old fails the age test', () => {
  const now = Date.parse('2027-06-30');
  assert.ok(ageDays('2026-12-10', now) > MAX_DAYS);
  assert.ok(ageDays('2026-12-10', Date.parse('2027-06-01')) <= MAX_DAYS);
});
