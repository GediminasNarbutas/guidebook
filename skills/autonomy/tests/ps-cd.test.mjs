// PowerShell reads `cd..`, `cd\`, `cd/`, `cd~` and a bare drive word such as `D:` as a change of folder. A push after one
// is in a folder the guard cannot see, so it asks at every level (PowerShell has no send-back form for it). `cd\` before
// a newline is joined to the next word by the Bash split, so the PowerShell split has to catch it. Bash decisions stay.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { classify } from '../guard.mjs';

const R = 'C:/WORK/git/project-a';
const opts = { cwd: R, root: R, currentBranch: 'feat/x', defaultBranches: [], remoteHasBranch: true, pushConfig: {} };
const LEVELS = ['ask', 'push', 'merge', 'auto'];
const PUSH = 'git push origin feat/x';

const folderChanges = [
  `cd..; ${PUSH}`,
  `cd.. && ${PUSH}`,
  `cd\\; ${PUSH}`,
  `cd\\\n${PUSH}`,
  `cd\\\r\n${PUSH}`,
  `cd/; ${PUSH}`,
  `cd~; ${PUSH}`,
  `D:; ${PUSH}`,
  `d:\n${PUSH}`,
  `cd..\\sub; ${PUSH}`,
  `Pop-Location; ${PUSH}`,
  `pop-location\n${PUSH}`,
];
for (const command of folderChanges) {
  for (const level of LEVELS) {
    test(`PowerShell asks after a folder change at ${level}: ${JSON.stringify(command)}`, () => {
      const d = classify(command, { ...opts, level, resplit: true });
      assert.equal(d.decision, 'ask');
      assert.equal(d.rework, false);
    });
  }
}

test('Bash decisions do not change: cd.. is no folder change there', () => {
  for (const command of [`cd..; ${PUSH}`, `D:; ${PUSH}`]) {
    assert.equal(classify(command, { ...opts, level: 'push' }).decision, 'pass', command);
    assert.equal(classify(command, { ...opts, level: 'ask' }).decision, 'ask', command);
  }
});

test('PowerShell words that only look like a folder change stay plain', () => {
  for (const command of [`cdx; ${PUSH}`, `echo D:; ${PUSH}`, `echo cd..; ${PUSH}`]) {
    assert.equal(classify(command, { ...opts, level: 'push', resplit: true }).decision, 'pass', command);
  }
});

test('a force-push behind a PowerShell folder change stays blocked', () => {
  const d = classify(`cd..; git push --for` + `ce origin feat/x`, { ...opts, level: 'auto', resplit: true });
  assert.equal(d.decision, 'deny');
});
