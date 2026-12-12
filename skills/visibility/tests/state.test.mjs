import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import { readPublished, readSlugs, writePublished } from '../status.mjs';
import { cleanup, commonDir, makeProject, worktreeOf, write } from './fixtures.mjs';

test.after(cleanup);

test('readSlugs returns the committed slug and url per plan', () => {
  const root = makeProject('published');
  assert.deepEqual(readSlugs(root), { 'docs/plans/app.plan.md': { slug: 'slug-1', url: 'https://example.invalid/a/slug-1' } });
});

test('readSlugs gives {} for a missing or malformed file', () => {
  const root = makeProject('full');
  assert.deepEqual(readSlugs(root), {});
  for (const bad of ['{nope', '[]', 'null', '7', '']) {
    write(root, '.guidebook/artifacts.json', bad);
    assert.deepEqual(readSlugs(root), {}, bad);
  }
});

test('writePublished and readPublished use <common dir>/guidebook/artifacts.json', () => {
  const root = makeProject('two-worktrees');
  const dir = commonDir(root);
  assert.deepEqual(readPublished(dir), {});
  writePublished(dir, 'a', { version: '3', hash: 'h1' });
  writePublished(dir, 'b', { version: '1', hash: 'h2' });
  writePublished(dir, 'a', { version: '4', hash: 'h3' });
  const file = path.join(dir, 'guidebook', 'artifacts.json');
  assert.ok(fs.existsSync(file));
  assert.ok(!fs.readFileSync(file, 'utf8').includes('\r'));
  assert.deepEqual(readPublished(dir), { a: { version: '4', hash: 'h3' }, b: { version: '1', hash: 'h2' } });
});

test('readPublished gives {} for a malformed file and writePublished replaces it', () => {
  const dir = path.join(makeProject('light'), 'common');
  for (const bad of ['{nope', '[]', 'null', '']) {
    write(dir, 'guidebook/artifacts.json', bad);
    assert.deepEqual(readPublished(dir), {}, bad);
  }
  writePublished(dir, 'a', { version: '1', hash: 'h' });
  assert.deepEqual(readPublished(dir), { a: { version: '1', hash: 'h' } });
});

test('two worktrees of one repository read the same per-machine file', () => {
  const root = makeProject('two-worktrees');
  const wt = worktreeOf(root);
  writePublished(commonDir(root), 'docs/plans/app.plan.md', { version: '2', hash: 'abc' });
  assert.deepEqual(readPublished(commonDir(wt)), { 'docs/plans/app.plan.md': { version: '2', hash: 'abc' } });
});
