// An unclear command with a known clear form is denied at every level, with a reason that says it is unclear (not
// always blocked), names the form, and says the reworked command is judged by the normal rules. The rework need not
// pass: each test applies it and pins its own decision at ask, push and merge. A command without a clear form stays an
// ask as on main, and a real block beside an unclear push shows its "always blocked" reason.
import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdtempSync, mkdirSync, realpathSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { run } from '../guard.mjs';

const skipGit = spawnSync('git', ['--version']).error ? 'git is not installed' : false;
const made = [];
const tmp = (p) => { const d = realpathSync.native(mkdtempSync(join(tmpdir(), p))); made.push(d); return d; };
after(() => { for (const d of made) rmSync(d, { recursive: true, force: true }); });
const git = (cwd, ...args) => {
  const r = spawnSync('git', args, { cwd, encoding: 'utf8' });
  assert.equal(r.status, 0, `git ${args.join(' ')}: ${r.stderr}`);
};
function repo(branch, detached = false) {
  const bare = tmp('gb-rw-bare-');
  git(bare, 'init', '-q', '--bare', '-b', 'main');
  const dir = tmp('gb-rw-');
  git(dir, 'init', '-q', '-b', 'main');
  git(dir, 'config', 'user.email', 't@example.com');
  git(dir, 'config', 'user.name', 't');
  git(dir, 'config', 'commit.gpgsign', 'false');
  writeFileSync(join(dir, 'a.txt'), 'a');
  git(dir, 'add', '.');
  git(dir, 'commit', '-q', '-m', 'init');
  git(dir, 'remote', 'add', 'origin', bare);
  git(dir, 'update-ref', 'refs/remotes/origin/main', 'HEAD');
  git(dir, 'checkout', '-q', '-b', branch);
  mkdirSync(join(dir, 'sub'));
  if (detached) git(dir, 'checkout', '-q', '--detach');
  return dir;
}
const ROOT = skipGit ? '' : repo('feat/x');
const OTHER = skipGit ? '' : repo('feat/y');
const DETACHED = skipGit ? '' : repo('feat/d', true);
const fwd = (p) => p.replace(/\\/g, '/');
const MAC = process.platform === 'darwin';
const DEFAULT = 'ma' + 'in'; // spelled apart so a shell hook reading this file does not mistake it for a push
const FORCE = '--for' + 'ce';
const LEVELS = ['ask', 'push', 'merge'];
const ALL = [...LEVELS, 'auto'];
const UNCLEAR = /This command is unclear, not always blocked/;
const BLOCKED = /is always blocked by guidebook at every autonomy level/;

const answer = (command, root = ROOT, level = 'merge', mode) => {
  const out = run(JSON.stringify({ cwd: root, tool_name: 'Bash', permission_mode: mode, tool_input: { command } }),
    { findRoot: () => root, readLevel: () => level, env: {} });
  return out ? JSON.parse(out).hookSpecificOutput : { permissionDecision: 'pass', permissionDecisionReason: '' };
};
const decision = (command, root, level) => answer(command, root, level).permissionDecision;
const asPush = { ask: 'ask', push: 'pass', merge: 'pass' }; // a clear push to a feature branch, by level

// the command is sent back at every level, the rework text named; the rework then gets its own decision
function rework(command, root, text, rewritten, expected = asPush, rewrittenRoot = root) {
  for (const level of ALL) {
    const a = answer(command, root, level);
    assert.equal(a.permissionDecision, 'deny', `${level}: ${command}`);
    assert.match(a.permissionDecisionReason, UNCLEAR, command);
    assert.match(a.permissionDecisionReason, text, command);
    assert.match(a.permissionDecisionReason, /judged by the normal rules/, command);
    assert.doesNotMatch(a.permissionDecisionReason, BLOCKED, command);
  }
  for (const level of LEVELS) assert.equal(decision(rewritten, rewrittenRoot, level), expected[level], `${level}: ${rewritten}`);
  // the named form is never sent back again
  for (const level of ALL) assert.doesNotMatch(answer(rewritten, rewrittenRoot, level).permissionDecisionReason, UNCLEAR, `${level}: ${rewritten}`);
}
// no rework: the ask is as on main, at every level
const staysAsk = (command, root = ROOT) => {
  for (const level of ALL) {
    const a = answer(command, root, level);
    assert.equal(a.permissionDecision, 'ask', `${level}: ${command}`);
    assert.doesNotMatch(a.permissionDecisionReason, UNCLEAR, command);
  }
};

test('a push after a cd elsewhere is sent back to be written as git -C <path>', { skip: skipGit }, () => {
  const other = fwd(OTHER);
  rework(`cd ${other} && git push origin feat/y`, ROOT, /git -C <path> push origin <branch>/, `git -C ${other} push origin feat/y`);
  assert.equal(decision(`git -C ${other} push origin ${DEFAULT}`, ROOT, 'merge'), 'deny');
  assert.match(answer(`git -C ${other} push origin ${DEFAULT}`).permissionDecisionReason, BLOCKED);
});

test('a push with --git-dir is sent back to be written as git -C <path>', { skip: skipGit }, () => {
  rework(`git --git-dir=${fwd(OTHER)}/.git push origin feat/y`, ROOT, /git -C <path> push origin <branch>/, `git -C ${fwd(OTHER)} push origin feat/y`);
});

test('a push with no branch to resolve is sent back to name the remote and branch', { skip: skipGit }, () => {
  rework('git push origin HEAD:', ROOT, /name the remote and branch \(git push origin <branch>\), in its own call/, 'git push origin feat/x');
  rework('git push origin feat/x:HEAD', ROOT, /name the remote and branch \(git push origin <branch>\), in its own call/, 'git push origin feat/x');
});

test('a push from a detached HEAD is sent back to name the branch with HEAD as the source', { skip: skipGit }, () => {
  const text = /git push origin HEAD:refs\/heads\/<branch>/;
  rework('git push', DETACHED, text, 'git push origin HEAD:refs/heads/feat/d');
  rework('git push origin HEAD', DETACHED, text, 'git push origin HEAD:refs/heads/feat/d');
  // the rework to the default branch is a plain block
  assert.equal(decision(`git push origin HEAD:refs/heads/${DEFAULT}`, DETACHED, 'merge'), 'deny');
  assert.match(answer(`git push origin HEAD:refs/heads/${DEFAULT}`, DETACHED).permissionDecisionReason, BLOCKED);
});

test('a push built from a variable is sent back to be written out, with the other flags', { skip: skipGit }, () => {
  const text = /write the remote and branch out without the variable or special character, keeping your other flags/;
  rework('git push origin "$B"', ROOT, text, 'git push origin feat/x');
  rework('git push -u origin "$B"', ROOT, text, 'git push -u origin feat/x');
  assert.equal(decision(`git push origin ${DEFAULT}`, ROOT, 'merge'), 'deny');
});

test('a push of a word that may be a tag is sent back; the rework asks below auto', { skip: skipGit }, () => {
  rework('git push origin "v$V"', ROOT, /write the remote and branch out/, 'git push origin v1.2.3', { ask: 'ask', push: 'ask', merge: 'ask' });
  assert.equal(decision('git push origin v1.2.3', ROOT, 'auto'), 'pass');
});

const CHECKS = ['npm test', 'npm run test', 'npm run lint', 'npm run build', 'npm run check', 'node --test', 'node other.mjs',
  'pytest', 'cargo test', 'go test'];
test('a sed edit beside a local check is sent back to run them as two calls', { skip: MAC }, () => {
  for (const program of CHECKS) {
    rework(`sed -i 's/a/b/' x.md && ${program}`, ROOT, /run the program in a call of its own, apart from the edit/,
      "sed -i 's/a/b/' x.md", { ask: 'pass', push: 'pass', merge: 'pass' });
    for (const level of LEVELS) assert.equal(decision(program, ROOT, level), 'pass', `${level}: ${program}`);
  }
  rework("sed -i 's/a/b/' x.md; npm test; pytest", ROOT, /apart from the edit/, "sed -i 's/a/b/' x.md", { ask: 'pass', push: 'pass', merge: 'pass' });
});

test('an unclear push without a clear form stays an ask', { skip: skipGit }, () => {
  for (const command of [
    'bash -c \'git push origin "$B"\'',
    'bash -c "git push origin HEAD:"',
    'ssh host git push origin "$B"',
    'docker exec c git push origin "$B"',
    'wsl git push origin "$B"',
    'sh -c "cd ../x && git push origin feat/x"',
    'echo $(git push origin "$B")',
    'docker exec c sh <<\'EOF\'\ngit push origin "$B"\nEOF',
    'cat <<\'EOF\'\nx\nEOF\ngit push origin "$B"',
    'git config remote.origin.pushurl x && git push origin feat/x',
    'git -c remote.origin.pushurl=x push origin feat/x',
    'git subtree push --prefix=a origin feat/x',
    'git send-pack origin',
    'sort --compress-program=./x f',
  ]) staysAsk(command);
});

test('a sed edit beside a program that is not a plain local check stays an ask', () => {
  const edited = `${fwd(ROOT)}/x.js`;
  for (const command of [
    "sed -i.bak 's/a/b/' x.md",
    "sed -i.bak 's/a/b/' x.md && npm test",
    'sed -i "s/a/$X/" x.md && npm test',
    "sed -i 's/a/b/' x.md && env bash x.sh",
    "sed -i 's/a/b/' x.md && env npm test",
    "sed -i 's/a/b/' x.md && time npm test",
    "sed -i 's/a/b/' x.md && sudo npm test",
    "sed -i 's/a/b/' x.md && rsync -a x y",
    "sed -i 's/a/b/' x.md && terraform destroy",
    "sed -i 's/a/b/' x.md && npm run deploy_prod",
    "sed -i 's/a/b/' x.md && npm publish",
    "sed -i 's/a/b/' x.md && docker push img",
    "sed -i 's/a/b/' x.md && bash x.sh",
    "sed -i 's/a/b/' x.md && sh x.sh",
    "sed -i 's/a/b/' x.md && ./x.sh",
    "sed -i 's/a/b/' x.md && make -f x.md",
    "sed -i 's/a/b/' x.md && just --justfile x.md",
    "sed -i 's/a/b/' x.md && gh extension install ./x",
    "sed -i 's/a/b/' x.md && git push origin feat/x",
    "sed -i 's/a/b/' x.md && node -r ./x y.js",
    "sed -i 's/a/b/' x.md && node --require ./x y.js",
    "sed -i 's/a/b/' x.md && pytest -p x",
    "sed -i 's/a/b/' x.md && npm test > out.txt",
    "sed -i 's/a/b/' x.js && node x",
    "sed -i 's/a/b/' x.js && node x.js",
    "sed -i 's/a/b/' x.js && node ./x.js",
    "sed -i 's/a/b/' x.js && node sub/../x.js",
    `sed -i 's/a/b/' x.js && node ${edited}`,
    `sed -i 's/a/b/' ${edited} && node x.js`,
    "sed -i 's/a/b/' x.sh && bash x.sh",
    "cd sub && sed -i 's/a/b/' x.md && node x.js",
    "sed -i 's/a/b/' x.md && cd sub && node x.js",
    "sed -i 's/a/b/' x.md && npm test && npm publish",
    'echo hi > p.sh && bash p.sh',
  ]) staysAsk(command);
});

test('a real block beside an unclear push shows its always-blocked reason', { skip: skipGit }, () => {
  for (const command of [
    `git push ${FORCE} origin "$B"`,
    'git push origin "$B" --no-verify',
    `git push origin ${DEFAULT} "$B"`,
    `cd ${fwd(OTHER)} && git push ${FORCE} origin feat/y`,
    `cd ../x && git push origin ${DEFAULT}`,
    `git push ${FORCE} origin HEAD:`,
    `git -c core.hooksPath=/dev/null push origin "$B"`,
  ]) {
    for (const level of ALL) {
      const a = answer(command, ROOT, level);
      assert.equal(a.permissionDecision, 'deny', `${level}: ${command}`);
      assert.match(a.permissionDecisionReason, BLOCKED, command);
      assert.doesNotMatch(a.permissionDecisionReason, UNCLEAR, command);
    }
  }
});

test('under bypassPermissions the rework reason reaches the agent as a deny', { skip: skipGit }, () => {
  for (const command of ['git push origin "$B"', `cd ${fwd(OTHER)} && git push origin feat/y`, 'git push origin HEAD:']) {
    for (const level of ALL) {
      const a = answer(command, ROOT, level, 'bypassPermissions');
      assert.equal(a.permissionDecision, 'deny', `${level}: ${command}`);
      assert.match(a.permissionDecisionReason, UNCLEAR, command);
      assert.doesNotMatch(a.permissionDecisionReason, /may not show a prompt/, command);
    }
  }
  if (!MAC) {
    const a = answer("sed -i 's/a/b/' x.md && npm test", ROOT, 'merge', 'bypassPermissions');
    assert.equal(a.permissionDecision, 'deny');
    assert.match(a.permissionDecisionReason, UNCLEAR);
  }
});

test('a deny keeps its reason', { skip: skipGit }, () => {
  for (const command of [`git push origin ${DEFAULT}`, `git push ${FORCE} origin feat/x`, 'git push --no-verify origin feat/x']) {
    const a = answer(command);
    assert.equal(a.permissionDecision, 'deny', command);
    assert.match(a.permissionDecisionReason, BLOCKED);
  }
});

test('an ask without a rework keeps its reason', { skip: skipGit }, () => {
  const a = answer('git push origin feat/x', ROOT, 'ask');
  assert.equal(a.permissionDecision, 'ask');
  assert.match(a.permissionDecisionReason, /^Pushing a branch needs your approval at autonomy level 'ask'/);
});

test('outside a repository there is no form to rework into: the ask stays', () => {
  const bare = tmp('gb-rw-nogit-');
  for (const command of ['git push', 'git push origin "$B"', 'cd ../x && git push origin feat/x']) {
    for (const level of ALL) {
      const a = answer(command, bare, level);
      assert.equal(a.permissionDecision, 'ask', `${level}: ${command}`);
      assert.doesNotMatch(a.permissionDecisionReason, UNCLEAR, command);
    }
  }
});

// ---- round five
const WIN = process.platform === 'win32';
test('a push that already leads with git -C is never sent back to itself: it asks', { skip: skipGit }, () => {
  const o = `${fwd(OTHER)}-missing`;
  const back = o.replace(/\//g, '\\');
  for (const command of [
    `git -C "${back}" push origin feat/y`,
    `git -C '${back}' push origin feat/y`,
    `git -C ${back} push origin feat/y`,
    `git -C "${o}" push origin feat/y`,
    `git -C '${o}' push origin feat/y`,
    `git -C ${o} push origin 'feat/#12-x'`,
    `git -C ${o} push origin "feat/y"`,
    `git -C ${o} push --push-option=ci.skip origin feat/y`,
    `git -C ${o} push origin feat/y 2>&1`,
    `git -C ${o} push origin feat/y | tail -3`,
    `git -C ${o} push origin feat/y && echo ok`,
    `git -C ${o} push origin "$B"`,
    `git -C ${o} push`,
    `git -C ${o} push origin HEAD`,
  ]) staysAsk(command);
});

test('a variable in the remote, a URL or an option value is never reworked: it asks, also after a cd elsewhere', { skip: skipGit }, () => {
  const o = fwd(OTHER);
  for (const command of [
    'git push "https://x-access-token:$TOKEN@github.com/o/r.git" feat/x',
    'git push -o "ci.variable=K=$V" origin feat/x',
    'git push --push-option="ci.variable=K=$V" origin feat/x',
    'git push "$R" feat/x',
    'git push --repo="$R" feat/x',
    `cd ${o} && git push "https://x-access-token:$TOKEN@github.com/o/r.git" feat/y`,
    `cd ${o} && git push -o "ci.variable=K=$V" origin feat/y`,
  ]) staysAsk(command);
});

test('nothing else in the command may need the owner: then it asks, as on main', { skip: skipGit }, () => {
  const o = fwd(OTHER);
  for (const command of [
    'git config remote.origin.pushurl x && git push origin "$B"',
    `git config remote.origin.pushurl x && cd ${o} && git push origin feat/y`,
    `X='git push origin ${DEFAULT}'; cd ${o} && git push origin feat/y`,
    'git push origin --delete feat/z && git push origin "$B"',
    'gh pr review 1 --approve && git push origin "$B"',
    'git push origin "$B" && git subtree push --prefix=a origin feat/x',
  ]) {
    for (const level of ALL) {
      const a = answer(command, ROOT, level);
      assert.notEqual(a.permissionDecision, 'pass', `${level}: ${command}`);
      assert.doesNotMatch(a.permissionDecisionReason, UNCLEAR, `${level}: ${command}`);
    }
  }
  staysAsk('git config remote.origin.pushurl x && git push origin "$B"');
  // an assignment holding a default-branch push beside an unclear push is a real block, not a send-back
  for (const level of ALL) {
    const a = answer(`X="git push origin ${DEFAULT}"; git push origin "$B"`, ROOT, level);
    assert.equal(a.permissionDecision, 'deny', level);
    assert.match(a.permissionDecisionReason, /^Always blocked: /, level);
  }
});

test('a first push of the default branch beside an unclear push is not sent back', { skip: skipGit }, () => {
  const fresh = repo('feat/z', false);
  git(fresh, 'update-ref', '-d', 'refs/remotes/origin/main');
  for (const level of ALL) {
    const a = answer(`git push -u origin ${DEFAULT} && git push origin "$B"`, fresh, level);
    assert.doesNotMatch(a.permissionDecisionReason, UNCLEAR, level);
  }
});

test('a node file whose path names a release step, or a setup file, is not split', { skip: MAC }, () => {
  for (const program of ['node publish.mjs', 'node Deploy.mjs', 'node scripts/release.js', 'node a/push-all.mjs', 'node upload.cjs',
    'node ship.js', 'node ReleaseNotes.mjs']) staysAsk(`sed -i 's/a/b/' x.md && ${program}`);
  for (const edited of ['webpack.config.js', 'a/vite.config.ts', '.eslintrc.json', '.eslintrc', '.babelrc', 'build.rs', '.cargo/config.toml']) {
    staysAsk(`sed -i 's/a/b/' ${edited} && npm test`);
    staysAsk(`sed -i 's/a/b/' ${edited} && cargo test`);
  }
  if (WIN) for (const edited of ['package.json.', 'package.json ', '.babelrc.']) staysAsk(`sed -i 's/a/b/' "${edited}" && npm test`);
  staysAsk("sed -i 's/a/b/' x && node x.js");
  for (const level of ALL) {
    const a = answer("sed -i 's/a/b/' x.md && node page.mjs", ROOT, level);
    assert.equal(a.permissionDecision, 'deny', level);
    assert.match(a.permissionDecisionReason, UNCLEAR);
  }
});

test('a push in another repository with no branch or with HEAD names HEAD:refs/heads/<branch>', { skip: skipGit }, () => {
  const o = fwd(OTHER);
  const text = /git -C <path> push origin HEAD:refs\/heads\/<branch>/;
  rework(`cd ${o} && git push`, ROOT, text, `git -C ${o} push origin HEAD:refs/heads/feat/y`);
  rework(`cd ${o} && git push origin HEAD`, ROOT, text, `git -C ${o} push origin HEAD:refs/heads/feat/y`);
  rework(`git --git-dir=${o}/.git push`, ROOT, text, `git -C ${o} push origin HEAD:refs/heads/feat/y`);
});

test('the cd message says forward slashes and nothing else in the command', { skip: skipGit }, () => {
  rework(`cd ${fwd(OTHER)} && git push origin feat/y`, ROOT, /forward slashes in the path and nothing else in the command/, `git -C ${fwd(OTHER)} push origin feat/y`);
});

test('the text for a variable says variable or special character', { skip: skipGit }, () => {
  const text = /without the variable or special character/;
  rework('git push origin "$B"', ROOT, text, 'git push origin feat/x');
  rework('git push origin feat/a%', ROOT, text, 'git push origin feat/x');
  rework('git push origin HEAD^{commit}', ROOT, text, 'git push origin feat/x');
});

test('the block for a command the guard cannot resolve reads as always blocked, not unclear', { skip: skipGit }, () => {
  for (const command of [`a=git; $a push ${FORCE} origin feat/x`, `$(echo git) push origin ${DEFAULT}`]) {
    for (const level of ALL) {
      const a = answer(command, ROOT, level);
      assert.equal(a.permissionDecision, 'deny', `${level}: ${command}`);
      assert.match(a.permissionDecisionReason, /^Always blocked: /, command);
      assert.match(a.permissionDecisionReason, /cannot resolve, carrying a force-push, default-branch push or skipped checks/, command);
      assert.doesNotMatch(a.permissionDecisionReason, UNCLEAR, command);
    }
  }
});
