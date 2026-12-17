// A heredoc name is at most 64 characters and ends at a word boundary, so texts of unterminated openers with huge names do not
// make the heredoc patterns backtrack for seconds. The limit is generous; the unbounded patterns take over 3 seconds for these.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { classify } from '../guard.mjs';

const R = 'C:/WORK/git/project-a';
const opts = { cwd: R, root: R, currentBranch: 'feat/x', defaultBranches: [], remoteHasBranch: true, pushConfig: {}, level: 'merge' };
const SIZE = 50000;
const FILLER = 'x\n'.repeat(SIZE / 2);
const opener = (head, length) => `${head}<<${'A'.repeat(length)}\n`;
// k unterminated openers with names of the given length, filler, and (with a run) the call that runs the written file
const text = (head, length, k, run) => (opener(head, length).repeat(k) + FILLER).slice(0, SIZE - 10) + (run ? '\nnode p.js' : '');
const SHAPES = [
  [text('cat > p.js ', 10000, 3, true), 'long names, a file written and run'],
  [text('cat > p.js ', 6000, 6, true), 'many long names, a file written and run'],
  [text('cat ', 1000, 40, false), 'names of 1000 characters in a cat'],
  [text('cat ', 10000, 3, false), 'names of 10000 characters in a cat'],
];

test('unterminated heredoc openers with long names are read in well under two seconds', () => {
  const start = performance.now();
  for (const [command] of SHAPES) assert.ok(['pass', 'ask', 'deny'].includes(classify(command, opts).decision));
  const ms = performance.now() - start;
  assert.ok(ms < 2000, `${ms.toFixed(0)} ms`);
});
