// Control panel: a read-only page on 127.0.0.1 showing worktrees, plan position, artifacts, PRs, CI and rule sync.
import { execFileSync } from 'node:child_process';
import http from 'node:http';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { planFacts, readConfig } from '../context-keeper/position.mjs';
import { SAFE_GIT_ARGS } from '../setup/detect.mjs';
import { BLOCK, read } from './map.mjs';
import { defaultBranch, states, textHash } from './status.mjs';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const PLUGIN_DIR = path.resolve(HERE, '..', '..');
const PORT = 4519;
const PORT_TRIES = 20;
const IDLE_MS = 30 * 60_000;
const GH_TTL_MS = 60_000;
const STATE_TTL_MS = 3000;
const MAP = 'docs/plans/harness.plan.md';
const CONFIG = '.guidebook/config.json';

// The only gh calls: read-only, fixed.
const GH = Object.freeze({
  auth: Object.freeze(['auth', 'status']),
  pulls: Object.freeze(['pr', 'list', '--json', 'number,title,headRefName,isDraft', '--limit', '30']),
  runs: Object.freeze(['run', 'list', '--json', 'name,status,conclusion,headBranch', '--limit', '30']),
});

// run(cmd, args, cwd) -> stdout text, or null when the program is missing or fails. Never a shell.
export function defaultRun(cmd, args, cwd) {
  try {
    return execFileSync(cmd, args, {
      cwd, timeout: 8000, encoding: 'utf8', windowsHide: true, maxBuffer: 4 * 1024 * 1024, stdio: ['ignore', 'pipe', 'ignore'],
      env: { ...process.env, GIT_SSH_COMMAND: 'ssh -o BatchMode=yes -o ConnectTimeout=5', GIT_TERMINAL_PROMPT: '0', GIT_ASKPASS: '', GH_PROMPT_DISABLED: '1', GH_NO_UPDATE_NOTIFIER: '1' },
    });
  } catch {
    return null;
  }
}

const clip = (v, n = 200) => String(v ?? '').slice(0, n);

function ghList(text, pick) {
  try {
    const list = JSON.parse(text);
    return Array.isArray(list) ? list.slice(0, 50).map(pick) : null;
  } catch {
    return null;
  }
}

const cache = new WeakMap();

// Pull requests and CI from gh, reused for 60 seconds per run function and folder.
function ghFacts(root, run, now) {
  const byRoot = cache.get(run) ?? new Map();
  cache.set(run, byRoot);
  const hit = byRoot.get(root);
  if (hit && now() - hit.at < GH_TTL_MS) return hit.value;
  const empty = (reason) => ({ pulls: [], ci: [], gh: { available: false, reason } });
  let value;
  if (run('gh', [...GH.auth], root) === null) value = empty('gh is missing or not logged in');
  else {
    const pulls = ghList(run('gh', [...GH.pulls], root), (p) => ({ number: Number(p.number) || 0, title: clip(p.title), headRefName: clip(p.headRefName), isDraft: p.isDraft === true }));
    const ci = ghList(run('gh', [...GH.runs], root), (r) => ({ name: clip(r.name), status: clip(r.status, 40), conclusion: clip(r.conclusion, 40), headBranch: clip(r.headBranch) }));
    value = pulls && ci ? { pulls, ci, gh: { available: true } } : empty('gh did not answer');
  }
  byRoot.set(root, { at: now(), value });
  return value;
}

const tail = (p) => String(p ?? '').split(/[\\/]+/).filter(Boolean).slice(-2).join('/');

// {worktree, branch, ref} for each entry of `git worktree list --porcelain`.
function listWorktrees(text) {
  const out = [];
  for (const block of String(text ?? '').split(/\r?\n\r?\n/)) {
    const wt = /^worktree (.+)$/m.exec(block);
    if (!wt || /^bare$/m.test(block)) continue;
    const br = /^branch refs\/heads\/(.+)$/m.exec(block);
    out.push({ path: wt[1].trim(), branch: br ? br[1].trim() : null });
  }
  return out;
}

const eccVersion = (text) => {
  let current = null;
  for (const line of String(text ?? '').split(/\r?\n/)) {
    const head = /^\s*❯\s+([^@\s]+)@/.exec(line);
    if (head) { current = head[1]; continue; }
    const v = /^\s*Version:\s*(\S+)/.exec(line);
    if (v && current === 'ecc') return v[1];
  }
  return null;
};

// The state shown by the panel (ecc: the installed ECC version when the caller already knows it). Holds no environment value and no remote address.
export function state(projectDir, run = defaultRun, now = Date.now, { pluginDir = PLUGIN_DIR, ecc } = {}) {
  const root = path.resolve(projectDir);
  const git = (cwd, args) => run('git', [...SAFE_GIT_ARGS, ...args], cwd);
  const base = defaultBranch(root, git);
  const planPath = readConfig(root).planPath;
  const show = (ref, file) => git(root, ['show', `${ref}:${file}`]);
  const block = (text) => (text && BLOCK.exec(text) ? BLOCK.exec(text)[0] : '');
  const hashOf = (text) => (text === null ? null : textHash(text));
  const baseFacts = base ? { plan: hashOf(show(base, planPath)), block: textHash(block(show(base, 'CLAUDE.md'))), config: hashOf(show(base, CONFIG)) } : null;

  const worktrees = listWorktrees(git(root, ['worktree', 'list', '--porcelain'])).map((w) => {
    const ref = w.branch ? `refs/heads/${w.branch}` : 'HEAD';
    const status = git(w.path, ['status', '--porcelain']);
    const counts = base ? /^(\d+)\s+(\d+)/.exec(git(root, ['rev-list', '--left-right', '--count', `${base}...${ref}`]) ?? '') : null;
    const planText = show(ref, planPath);
    const rules = baseFacts
      ? { block: textHash(block(show(ref, 'CLAUDE.md'))) === baseFacts.block ? 'same' : 'differs', config: hashOf(show(ref, CONFIG)) === baseFacts.config ? 'same' : 'differs' }
      : { block: 'unknown', config: 'unknown' };
    return {
      path: tail(w.path), // the last two segments only: the full path holds the user name
      branch: w.branch,
      dirty: status === null ? null : status.trim() !== '',
      ahead: counts ? Number(counts[2]) : null,
      behind: counts ? Number(counts[1]) : null,
      plan: planText === null ? null : planFacts(planText),
      differs: baseFacts ? hashOf(planText) !== baseFacts.plan : null,
      rules,
    };
  });

  let mapVersion = null;
  try { mapVersion = /Plugin: (\S+) \|/.exec(read(path.join(root, MAP)))?.[1] ?? null; } catch { /* no map */ }
  let installed = null;
  try { installed = JSON.parse(read(path.join(pluginDir, '.claude-plugin', 'plugin.json'))).version ?? null; } catch { /* unknown */ }

  return {
    default: base,
    worktrees,
    artifacts: states(root, git).map(({ plan, state: s, url }) => ({ plan, state: s, ...(url ? { url } : {}) })),
    ...ghFacts(root, run, now),
    map: { pluginVersion: mapVersion },
    versions: { guidebook: installed, ecc: ecc === undefined ? eccVersion(run('claude', ['plugin', 'list'], root)) : ecc },
  };
}

export const esc = (v) => String(v ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);

const table = (head, rows) => (rows.length
  ? `<div class="wrap"><table><thead><tr>${head.map((h) => `<th>${esc(h)}</th>`).join('')}</tr></thead><tbody>${rows.map((r) => `<tr>${r.map((c) => `<td>${c}</td>`).join('')}</tr>`).join('')}</tbody></table></div>`
  : '<p class="note">None.</p>');
const cut = (t, n = 120) => (t.length > n ? `${t.slice(0, n - 1)}\u2026` : t);
const num = (n) => (n === null || n === undefined ? 'unknown' : esc(n));

// The state as escaped HTML. Every value goes through esc; links only for https addresses.
export function render(s) {
  const wt = (s.worktrees ?? []).map((w) => [
    `<code class="nowrap">${esc(w.branch ?? '(detached)')}</code>`,
    `<code>${esc(tail(w.path))}</code>`,
    w.dirty === null ? 'unknown' : w.dirty ? '<span class="warn">dirty</span>' : '<span class="ok">clean</span>',
    `+${num(w.ahead)} / -${num(w.behind)}`,
    w.plan ? `<span title="${esc(w.plan.task)}">${esc(w.plan.milestone ?? 'unknown')}: ${esc(cut(String(w.plan.task ?? '')))}</span>` : '<span class="muted">none or all ticked</span>',
    w.differs === null ? 'unknown' : w.differs ? '<span class="warn">differs</span>' : 'same',
    `block ${esc(w.rules?.block)}, config ${esc(w.rules?.config)}`,
  ]);
  const art = (s.artifacts ?? []).map((a) => [
    `<code>${esc(a.plan)}</code>`,
    esc(a.state),
    typeof a.url === 'string' && /^https:\/\//.test(a.url) ? `<a href="${esc(a.url)}" rel="noopener noreferrer">${esc(a.url)}</a>` : '<span class="muted">none</span>',
  ]);
  const ghNote = s.gh?.available ? '' : `<p class="note">Pull requests and CI unavailable: ${esc(s.gh?.reason ?? 'unknown')}.</p>`;
  const prs = (s.pulls ?? []).map((p) => [`#${esc(p.number)}`, esc(p.title), `<code>${esc(p.headRefName)}</code>`, p.isDraft ? 'draft' : 'open']);
  const ci = (s.ci ?? []).map((r) => [esc(r.name), `<code>${esc(r.headBranch)}</code>`, esc(r.conclusion || r.status)]);
  return [
    `<p class="note">Default branch: <code>${esc(s.default ?? 'unknown')}</code></p>`,
    '<h2>Worktrees</h2>', table(['Branch', 'Path', 'Tree', 'Ahead / behind', 'Plan position', 'Plan vs default', 'Rule sync'], wt),
    '<h2>Plan pages and artifacts</h2>', table(['Plan', 'State', 'Address'], art),
    '<h2>Pull requests</h2>', ghNote, table(['#', 'Title', 'Branch', 'State'], prs),
    '<h2>CI</h2>', table(['Run', 'Branch', 'Result'], ci),
    '<h2>Versions</h2>',
    `<p class="note">Harness map made by guidebook ${esc(s.map?.pluginVersion ?? 'unknown')}. Installed: guidebook ${esc(s.versions?.guidebook ?? 'unknown')}, ECC ${esc(s.versions?.ecc ?? 'unknown')}.</p>`,
  ].join('\n');
}

// The page, its style and its script: three routes, so the policy needs no inline code.
export function assets() {
  const tmpl = read(path.join(HERE, 'templates', 'panel.html.tmpl'));
  const css = /<style>([\s\S]*?)<\/style>/.exec(tmpl)[1].trim();
  const js = /<script>([\s\S]*?)<\/script>/.exec(tmpl)[1].trim();
  const html = tmpl
    .replace(/<style>[\s\S]*?<\/style>/, '<link rel="stylesheet" href="/panel.css">')
    .replace(/<script>[\s\S]*?<\/script>/, '<script src="/panel.js" defer></script>');
  return { html, css, js };
}

const LOOPBACK = new Set(['127.0.0.1', 'localhost', '[::1]']);
const HOST = /^(127\.0\.0\.1|localhost|\[::1\])(:\d{1,5})?$/i;

function originOk(origin) {
  try {
    const u = new URL(origin);
    return (u.protocol === 'http:' || u.protocol === 'https:') && LOOPBACK.has(u.hostname.toLowerCase());
  } catch {
    return false;
  }
}

// null when the request may proceed; else the status to answer. The port is not compared (port forwarding).
export function guard(headers, method) {
  if (typeof headers.host !== 'string' || !HOST.test(headers.host)) return 403;
  if (headers.origin !== undefined && !originOk(headers.origin)) return 403;
  return method === 'GET' ? null : 405;
}

const CSP = "default-src 'none'; script-src 'self'; style-src 'self'; connect-src 'self'; base-uri 'none'; form-action 'none'; frame-ancestors 'none'";

async function listen(server, port) {
  const tries = port === 0 ? 1 : PORT_TRIES;
  for (let i = 0; i < tries; i++) {
    try {
      await new Promise((resolve, reject) => {
        server.once('error', reject);
        server.listen(port + i, '127.0.0.1', () => { server.off('error', reject); resolve(); });
      });
      return server.address().port;
    } catch (e) {
      if (e.code !== 'EADDRINUSE' || i === tries - 1) throw e;
    }
  }
  return 0;
}

// Starts the panel. Resolves {server, port, url, close}. Exits (onIdle) after 30 minutes without a request.
export async function serve(projectDir, { port = PORT, run = defaultRun, now = Date.now, idleMs = IDLE_MS, checkMs = 60_000, onIdle = () => {}, pluginDir = PLUGIN_DIR } = {}) {
  let last = now();
  const page = assets();
  const ecc = eccVersion(run('claude', ['plugin', 'list'], projectDir));
  let fresh = null;
  const current = () => {
    if (!fresh || now() - fresh.at >= STATE_TTL_MS) fresh = { at: now(), s: state(projectDir, run, now, { pluginDir, ecc }) };
    return fresh.s;
  };
  const server = http.createServer({ requireHostHeader: false }, (req, res) => {
    const send = (code, type, body, extra = {}) => {
      res.writeHead(code, {
        'Content-Type': `${type}; charset=utf-8`, 'Content-Security-Policy': CSP, 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff',
        'Referrer-Policy': 'no-referrer', 'Cross-Origin-Resource-Policy': 'same-origin', ...extra,
      });
      res.end(body);
    };
    const refused = guard(req.headers, req.method);
    if (refused === 403) return send(403, 'text/plain', 'Forbidden');
    if (refused === 405) return send(405, 'text/plain', 'Method not allowed', { Allow: 'GET' });
    last = now();
    const route = String(req.url).split('?')[0];
    if (route === '/panel.js') return send(200, 'text/javascript', page.js);
    if (route === '/panel.css') return send(200, 'text/css', page.css);
    if (route !== '/' && route !== '/state') return send(404, 'text/plain', 'Not found');
    let s;
    try { s = current(); } catch { return send(500, 'text/plain', 'State unavailable'); }
    if (route === '/state') return send(200, 'application/json', JSON.stringify({ state: s, html: render(s) }));
    return send(200, 'text/html', page.html.replace('{{content}}', () => render(s)));
  });
  const actualPort = await listen(server, port);
  const timer = setInterval(() => {
    if (now() - last < idleMs) return;
    clearInterval(timer);
    server.close();
    server.closeAllConnections();
    onIdle();
  }, checkMs);
  timer.unref();
  server.on('close', () => clearInterval(timer));
  return { server, port: actualPort, url: `http://127.0.0.1:${actualPort}`, close: () => new Promise((resolve) => server.close(resolve)) };
}

export async function main(argv) {
  try {
    const args = argv.slice(2);
    const i = args.indexOf('--port');
    const port = i === -1 ? PORT : Number(args[i + 1]);
    const rest = args.filter((_, k) => i === -1 || (k !== i && k !== i + 1));
    if (rest.length !== 1 || !Number.isInteger(port) || port < 0 || port > 65535) throw new Error('usage: node panel.mjs <projectDir> [--port <n>]');
    const s = await serve(path.resolve(rest[0]), { port, onIdle: () => process.exit(0) });
    console.log(JSON.stringify({ url: s.url }));
  } catch (e) {
    console.log(JSON.stringify({ error: String(e.message || e) }));
    process.exitCode = 1;
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) await main(process.argv);
