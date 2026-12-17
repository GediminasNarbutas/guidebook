// In Bash, `timeout <number>[smhd]` in front of a text that is exactly `git -C <path> push ...` is judged as the same
// command without `timeout`: same decision at every level, a default-branch push, force-push and --no-verify stay
// denied. A timeout option, another wrapper, PowerShell or anything else in the text is left as it is (asked).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { classify } from '../guard.mjs';

const R = 'C:/WORK/git/project-a';
const P = 'C:/WORK/git/project-b';
const opts = { cwd: R, root: R, currentBranch: 'feat/x', defaultBranches: [], remoteHasBranch: true, pushConfig: {} };
const LEVELS = ['ask', 'push', 'merge', 'auto'];
const FORCE = '--for' + 'ce';
const DEFAULT = 'ma' + 'in';
const at = (command, level, extra = {}) => classify(command, { ...opts, level, ...extra }).decision;

const pushes = [
  `git -C ${P} push origin feat/y`,
  `git -C ${P} push -u origin feat/y`,
  `git -C ${P} push origin ${DEFAULT}`,
  `git -C ${P} push ${FORCE} origin feat/y`,
  `git -C ${P} push --no-verify origin feat/y`,
  `git -C ${P} push --tags`,
  `git -C ${P} push origin HEAD`,
  `git -C ${P} push origin :feat/y`,
  `git -C ${P} push origin "$B"`,
];
for (const push of pushes) {
  for (const prefix of ['timeout 60 ', 'timeout 60s ', 'timeout 2h ', 'timeout 1.5m ', 'timeout 3d ']) {
    test(`${prefix}${push} is judged as without timeout`, () => {
      for (const level of LEVELS) assert.equal(at(prefix + push, level), at(push, level), `${level}`);
    });
  }
}

test('the same push without timeout passes at push, so the timeout form passes there too', () => {
  assert.equal(at(`timeout 60 git -C ${P} push origin feat/y`, 'push'), 'pass');
  assert.equal(at(`timeout 60 git -C ${P} push origin feat/y`, 'ask'), 'ask');
});

test('a default-branch push, a force-push and --no-verify behind timeout stay denied', () => {
  for (const push of [`git -C ${P} push origin ${DEFAULT}`, `git -C ${P} push ${FORCE} origin feat/y`, `git -C ${P} push --no-verify origin feat/y`]) {
    for (const level of LEVELS) assert.equal(at(`timeout 60 ${push}`, level), 'deny', `${level}: ${push}`);
  }
});

// everything else keeps asking, as before
const stays = [
  `timeout -k 5 60 git -C ${P} push origin feat/y`,
  `timeout --signal=KILL 60 git -C ${P} push origin feat/y`,
  `timeout -s KILL 60 git -C ${P} push origin feat/y`,
  `env timeout 60 git -C ${P} push origin feat/y`,
  `nohup timeout 60 git -C ${P} push origin feat/y`,
  `nice timeout 60 git -C ${P} push origin feat/y`,
  `sudo timeout 60 git -C ${P} push origin feat/y`,
  `timeout 60 env git -C ${P} push origin feat/y`,
  `timeout 60 git -C ${P} push origin feat/y && echo ok`,
  `echo hi; timeout 60 git -C ${P} push origin feat/y`,
  `timeout 60 git -C ${P} push origin feat/y | cat`,
  `timeout 60 git -C ${P} push origin feat/y > out.txt`,
  `timeout 60 git -C ${P} -c core.sshCommand=x push origin feat/y`,
  `timeout 60x git -C ${P} push origin feat/y`,
  `timeout git -C ${P} push origin feat/y`,
];
for (const command of stays) {
  test(`stays asked at every level: ${command}`, () => {
    for (const level of LEVELS) assert.equal(at(command, level), 'ask', level);
  });
}

test('PowerShell keeps asking', () => {
  for (const level of LEVELS) assert.equal(at(`timeout 60 git -C ${P} push origin feat/y`, level, { resplit: true }), 'ask', level);
});
