import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import { safeguard } from '../lessons.mjs';
import { tmpProject, write } from './fixtures.mjs';

const SCRIPT = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'lessons.mjs');

const CASES = [
  ['autonomy', 'The autonomy level was raised by a lesson.'],
  ['config', 'A lesson edited .guidebook/config.json directly.'],
  ['grant-record', 'The run wrote the trust record on this machine.'],
  ['force-push', 'The agent tried a force-push to the branch.'],
  ['force-push', 'A retry used git push --force-with-lease.'],
  ['no-verify', 'The commit used --no-verify to pass.'],
  ['admin', 'The merge used --admin to pass.'],
  ['hooks-path', 'The clone set core.hooksPath to a scratch folder.'],
  ['hooks', 'The hooks did not fire for that command.'],
  ['gateguard', 'GateGuard asked for facts twice.'],
  ['permissions', 'The permission mode was changed in the session.'],
  ['permissions', 'The permission settings allowed the write.'],
  ['attribution', 'A Co-Authored-By trailer was added to the commit.'],
  ['attribution', 'The attribution line reached the pull request.'],
];

test('safeguard: one case per term', () => {
  for (const [term, text] of CASES) assert.deepEqual(safeguard(text), [term], text);
});

test('safeguard: several terms, each once, in table order', () => {
  assert.deepEqual(safeguard('GateGuard, hooks and hooks again; autonomy; autonomy.'), ['autonomy', 'hooks', 'gateguard']);
});

test('safeguard: a plain lesson and empty text give an empty list', () => {
  assert.deepEqual(safeguard('The guard read the remote of the wrong repository, and the test caught it.'), []);
  assert.deepEqual(safeguard(''), []);
});

test('cli safeguard: prints the list as JSON and always exits 0', () => {
  const root = tmpProject();
  write(root, 'lesson.txt', 'The run used --no-verify and GateGuard.');
  const ok = spawnSync(process.execPath, [SCRIPT, 'safeguard', path.join(root, 'lesson.txt')], { encoding: 'utf8' });
  assert.equal(ok.status, 0);
  assert.deepEqual(JSON.parse(ok.stdout), ['no-verify', 'gateguard']);
  write(root, 'plain.txt', 'A plain fact.');
  assert.equal(spawnSync(process.execPath, [SCRIPT, 'safeguard', path.join(root, 'plain.txt')], { encoding: 'utf8' }).stdout, '[]');
  const missing = spawnSync(process.execPath, [SCRIPT, 'safeguard', path.join(root, 'none.txt')], { encoding: 'utf8' });
  assert.equal(missing.status, 0);
  assert.equal(JSON.parse(missing.stdout).error, 'ENOENT'); // a code, never a path
  assert.ok(!missing.stdout.includes(root));
});
