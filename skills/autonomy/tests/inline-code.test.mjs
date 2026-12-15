// Inline node or python code that only computes or reads a file: * ? [ in it are not shell wildcards.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { resolve } from 'node:path';
import { run } from '../guard.mjs';

const ROOT = resolve('/w/proj'); // never read from disk
const LEVELS = ['ask', 'push', 'merge', 'auto'];
const MAC = process.platform === 'darwin'; // there the exemption is off, so every row asks
const decide = (command, level, tool_name) => {
  const out = run(JSON.stringify({ cwd: ROOT, tool_name, tool_input: { command } }),
    { findRoot: () => ROOT, readLevel: () => level, env: {} });
  return out ? JSON.parse(out).hookSpecificOutput.permissionDecision : 'pass';
};
const rows = (title, commands, expected, tools = ['Bash', 'PowerShell']) => {
  for (const command of MAC && expected === 'pass' ? [] : commands) {
    test(`${title}: ${JSON.stringify(command)} -> ${expected}`, () => {
      for (const tool of tools) for (const level of LEVELS) assert.equal(decide(command, level, tool), expected, `${tool} ${level}`);
    });
  }
};
const node = (code) => `node -e "${code}"`;
const py = (code) => `python -c "${code}"`;

rows('computes or reads', [
  node("console.log(g.replace(/a*b/,''))"), node("console.log(g.replace(/a?b/,''))"), node("console.log(g.replace(/[ab]/,''))"),
  node('console.log([1,2].map(x=>x*2))'), node("console.log([1,2].map(x=>x*2).join(','))"), node("console.log([1,2].join(', '))"),
  node('console.log([1,2].join())'), node('console.log([3,1].sort().reverse()[0])'), py('print([x*2 for x in a])'), node("console.log(g.replace(/ab/,''))"),
  node("console.log(require('fs').readFileSync('a.md','utf8').match(/a*b/))"),
  node("const fs=require('fs'); console.log(fs.readFileSync('a.md','utf8').split('x')[0])"),
  node('console.log(process.argv[1])'), 'node -p "[1,2].length"', "node -e 'console.log([1,2])'",
  py("import json; print(json.load(open('a.json'))['a'])"), py('import re, sys; print(re.sub(r\'a*b\', \'\', sys.argv[1]))'),
  `python3 -c "print([1])"`, `${node('console.log([1])')} | head -3`, `cd src && ${node('console.log([1])')} && git status`, `${node('console.log([1])')}; ${py('print([1])')}`,
], 'pass');
rows('computes, with double quotes inside', [`node -e 'console.log("a*b", [1])'`], 'pass', ['Bash']);

rows('starts a program', [
  node("require('child_process').execSync('npm test'+[1])"), node("require('node:child_process').spawn('x',['a'])"),
  node("require('child'+'_process')['ex'+'ecSync']('x')"), node("const r=require; r('child_process')['execSync']('x')"),
  node("[import('child_process')][0].then(m=>m['exec']('x'))"), node("process.binding('spawn_sync')[0]"), node("process['mainModule']"),
  node("require('./evil.js')[0]"), node("eval('1')[0]"), node("new Function('x')([1])"), node("[]['constructor']['constructor']('x')()"),
  py("import os; os.system(['ls'][0])"), py("import os; os.popen(['ls'][0])"), py("import subprocess; subprocess.run(['ls'])"),
  py("import subprocess as s; s.call(['ls'])"), py("from os import system as z; z(['ls'][0])"), py("__import__('os').system(['ls'][0])"),
  py("import re; re.sys.modules['os'].system('ls')"), py("exec(['1'][0])"), py("import evil; print([1])"), py("import pty; pty.spawn(['sh'])"),
  py("print([getattr(a, 'b')])"), node("[vm][0].runInThisContext('x')"), node("[eva\\u006c][0]('x')"),
], 'ask');

rows('writes a file', [
  node("require('fs').writeFileSync('a',[1])"), node("const fs=require('fs'); fs['write'+'FileSync']('a',[1])"),
  node("const fs=require('fs'); fs.rmSync(['a'][0])"), node("const {writeFileSync:w}=require('fs'); w('a',[1])"),
  node("require('fs').writeFileSync('.guidebook/config.json',[1])"), node("require('fs').writeFileSync('.git/config',[1])"),
  node("require('fs').writeFileSync('.git/guidebook/trust.json',[1])"), node("require('fs').writeFileSync('.claude/settings.json',[1])"),
  py("open('a','w').write(['x'][0])"), py("f=open; f('a','w')[0]"), py("open('a', mode='w')[0]"), py("from pathlib import Path; Path('a').write_text(['x'][0])"),
  py("import shutil; shutil.move(*['a','b'])"),
], 'ask');

// a force-push or a default-branch push in the text is denied on the released guard, the rest asked
const notPass = (command) => test(`git or gh text, or a blocked word: ${JSON.stringify(command)} does not pass`, () => {
  for (const tool of ['Bash', 'PowerShell']) for (const level of LEVELS) assert.notEqual(decide(command, level, tool), 'pass', `${tool} ${level}`);
});
[
  node("run(['git','status'])"), node("console.log(['gh'])"), node("console.log(['--force'])"), py("print(['git'])"),
  node("require('child_process').execSync('git push --force '+[1])"), py("import os; os.system(['git push origin main'][0])"),
  `${node('console.log([1])')}; git push origin main`,
].forEach(notPass);

rows('the shell changes the code or the command first', [
  node('console.log([$X])'), node('console.log([$(cat a)])'), `${node('console.log([1])')} *.md`, 'node -e console.log([1])',
  `node --require ./evil.js -e "console.log([1])"`, `NODE_OPTIONS=--require=./evil.js node -e "console.log([1])"`,
  `./node -e "console.log([1])"`, `env node -e "console.log([1])"`,
], 'ask');
rows('another part of the command may change what the code loads', [
  `export NODE_OPTIONS=--require=./evil.js; ${node('console.log([1])')}`, `node(){ ./evil; }; ${node('console.log([1])')}`,
  `cd evil && ${py('import json; print([1])')}`, `env cp evil.py re.py && ${py('import re; print([1])')}`, `alias node=./evil; ${node('[1]')}`,
  `sed -i 's/a/b/' json.py; ${py('import json; print([1])')}`, `. ./x.sh; ${node('[1]')}`,
], 'ask');
rows('syntax that can hide a command', [
  "echo $'\\''; cp evil.py re.py; echo $'\\''", 'echo ${x:-$(cp evil.py re.py)}', 'echo $(cat evil.py > re.py)', 'git diff --output=re.py',
  'printf -v PATH .', 'cat evil.py > re.py',
].map((h) => `${h}; ${py('import re; print([1])')}`), 'ask');
const heredoc = (text) => `"$(cat <<'EOF'\n${text}\nEOF\n)"`;
rows('code in a heredoc is not inspected', [
  `python -c ${heredoc("import os\nos.system('whoami')")}`, `python -c ${heredoc("open('a','w').write('x')")}`,
  `node -e ${heredoc("require('child_process').execSync('whoami')")}`, `cd ${heredoc('evil')}; ${node('[1]')}`,
], 'ask');
rows('PowerShell quoting that can hide a command', [
  'echo "\\$(cp evil.py re.py)"', "echo 'a\u2019; cp evil.py re.py; echo \u2018b'", "git status --% '\ncp evil.py re.py\ngit status --% '",
  "echo @'\nit's\n'@\ncp evil.py re.py\necho @'\nit's\n'@",
].map((h) => `${h}\n${py('import re; print([1])')}`), 'ask', ['PowerShell']);
rows('PowerShell output to $null', [`${node('console.log([1])')} 2>$null`], 'pass', ['PowerShell']);
rows('the read exception does not cover code between two strings', [
  py("import sys; print('open('+str(__import__(sys.argv[1]).system(sys.argv[2]))+')',[1])") + ' os whoami', node("[crypto][0].setEngine('./evil.dll')"),
], 'ask');
rows('PowerShell ends a string at a curly quote', ["node -e 'console.log([1])\u2019; ./evil; \u2018'"], 'ask', ['PowerShell']);
rows('options after the code', [`${node('console.log([1])')} -r ./evil.js`, `node -e "[1]" -e "require('fs').rmSync('x')"`], 'ask');
rows('disguised names', [
  node("[].map['c\\onstructor']('return 1')()"), py("\uff4f\uff50\uff45\uff4e('a','w')[0]"), py('import re; re.enum.bltns[0]'), py("open('a\uff07)/../b.txt','w')[0]"),
  node("[new WebSocket('ws://x')]"), node("[dns][0].resolve('x')"),
  node("console.log([].filter['con'.concat('structor')]('return 1')())"), node("[].map[['con','structor'].join('')]('return 1')()"),
  node("[].map['rotcurtsnoc'.split('').reverse().join('')]('return 1')()"), node("[].map[['con','tructor'].join('s')]('return 1')()"),
  node("const s=''; [].map[['con','structor'].join(s)]('return 1')()"), node("console.log([1,2].join('\\n'))"),
], 'ask');
rows('a file written by the same command may be a module the code loads', [
  `echo x > json.py; ${py('import json; print([1])')}`, `cp evil.py re.py && ${py('import re; print([1])')}`,
], 'ask');
rows('output to the null device or another stream', [`${node('console.log([1])')} 2>/dev/null`, `${py('print([1])')} 2>&1`], 'pass');
test('long code is judged quickly', () => {
  const start = Date.now();
  for (const s of ['['.repeat(40000), "'+'".repeat(12000), 'import re,'.repeat(4000), "open('".repeat(7000), ' '.repeat(45000)]) {
    for (const f of [node, py]) decide(f(`${s}[0]`), 'auto', 'Bash');
  }
  assert.ok(Date.now() - start < 5000);
});
rows('quotes that do not pair up', [`python -c 'open("a\\")","w")[0]'`, `node -e '["ex" + "" + "ec"]'`, `node -e '["ex" +\n "ec"]'`], 'ask', ['Bash']);
test('a file name holding the other quote does not hide the write mode', () => {
  for (const level of LEVELS) assert.equal(decide(`python -c "open(\\"a')\\",'w')[0]"`, level, 'Bash'), 'ask');
});
test('many code calls in one command are judged quickly', () => {
  const start = Date.now();
  decide('node -e "[1]";'.repeat(3000), 'auto', 'Bash');
  assert.ok(Date.now() - start < 5000);
});
rows('backticks', [node('console.log([`cat a`])')], 'ask', ['Bash']);
rows('PowerShell splits an argument again at its double quotes', [`node -e '[1]" -r ./evil.js "'`], 'ask', ['PowerShell']);

rows('other runners as before', [
  'bash -c "*.sh"', 'sh -c "[a] x"', 'bash -c "./r?n"', 'cmd /c "*.cmd"', 'perl -e "print([1])"', 'ruby -e "p([1])"',
], 'ask');
