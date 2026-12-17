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

// a program that can run its quoted argument is not trusted: only a text tool, find without -exec and the like, or node and
// python with a literal script path first, are
rows('a program that runs its argument stays unresolved', [
  'trap "gi? pus? origin main" EXIT',
  'docker exec app sh -c "*/deploy.sh prod"',
  'tmux new-session -d "git pu{s..s}h origin main"',
  'uv run bash -c "git pu{s..s}h origin main"',
  'uv run bash -c "gh repo del{e..e}te o/r --yes"',
  'tmux new-session -d "/usr/bin/g?h repo delete o/r --yes"',
  'watch -n 5 "*/deploy.sh prod"',
  'npx tool "*/deploy.sh prod"',
  'kubectl exec pod -- sh -c "*/deploy.sh prod"',
  'poetry run bash -c "*/deploy.sh prod"',
  'make "*/deploy.sh prod"',
  'awk "BEGIN{system(\\"*/deploy.sh prod\\")}"',
  'find . -exec "*/deploy.sh prod" \\;',
  'find . -execdir "*/deploy.sh prod" \\;',
  'find . -ok "*/deploy.sh prod" \\;',
  'find . -okdir "*/deploy.sh prod" \\;',
  'parallel "*/deploy.sh prod"',
  'at -f "*/deploy.sh prod" now',
  'su -c "*/deploy.sh prod" root',
  'screen -dm "*/deploy.sh prod"',
  'node -r ./x scripts/a.mjs "x |?y"',
  'node "x |?y"',
  'python3 -m mod "x |?y"',
  'ruby scripts/a.rb "x |?y"',
  'perl scripts/a.pl "x |?y"',
  'node $S/a.mjs "x |?y"',
  'find content -name "a |?b" -exec "*/x y" \\;',
  // a literal script path can itself run its arguments
  'node node_modules/npm/bin/npm-cli.js exec -c "/usr/bin/g?h repo delete o/r --yes"',
  'node node_modules/npm/bin/npm-cli.js exec -c "g{i..i}t pu{s..s}h origin main"',
  'node node_modules\\npm\\bin\\npm-cli.js exec -c "?h repo delete o/r --yes"',
  'node scripts/a.mjs "git pu{s..s}h origin main"',
  'node scripts/a.mjs "g?t status"',
  'node scripts/a.mjs "?h repo delete o/r --yes"',
  'node scripts/a.mjs "[g]h repo delete o/r --yes"',
  'node scripts/a.mjs "{g,s}h -c x"',
  'node scripts/a.mjs "../bin/x* y"',
  'node scripts/a.mjs "./x* y"',
  'node scripts/a.mjs "b?sh -c x"',
], 'ask');

rows('text tools, find without -exec, node and python with a script path pass', [
  'find content -name "a b?"',
  'find content -name "a |?b"',
  'grep -rn "a |?b" content',
  'ls "a |?b"',
  'tail -n 5 "a |?b"',
  'python3 scripts/a.py "x |?y"',
  'python scripts/a.py "x |?y"',
  'node scripts/a.mjs "x |?y"',
], 'pass');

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
