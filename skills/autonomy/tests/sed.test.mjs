// `sed -i` with a literal text-only script edits files: it passes. Anything the guard cannot read keeps asking.
import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, mkdirSync, realpathSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { run, classify } from '../guard.mjs';

const ROOT = realpathSync.native(mkdtempSync(join(tmpdir(), 'gb-sed-')));
mkdirSync(join(ROOT, '.git'));
const BARE = realpathSync.native(mkdtempSync(join(tmpdir(), 'gb-sed-'))); // no repository
after(() => { for (const d of [ROOT, BARE]) rmSync(d, { recursive: true, force: true }); });
const SLASHED = ROOT.replace(/\\/g, '/');
const LEVELS = ['ask', 'auto']; // the strictest and the loosest; each call starts git
const decide = (command, level, cwd = ROOT, tool_name = 'Bash') => {
  const out = run(JSON.stringify({ cwd, tool_name, tool_input: { command } }),
    { findRoot: () => (cwd === BARE ? BARE : ROOT), readLevel: () => level, env: {} });
  return out ? JSON.parse(out).hookSpecificOutput.permissionDecision : 'pass';
};
const rows = (title, commands, expected, cwd) => {
  for (const command of commands) {
    test(`${title}: ${JSON.stringify(command)} -> ${expected}`, () => {
      for (const level of LEVELS) assert.equal(decide(command, level, cwd), expected, level);
    });
  }
};

const MAC = process.platform === 'darwin'; // its sed reads -i differently, so there every edit asks
rows('plain edit', MAC ? [] : [
  "sed -i 's/a/b/' docs/plans/x.plan.md",
  "sed -i 's/- \\[ \\] Core design and generated files, Sonnet\\./- [x] Core design and generated files, Sonnet./' docs/plans/x.plan.md",
  "sed -i 's/a/b/' one.md docs/two.md src/three.mjs",
  "sed --in-place 's/a/b/' docs/x.md",
  "sed -i 's|docs/a|docs/b|g' docs/x.md",
  "sed -i 's#a#b#; s,c,d,gI' docs/x.md",
  "sed -i -e 's/a/b/' -e '/^old$/d' docs/x.md",
  "sed -i -E 's/(a|b)+/[\\1]/2g' docs/x.md",
  "sed -Ei '3,7s/[[:space:]]+$//' docs/x.md",
  "sed -i '3d;$d' docs/x.md",
  "sed 's/a/b/' -i docs/x.md",
  "sed -i 's/write/execute/' docs/x.md",
  "sed -i 's/a/b/' 'docs/a file.md'",
  `sed -i 's/a/b/' "${SLASHED}/docs/x.md"`,
  "cd docs && sed -i 's/a/b/' x.md",
  `cd "${SLASHED}" && sed -i 's/a/b/' docs/x.md`,
  "sed -i 's/a/b/' .github/workflows/ci.yml .gitignore",
  "sed -i 's/a/b/' docs/x.md && grep -n b docs/x.md",
  "sed -i 's/a/b/' docs/x.md && sed -n '1,5p' docs/x.md",
  "sed -i 's/a/b/' docs/x.md && git add docs/x.md && git commit -m 'docs: tick the task'",
  "sed -i 's|a|b|' docs/x.md; grep b docs/x.md; git add docs/x.md; git commit -m 'docs: x'",
  "sed -i 's/a/b/' docs/x.md\nsed -i 's/c/d/' docs/x.md",
  "sed -i 's/x/grep y/' docs/x.md && grep y docs/x.md | head -3 && git status --short docs && git log --oneline -- docs/x.md",
  "sed -i 's/a/b/' docs/x.md && git add -A && git commit -m \"$(cat <<'EOF'\ndocs: tick (one) task\n\nMore text; and more.\nEOF\n)\"",
  "sed -i 's/a/b/' docs/x.md && git commit -am \"$(cat <<'EOF'\ndocs: don't (ever) ask\nEOF\n)\" && git log --oneline -1 2>/dev/null",
  "sed -i \"s/it's/it is/\" docs/x.md && git diff --stat 2>&1 | tail -3",
], 'pass');

rows('script runs a program or writes a file', [
  "sed -i '1e id' x.md", "sed -i 'e' x.md", "sed -i 's/a/id/e' x.md", "sed -i 's/a/id/ge' x.md", "sed -i 's|a|id|e' x.md",
  "sed -i 's/a/b/w out.sh' x.md", "sed -i 's/a/b/gw out.sh' x.md", "sed -i 'w out.sh' x.md", "sed -i '/a/w out.sh' x.md",
  "sed -i 'W out.sh' x.md", "sed -i 's/a/b/;e id' x.md", "sed -i 's/a/b/\ne id' x.md", "sed -i '/a/{e id\n}' x.md",
  "sed -i -e 's/a/b/' -e '1e id' x.md", "sed -i --expression='1e id' x.md", "sed -i 's/a/b/' -e '1e id' x.md",
  "sed -i '\\,a,e id' x.md", "sed -i 's/[/]/;s/w out.sh/y/' x.md", "sed -i 's/a\\/b/e' x.md",
], 'ask');

rows('script or option the guard cannot read', [
  'sed -i -f edit.sed x.md', 'sed -i --file=edit.sed x.md', 'sed -if edit.sed x.md', 'sed -nf edit.sed -i x.md',
  'sed -i "s/a/$B/" x.md', 'sed -i "$S" x.md', 'sed -i "$(cat s)" x.md', 'sed -i s/a*/b/ x.md', 'sed -i', "sed -i 's/a/b/'",
  "sed -i.bak 's/a/b/' x.md", "sed -i'hooks/*' 's/a/b/' x.md", "sed --in-place=.bak 's/a/b/' x.md", "sed -ie 's/a/b/' x.md",
  "sed -i 's/a/b' x.md", "sed -i 'r other' x.md", "sed -i 's/a/b/' *.md", "sed -i 's/a/b/' $F", "sed -i 's/a/b/' 'a,b.md'",
  "sed() { ./evil; }; sed -i 's/a/b/' x.md", "alias sed=./evil; sed -i 's/a/b/' x.md", "sed -i 's/a/b/' x.md | xargs sed -i 's/c/d/'",
], 'ask');

rows('edited, then run or handed to a program', [
  "sed -i 's/a/b/' run.sh; ./run.sh", "sed -i 's|a|b|' run.sh; ./run.sh", "sed -i 's|a|b|' run.sh && bash run.sh",
  "sed -i 's/a/b/' run.sh && source run.sh", "sed -i 's/a/b/' run.sh && . ./run.sh", "sed -i 's|a|b|' x.mjs && node x.mjs",
  "sed -i 's|a|b|' a.md run.sh && bash -c ./run.sh", "sed -i 's|a|b|' run.cmd; run", "sed -i 's|a|b|' bin/run.sh; cd bin; ./run.sh",
  "cd bin && sed -i 's|a|b|' run.sh && cd sub && ../run.sh", `sed -i 's|a|b|' run.sh; "${SLASHED}/run.sh"`,
  "sed -i 's|a|b|' run.sh; bash *.sh", "sed -i 's|a|b|' run.sh; npx $F", "sed -i 's|a|b|' x.mk; make -f x.mk",
  "sed -i 's|a|b|' Makefile; make", "sed -i 's|a|b|' run.sh; cp run.sh go; ./go", "sed -i 's|a|b|' x.mjs; node --require=./x.mjs y.mjs",
  "sed -i 's|a|b|' run.sh; find . -name 'run*' -exec bash {} +", "sed -i 's|a|b|' run.sh; ls *.sh | xargs -n1 env",
  "bash -c \"cd .git; sed -i 's/a/b/' config\"", "bash -c \"true; sed -i 's|a|b|' run.sh; ./run.sh\"",
  "if true; then sed -i 's|a|b|' run.sh; fi; sed -i 's/a/b/' x.md; ./run.sh",
], 'ask');

rows('a blocked push put in a file that the same command runs', [
  "sed -i 's/a/git push origin main/' run.sh; ./run.sh", "sed -i 's|a|git push --force|' run.sh && bash run.sh",
], 'deny');

rows('protected file, inside .git or outside the project', [
  "sed -i 's/ask/auto/' .guidebook/config.json", "cd .guidebook && sed -i 's/ask/auto/' config.json",
  "sed -i 's/a/b/' .git/guidebook/trust.json", "sed -i 's/a/b/' .claude/settings.json", "sed -i 's/a/b/' .claude/settings.local.json",
  "sed -i 's/a/b/' .git/config", "sed -i 's|a|b|' .git/config", "sed -i 's|a|b|' .git/hooks/pre-commit", "sed -i 's|a|b|' .GIT/config",
  "sed -i 's|a|b|' .g''it/config", "sed -i 's|a|b|' docs/../.git/config", "sed -i 's|a|b|' GIT~1/config", "sed -i 's|a|b|' .git./config",
  "sed -i 's|a|b|' '.git::$INDEX_ALLOCATION/config'", "cd .git && sed -i 's/a/b/' config", "cd .git/hooks; sed -i 's|a|b|' pre-commit",
  "cd $D && sed -i 's/a/b/' config", "cd - && sed -i 's/a/b/' config", "cd && sed -i 's/a/b/' .bashrc", "cd .. && sed -i 's/a/b/' x.md",
  "builtin cd .git; sed -i 's/a/b/' config", "eval 'cd .git'; sed -i 's/a/b/' config",
  "sed -i 's/a/b/' ~/.gitconfig", "sed -i 's/a/b/' ../other/x.md", "sed -i 's/a/b/' /etc/profile",
], 'ask');
rows('shell already inside .git', ["sed -i 's/a/b/' config", "sed -i 's|a|b|' hooks/pre-commit"], 'ask', resolve(ROOT, '.git'));

rows('a read faked inside the script does not hide a protected file', [
  "sed -i 's/Bash(npm/Bash(cat /' .claude/settings.json", "sed -i 's/ask/auto/;s/x/;cat /' .guidebook/config.json",
  "sed -i 's/ask/auto/;s/x/;git add /' .guidebook/config.json", "sed -i 's/x/;cat /' .claude/settings.local.json",
  "sed -i 's/x/;cat /' .claude.json", "sed -i 's/x/;cat /' .claude/plugins/g/a.mjs", "cd .claude && sed -i 's/x/;cat /' settings.json",
], 'ask');
rows('a bracket that starts with ] is read differently by sed', [
  "sed -i 's/[]/x/;s,b]*/echo RAN/e;#,y,' x.md", "sed -i 's/[]/x/;s,b]/r/w out,y,' x.md", "sed -i 's/[^]/x/;s,b]*/echo RAN/e;#,y,' x.md",
], 'ask');
rows('repeated brackets in one script', MAC ? [] : [
  `sed -i 's/${'[^,]*,'.repeat(24)}/&x/;3d' x.csv`, `sed -i '${`s/${'[^,]*,'.repeat(6)}/y/;`.repeat(5)}3d' x.csv`,
], 'pass');
rows('an edited file reached by option, module name or folder', [
  "sed -i 's/a/b/' jest.config.js && npx jest --config=jest.config.js", "sed -i 's/a/b/' src/index.js && node src",
  "sed -i 's/a/b/' index.js && node .", "sed -i 's/a/b/' pkg/x.py && python -m pkg.x", "sed -i 's/a/b/' pkg/sub/x.py && python -m pkg.sub.x",
  "sed -i 's/a/b/' tests/a.test.mjs && node --test tests/", `sed -i 's/a/b/' tests/a.test.mjs && node --test "tests/*.test.mjs"`, "sed -i 's/a/b/' x.mjs; node --require=x.mjs y.mjs",
], 'ask');
rows('an edited file that reaches a program another way', [
  "sed -i 's/a/b/' job.sh; at now < job.sh", "sed -i 's/a/b/' x.sql; psql < x.sql", "sed -i 's/a/b/' x.sql; cat x.sql | psql",
  "sed -i 's|a|b|' x.yml && kubectl apply -f - < x.yml", "sed -i 's/a/b/' tests/a.test.mjs && node --test \"tests/{a,b}.test.mjs\"",
  "sed -i 's|a|b|' x.js; NODE_OPTIONS=--require=./x.js node y.js", "sed -i 's|a|b|' run.sh; LD_PRELOAD=./run.sh ls", "sed -i 's|a|b|' run.sh; PAGER=./run.sh man ls",
  "sed -i 's|a|b|' lib/x.py; PYTHONPATH=lib python y.py", "sed -i 's|a|b|' run.sh; cp run.sh /usr/local/bin/deploy; deploy",
  "sed -i 's/a/b/' x.md && grep --pre=./x.md a b", "sed -i 's/a/b/' x.md && sort --compress-program=./x.md b",
  "sed -i 's|a|b|' x.js && node -rx.js y", "sed -i 's|a|b|' package.json; npm test", "sed -i 's|a|b|' x.sh; git -c core.pager=./x.sh log",
  "sed -i 's|a|b|' x.sh; git commit -m \"$(./x.sh)\"", "sed -i 's|a|b|' x.sh; git commit -m \"$(cat <<'E'\na\nE\n./x.sh\nE\n)\"",
  "sed -i 's|a|b|' x.sh; GIT_EDITOR=./x.sh git commit", "sed -i 's|a|b|' x.sh; grep() { ./x.sh; }; grep a", "sed -i 's|a|b|' x.sh; echo <(./x.sh)",
], 'ask');
const HIDES = [
  "echo $'it\\'s'; ./run.sh; echo 'x'", "echo $'\\''; ./run.sh; echo $'\\''", 'echo ${x:-$(./run.sh)}', 'echo ${x:-`./run.sh`}', 'echo {#; ./run.sh',
  "cat <<'E'\necho don't\nE\n./run.sh\necho it's", "cat <<echo\necho '$(./run.sh)'\necho", 'cat <<echo\necho # $(./run.sh)\necho',
  `git commit -m "$(cat <<'EOF'\na\nEOF )" && echo "b\nEOF\n./run.sh\n)"`, `git commit -m "$(cat <<'EOF'\n(\nEOF)"; ./run.sh; echo "\nEOF\n)"`,
  `echo '"$(cat <<'EOF'\n'; ./run.sh; echo '\nEOF\n)"'`, "printf -v 'a[$(./run.sh)]' x", 'printf -v PATH bin; git status',
  'git diff --output=run.sh', 'git diff --ext-diff', 'git log --textconv', 'echo a\\\n; ./run.sh', 'echo a # b', 'echo a & ./run.sh', 'echo "$(./run.sh)"',
  'git diff --ext', "cat run.sh > $null'.git/hooks/pre-commit'; git commit -m x", "cat run.sh >&1'x'", 'cat run.sh >&1,x', 'cat run.sh > /dev/null"x"',
  'echo `./run.sh`', 'echo "a\\" ; ./run.sh ; echo "b"',
];
rows('syntax that can hide a command', HIDES.map((h) => `sed -i 's|a|b|' run.sh; ${h}`), 'ask');
const heredoc = (text) => `"$(cat <<'EOF'\n${text}\nEOF\n)"`;
rows('the message form counts only as a commit message', [
  `sed -i 's/a/b/' ${heredoc('.git/config')}`, `sed -i 's/a/b/' ${heredoc('../other/x')}`, `sed -i ${heredoc('1e id')} x.md`,
  `cd ${heredoc('.git')} && sed -i 's/a/b/' config`, `sed -i 's/a/b/' x.md; git diff ${heredoc('--output=re.py')}`,
  `sed -i 's/a/b/' x.md; git ${heredoc('gc')}`, `sed -i 's/a/b/' x.md; echo ${heredoc('a')}`, `sed -i 's/a/b/' x.md; git log -m ${heredoc('--output=x')}`,
], 'ask');
rows('a control character or odd space splits words in one parser only', [
  "sed -i 's/a/b/;'\v'1e id' x.md", "sed -i 's/a/b/;'\f'1e id' x.md", "sed -i 's/a/b/;'\u00a0'1e id' x.md", "sed -i 's/a/b/;'\u200b'1e id' x.md",
], 'ask');
rows('combined in-place flags', [
  "sed -Ei '1e id' x.md", "sed -ni 'w out' x.md", "sed -Ei 's/a/b/' .git/config", "sed -Ei.bak 's/a/b/' x.md", "sed -Ei 's/a/b/' run.sh; ./run.sh",
], 'ask');
rows('links and search paths', [
  "ln -s .git g; sed -i 's/a/b/' g/config", "CDPATH=.git; cd hooks; sed -i 's/a/b/' pre-commit", "PATH=.; sed -i 's/a/b/' x.md",
  "sed -i 's/a/b/' bin/run.sh; PATH=bin:/bin run.sh", "sed -i 's/a/b/' run.sh; BASH_ENV=run.sh bash y.sh",
], 'ask');
rows('outside a repository', ["sed -i 's/a/b/' settings.json", "sed -i 's/a/b/' .bashrc"], 'ask', BARE);

test('in PowerShell sed -i keeps asking: an argument is split again at its double quotes', () => {
  for (const command of [`sed -i 's/a/b" "-e1e id" "/' x.md`, "sed -i 's/a/b/' x.md"]) {
    for (const level of LEVELS) assert.equal(decide(command, level, ROOT, 'PowerShell'), 'ask', command);
  }
});

test('a long hostile script is read quickly', () => {
  const start = Date.now();
  for (const s of [`s/${'['.repeat(20000)}`, `s/${'[['.repeat(9000)}/x/`, `${'1d;'.repeat(9000)}e`, `/${'\\a'.repeat(9000)}`,
    `s/${'[^]a]'.repeat(18)}/x/w o`, `s/${'[^,]*,'.repeat(24)}/&x/;$a end`, `${`s/${'[^,]*,'.repeat(6)}/y/;`.repeat(5)}$a end`,
    `${'1 d;'.repeat(40)}e id`, `${'1 d;'.repeat(9000)}e id`, `1${' '.repeat(45000)}e`, `1${' '.repeat(1900)}e`, `${'1,2 ! d ; '.repeat(190)}e`]) {
    // classify alone: run would also time the git processes it starts
    assert.equal(classify(`sed -i '${s}' x.md`, { level: 'auto', cwd: ROOT, root: ROOT }).decision, 'ask');
  }
  assert.ok(Date.now() - start < 5000);
});
