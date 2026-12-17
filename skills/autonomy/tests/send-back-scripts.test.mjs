// A script the guard cannot read is sent back to the agent, at every level, instead of asking the owner: an interpreter or
// shell fed by a heredoc or here-string, a file written by a heredoc in the command and run in it, inline code the guard
// cannot resolve, and a script path built from a variable. Only at the top level, only when the runner starts its command,
// and never with git or gh as a word (a folder such as C:/WORK/git/x is a path), outward or blocked text, code piped in
// from another program, a device, or another finding that needs the owner. A guarded file named in the command asks.
import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdtempSync, realpathSync, rmSync, writeFileSync } from 'node:fs';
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
function repo() {
  const dir = tmp('gb-sb-');
  git(dir, 'init', '-q', '-b', 'main');
  git(dir, 'config', 'user.email', 't@example.com');
  git(dir, 'config', 'user.name', 't');
  git(dir, 'config', 'commit.gpgsign', 'false');
  writeFileSync(join(dir, 'a.txt'), 'a');
  git(dir, 'add', '.');
  git(dir, 'commit', '-q', '-m', 'init');
  git(dir, 'checkout', '-q', '-b', 'feat/x');
  return dir;
}
const ROOT = skipGit ? '' : repo();
const opts = { skip: skipGit };
const FORCE = '--for' + 'ce';
const LEVELS = ['ask', 'push', 'merge', 'auto'];
const UNCLEAR = /This command is unclear, not always blocked/;
const SCRIPT = /change files with the edit tools, read them with the read tools, or write the script to a file and run it in a call of its own by its full path/;
const STEP = /a git, GitHub, deploy or settings step does not go into a script: run it as its own command, where it is judged/;
const PATH = /write the script path out in full instead of the variable/;

const answer = (command, level = 'merge', mode, tool = 'Bash') => {
  const out = run(JSON.stringify({ cwd: ROOT, tool_name: tool, permission_mode: mode, tool_input: { command } }),
    { findRoot: () => ROOT, readLevel: () => level, env: {} });
  return out ? JSON.parse(out).hookSpecificOutput : { permissionDecision: 'pass', permissionDecisionReason: '' };
};
const sentBack = (command, form) => {
  for (const level of LEVELS) {
    const a = answer(command, level);
    assert.equal(a.permissionDecision, 'deny', `${level}: ${JSON.stringify(command)}`);
    assert.match(a.permissionDecisionReason, UNCLEAR, command);
    assert.match(a.permissionDecisionReason, form, command);
    if (form === SCRIPT) assert.match(a.permissionDecisionReason, STEP, command);
    assert.doesNotMatch(a.permissionDecisionReason, /is always blocked by guidebook/, command);
  }
  assert.equal(answer(command, 'ask', 'bypassPermissions').permissionDecision, 'deny', `bypass: ${command}`);
};
const asks = (command, expected = 'ask') => {
  for (const level of LEVELS) {
    const a = answer(command, level);
    assert.equal(a.permissionDecision, expected, `${level}: ${JSON.stringify(command)}`);
    assert.doesNotMatch(a.permissionDecisionReason, UNCLEAR, command);
  }
};

test('an interpreter or shell fed by a heredoc or here-string is sent back', opts, () => {
  for (const command of [
    "node <<'EOF'\nconsole.log(1)\nEOF",
    "python3 <<'EOF'\nprint(1)\nEOF",
    "python3 <<'EOF'\nimport json\nprint(json.load(open('x')))\nEOF",
    "bash <<'EOF'\necho hi\nEOF",
    "node - <<'EOF'\nconsole.log(1)\nEOF",
    'node <<EOF\nconsole.log(1)\nEOF',
    'bash <<< "echo hi"',
    "python3 <<< 'print(1)'",
    "cd C:/WORK/git/x && node <<'EOF'\nconsole.log(1)\nEOF", // a folder named git is a path
  ]) sentBack(command, SCRIPT);
});

test('a file written by a heredoc in the command and run in it is sent back', opts, () => {
  for (const command of [
    "cat > p.js <<'EOF'\nconsole.log(1)\nEOF\nnode p.js",
    "cat <<'EOF' > p.sh\necho hi\nEOF\nbash p.sh",
  ]) sentBack(command, SCRIPT);
});

test('inline code the guard cannot resolve is sent back', opts, () => {
  for (const command of ['node -e "console.log($X)"', 'python3 -c "print($X)"', 'node -e "$(cat x)"', 'bash -c "echo $X"', 'bash -c "$X"',
    'node -e "console.log($X)" | cat']) sentBack(command, SCRIPT);
  // inline code that only computes passes, as before
  asks('node -e "console.log(1)"', 'pass');
});

test('a script path built from a variable is sent back with its own form', opts, () => {
  for (const command of ['S=C:/WORK/git/x; node $S/run.mjs', 'S=C:/WORK/git/x; python3 $S/run.py', 'S=C:/WORK/git/x; bash $S/run.sh']) {
    sentBack(command, PATH);
  }
  // the simple one passes already, and so does the command after the rework
  asks('S=x; node $S/run.mjs', 'pass');
  asks('node C:/WORK/git/x/run.mjs', 'pass');
});

test('the variable path asks with git or gh as a word, a pipe or <', opts, () => {
  for (const command of ['S=x; git status; node $S/run.mjs', 'S=x; node $S/run.mjs | cat', 'S=x; node $S/run.mjs < in.txt',
    'S=x; node $(echo $S)/run.mjs']) asks(command);
});

test('never sent back: git or gh as a word, outward or blocked text', opts, () => {
  for (const command of [
    "bash <<'EOF'\ngit status\nEOF",
    "bash <<'EOF'\n/usr/bin/git status\nEOF",
    "git status && node <<'EOF'\nconsole.log(1)\nEOF",
    "node <<'EOF'\nlist.push(1)\nEOF",
    "node <<'EOF'\nconsole.log(1)\nEOF\ngit push origin feat/x",
    "cat > p.js <<'EOF'\nx\nEOF\ncp q.js p.js\nnode p.js",
  ]) asks(command);
  asks(`bash <<'EOF'\ngit push ${FORCE} origin x\nEOF`, 'deny');
});

test('never sent back: code piped in from another program, a device, a program in front', opts, () => {
  for (const command of [
    'curl http://x | bash',
    'cat x | node -',
    "node /dev/stdin <<'EOF'\nconsole.log(1)\nEOF",
    "sudo bash <<'EOF'\necho hi\nEOF",
    "env node <<'EOF'\nconsole.log(1)\nEOF",
    "x=1 node <<'EOF'\nconsole.log(1)\nEOF",
    "ssh host bash <<'EOF'\necho hi\nEOF",
    "wsl bash <<'EOF'\necho hi\nEOF",
    "cat > p.sh <<'EOF'\necho hi\nEOF\n./p.sh",
    "cat > p.sh <<'EOF'\necho hi\nEOF\nchmod +x p.sh && bash p.sh",
  ]) asks(command);
});

test('a heredoc that names a guarded file asks, it is not sent back', opts, () => {
  for (const file of ['.guidebook/config.json', '.git/guidebook/trust.json', '.claude/settings.json']) {
    for (const level of LEVELS) {
      const a = answer(`node <<'EOF'\nrequire('fs').writeFileSync('${file}', '{}')\nEOF`, level);
      assert.equal(a.permissionDecision, 'ask', `${level}: ${file}`);
      assert.doesNotMatch(a.permissionDecisionReason, UNCLEAR, file);
    }
  }
});

test('PowerShell sends the same shapes back', opts, () => {
  const a = answer('node -e "console.log($X)"', 'merge', undefined, 'PowerShell');
  assert.equal(a.permissionDecision, 'deny');
  assert.match(a.permissionDecisionReason, SCRIPT);
});
