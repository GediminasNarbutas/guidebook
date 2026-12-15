// An ask names the form that would pass, so the agent reworks the command instead of asking; a deny never carries a hint.
// Only the reason text changes: the decisions are pinned by the other test files.
import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, mkdirSync, realpathSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { run } from '../guard.mjs';

const ROOT = realpathSync.native(mkdtempSync(join(tmpdir(), 'gb-hint-')));
mkdirSync(join(ROOT, '.git'));
after(() => rmSync(ROOT, { recursive: true, force: true }));
const MAC = process.platform === 'darwin';
const DEFAULT = 'ma' + 'in'; // spelled apart so a shell hook reading this file does not mistake it for a push

const answer = (command, level = 'merge') => {
  const out = run(JSON.stringify({ cwd: ROOT, tool_name: 'Bash', tool_input: { command } }),
    { findRoot: () => ROOT, readLevel: () => level, env: {} });
  return out ? JSON.parse(out).hookSpecificOutput : { permissionDecision: 'pass', permissionDecisionReason: '' };
};

const PUSH_HINT = /To let the guard check it: name the remote and branch \(git push origin <branch>\), in its own call, with no cd to another folder before it\./;
const RUN_HINT = /To let the guard check it: run the program in a separate call from the edit\./;

for (const command of ['git push', 'cd ../x && git push origin feat/x', 'git push origin HEAD:']) {
  test(`unresolved push target names the form that passes: ${command}`, () => {
    const a = answer(command);
    assert.equal(a.permissionDecision, 'ask');
    assert.match(a.permissionDecisionReason, /guard cannot resolve/);
    assert.match(a.permissionDecisionReason, PUSH_HINT);
  });
}

test('a program run beside a sed edit names a separate call', { skip: MAC }, () => {
  const a = answer("sed -i 's/a/b/' x.md && npm test");
  assert.equal(a.permissionDecision, 'ask');
  assert.match(a.permissionDecisionReason, /runs a program or file the guard cannot see/);
  assert.match(a.permissionDecisionReason, RUN_HINT);
});

test('a finding with no passing rewrite carries no hint', () => {
  for (const command of ['sort --compress-program=./x f', 'git subtree push --prefix=a origin feat/x', 'git send-pack origin']) {
    const a = answer(command);
    assert.equal(a.permissionDecision, 'ask', command);
    assert.doesNotMatch(a.permissionDecisionReason, /To let the guard check it/, command);
  }
});

test('a deny never carries a hint', () => {
  for (const command of [`git push origin ${DEFAULT}`, 'git push --force origin feat/x', 'git push --no-verify origin feat/x']) {
    const a = answer(command);
    assert.equal(a.permissionDecision, 'deny', command);
    assert.doesNotMatch(a.permissionDecisionReason, /To let the guard check it/, command);
  }
});

test('an ask without a hint keeps its reason', () => {
  const a = answer('git push', 'ask');
  assert.equal(a.permissionDecision, 'ask');
  assert.match(a.permissionDecisionReason, /^Pushing a branch needs your approval at autonomy level 'ask'/);
  assert.doesNotMatch(a.permissionDecisionReason, /To let the guard check it/);
});
