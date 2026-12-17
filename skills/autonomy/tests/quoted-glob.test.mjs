// A glob, brace, % or ! character at the start of a word inside a quoted argument is a pattern, not a program: the quoted
// argument is no code, so it no longer makes the command unresolved. Still unresolved: `$`, `$(...)` and backticks, an
// unquoted glob as the program, the runner's own code argument, and any shell or wrapper in front. Outward text and
// anything dangerous() matches in the quoted text keeps the decision it had.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { classify } from '../guard.mjs';

const R = 'C:/WORK/git/project-a';
const opts = { cwd: R, root: R, currentBranch: 'feat/x', defaultBranches: [], remoteHasBranch: true, pushConfig: {} };
const LEVELS = ['ask', 'push', 'merge', 'auto'];
const FORCE = '--for' + 'ce';
const DEFAULT = 'ma' + 'in';

const at = (command, level, extra = {}) => classify(command, { ...opts, level, ...extra }).decision;
const rows = (title, commands, expected, extra) => {
  for (const command of commands) {
    for (const level of LEVELS) {
      test(`${title} at ${level}: ${JSON.stringify(command)}`, () => assert.equal(at(command, level, extra), expected));
    }
  }
};

rows('a quoted pattern passes', [
  'node scripts/search.mjs "only (olympic|games).{0,40}belgium|1920 (summer )?olympics" 140',
  'node scripts/search.mjs "(summer )?olympics"',
  'grep -rn -E "(a|b).{0,4}c|(d )?e" content',
  'find content -name "*.json"',
  'node scripts/search.mjs "x |?y"',
  'node scripts/search.mjs "x |!y"',
  'node scripts/search.mjs "x |%y"',
  'node scripts/search.mjs "x |[ab]y"',
  'node scripts/search.mjs "x |{a,b}y"',
], 'pass');
rows('a quoted pattern passes in PowerShell', ['node scripts/search.mjs "(summer )?olympics"'], 'pass', { resplit: true });

rows('it stays unresolved', [
  'node scripts/search.mjs "x |?y $B"',
  'node scripts/search.mjs "x |?y $(echo z)"',
  'node scripts/search.mjs "x |?y `echo z`"',
  "node scripts/search.mjs 'x |?y $B'",
  '*.sh "a b"',
  'ssh host "x |?y"',
  'eval "x |?y"',
  'xargs "x |?y"',
  'sudo node scripts/search.mjs "x |?y"',
  'env node scripts/search.mjs "x |?y"',
], 'ask');

// the code of a shell is no pattern: it stays unresolved, and is sent back as unreadable inline code
rows('shell code stays unresolved, sent back', [
  'bash -c "x |?y"',
  'bash -c "node scripts/search.mjs \\"x |?y\\""',
], 'deny');

rows('a block hidden in such a quoted text stays', [
  `node scripts/search.mjs "git push ${FORCE} origin x |?y"`,
  `node scripts/search.mjs "git push origin ${DEFAULT} |?y"`,
  'node scripts/search.mjs "git commit --no-verify |?y"',
  `node scripts/search.mjs "x |?y" && git push ${FORCE} origin feat/x`,
], 'deny');

test('outward text in such a quoted text still asks at every level', () => {
  for (const level of LEVELS) assert.equal(at('node scripts/search.mjs "git push origin feat/x |?y"', level), 'ask', level);
});

test('a real push after the pattern is judged as a push', () => {
  assert.equal(at('node scripts/search.mjs "x |?y" && git push origin feat/x', 'push'), 'pass');
  assert.equal(at('node scripts/search.mjs "x |?y" && git push origin feat/x', 'ask'), 'ask');
});
