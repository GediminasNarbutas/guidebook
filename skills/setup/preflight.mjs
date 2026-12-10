#!/usr/bin/env node
// Setup pre-flight: read-only checks before anything is created.
// CLI: node preflight.mjs <projectDir> [--image]
// Prints {"checks":[{"id","status","detail","fix"}],"stop":true|false}; on an internal error
// prints {"error":"..."} and exits 1. Changes nothing, reads no secret, prints no environment
// value other than the detected location.
import fs from 'node:fs';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const STOP_IDS = new Set(['node-path', 'plugins', 'gateguard']);

// Placed before every git subcommand: the inspected repository's own config must not run anything.
export const SAFE_GIT_ARGS = [
  '-c', 'core.sshCommand=', '-c', 'core.fsmonitor=false', '-c', 'credential.helper=',
  '-c', 'core.hooksPath=/dev/null', '-c', 'protocol.ext.allow=never',
];

// run(cmd, args, cwd) -> { code: number|null, stdout: string }; code null when the program did not run.
export function run(cmd, args, cwd) {
  const r = spawnSync(cmd, args, {
    cwd,
    timeout: 10000,
    windowsHide: true,
    encoding: 'utf8',
    env: {
      ...process.env,
      GIT_SSH_COMMAND: 'ssh -o BatchMode=yes -o ConnectTimeout=5',
      GIT_TERMINAL_PROMPT: '0',
      GIT_ASKPASS: '',
    },
  });
  if (r.error || r.status === null) return { code: null, stdout: '' };
  return { code: r.status, stdout: `${r.stdout || ''}${r.stderr || ''}` };
}

function locate(env, platform) {
  if (env.SSH_CONNECTION) return 'ssh';
  if (env.WSL_DISTRO_NAME) return 'wsl';
  if (platform === 'win32') return 'windows';
  if (platform === 'darwin') return 'macos';
  if (platform === 'linux') return 'linux';
  return 'unknown';
}

function protocolOf(url) {
  if (/^https?:\/\//i.test(url)) return 'https';
  if (/^ssh:\/\//i.test(url) || /^[^/\s]+@[^/\s]+:/.test(url)) return 'ssh';
  return 'other';
}

export function parseGh(text) {
  const loggedIn = /Logged in to /.test(text);
  const line = /Token scopes:\s*(.*)/.exec(text);
  const scopes = line ? (line[1].match(/'([^']+)'/g) || []).map((s) => s.slice(1, -1)) : null;
  return { loggedIn, scopes: scopes && scopes.length ? scopes : null };
}

// Reads the text of `claude plugin list`: entries start with "❯ name@market", then a "Status:" line.
export function parsePlugins(text) {
  const enabled = new Set();
  let listed = false;
  let name = null;
  for (const line of text.split(/\r?\n/)) {
    const head = /^\s*❯\s+([^@\s]+)@(\S+)/.exec(line);
    if (head) { name = head[1]; listed = true; continue; }
    const status = /^\s*Status:\s*(.*)$/.exec(line);
    if (status && name) {
      if (/\benabled\b/.test(status[1])) enabled.add(name);
      name = null;
    }
  }
  return { listed, guidebook: enabled.has('guidebook'), ecc: enabled.has('ecc') };
}

export function gather(projectDir, runner = run, opts = {}) {
  const env = opts.env ?? process.env;
  const platform = opts.platform ?? process.platform;
  const sh = (cmd, args) => runner(cmd, args, projectDir);
  const gitRun = (...args) => sh('git', [...SAFE_GIT_ARGS, ...args]);

  const gitVersion = gitRun('--version');
  const git = { present: gitVersion.code === 0, inRepo: false, empty: false };
  if (git.present) {
    git.inRepo = gitRun('rev-parse', '--is-inside-work-tree').code === 0;
    try { git.empty = fs.readdirSync(projectDir).length === 0; } catch { git.empty = false; }
  }

  // sh: true or false when it ran; null when it could not be spawned on Windows (cmd then decides).
  const shRun = sh('sh', ['-c', 'command -v node']);
  const nodePath = {
    sh: shRun.code === null && platform === 'win32' ? null : shRun.code === 0,
    cmd: platform === 'win32' ? sh('cmd', ['/c', 'where', 'node']).code === 0 : null,
  };

  const ghRun = sh('gh', ['auth', 'status']);
  const gh = ghRun.code === null
    ? { present: false, loggedIn: false, scopes: null }
    : { present: true, ...parseGh(ghRun.stdout), loggedIn: ghRun.code === 0 && parseGh(ghRun.stdout).loggedIn };

  // Local only: the remote URL is read, the remote is never contacted.
  const remote = { protocol: null, github: false };
  if (git.present && git.inRepo) {
    const url = gitRun('remote', 'get-url', 'origin');
    if (url.code === 0 && url.stdout.trim()) {
      const raw = url.stdout.trim();
      remote.protocol = protocolOf(raw);
      remote.github = /^(https?:\/\/([^/@]*@)?|ssh:\/\/([^/@]*@)?|[^/\s@]+@)github\.com([:/]|$)/i.test(raw);
    }
  }

  const docker = { wanted: Boolean(opts.image), present: null, daemon: null };
  if (docker.wanted) {
    docker.present = sh('docker', ['--version']).code === 0;
    if (docker.present) {
      const info = sh('docker', ['info']);
      docker.daemon = info.code === null ? 'unanswered' : info.code === 0;
    }
  }

  const list = sh('claude', ['plugin', 'list']);
  const plugins = list.code === 0 ? parsePlugins(list.stdout) : { listed: false, guidebook: false, ecc: false };

  return {
    git,
    location: locate(env, platform),
    nodePath,
    gh,
    remote,
    docker,
    plugins,
    gateguardOff: String(env.ECC_GATEGUARD ?? '').trim().toLowerCase() === 'off',
  };
}

const check = (id, status, detail, fix = '') => ({ id, status, detail, fix });

export function evaluate(f) {
  const checks = [];

  if (!f.git.present) checks.push(check('git', 'fail', 'git is not installed', 'Install git, then run setup again.'));
  else if (f.git.inRepo || f.git.empty) checks.push(check('git', 'pass', f.git.inRepo ? 'inside a git repository' : 'empty folder'));
  else checks.push(check('git', 'fail', 'folder has files and is not a git repository', 'Run git init (setup offers it).'));

  checks.push(f.location === 'unknown'
    ? check('location', 'fail', 'could not tell where the work runs', 'Ask the owner: Windows, WSL, Linux or SSH.')
    : check('location', 'pass', `detected ${f.location}; owner confirms`));

  const probes = [['sh', f.nodePath.sh], ['cmd', f.nodePath.cmd]].filter(([, ok]) => ok !== null);
  const missing = probes.filter(([, ok]) => !ok).map(([name]) => name);
  const shNote = f.nodePath.sh === null ? ' (sh could not be run; cmd decided)' : '';
  checks.push(missing.length === 0
    ? check('node-path', 'pass', `node is on PATH in a non-interactive shell${shNote}`)
    : check('node-path', 'fail', `node not found in a non-interactive shell (${missing.join(', ')})`,
      'Hooks would not run. Put node on the PATH that non-interactive shells use (for example in ~/.profile or the system PATH), then run setup again.'));

  if (!f.gh.present) {
    checks.push(check('gh-auth', 'fail', 'gh is not installed', 'Install the GitHub CLI, then run: gh auth login'));
    checks.push(check('gh-scopes', 'skip', 'gh is not available'));
  } else if (!f.gh.loggedIn) {
    checks.push(check('gh-auth', 'fail', 'gh is not logged in', 'Owner runs: gh auth login'));
    checks.push(check('gh-scopes', 'skip', 'not logged in'));
  } else {
    checks.push(check('gh-auth', 'pass', 'gh is logged in'));
    if (f.gh.scopes === null) {
      checks.push(check('gh-scopes', 'warn', 'no token scopes shown (fine-grained token or GH_TOKEN); cannot be checked, the first push will tell'));
    } else {
      const has = (s) => f.gh.scopes.includes(s);
      const needWorkflow = f.remote.protocol === 'https';
      if (!has('repo')) checks.push(check('gh-scopes', 'fail', 'gh token lacks repo', `Owner runs: gh auth refresh -s ${needWorkflow && !has('workflow') ? 'repo,workflow' : 'repo'}`));
      else if (needWorkflow && !has('workflow')) {
        checks.push(check('gh-scopes', 'warn', 'gh token lacks workflow; a push of workflow files may be refused if git uses this token', 'Owner runs: gh auth refresh -s workflow'));
      } else checks.push(check('gh-scopes', 'pass', `token has ${needWorkflow ? 'repo and workflow' : 'repo'}`));
    }
  }

  if (f.remote.protocol === null) checks.push(check('remote', 'skip', 'no remote yet'));
  else {
    const proof = f.remote.protocol === 'https' && f.remote.github ? '; reachability is proven by the first push' : '';
    const uses = f.remote.protocol === 'https' || f.remote.protocol === 'ssh' ? f.remote.protocol : 'another protocol';
    checks.push(check('remote', 'pass', `remote origin uses ${uses}${proof}`));
  }

  if (!f.docker.wanted) checks.push(check('docker', 'skip', 'no image wanted'));
  else if (f.docker.present && f.docker.daemon === 'unanswered') checks.push(check('docker', 'warn', 'docker did not answer in time', 'start Docker, or let CI build the image'));
  else if (f.docker.present && f.docker.daemon === false) checks.push(check('docker', 'warn', 'docker is installed but the daemon is not running', 'start Docker, or let CI build the image'));
  else if (f.docker.present) checks.push(check('docker', 'pass', 'docker is present'));
  else checks.push(check('docker', 'fail', 'docker is not installed', 'The image step becomes a plan task.'));

  if (f.plugins.listed && f.plugins.guidebook && f.plugins.ecc) checks.push(check('plugins', 'pass', 'guidebook and ecc are enabled'));
  else {
    const lacking = !f.plugins.listed ? 'claude plugin list gave no result' : [!f.plugins.guidebook && 'guidebook', !f.plugins.ecc && 'ecc'].filter(Boolean).join(' and ') + ' not enabled';
    checks.push(check('plugins', 'fail', lacking, 'Install and enable the guidebook and ecc plugins, then run setup again.'));
  }

  checks.push(f.gateguardOff
    ? check('gateguard', 'fail', 'ECC_GATEGUARD is off', 'Unset ECC_GATEGUARD or set it to on, then run setup again.')
    : check('gateguard', 'pass', 'ECC_GATEGUARD is not off'));

  return { checks, stop: !f.git.present || checks.some((c) => c.status === 'fail' && STOP_IDS.has(c.id)) };
}

function main(argv) {
  const args = argv.slice(2);
  const image = args.includes('--image');
  const dir = args.find((a) => !a.startsWith('--'));
  try {
    if (!dir) throw new Error('usage: node preflight.mjs <projectDir> [--image]');
    const root = path.resolve(dir);
    if (!fs.statSync(root).isDirectory()) throw new Error('not a folder');
    process.stdout.write(`${JSON.stringify(evaluate(gather(root, run, { image })))}\n`);
  } catch (e) {
    process.stdout.write(`${JSON.stringify({ error: e && e.code === 'ENOENT' ? 'folder not found' : String(e && e.message ? e.message : e) })}\n`);
    process.exit(1);
  }
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) main(process.argv);
