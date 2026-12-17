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

const answer = (command, root = ROOT, level = 'merge', mode, tool = 'Bash') => {
  const out = run(JSON.stringify({ cwd: root, tool_name: tool, permission_mode: mode, tool_input: { command } }),
    { findRoot: () => root, readLevel: () => level, env: {} });
  return out ? JSON.parse(out).hookSpecificOutput : { permissionDecision: 'pass', permissionDecisionReason: '' };
};
const decision = (command, root, level) => answer(command, root, level).permissionDecision;
const asPush = { ask: 'ask', push: 'pass', merge: 'pass' }; // a clear push to a feature branch, by level

// the pieces of the ORIGINAL push: the folder of a cd or --git-dir, the flags, the remote and the refspec
// Only the shapes this file builds are read; any other shape is an error, never a partial reading.
const CD = /^cd (?:"([^"\s]+)"|([^\s;&"]+)) ?(?:&&|;|\n)\s*/;
const SHAPE = /^git (?:--git-dir[= ](\S+)\/\.git |-C (\S+) )?push((?: -\S+)*) (\S+)(?: (\S+))?$/;
function piecesOf(command) {
  let rest = command.replace(/^npm test && /, '');
  let cd = null;
  for (let m = CD.exec(rest); m; m = CD.exec(rest)) { cd = m[1] ?? m[2]; rest = rest.slice(m[0].length); }
  const m = SHAPE.exec(rest);
  if (!m) throw new Error(`piecesOf does not know this command shape: ${command}`);
  const [, gd, dashC, flagText, remote, refspec = ''] = m;
  const ci = refspec.indexOf(':');
  return {
    path: cd ?? gd ?? dashC ?? null,
    flags: flagText.trim() ? flagText.trim().split(' ') : [],
    remote,
    refspec,
    src: ci < 0 ? refspec : refspec.slice(0, ci),
    dst: ci < 0 ? refspec : refspec.slice(ci + 1),
  };
}
// the rewrite the reason asks for: its first backticked template, filled from the original push, with the branch the agent picks
function rewriteFrom(command, reason, branch, dyn) {
  const p = piecesOf(command);
  const template = (reason.match(/`([^`]+)`/) || [])[1];
  if (!template) return { text: command.split(dyn).join(branch), p, form: null }; // the variable form: only the word changes
  const filled = template
    .replace('<path>', p.path ?? '')
    .replace('<flags>', p.flags.join(' '))
    .replace('<remote>', p.remote)
    .replace('<src>:refs/heads/<branch>', `${p.src}:refs/heads/${branch}`)
    .replace('HEAD:refs/heads/<branch>', `HEAD:refs/heads/${branch}`)
    .replace('<branch>', dyn ? p.refspec.split(dyn).join(branch) : p.refspec)
    .replace(/ +/g, ' ');
  // a form in this repository replaces only the push: the rest of the command stays
  const text = template.startsWith('git -C') ? filled : command.slice(0, command.indexOf('git ')) + filled;
  return { text, p, form: filled };
}

// The command is sent back at every level with the form named. The rewrite built from that form keeps the push's flags,
// remote, source and destination (the agent only fills in a branch where there was none), is not sent back again, and
// gets its own decision.
function rework(command, root, { text, branch = 'feat/x', dyn, rewritten: given, expected = asPush, rewrittenRoot = root } = {}) {
  let reason = '';
  for (const level of ALL) {
    const a = answer(command, root, level);
    assert.equal(a.permissionDecision, 'deny', `${level}: ${command}`);
    assert.match(a.permissionDecisionReason, UNCLEAR, command);
    assert.match(a.permissionDecisionReason, text, command);
    assert.match(a.permissionDecisionReason, /judged by the normal rules/, command);
    assert.doesNotMatch(a.permissionDecisionReason, BLOCKED, command);
    // the cause is said once: the label already says the guard cannot resolve or see it
    assert.doesNotMatch(a.permissionDecisionReason, /so the guard cannot tell what this command will do/, command);
    assert.equal((a.permissionDecisionReason.match(/guard cannot/g) || []).length, 1, a.permissionDecisionReason);
    reason = a.permissionDecisionReason;
  }
  const { text: rewritten, p, form } = given ? { text: given, p: null, form: null } : rewriteFrom(command, reason, branch, dyn);
  if (form) {
    const q = piecesOf(rewritten);
    assert.deepEqual(q.flags, p.flags, `flags: ${rewritten}`);
    assert.equal(q.remote, p.remote, `remote: ${rewritten}`);
    if (!/HEAD:refs|<src>/.test(reason)) assert.equal(q.refspec, dyn ? p.refspec.split(dyn).join(branch) : p.refspec, `refspec: ${rewritten}`);
    else {
      if (/<src>:refs/.test(reason)) assert.equal(q.src, p.src, `source: ${rewritten}`);
      else assert.equal(q.src, 'HEAD', `source: ${rewritten}`);
      assert.equal(q.dst, `refs/heads/${branch}`, `destination: ${rewritten}`);
    }
    if (p.path) assert.equal(rewritten.startsWith(`git -C ${p.path} push `), true, rewritten);
  }
  for (const level of LEVELS) assert.equal(decision(rewritten, rewrittenRoot, level), expected[level], `${level}: ${rewritten}`);
  for (const level of ALL) assert.doesNotMatch(answer(rewritten, rewrittenRoot, level).permissionDecisionReason, UNCLEAR, `${level}: ${rewritten}`);
  return rewritten;
}
// no rework: the ask is as on main, at every level
const staysAsk = (command, root = ROOT) => {
  for (const level of ALL) {
    const a = answer(command, root, level);
    assert.equal(a.permissionDecision, 'ask', `${level}: ${command}`);
    assert.doesNotMatch(a.permissionDecisionReason, UNCLEAR, command);
  }
};
// the three rows the reviews found: it asks at the given levels, as on main
const asks = (command, root = ROOT, levels = ALL, tool = 'Bash') => {
  for (const level of levels) {
    const a = answer(command, root, level, undefined, tool);
    assert.equal(a.permissionDecision, 'ask', `${level}: ${command}`);
    assert.doesNotMatch(a.permissionDecisionReason, UNCLEAR, `${level}: ${command}`);
  }
};

const FORM_AT = /with forward slashes in the path and nothing else in the command; keep the same flags, remote and source:destination/;
const FORM_IN = /rewriting only the push and keeping the rest of the command; keep the same flags, remote and source:destination/;

test('a push after a cd elsewhere is sent back to be written as git -C <path>', { skip: skipGit }, () => {
  const other = fwd(OTHER);
  rework(`cd ${other} && git push origin feat/y`, ROOT, { text: FORM_AT, branch: 'feat/y' });
  rework(`cd ${other} && git push -u upstream feat/y`, ROOT, { text: /git -C <path> push <flags> <remote> <branch>/, branch: 'feat/y' });
  rework(`cd ${other} && git push upstream feat/y`, ROOT, { text: FORM_AT, branch: 'feat/y' });
  assert.equal(decision(`git -C ${other} push origin ${DEFAULT}`, ROOT, 'merge'), 'deny');
  assert.match(answer(`git -C ${other} push origin ${DEFAULT}`).permissionDecisionReason, BLOCKED);
});

test('a push with --git-dir is sent back to be written as git -C <path>', { skip: skipGit }, () => {
  rework(`git --git-dir=${fwd(OTHER)}/.git push origin feat/y`, ROOT, { text: FORM_AT, branch: 'feat/y' });
});

test('a push with a named source and no destination branch keeps the source', { skip: skipGit }, () => {
  const src = /<src>:refs\/heads\/<branch>/;
  rework('git push upstream feat/x:HEAD', ROOT, { text: src });
  rework('git push -u origin feat/x:', ROOT, { text: src });
  rework(`cd ${fwd(OTHER)} && git push origin feat/y:HEAD`, ROOT, { text: src, branch: 'feat/y' });
  rework(`cd ${fwd(OTHER)} && git push origin feat/a:feat/b`, ROOT, { text: /git -C <path> push <flags> <remote> <branch>/, branch: 'feat/b' });
});

test('a push with no branch, or HEAD as the source, names HEAD:refs/heads/<branch>', { skip: skipGit }, () => {
  const head = /HEAD:refs\/heads\/<branch>/;
  rework('git push origin HEAD:', ROOT, { text: head });
  rework('git push origin', DETACHED, { text: head, branch: 'feat/d' });
  rework('git push origin HEAD', DETACHED, { text: head, branch: 'feat/d' });
  rework('git push -u origin HEAD', DETACHED, { text: head, branch: 'feat/d' });
  const o = fwd(OTHER);
  rework(`cd ${o} && git push origin HEAD`, ROOT, { text: head, branch: 'feat/y' });
  rework(`cd ${o} && git push origin`, ROOT, { text: head, branch: 'feat/y' });
  rework(`git --git-dir=${o}/.git push origin HEAD`, ROOT, { text: head, branch: 'feat/y' });
  // the rewrite to the default branch is a plain block
  assert.equal(decision(`git push origin HEAD:refs/heads/${DEFAULT}`, DETACHED, 'merge'), 'deny');
  assert.match(answer(`git push origin HEAD:refs/heads/${DEFAULT}`, DETACHED).permissionDecisionReason, BLOCKED);
});

test('a push built from a variable is sent back with the branch written out, never a secret', { skip: skipGit }, () => {
  const text = /write the branch name out instead of the variable or special character, replacing only the variable and keeping the rest of the push and of the command as it is; never write out a secret/;
  rework('git push origin "$B"', ROOT, { text, dyn: '"$B"' });
  rework('git push -u origin "$B"', ROOT, { text, dyn: '"$B"' });
  rework('npm test && git push origin "$B"', ROOT, { text, dyn: '"$B"' });
  rework('git push origin feat/a%', ROOT, { text, dyn: 'feat/a%' });
  rework('git push origin HEAD^{commit}', ROOT, { text, dyn: 'HEAD^{commit}' });
  // the remote is not mentioned: it is never a variable here
  assert.doesNotMatch(answer('git push origin "$B"').permissionDecisionReason, /remote/);
  // only the variable is replaced: the source and the quotes stay
  assert.equal(rework('git push origin "feat/x:$B"', ROOT, { text, dyn: '$B' }), 'git push origin "feat/x:feat/x"');
  assert.equal(rework('git push -u upstream "feat/x:$B"', ROOT, { text, dyn: '$B' }), 'git push -u upstream "feat/x:feat/x"');
  // in another repository a variable asks
  asks(`cd ${fwd(OTHER)} && git push origin "$B"`);
  asks(`git --git-dir=${fwd(OTHER)}/.git push origin "$B"`);
  assert.equal(decision(`git push origin ${DEFAULT}`, ROOT, 'merge'), 'deny');
});

test('a push of a word that may be a tag is sent back; the rework asks below auto', { skip: skipGit }, () => {
  rework('git push origin "v$V"', ROOT, { text: /write the branch name out/, branch: 'v1.2.3', dyn: '"v$V"', expected: { ask: 'ask', push: 'ask', merge: 'ask' } });
  assert.equal(decision('git push origin v1.2.3', ROOT, 'auto'), 'pass');
});

const CHECKS = ['npm test', 'npm run test', 'npm run lint', 'npm run build', 'npm run check', 'node --test', 'node other.mjs',
  'pytest', 'cargo test', 'go test'];
test('a sed edit beside a local check is sent back to run them as two calls', { skip: MAC }, () => {
  for (const program of CHECKS) {
    rework(`sed -i 's/a/b/' x.md && ${program}`, ROOT, { text: /run the program in a call of its own, apart from the edit/,
      rewritten: "sed -i 's/a/b/' x.md", expected: { ask: 'pass', push: 'pass', merge: 'pass' } });
    for (const level of LEVELS) assert.equal(decision(program, ROOT, level), 'pass', `${level}: ${program}`);
  }
  rework("sed -i 's/a/b/' x.md; npm test; pytest", ROOT, { text: /apart from the edit/, rewritten: "sed -i 's/a/b/' x.md", expected: { ask: 'pass', push: 'pass', merge: 'pass' } });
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

// ---- round six: only a short list of known-safe shapes is sent back; everything else asks, as on main
test('shapes that are not on the list are asked: a flag, a remote or a URL that could change what the push does', { skip: skipGit }, () => {
  const o = fwd(OTHER);
  const url = '"https://x:$T@example.invalid/r.git"';
  for (const command of [
    `git push --repo=origin ${url} feat/x`,
    `git push --repo origin ${url} feat/x`,
    `git push --rep=origin ${url} feat/x`,
    `git push --repo=origin ${url}`,
    `git push --repo="$R" feat/x`,
    'git push origin --push-opt "k=$V" feat/x',
    'git push origin --receive "$V" feat/x',
    'git push origin --exe "$V" feat/x',
    'git push origin --receive-pack "$V" feat/x',
    'git -c http.extraHeader="A: $T" push origin "$B"',
    `cd ${o} && git -c http.extraHeader="A: $T" push origin "$B"`,
    `git push origin ${url}`,
    `git push ${url} "$B"`,
    `cd ../o && git push --dry-run origin feat/y`,
    `cd ../o && git push -n origin feat/y`,
    `cd ${o} && git push --dry-run origin feat/y`,
    `cd ${o} && git push -n origin feat/y`,
    `cd ${o} && git push --tags`,
    `cd ${o} && npm test && git push origin feat/y`,
    `cd ../o && npm test && git push origin feat/y`,
    `cd ${o} && git push`,
    'git push --dry-run origin "$B"',
    'git push --follow-tags origin "$B"',
    'git push --tags origin "$B"',
    'git push -o "ci.variable=K=$V" origin "$B"',
    'git push origin "$B=x"',
    'git push origin "$B@h"',
    'git push . "$B"',
    'git push ../r "$B"',
    'git push "$R" "$B"',
    'git push git@example.invalid:o/r.git "$B"',
  ]) asks(command);
  asks('git push --dry-run', DETACHED);
  asks('git push', DETACHED);
  asks('git push --dry-run origin', DETACHED);
});

test('a tag, a release or a merge beside an unclear push: the owner decides, so it is not sent back', { skip: skipGit }, () => {
  asks('git tag v1 && git push origin "$B"', ROOT, LEVELS);
  asks('git tag v1; git push origin "$B"', ROOT, ['push']);
  asks('gh release create v1 && git push origin "$B"', ROOT, LEVELS);
  asks('gh pr merge 5 && git push origin "$B"', ROOT, ['ask', 'push']);
  // a clear push beside it does not stop the send-back
  for (const level of ALL) {
    const a = answer('git push origin feat/x && git push origin "$B"', ROOT, level);
    assert.equal(a.permissionDecision, 'deny', level);
    assert.match(a.permissionDecisionReason, UNCLEAR, level);
  }
});

test('a send-back never hides a guarded file: it asks, also under bypassPermissions', { skip: skipGit }, () => {
  const o = fwd(OTHER);
  for (const file of ['.guidebook/config.json', '.claude/settings.json']) {
    for (const command of [`echo x > ${file}; git push origin "$B"`, `cd ${o} && echo x > ${file}; git push origin feat/y`]) {
      asks(command);
      const plain = answer(`echo x > ${file}`, ROOT, 'merge', 'bypassPermissions');
      for (const level of ALL) {
        const a = answer(command, ROOT, level, 'bypassPermissions');
        assert.equal(a.permissionDecision, plain.permissionDecision, `${level}: ${command}`);
        assert.equal(a.permissionDecisionReason, plain.permissionDecisionReason, `${level}: ${command}`);
        assert.doesNotMatch(a.permissionDecisionReason, UNCLEAR, command);
      }
    }
  }
});

test('a sed script is not tested as a file: a setup name in it does not stop the split', { skip: MAC }, () => {
  rework("sed -i 's/a/Makefile/' x.md && npm test", ROOT, { text: /apart from the edit/, rewritten: "sed -i 's/a/Makefile/' x.md", expected: { ask: 'pass', push: 'pass', merge: 'pass' } });
});

test('more setup files, and a trailing dot or space in any part of a name, keep the ask', { skip: MAC }, () => {
  for (const edited of ['jest.setup.js', 'jest.setup.ts', 'vitest.workspace.ts', 'tsconfig.json', 'tsconfig.build.json', '.env', '.env.local',
    'GNUmakefile', 'turbo.json', 'npm-shrinkwrap.json', 'pnpm-workspace.yaml', '.husky/pre-push', 'node_modules/x/index.js']) {
    staysAsk(`sed -i 's/a/b/' ${edited} && npm test`);
  }
  if (WIN) for (const edited of ['sub./package.json', 'sub /package.json', 'sub./.env', 'sub../tsconfig.json']) staysAsk(`sed -i 's/a/b/' "${edited}" && npm test`);
  for (const edited of ['.pnp.cjs', 'rust-toolchain', 'rust-toolchain.toml', 'x.setup.js', 'app.setup.ts']) staysAsk(`sed -i 's/a/b/' ${edited} && npm test`);
});

// ---- exact shapes only
test('another repository: only one cd and the push, nothing around it, is sent back', { skip: skipGit }, () => {
  const o = fwd(OTHER);
  for (const command of [
    '../o || git push origin feature/x',
    '../o | git push origin feature/x',
    '../o & git push origin feature/x',
    `${o} || git push origin feat/y`,
    `${o} | git push origin feat/y`,
    `${o} & git push origin feat/y`,
  ]) asks(`cd ${command}`);
  for (const command of [
    'GIT_WORK_TREE=../o git push origin feature/x',
    'git --work-tree=../o push origin feature/x',
    'cd ../o && GIT_NAMESPACE=n git push origin feat/x',
    'cd ../o && git --namespace=n push origin feat/x',
    'cd ../o && X=1 git push origin feat/x',
    'cd ../o && git push origin "feat/x:$B"',
    'cd ../o && git push origin feat/x feat/z',
    `cd ${o} && GIT_NAMESPACE=n git push origin feat/y`,
    `cd ${o} && git --namespace=n push origin feat/y`,
    `cd ${o} && X=1 git push origin feat/y`,
    `cd ${o} && git push origin "feat/y:$B"`,
    `cd ${o} && git push origin feat/y feat/z`,
    `cd ${o} && git push origin feat/y || echo no`,
    `cd ${o} && git push origin feat/y | tail -1`,
    `cd ${o} && git push origin feat/y &`,
    `cd ${o} && git push origin feat/y; echo done`,
    `cd ${o} && git push origin feat/y > /dev/null`,
    `git --git-dir=${o}/.git --work-tree=${o} push origin feat/y`,
    `git --git-dir=${o}/.git push origin feat/y feat/z`,
    `git --git-dir=${o}/.git push origin feat/y || echo no`,
    `GIT_DIR=${o}/.git git push origin feat/y`,
    `cd ${o} && cd ${o} && git push origin :`,
  ]) asks(command);
  // one cd ending in &&, ; or a newline, then the push: sent back; two cds ask, as on main
  asks(`cd ${o} && cd ${o} && git push origin feat/y`);
  asks(`cd ${o}; cd ${o}; git push origin feat/y`);
  rework(`cd ${o}; git push -u origin feat/y`, ROOT, { text: FORM_AT, branch: 'feat/y' });
  rework(`cd ${o}\ngit push origin feat/y`, ROOT, { text: FORM_AT, branch: 'feat/y' });
  rework(`cd "${o}" && git push upstream feat/y:HEAD`, ROOT, { text: /<src>:refs\/heads\/<branch>/, branch: 'feat/y' });
  rework(`git --git-dir ${o}/.git push origin feat/y`, ROOT, { text: FORM_AT, branch: 'feat/y' });
});

test('this repository: no assignment, no option, no loop, one refspec; a variable beside an unresolved destination asks', { skip: skipGit }, () => {
  for (const command of [
    'git push origin feat/a:feat/b feat/c:HEAD',
    'git push origin :',
    'git push origin feat/a "$B"',
    'git push origin "$B" "$C"',
    'for b in a b; do git push origin "$b"; done',
    'while true; do git push origin "$B"; done',
    'until false; do git push origin "$B"; done',
    'X=1 git push origin "$B"',
    'X=1; git push origin "$B"',
    'git -C . push origin "$B"',
    'git --namespace=n push origin "$B"',
    'git push origin "$A:HEAD"',
    'git push origin "$A:"',
    'git push origin "$A:@"',
  ]) asks(command);
  asks('git push origin HEAD feat/z', DETACHED);
  asks('git push origin :', DETACHED);
});

test('under bypassPermissions a dropped send-back is not brought back by the check at auto', { skip: skipGit }, () => {
  for (const command of ['git tag v1 && git push origin "$B"', 'gh pr merge 5 && git push origin "$B"']) {
    for (const level of ['ask', 'push']) {
      const a = answer(command, ROOT, level, 'bypassPermissions');
      assert.equal(a.permissionDecision, 'deny', `${level}: ${command}`);
      assert.match(a.permissionDecisionReason, /may not show a prompt/, `${level}: ${command}`);
      assert.doesNotMatch(a.permissionDecisionReason, UNCLEAR, `${level}: ${command}`);
      // the same text, without bypass, is the plain ask
      asks(command, ROOT, [level]);
    }
  }
});

test('piecesOf refuses a command shape it does not know', () => {
  assert.throws(() => piecesOf('git push origin a b'), /does not know/);
  assert.throws(() => piecesOf('echo x && git push origin a'), /does not know/);
});

test('two cds before the push ask', { skip: skipGit }, () => {
  asks('cd ../a && cd b && git push origin HEAD', DETACHED);
  asks('cd ../a && cd b && git push origin feat/y');
  asks('cd ../a; cd ../b\ngit push origin feat/y');
});

const NOT_YET = { ask: 'ask', push: 'ask', merge: 'ask' }; // a relative -C path cannot be resolved: the rewrite asks
test('in PowerShell a push in this repository is sent back as in Bash', { skip: skipGit }, () => {
  for (const [command, text, to] of [['git push origin $b', /write the branch name out instead of the variable/, ''],
    ['git push origin feat/a:HEAD', /<src>:refs\/heads\/<branch>/, 'feat/a:refs/heads/']]) {
    // the written-out push is judged by the normal rules in PowerShell too
    for (const level of LEVELS) {
      const judged = (branch) => answer(`git push origin ${to}${branch}`, ROOT, level, undefined, 'PowerShell').permissionDecision;
      assert.equal(judged('feat/x'), asPush[level], `${level}: ${command}`);
      assert.equal(judged(DEFAULT), 'deny', `${level}: ${command}`);
    }
    // under bypassPermissions the send-back reaches the agent as well
    const bypassed = answer(command, ROOT, 'push', 'bypassPermissions', 'PowerShell');
    assert.equal(bypassed.permissionDecision, 'deny', command);
    assert.match(bypassed.permissionDecisionReason, UNCLEAR, command);
    for (const level of ALL) {
      const a = answer(command, ROOT, level, undefined, 'PowerShell');
      assert.equal(a.permissionDecision, 'deny', `${level}: ${command}`);
      assert.match(a.permissionDecisionReason, UNCLEAR, command);
      assert.match(a.permissionDecisionReason, text, command);
    }
  }
  // another repository from PowerShell, an assignment and a loop still ask
  asks(`cd ${fwd(OTHER)}; git push origin feat/y`, ROOT, ALL, 'PowerShell');
  asks(`git --git-dir=${fwd(OTHER)}/.git push origin feat/y`, ROOT, ALL, 'PowerShell');
  asks("$b = 'x'; git push origin $b", ROOT, ALL, 'PowerShell');
  asks("$b='x'; git push origin $b", ROOT, ALL, 'PowerShell');
  asks('$env:B = "x"; git push origin $b', ROOT, ALL, 'PowerShell');
  asks("${b} = 'x'; git push origin $b", ROOT, ALL, 'PowerShell');
  asks("$b ??= 'x'; git push origin $b", ROOT, ALL, 'PowerShell');
  // known limits (limits.md): these are not read as an assignment or a loop
  for (const command of ["Set-Variable b 'x'; git push origin $b", "'a','b' | % { git push origin $_ }"]) {
    const a = answer(command, ROOT, 'push', undefined, 'PowerShell');
    assert.equal(a.permissionDecision, 'deny', command);
    assert.match(a.permissionDecisionReason, UNCLEAR, command);
  }
  // cd.. and cd\ are folder changes in PowerShell: the push asks
  asks('cd..; git push origin $b', ROOT, ALL, 'PowerShell');
  asks('cd..; git push origin feat/x', ROOT, ALL, 'PowerShell');
  asks('cd\\; git push origin $b', ROOT, ALL, 'PowerShell');
  asks('cd\\; git push origin feat/x', ROOT, ALL, 'PowerShell');
  asks("foreach ($b in 'a','b') { git push origin $b }", ROOT, ALL, 'PowerShell');
  asks("ForEach ($b in 'a','b') { git push origin $b }", ROOT, ALL, 'PowerShell');
});

test('a path that starts with a dash, goes back up after a folder, or holds worktrees asks', { skip: skipGit }, () => {
  const o = fwd(OTHER);
  const paths = ['-', '--', '-P', '"-P"', "'-'", 'link/..', 'a/../b', '"a/../b"', `${o}/..`, `${o}/../x`, `'${o}/..'`,
    `${o}/worktrees/x`, `${o}/Worktrees`, 'WORKTREES/a', '"a/worktrees/b"', `'${o}/WorkTrees/x'`, 'worktrees'];
  for (const p of paths) {
    asks(`cd ${p} && git push origin feat/y`);
    asks(`cd ${p}; git push origin feat/y`);
    const g = p.replace(/^(["'])(.*)\1$/, '$2');
    asks(`git --git-dir=${g}/.git push origin feat/y`);
    asks(`git --git-dir ${p} push origin feat/y`);
  }
  // a leading ../ is still sent back, quoted or not
  for (const p of ['../a', '../../a', '"../a"', "'../../a'"]) {
    rework(`cd ${p} && git push origin feat/y`, ROOT, { text: FORM_AT, branch: 'feat/y', expected: NOT_YET });
  }
  for (const p of ['../a', '../../a']) {
    rework(`git --git-dir=${p}/.git push origin feat/y`, ROOT, { text: FORM_AT, branch: 'feat/y', expected: NOT_YET });
  }
});

test('a select loop around the push asks, like for, while and until', { skip: skipGit }, () => {
  asks('select b in a b; do git push origin "$b"; done');
  asks('select b in a b; do git push origin feat/a:HEAD; done');
  // loop words inside quotes ask too
  asks('echo "for" && git push origin "$B"');
  asks("echo 'while' && git push origin feat/a:HEAD");
});

test('export, declare, += and an assignment after if are not read as assignments, so they can still be sent back', { skip: skipGit }, () => {
  for (const command of ['export B=x; git push origin "$B"', 'declare B=x; git push origin "$B"', 'B+=x; git push origin "$B"', 'if X=1 git push origin "$B"; then :; fi']) {
    const a = answer(command, ROOT, 'merge');
    assert.equal(a.permissionDecision, 'deny', command);
    assert.match(a.permissionDecisionReason, UNCLEAR, command);
  }
});
