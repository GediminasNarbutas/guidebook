// First push of a default branch from a repository other than the session's project:
// the remote check runs in the target repository, reached only through a literal `git -C <path>`;
// any cd keeps the push unresolved (deny).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdtempSync, writeFileSync, rmSync, realpathSync, mkdirSync, symlinkSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const GUARD = join(dirname(fileURLToPath(import.meta.url)), '..', 'guard.mjs');
const skipGit = spawnSync('git', ['--version']).error ? 'git is not installed' : false;
const made = [];
const tmp = (p) => { const d = realpathSync.native(mkdtempSync(join(tmpdir(), p))); made.push(d); return d; };
test.after(() => { for (const d of made) rmSync(d, { recursive: true, force: true }); });

function git(cwd, ...args) {
  const r = spawnSync('git', args, { cwd, encoding: 'utf8' });
  assert.equal(r.status, 0, `git ${args.join(' ')}: ${r.stderr}`);
}
function repo(dir, bare, branch = 'main') {
  git(dir, 'init', '-q', '-b', branch);
  git(dir, 'config', 'user.email', 't@example.com');
  git(dir, 'config', 'user.name', 't');
  git(dir, 'config', 'commit.gpgsign', 'false');
  writeFileSync(join(dir, 'a.txt'), 'a');
  git(dir, 'add', '.');
  git(dir, 'commit', '-q', '-m', 'init');
  git(dir, 'remote', 'add', 'origin', bare);
  return dir;
}
// the owner's grant on this clone: without it a level above ask reads as ask
function grant(project) {
  mkdirSync(join(project, '.git', 'guidebook'), { recursive: true });
  writeFileSync(join(project, '.git', 'guidebook', 'trust.json'), '{"autonomy":"merge"}');
}
delete process.env.CLAUDE_PROJECT_DIR;
const fwd = (p) => p.replace(/\\/g, '/');
// a project (session cwd) and a foreign repository with an empty bare remote
function setup() {
  const bare = tmp('gb-bare-');
  git(bare, 'init', '-q', '--bare', '-b', 'main');
  const project = repo(tmp('gb-proj-'), bare);
  git(project, 'update-ref', 'refs/remotes/origin/main', 'HEAD'); // project already has main
  const other = repo(tmp('gb-other-'), bare);
  return { project, other };
}
function decide(command, cwd) {
  const r = spawnSync(process.execPath, [GUARD], {
    input: JSON.stringify({ cwd, hook_event_name: 'PreToolUse', tool_name: 'Bash', tool_input: { command } }),
    encoding: 'utf8',
  });
  assert.equal(r.status, 0, r.stderr);
  return r.stdout === '' ? 'pass' : JSON.parse(r.stdout).hookSpecificOutput.permissionDecision;
}

test('foreign repo: first push of main asks with -C; a cd denies', { skip: skipGit }, () => {
  const { project, other } = setup();
  const o = fwd(other);
  assert.equal(decide(`git -C ${o} push -u origin main`, project), 'ask');
  assert.equal(decide(`git -C "${o}" push -u origin main`, project), 'ask');
  assert.equal(decide(`cd ${o} && git push -u origin main`, project), 'deny');
  assert.equal(decide(`pushd ${o} && git push -u origin main`, project), 'deny');
});

test('foreign repo: a remote that already has the branch stays deny', { skip: skipGit }, () => {
  const { project, other } = setup();
  git(other, 'push', '-q', 'origin', 'main'); // creates refs/remotes/origin/main in other
  const o = fwd(other);
  assert.equal(decide(`git -C ${o} push origin main`, project), 'deny');
  assert.equal(decide(`cd ${o} && git push origin main`, project), 'deny');
});

test('foreign repo: force push still denies', { skip: skipGit }, () => {
  const { project, other } = setup();
  const o = fwd(other);
  assert.equal(decide(`git -C ${o} push --force -u origin main`, project), 'deny');
  assert.equal(decide(`cd ${o} && git push -f origin main`, project), 'deny');
  assert.equal(decide(`git -C ${o} push origin +main`, project), 'deny');
});

test('foreign repo: an unresolvable target keeps deny', { skip: skipGit }, () => {
  const { project, other } = setup();
  const o = fwd(other);
  assert.equal(decide('git -C "$REPO" push origin main', project), 'deny');
  assert.equal(decide(`git -C ${o}/missing push origin main`, project), 'deny');
  assert.equal(decide('cd "$REPO" && git push origin main', project), 'deny');
  assert.equal(decide('cd - && git push origin main', project), 'deny');
  assert.equal(decide(`git --git-dir=${o}/.git push origin main`, project), 'deny');
});

test('a cd word inside a commit message leaves a bare push in the project denied', { skip: skipGit }, () => {
  const { project } = setupFor('main'); // level push, on main with origin/main
  assert.equal(decide('git commit -m "fix cd step" && git push', project), 'deny');
  assert.equal(decide('git commit -m "fix cd" && git push origin main', project), 'deny');
});

test('a wrapped cd (builtin, command, sudo) still makes the push foreign', { skip: skipGit }, () => {
  // the project lacks origin/main (a first push would ask); ../x already has it
  const parent = tmp('gb-par-');
  const bare = tmp('gb-bare-');
  git(bare, 'init', '-q', '--bare', '-b', 'main');
  mkdirSync(join(parent, 'proj'));
  mkdirSync(join(parent, 'x'));
  const project = repo(join(parent, 'proj'), bare);
  mkdirSync(join(project, '.guidebook'));
  writeFileSync(join(project, '.guidebook', 'config.json'), '{"autonomy":"push"}');
  grant(project);
  const x = repo(join(parent, 'x'), bare);
  git(x, 'update-ref', 'refs/remotes/origin/main', 'HEAD');
  assert.equal(decide('git push origin main', project), 'ask');
  for (const w of ['builtin', 'command', 'sudo']) {
    assert.equal(decide(`${w} cd ../x && git push origin main`, project), 'deny', w);
  }
});

test('foreign repo: popd, groups and a cd that can fail keep deny', { skip: skipGit }, () => {
  const { project, other } = setup();
  const o = fwd(other);
  assert.equal(decide(`pushd ${o} && popd && git push origin main`, project), 'deny');
  assert.equal(decide(`(cd ${o}); git push origin main`, project), 'deny');
  assert.equal(decide(`\$(cd ${o}); git push origin main`, project), 'deny');
  assert.equal(decide(`{ cd ${o}; }; git push origin main`, project), 'deny');
  assert.equal(decide(`cd ${o} || git push origin main`, project), 'deny');
  assert.equal(decide(`cd ${o}; git push origin main`, project), 'deny');
  assert.equal(decide(`cd ${o}/missing; git push origin main`, project), 'deny');
});

test('an unresolved foreign target asks for a push of any branch at every level', { skip: skipGit }, () => {
  const { project, other } = setup();
  const o = fwd(other);
  const nonrepo = fwd(tmp('gb-none-'));
  mkdirSync(join(project, '.guidebook'));
  grant(project);
  for (const level of ['ask', 'push', 'merge']) {
    writeFileSync(join(project, '.guidebook', 'config.json'), `{"autonomy":"${level}"}`);
    for (const cmd of [`git -C ${o} push origin trunk && echo ok`, `git -C ${nonrepo} push origin trunk`,
      `git --git-dir=${o}/.git push origin trunk`]) {
      assert.notEqual(decide(cmd, project), 'pass', `${level}: ${cmd}`);
    }
    // a resolved target is unchanged: a feature branch passes from the push level up
    assert.equal(decide(`git -C ${fwd(project)} push origin feature/x`, project), level === 'ask' ? 'ask' : 'pass', level);
    assert.equal(decide(`git -C ${o} push origin feature/x`, project), level === 'ask' ? 'ask' : 'pass', level);
    // the setup step: a plain first push of the default branch still asks
    assert.equal(decide(`git -C ${o} push -u origin main`, project), 'ask', level);
  }
});

// a project whose default branch is `def` (its origin/<def> exists, level push), a sibling repository
// ../x and an empty-remote repository, and a nested repository literally named ~+
function setupFor(def) {
  const parent = tmp('gb-par-');
  mkdirSync(join(parent, 'proj'));
  mkdirSync(join(parent, 'x'));
  const bare = tmp('gb-bare-');
  git(bare, 'init', '-q', '--bare', '-b', def);
  const project = repo(join(parent, 'proj'), bare, def);
  git(project, 'update-ref', `refs/remotes/origin/${def}`, 'HEAD');
  git(project, 'symbolic-ref', 'refs/remotes/origin/HEAD', `refs/remotes/origin/${def}`);
  mkdirSync(join(project, '.guidebook'));
  writeFileSync(join(project, '.guidebook', 'config.json'), '{"autonomy":"push"}');
  grant(project);
  const x = repo(join(parent, 'x'), bare, def);
  const other = repo(tmp('gb-other-'), bare, def);
  const tilde = join(project, '~+');
  mkdirSync(tilde);
  repo(tilde, bare, def);
  return { parent, project, x, other, tilde };
}

for (const def of ['main', 'develop']) {
  test(`unresolved targets keep the project's default branch (${def}) denied`, { skip: skipGit }, () => {
    const { project } = setupFor(def); // includes a repository literally named ~+ inside the project
    const nonRepo = fwd(tmp('gb-plain-'));
    const cmds = [
      `git -C ~+ push origin ${def}`,
      `false && cd /nonexistent && :; git push origin ${def}`,
      `git -C a push origin x; git -C b push origin x; git -C c push origin x; git -C . push origin ${def}`,
      `false && cd ../x && :; git push origin ${def}`,
      `cd . && if false; then cd ../x && :; fi; git push origin ${def}`,
      `function cd { :; }; cd ../x && git push origin ${def}`,
      `cd ../x && git push origin ${def}`,
      `git -C ~ push origin ${def}`,
      `git -C '*' push origin ${def}`,
      `git -C '{x,y}' push origin ${def}`,
      `git -C +x push origin ${def}`,
      `git -C -x push origin ${def}`,
      `git -C '$HOME' push origin ${def}`,
      `git -C ../x -C '~+' push origin ${def}`,
      `git -C ${nonRepo} push origin ${def}`,
    ];
    for (const cmd of cmds) assert.equal(decide(cmd, project), 'deny', cmd);
  });

  test(`a literal git -C to a repository without origin/${def} asks`, { skip: skipGit }, () => {
    const { project, other, x } = setupFor(def);
    assert.equal(decide(`git -C ${fwd(other)} push -u origin ${def}`, project), 'ask');
    assert.equal(decide(`git -C ../x push origin ${def}`, project), 'ask');
    assert.equal(decide(`git -C ${fwd(x)} -C . push origin ${def}`, project), 'ask'); // -C . stays in x
    assert.equal(decide(`git -C ../x push --force origin ${def}`, project), 'deny');
  });

  // the literal -C target is trusted only in a single plain git command: shell functions, environment
  // set at run time and -c config can make git use another repository than the one the guard checks
  test(`git -C in anything but a single plain git command keeps ${def} denied`, { skip: skipGit }, () => {
    const { project } = setupFor(def);
    const cmds = [
      `git() { shift 2; command git "$@"; }; git -C ../x push origin ${def}`,
      `git() { command git "\${@:3}"; }; git -C ../x push origin ${def}`,
      `X=DIR; export "GIT_$X=$PWD/.git"; git -C ../x push origin ${def}`,
      `X=DIR; export GIT_\${X}=$PWD/.git; git -C ../x push origin ${def}`,
      `[Environment]::SetEnvironmentVariable('GIT_'+'DIR', '.git'); git -C ../x push origin ${def}`,
      `git -C ../x -c include.path=../proj/.git/config push origin ${def}`,
      `git -C ../x -c remote.origin.url=../proj push origin ${def}`,
      `git -C ../x --config-env=remote.origin.url=U push origin ${def}`,
      `GIT_CONFIG_COUNT=1 git -C ../x push origin ${def}`,
      `git -C ../x push origin ${def} && true`,
      `git -C ../x push origin ${def} | cat`,
      `git -C ../x:y push origin ${def}`,
    ];
    for (const cmd of cmds) assert.equal(decide(cmd, project), 'deny', cmd);
  });

  // only `git -C <path>... push <plain args>` is trusted: PowerShell's --% expands %NAME% afterwards,
  // and any other global option before push is refused
  test(`stop-parsing and other global options keep ${def} denied`, { skip: skipGit }, () => {
    const { project } = setupFor(def);
    const bare = tmp('gb-bare-');
    git(bare, 'init', '-q', '--bare', '-b', def);
    const pct = join(project, '%PWD%');
    mkdirSync(pct);
    repo(pct, bare, def); // a nested repository literally named %PWD%, without origin/<def>
    const cmds = [
      `git --% -C %PWD% push origin ${def}`,
      `git -C %PWD% push origin ${def}`,
      `git -C ../x --% push origin ${def}`,
      `git -C ../x push --% origin ${def}`,
      `git --exec-path=x -C ../x push origin ${def}`,
      `git --bare -C ../x push origin ${def}`,
      `git -C ../x --bare push origin ${def}`,
      `git -C ../x push "origin" ${def}`,
    ];
    for (const cmd of cmds) assert.equal(decide(cmd, project), 'deny', cmd);
  });

  test(`git -C . is the project: origin/${def} exists, so deny`, { skip: skipGit }, () => {
    const { project } = setupFor(def);
    assert.equal(decide(`git -C . push origin ${def}`, project), 'deny');
  });
}

// Git Bash rewrites /c/... and other rooted paths for native git, so a rooted -C path without a drive is untrusted
test('win32: a rooted git -C path without a drive denies', { skip: skipGit || process.platform !== 'win32' }, () => {
  const { project, x } = setupFor('main');
  const noDrive = fwd(x).slice(2); // /Users/.../x: lexically x on the project's drive
  const msys = `/${x[0].toLowerCase()}${noDrive}`;
  for (const p of [noDrive, noDrive.replace(/\//g, '\\'), msys]) {
    assert.equal(decide(`git -C ${p} push origin main`, project), 'deny', p);
  }
  assert.equal(decide(`git -C ${fwd(x)} push origin main`, project), 'ask');
});

test('git -C resolves physically through a symlink', { skip: skipGit || process.platform === 'win32' }, () => {
  const { parent, project, x } = setupFor('main');
  mkdirSync(join(x, 'inner'));
  symlinkSync(join(x, 'inner'), join(parent, 'lnk'));
  // physical: ../lnk/.. is x, which lacks origin/main; lexical it would be the parent folder
  assert.equal(decide('git -C ../lnk/.. push origin main', project), 'ask');
});
