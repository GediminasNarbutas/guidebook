// `git check-ignore` on the autonomy config is a read, as `git status` is. It is not one for the trust record or Claude
// settings, and with a redirect to a file it still asks.
import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, realpathSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { run } from '../guard.mjs';

const dir = realpathSync.native(mkdtempSync(join(tmpdir(), 'gb-ci-')));
after(() => rmSync(dir, { recursive: true, force: true }));

const decide = (command, tool = 'Bash') => {
  const out = run(JSON.stringify({ cwd: dir, tool_name: tool, tool_input: { command } }),
    { findRoot: () => dir, readLevel: () => 'merge', env: {} });
  return out ? JSON.parse(out).hookSpecificOutput.permissionDecision : 'pass';
};

test('git check-ignore on the autonomy config passes, like git status', () => {
  for (const command of [
    'git status .guidebook/config.json',
    'git check-ignore .guidebook/config.json',
    'git check-ignore -v .guidebook/config.json',
    'git check-ignore -q .guidebook/config.json',
    'git check-ignore -v --no-index .guidebook/config.json',
    'git --no-pager check-ignore .guidebook/config.json',
    'git check-ignore .guidebook/config.json 2>/dev/null',
  ]) {
    assert.equal(decide(command), 'pass', command);
    assert.equal(decide(command, 'PowerShell'), 'pass', command);
  }
});

test('git check-ignore with a redirect to a file, or beside a write, asks', () => {
  for (const command of [
    'git check-ignore .guidebook/config.json > .guidebook/config.json',
    'git check-ignore .guidebook/config.json > out.txt',
    'git check-ignore .guidebook/config.json && echo x > .guidebook/config.json',
    'git check-ignore .guidebook/config.json; sed -i s/a/b/ .guidebook/config.json',
    'echo $(git check-ignore .guidebook/config.json)',
    'echo `git check-ignore .guidebook/config.json`',
    'git check-ignore .guidebook/config.json | tee out.txt',
    'git check-ignore .guidebook/config.json | sh',
    '$(true; git check-ignore .guidebook/config.json)',
    '(git check-ignore .guidebook/config.json) | xargs rm',
    '(git check-ignore .guidebook/config.json)',
    '{ git check-ignore .guidebook/config.json; }',
  ]) assert.equal(decide(command), 'ask', command);
  assert.equal(decide('Set-Content (git check-ignore .guidebook/config.json) x', 'PowerShell'), 'ask');
});

test('git check-ignore with || passes', () => {
  for (const command of ['git check-ignore -q .guidebook/config.json || echo no', 'git check-ignore .guidebook/config.json || true']) {
    assert.equal(decide(command), 'pass', command);
  }
});

test('git check-ignore on the trust record or Claude settings still asks', () => {
  for (const command of [
    'git check-ignore .git/guidebook/trust.json',
    'git check-ignore -v .git/guidebook/trust.json',
    'git check-ignore .claude/settings.json',
    'git check-ignore .claude/settings.local.json',
    'git check-ignore .claude.json',
    'git check-ignore .claude/settings.json .guidebook/config.json',
  ]) assert.equal(decide(command), 'ask', command);
});
