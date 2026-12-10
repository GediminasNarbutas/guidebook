// Setup step 2: read-only detection of what a project already has.
// detect(projectDir, git) reads files and asks the injected git(root, args) (string or null).
// CLI: node detect.mjs <projectDir> prints {"items":{...}}; on error {"error":"..."} and exit 1.
import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { readConfig } from '../context-keeper/position.mjs';

const TARGETS = ['linux', 'windows', 'macos'];
const ACCESS = ['private', 'public'];
const LOCKFILES = [
  ['package-lock.json', 'npm'], ['pnpm-lock.yaml', 'pnpm'], ['yarn.lock', 'yarn'], ['bun.lockb', 'bun'], ['bun.lock', 'bun'],
  ['uv.lock', 'uv'], ['poetry.lock', 'poetry'], ['go.sum', 'go'],
];

const MAX_READ = 256 * 1024;
const MAX_WORKFLOWS = 50;
const MAX_LINE = 2000;
const CI_NAME = /(^|[-_.])(ci|test|tests|build|check|verify|lint)([-_.]|$)/i;
const HOUSEKEEPING = /(codeql|pages|stale|label|dependabot|scorecard|secret|gitleaks|deploy|release|publish)/i;

// Placed before every git subcommand: the inspected repository's own config must not run anything.
export const SAFE_GIT_ARGS = [
  '-c', 'core.sshCommand=', '-c', 'core.fsmonitor=false', '-c', 'credential.helper=',
  '-c', 'core.hooksPath=/dev/null', '-c', 'protocol.ext.allow=never',
];

export function defaultGit(root, args) {
  try {
    return execFileSync('git', [...SAFE_GIT_ARGS, ...args], {
      cwd: root, timeout: 5000, encoding: 'utf8', windowsHide: true,
      env: {
        ...process.env,
        GIT_SSH_COMMAND: 'ssh -o BatchMode=yes -o ConnectTimeout=5',
        GIT_TERMINAL_PROMPT: '0',
        GIT_ASKPASS: '',
      }, stdio: ['ignore', 'pipe', 'ignore'],
    });
  } catch {
    return null;
  }
}

const found = (value, source) => ({ status: 'found', value, source });
const missing = (value = null) => ({ status: 'missing', value, source: null });
const conflict = (value, source, problems) => ({ status: 'conflict', value, source, problems });

function detect(projectDir, git = defaultGit) {
  const root = path.resolve(projectDir);
  const p = (rel) => path.join(root, rel);
  const exists = (rel) => fs.existsSync(p(rel));
  // Reads only a regular file (never a link), at most the first 256 KB; a link is remembered.
  const linked = [];
  const read = (rel) => {
    let fd;
    try {
      const st = fs.lstatSync(p(rel));
      if (st.isSymbolicLink()) { if (!linked.includes(rel)) linked.push(rel); return null; }
      if (!st.isFile()) return null;
      fd = fs.openSync(p(rel), 'r');
      const buf = Buffer.alloc(Math.min(st.size, MAX_READ));
      const n = fs.readSync(fd, buf, 0, buf.length, 0);
      return buf.subarray(0, n).toString('utf8');
    } catch {
      return null;
    } finally {
      if (fd !== undefined) fs.closeSync(fd);
    }
  };
  const readJson = (rel) => { const t = read(rel); if (t === null) return { text: null }; try { return { text: t, data: JSON.parse(t) }; } catch { return { text: t, bad: true }; } };
  const list = (rel) => { try { return fs.readdirSync(p(rel), { withFileTypes: true }); } catch { return []; } };
  const files = (rel) => list(rel).filter((e) => e.isFile()).map((e) => e.name).sort();
  const gitOut = (...args) => { const out = git(root, args); return out === null || out === undefined ? null : String(out).trim(); };
  const rootFiles = files('.');
  const isObject = (v) => v && typeof v === 'object' && !Array.isArray(v);

  const pkg = readJson('package.json');
  const scripts = isObject(pkg.data?.scripts) ? pkg.data.scripts : {};
  const cfg = readJson('.guidebook/config.json');
  const config = isObject(cfg.data) ? cfg.data : {};
  const items = {};

  // stack
  const stacks = [];
  if (exists('package.json')) stacks.push(['node', 'package.json']);
  if (exists('pyproject.toml') && exists('uv.lock')) stacks.push(['python', 'pyproject.toml']);
  if (exists('go.mod')) stacks.push(['go', 'go.mod']);
  if (stacks.length > 1) items.stack = conflict(stacks.map((s) => s[0]), stacks.map((s) => s[1]).join(', '), ['more than one stack']);
  else if (stacks.length === 1) items.stack = found(stacks[0][0], stacks[0][1]);
  else if (exists('Dockerfile')) items.stack = found('docker', 'Dockerfile');
  else items.stack = missing('other');

  // runtime
  const pin = (rel) => { const t = read(rel); return t === null ? null : t.trim().split(/\r?\n/)[0].trim() || null; };
  const runtimes = [
    () => { const v = pin('.nvmrc'); return v && found(v, '.nvmrc'); },
    () => { const v = pin('.node-version'); return v && found(v, '.node-version'); },
    () => { const v = pkg.data?.engines?.node; return typeof v === 'string' && v.trim() ? found(v.trim(), 'package.json engines.node') : null; },
    () => { const v = pin('.python-version'); return v && found(v, '.python-version'); },
    () => { const m = /^\s*requires-python\s*=\s*["']([^"']+)["']/m.exec(read('pyproject.toml') ?? ''); return m && found(m[1].trim(), 'pyproject.toml requires-python'); },
    () => { const m = /^go\s+(\S+)/m.exec(read('go.mod') ?? ''); return m && found(m[1], 'go.mod'); },
  ];
  items.runtime = missing();
  for (const probe of runtimes) {
    const hit = probe();
    if (hit) { items.runtime = hit; break; }
  }

  // packageManager
  const locks = LOCKFILES.filter(([f]) => exists(f));
  const nodeLocks = locks.filter(([, name]) => ['npm', 'pnpm', 'yarn', 'bun'].includes(name));
  if (nodeLocks.length > 1) items.packageManager = conflict(nodeLocks.map((l) => l[1]), nodeLocks.map((l) => l[0]).join(', '), ['more than one node lockfile']);
  else if (locks.length) items.packageManager = found(locks[0][1], locks[0][0]);
  else if (exists('go.mod')) items.packageManager = found('go', 'go.mod');
  else items.packageManager = missing();

  // commands
  const pm = nodeLocks.length === 1 ? nodeLocks[0][1] : 'npm';
  const run = (name) => (name === 'test' ? `${pm} test` : `${pm} run ${name}`);
  const commands = {};
  for (const [key, names] of [['lint', ['lint']], ['typecheck', ['typecheck']], ['test', ['test']], ['e2e', ['e2e', 'test:e2e']], ['build', ['build']]]) {
    const name = names.find((n) => typeof scripts[n] === 'string');
    if (name) commands[key] = run(name);
  }
  items.commands = Object.keys(commands).length ? found(commands, 'package.json scripts') : missing();

  // check
  if (typeof config.check === 'string' && config.check.trim()) items.check = found(config.check, '.guidebook/config.json');
  else {
    const name = ['check', 'verify'].find((n) => typeof scripts[n] === 'string');
    if (name) items.check = found(run(name), `package.json scripts.${name}`);
    else if (exists('scripts/check.sh')) items.check = found('scripts/check.sh', 'scripts/check.sh');
    else if (exists('scripts/check.mjs')) items.check = found('node scripts/check.mjs', 'scripts/check.mjs');
    else items.check = missing();
  }

  // workflows: file to triggers. ci and release are suggestions only, best first; the owner decides (ciWorkflow,
  // releaseWorkflow). A file may be in both lists.
  const rel = (f) => `.github/workflows/${f}`;
  const allWf = files('.github/workflows').filter((f) => /\.ya?ml$/i.test(f));
  const wf = allWf.slice(0, MAX_WORKFLOWS).map((f) => [f, triggers(read(rel(f)) ?? '')]);
  const rank = (score) => wf.map(([f, t]) => [f, score(f, t)]).filter(([, s]) => s > 0).sort((x, y) => y[1] - x[1]).map(([f]) => rel(f));
  const has = (t, ...e) => e.filter((x) => t.includes(x)).length;
  // Files that run on push or pull_request: CI-like names first, housekeeping names last, then both events before one.
  const tier = (f) => (CI_NAME.test(f) ? 2 : HOUSEKEEPING.test(f) ? 0 : 1);
  const ci = rank((f, t) => (has(t, 'push', 'pull_request') ? 10 * tier(f) + has(t, 'push', 'pull_request') : 0));
  const release = rank((f, t) => 2 * Math.min(1, has(t, 'tags', 'release')) + (/release|publish|deploy/i.test(f) ? 1 : 0));
  const firstOf = (list) => wf.find(([f]) => rel(f) === list[0]);
  // confident: the first candidate is a clear answer, so the skill may recommend it. Anything else is only a guess.
  items.ci = ci.length ? { ...found(ci, '.github/workflows'), confident: CI_NAME.test(firstOf(ci)[0]) } : missing();
  items.release = release.length ? { ...found(release, '.github/workflows'), confident: has(firstOf(release)[1], 'tags', 'release') > 0 } : missing();
  // Every file name is listed so the owner can name any of them; triggers are parsed for the first MAX_WORKFLOWS only (null for the rest).
  const listed = [...wf, ...allWf.slice(MAX_WORKFLOWS).map((f) => [f, null])];
  items.workflows = listed.length ? found(Object.fromEntries(listed.map(([f, t]) => [rel(f), t])), '.github/workflows') : missing();
  if (allWf.length > MAX_WORKFLOWS) items.workflows.problems = [`${allWf.length - MAX_WORKFLOWS} more workflow files were not read: only the first ${MAX_WORKFLOWS} are`];

  // dependabot, dockerfile
  const dep = ['.github/dependabot.yml', '.github/dependabot.yaml'].find(exists);
  items.dependabot = dep ? found(dep, dep) : missing();
  items.dockerfile = exists('Dockerfile') ? found('Dockerfile', 'Dockerfile') : missing();

  // plan
  // readConfig would follow a link and read without a limit, so only its default is used.
  const planPath = typeof config.planPath === 'string' && config.planPath.trim()
    ? config.planPath : readConfig(path.join(root, '.no-config')).planPath;
  const planFile = path.resolve(root, planPath);
  const inside = path.relative(root, planFile);
  const planText = inside.startsWith('..') || path.isAbsolute(inside) ? null : read(inside);
  // A configured planPath whose file is missing is kept as the value: render creates the plan there.
  if (planText === null) items.plan = missing(typeof config.planPath === 'string' && config.planPath.trim() ? config.planPath : null);
  else {
    const problems = [];
    if (!/^###\s+M\d+/m.test(planText)) problems.push('no ### M<n> heading');
    if (!/^\s*[-*]\s+\[[ xX]\]/m.test(planText)) problems.push('no task line');
    items.plan = problems.length ? conflict(planPath, planPath, problems) : found(planPath, planPath);
  }

  // ruleFiles
  const rules = [];
  if (exists('CLAUDE.md')) rules.push('CLAUDE.md');
  for (const dir of ['.claude/rules', '.claude/agents']) for (const f of files(dir)) rules.push(`${dir}/${f}`);
  items.ruleFiles = rules.length ? found(rules, 'CLAUDE.md, .claude/rules, .claude/agents') : missing();

  // git facts
  const origin = gitOut('symbolic-ref', '--short', 'refs/remotes/origin/HEAD');
  if (origin) items.defaultBranch = found(origin.replace(/^origin\//, ''), 'git origin/HEAD');
  else {
    const local = ['main', 'master'].find((b) => gitOut('rev-parse', '--verify', '--quiet', `refs/heads/${b}`));
    items.defaultBranch = local ? found(local, 'git branch') : missing();
  }
  const url = gitOut('remote', 'get-url', 'origin');
  items.remote = url ? found(parseRemote(url), 'git remote origin') : missing();
  items.repoVisibility = missing(); // the skill asks the owner; detect never calls gh
  const tags = (gitOut('tag', '--list', '--sort=-v:refname') ?? '').split(/\r?\n/).filter(Boolean);
  items.tags = tags.length ? found({ count: tags.length, latest: tags[0] }, 'git tag') : missing();

  // files in the root
  const named = (re) => rootFiles.find((f) => re.test(f));
  for (const [key, re] of [['licence', /^(licen[sc]e|copying)(\.(md|txt))?$/i], ['changelog', /^changelog(\.(md|txt))?$/i], ['readme', /^readme(\.(md|txt|rst))?$/i]]) {
    const f = named(re);
    items[key] = f ? found(f, f) : missing();
  }

  // SECURITY.md: at the root, in .github or in docs, any case, regular files only
  const sec = ['.', '.github', 'docs'].map((d) => [d, files(d).find((f) => /^security\.md$/i.test(f))]).find(([, f]) => f);
  const secPath = sec ? (sec[0] === '.' ? sec[1] : `${sec[0]}/${sec[1]}`) : null;
  items.security = secPath ? found(secPath, secPath) : missing();

  // hook
  items.hook = exists('.githooks/pre-push')
    ? found({ file: '.githooks/pre-push', hooksPath: gitOut('config', '--local', '--get', 'core.hooksPath') || null }, '.githooks/pre-push')
    : missing();

  // tests
  const testDir = ['tests', 'test', '__tests__'].find((d) => list(d).length > 0);
  const testFile = named(/(\.test\.|\.spec\.|_test\.|^test_)/);
  items.tests = testDir ? found(testDir, testDir) : testFile ? found(testFile, testFile) : missing();

  // config
  if (cfg.text === null) items.config = missing();
  else if (cfg.bad || !isObject(cfg.data)) items.config = conflict(null, '.guidebook/config.json', ['not a JSON object']);
  else {
    const value = {};
    const problems = [];
    for (const k of ['check', 'targets', 'access']) if (k in config) value[k] = config[k];
    if ('check' in config && typeof config.check !== 'string') problems.push('check is not a string');
    if ('targets' in config && !(Array.isArray(config.targets) && config.targets.every((t) => TARGETS.includes(t)))) problems.push('targets is not a list of linux, windows, macos');
    if ('access' in config && !ACCESS.includes(config.access)) problems.push('access is not private or public');
    items.config = problems.length ? conflict(value, '.guidebook/config.json', problems) : found(value, '.guidebook/config.json');
  }

  // setupAnswers
  const setup = readJson('.guidebook/setup.json');
  if (setup.text === null) items.setupAnswers = missing();
  else if (setup.bad || !isObject(setup.data)) items.setupAnswers = conflict(null, '.guidebook/setup.json', ['not a JSON object']);
  else items.setupAnswers = found(setup.data, '.guidebook/setup.json');

  // a link in a read file is a conflict, whatever item the file feeds
  const feeds = {
    '.nvmrc': ['runtime'], '.node-version': ['runtime'], '.python-version': ['runtime'], 'go.mod': ['runtime'],
    'pyproject.toml': ['runtime'], 'package.json': ['runtime', 'commands', 'check'],
    '.guidebook/config.json': ['config', 'check'], '.guidebook/setup.json': ['setupAnswers'], [inside]: ['plan'],
  };
  for (const rel of linked) {
    for (const key of feeds[rel] ?? []) items[key] = conflict(null, rel, [`${rel} is a symbolic link`]);
  }

  // fixed key order
  const order = ['stack', 'runtime', 'packageManager', 'commands', 'check', 'ci', 'release', 'workflows', 'dependabot', 'dockerfile', 'plan', 'ruleFiles',
    'defaultBranch', 'remote', 'repoVisibility', 'tags', 'licence', 'changelog', 'readme', 'security', 'hook', 'tests', 'config', 'setupAnswers'];
  return { items: Object.fromEntries(order.map((k) => [k, items[k]])) };
}

// The triggers of one workflow, read line by line from its `on:` key (no YAML parser), in EVENTS order.
// `push` means pushes to branches; a push block whose only filters are tag filters gives `tags` alone.
// Each line is cut to MAX_LINE characters before any regex runs.
const EVENTS = ['push', 'pull_request', 'tags', 'release', 'schedule', 'workflow_dispatch'];
const indent = (l) => /^ */.exec(l)[0].length;
const keysOf = (s) => [...s.matchAll(/([\w-]+)\s*:/g)].map((m) => m[1]);
// Splits a flow collection's inside at the commas of its top level: `a: {b, c}, d` gives `a: {b, c}` and `d`.
function splitTop(s) {
  const parts = [''];
  let depth = 0;
  for (const ch of s) {
    if (ch === '[' || ch === '{') depth++;
    else if (ch === ']' || ch === '}') depth--;
    if (ch === ',' && depth === 0) parts.push('');
    else parts[parts.length - 1] += ch;
  }
  return parts;
}
const unwrap = (s) => s.trim().replace(/^[[{]/, '').replace(/[\]}]$/, '');
const flowKey = (s) => /^\s*["']?([\w-]+)["']?\s*(?::(.*))?$/s.exec(s);
function triggers(text) {
  const lines = text.split('\n').map((l) => l.slice(0, MAX_LINE).replace(/\r$/, '').replace(/(^|\s)#.*$/, '').trimEnd());
  const i = lines.findIndex((l) => /^(on|"on"|'on')\s*:/.test(l));
  if (i < 0) return [];
  const got = new Set();
  const add = (name, filters) => {
    if (name !== 'push') { if (EVENTS.includes(name) && name !== 'tags') got.add(name); return; }
    const tags = filters.some((k) => k === 'tags' || k === 'tags-ignore');
    if (tags) got.add('tags');
    if (!tags || filters.some((k) => k !== 'tags' && k !== 'tags-ignore')) got.add('push');
  };
  const rest = lines[i].replace(/^[^:]*:/, '').trim();
  if (rest) {
    // `push`, `[push, pull_request]` or `{push: {branches: [main], tags: [v*]}}`
    for (const item of splitTop(unwrap(rest))) {
      const m = flowKey(item);
      if (!m) continue;
      const value = (m[2] ?? '').trim();
      add(m[1], value.startsWith('{') ? splitTop(unwrap(value)).map((x) => flowKey(x)?.[1]).filter(Boolean) : []);
    }
    return EVENTS.filter((e) => got.has(e));
  }
  const block = [];
  for (const l of lines.slice(i + 1)) {
    if (!l.trim()) continue;
    if (indent(l) === 0) break;
    block.push(l);
  }
  const base = block.length ? indent(block[0]) : 0;
  block.forEach((l, j) => {
    if (indent(l) !== base) return;
    const item = /^\s*-\s*([\w-]+)/.exec(l);
    if (item) return add(item[1], []);
    const m = /^\s*([\w-]+)\s*:\s*(.*)$/.exec(l);
    if (!m) return;
    let filters = keysOf(m[2]);
    if (!m[2]) {
      const end = block.findIndex((x, k) => k > j && indent(x) <= base);
      const sub = block.slice(j + 1, end < 0 ? block.length : end);
      const level = sub.length ? indent(sub[0]) : 0;
      filters = sub.filter((x) => indent(x) === level).flatMap((x) => keysOf(x).slice(0, 1));
    }
    add(m[1], filters);
  });
  return EVENTS.filter((e) => got.has(e));
}

// Protocol and URL with userinfo, query string and fragment removed; an unparseable URL is not echoed.
function parseRemote(text) {
  const raw = text.split(/[?#]/)[0];
  const m = /^([a-z][a-z0-9+.-]*):\/\/(?:[^/]*@)?(.*)$/i.exec(raw);
  if (m) return { protocol: m[1].toLowerCase(), url: `${m[1].toLowerCase()}://${m[2]}` };
  if (/^[^\s/@:]+@[^\s/:]+:\S+$/.test(raw)) return { protocol: 'ssh', url: raw };
  return { protocol: 'unknown', url: null };
}

export { detect };

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  try {
    const dir = process.argv[2];
    if (!dir) throw new Error('usage: node detect.mjs <projectDir>');
    if (!fs.existsSync(dir)) throw new Error('folder not found');
    if (!fs.statSync(dir).isDirectory()) throw new Error('not a folder');
    process.stdout.write(`${JSON.stringify(detect(dir))}\n`);
  } catch (e) {
    process.stdout.write(`${JSON.stringify({ error: e.message })}\n`);
    process.exitCode = 1;
  }
}
