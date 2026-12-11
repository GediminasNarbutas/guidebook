import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import { cleanup, commonDir, KIND_FILES, makeProject, worktreeOf } from './fixtures.mjs';

test.after(cleanup);

const EXPECTED = {
  light: ['README.md'],
  full: ['.guidebook/config.json', 'docs/plans/app.plan.md', 'CLAUDE.md'],
  'stale-page': ['.guidebook/config.json', 'docs/plans/app.plan.md', 'CLAUDE.md', 'docs/plans/app.plan.html'],
  published: ['.guidebook/config.json', 'docs/plans/app.plan.md', 'CLAUDE.md', '.guidebook/artifacts.json'],
  'two-worktrees': ['.guidebook/config.json', 'docs/plans/app.plan.md', 'CLAUDE.md'],
};

for (const [kind, files] of Object.entries(EXPECTED)) {
  test(`makeProject(${kind}) holds its files`, () => {
    const root = makeProject(kind);
    assert.deepEqual(KIND_FILES[kind].sort(), [...files].sort());
    for (const f of files) assert.ok(fs.existsSync(path.join(root, f)), f);
  });
}

test('makeProject rejects an unknown kind', () => {
  assert.throws(() => makeProject('nope'), /unknown project kind/);
});

test('two-worktrees: second worktree differs and both share one common dir', () => {
  const root = makeProject('two-worktrees');
  const wt = worktreeOf(root);
  const read = (r, f) => fs.readFileSync(path.join(r, f), 'utf8');
  assert.notEqual(read(root, 'docs/plans/app.plan.md'), read(wt, 'docs/plans/app.plan.md'));
  assert.notEqual(read(root, 'CLAUDE.md'), read(wt, 'CLAUDE.md'));
  assert.equal(commonDir(root), commonDir(wt));
});

test('cleanup removes the temp projects, including the worktree', () => {
  const root = makeProject('two-worktrees');
  cleanup();
  assert.ok(!fs.existsSync(root));
  assert.ok(!fs.existsSync(worktreeOf(root)));
});
