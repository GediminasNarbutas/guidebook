// GIT_SSH_COMMAND names a program, so a command that sets it asks. Exempt is only a whole Bash assignment whose complete
// value is `ssh` followed by `-o` options from an exact list (ServerAliveInterval=<number>, ServerAliveCountMax=<number>,
// ConnectTimeout=<number>, BatchMode=yes), quoted once and followed by a space, `;` or the end. Anything else asks, as
// some options run programs or weaken the host check; the case of the names is exactly as listed.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { classify } from '../guard.mjs';

const R = 'C:/WORK/git/project-a';
const opts = { cwd: R, root: R, currentBranch: 'feat/x', defaultBranches: [], remoteHasBranch: true, pushConfig: {} };
const PUSH = 'git push origin feat/x';
const at = (command, level, extra = {}) => classify(command, { ...opts, level, ...extra }).decision;

const exempt = [
  `GIT_SSH_COMMAND="ssh -o ServerAliveInterval=30" ${PUSH}`,
  `GIT_SSH_COMMAND="ssh -o ServerAliveCountMax=3" ${PUSH}`,
  `GIT_SSH_COMMAND="ssh -o ConnectTimeout=5" ${PUSH}`,
  `GIT_SSH_COMMAND="ssh -o BatchMode=yes" ${PUSH}`,
  `GIT_SSH_COMMAND='ssh -o BatchMode=yes' ${PUSH}`,
  `GIT_SSH_COMMAND="ssh -o BatchMode=yes -o ConnectTimeout=5" ${PUSH}`,
  `GIT_SSH_COMMAND="ssh -o ServerAliveInterval=15 -o ServerAliveCountMax=4 -o ConnectTimeout=10 -o BatchMode=yes" ${PUSH}`,
  `GIT_SSH_COMMAND="ssh -o BatchMode=yes"; ${PUSH}`,
  `export GIT_SSH_COMMAND="ssh -o BatchMode=yes"; ${PUSH}`,
  `GIT_SSH_COMMAND="ssh -o BatchMode=yes" git fetch origin`,
  `npm test && GIT_SSH_COMMAND="ssh -o BatchMode=yes" ${PUSH}`,
];
for (const command of exempt) {
  test(`passes like the plain push: ${command}`, () => {
    assert.equal(at(command, 'push'), 'pass');
    assert.equal(at(command, 'ask'), command.includes('fetch') ? 'pass' : 'ask');
  });
}

const asks = [
  `GIT_SSH_COMMAND="ssh -o ProxyCommand=x" ${PUSH}`,
  `GIT_SSH_COMMAND="ssh -o StrictHostKeyChecking=no" ${PUSH}`,
  `GIT_SSH_COMMAND="ssh -o BatchMode=yes -o StrictHostKeyChecking=no" ${PUSH}`,
  `GIT_SSH_COMMAND="ssh -o BatchMode=yes -o ProxyCommand=x" ${PUSH}`,
  `GIT_SSH_COMMAND="ssh -F cfg -o BatchMode=yes" ${PUSH}`,
  `GIT_SSH_COMMAND="ssh -i key -o BatchMode=yes" ${PUSH}`,
  `GIT_SSH_COMMAND="/usr/bin/ssh -o BatchMode=yes" ${PUSH}`,
  `GIT_SSH_COMMAND="ssh host" ${PUSH}`,
  `GIT_SSH_COMMAND="ssh -o BatchMode=yes host" ${PUSH}`,
  `GIT_SSH_COMMAND=ssh ${PUSH}`,
  `GIT_SSH_COMMAND="ssh" ${PUSH}`,
  `GIT_SSH_COMMAND="ssh -o ConnectTimeout=$T" ${PUSH}`,
  `GIT_SSH_COMMAND="ssh -o ConnectTimeout=5$(id)" ${PUSH}`,
  `GIT_SSH_COMMAND="ssh -o ConnectTimeout=5x" ${PUSH}`,
  `GIT_SSH_COMMAND="ssh -o ConnectTimeout=" ${PUSH}`,
  `GIT_SSH_COMMAND="ssh -o BatchMode=no" ${PUSH}`,
  `GIT_SSH_COMMAND="ssh -o batchmode=yes" ${PUSH}`,
  `GIT_SSH_COMMAND="ssh -o BATCHMODE=yes" ${PUSH}`,
  `GIT_SSH_COMMAND="SSH -o BatchMode=yes" ${PUSH}`,
  `GIT_SSH_COMMAND="ssh -oBatchMode=yes" ${PUSH}`,
  `git_ssh_command="ssh -o BatchMode=yes" ${PUSH}`,
  `GIT_SSH_COMMAND="ssh -o BatchMode=yes"" -o ProxyCommand=x" ${PUSH}`,
  `GIT_SSH_COMMAND="ssh -o BatchMode=yes"x ${PUSH}`,
  `GIT_SSH_COMMAND="ssh -o BatchMode=yes" GIT_SSH_COMMAND="ssh -o ProxyCommand=x" ${PUSH}`,
  `GIT_SSH_COMMAND="ssh -o ProxyCommand=x" GIT_SSH_COMMAND="ssh -o BatchMode=yes" ${PUSH}`,
  `GIT_SSH_COMMAND="ssh -o BatchMode=yes" GIT_ASKPASS=./x ${PUSH}`,
  `GIT_SSH_COMMAND="ssh -o BatchMode=yes" GIT_SSH=./x ${PUSH}`,
  `GIT_SSH_COMMAND="ssh -o BatchMode=yes" git -c core.sshCommand=./x push origin feat/x`,
  `GIT_SSH_COMMAND="ssh -o BatchMode=yes"\n${PUSH}\nGIT_SSH_COMMAND="ssh -o ProxyCommand=x" ${PUSH}`,
];
for (const command of asks) {
  test(`still asks at every level: ${JSON.stringify(command)}`, () => {
    for (const level of ['ask', 'push', 'merge', 'auto']) assert.notEqual(at(command, level), 'pass', level);
  });
}

test('PowerShell $env: stays asked', () => {
  for (const command of [
    `$env:GIT_SSH_COMMAND = "ssh -o BatchMode=yes"; ${PUSH}`,
    `$env:GIT_SSH_COMMAND="ssh -o BatchMode=yes"; ${PUSH}`,
    `GIT_SSH_COMMAND="ssh -o BatchMode=yes" ${PUSH}`,
  ]) {
    for (const level of ['ask', 'push', 'merge', 'auto']) assert.notEqual(at(command, level, { resplit: true }), 'pass', `${level}: ${command}`);
  }
});
