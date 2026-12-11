// Visibility state: committed slugs per project, published version and hash per machine.
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { readStdin } from '../autonomy/approvals.mjs';
import { findProjectRoot, mode as detectMode, readConfig } from '../context-keeper/position.mjs';
import { defaultGit } from '../setup/detect.mjs';
import { mapInputs, read } from './map.mjs';
import { pageName, plans } from './page.mjs';

function readObject(file) {
  try {
    const v = JSON.parse(fs.readFileSync(file, 'utf8'));
    return v && typeof v === 'object' && !Array.isArray(v) ? v : {};
  } catch {
    return {};
  }
}

// {plan: {slug, url}} from <projectDir>/.guidebook/artifacts.json.
export function readSlugs(projectDir) {
  return readObject(path.join(projectDir, '.guidebook', 'artifacts.json'));
}

const publishedFile = (commonDir) => path.join(commonDir, 'guidebook', 'artifacts.json');

// {plan: {version, hash}} from <git common dir>/guidebook/artifacts.json; {} when missing or malformed.
export function readPublished(commonDir) {
  return readObject(publishedFile(commonDir));
}

export function writePublished(commonDir, plan, { version, hash }) {
  const file = publishedFile(commonDir);
  const all = readObject(file);
  all[plan] = { version, hash };
  fs.mkdirSync(path.dirname(file), { recursive: true });
  const tmp = `${file}.${process.pid}.tmp`;
  fs.writeFileSync(tmp, `${JSON.stringify(all, null, 2)}\n`);
  fs.renameSync(tmp, file);
}

// SHA-256 of the text with a BOM stripped and CRLF turned into LF.
export function textHash(text) {
  return crypto.createHash('sha256').update(text.replace(/^﻿/, '').replace(/\r\n/g, '\n')).digest('hex');
}

const CREDENTIALS = [
  ['github-token', /\b(?:gh[pousr]_[A-Za-z0-9]{36,}|github_pat_[A-Za-z0-9_]{22,})/],
  ['aws-access-key', /\b(?:AKIA|ASIA)[0-9A-Z]{16}\b/],
  ['private-key', /-----BEGIN (?:[A-Z]+ )*PRIVATE KEY-----/],
  ['api-key', /\bsk-[A-Za-z0-9_-]{20,}/],
  ['assignment', /[\w-]*(?:password|token|secret)[\w-]*["']?\s*[:=]\s*["'][^"'\s]{6,}["']/i],
  // unquoted: a value of 6 or more characters holding both a letter and a digit
  ['assignment', /[\w-]*(?:password|passwd|secret)[\w-]*\s*[:=]\s*(?=[^\s"'`]*\d)(?=[^\s"'`]*[A-Za-z])[^\s"'`]{6,}(?=\s|$)/i],
  ['slack-token', /\bxox[abprs]-[A-Za-z0-9-]{10,}/],
  ['google-api-key', /\bAIza[0-9A-Za-z_-]{35}/],
  ['stripe-key', /\bsk_live_[0-9A-Za-z]{16,}/],
  ['url-credentials', /\b[a-z][a-z0-9+.-]*:\/\/[^\s:@/]+:[^\s@/]+@/i],
];

// First value that looks like a credential: {kind, line} (1-based), never the value; null when none.
export function findCredential(text) {
  const lines = text.split(/\r?\n/);
  for (let i = 0; i < lines.length; i++) {
    for (const [kind, re] of CREDENTIALS) if (re.test(lines[i])) return { kind, line: i + 1 };
  }
  return null;
}

const HERE = path.dirname(fileURLToPath(import.meta.url));
const MAP = 'docs/plans/harness.plan.md';
const NOTICE_MAX = 300;
const COMMIT = /\bgit(?:\.exe)?(?:\s+(?:-[cC]\s+\S+|--?\S+))*\s+commit\b/;
const SHELLS = new Set(['Bash', 'PowerShell']);

// The hash meta of a plan's page; null when there is no page or no meta.
function pageHash(root, plan) {
  try {
    return /<meta name="guidebook:hash" content="([0-9a-f]+)"/.exec(read(path.join(root, pageName(plan))))?.[1] ?? null;
  } catch {
    return null;
  }
}

const commonDirOf = (root, git) => {
  const out = git(root, ['rev-parse', '--git-common-dir']);
  return out && out.trim() ? path.resolve(root, out.trim()) : null;
};

// The default branch as a ref `git show` can read: the local branch when it exists, else origin's; null when unknown.
export function defaultBranch(root, git) {
  const has = (ref) => git(root, ['rev-parse', '--verify', '--quiet', ref]) !== null;
  const head = git(root, ['symbolic-ref', '--short', 'refs/remotes/origin/HEAD']);
  const name = head && head.trim().replace(/^origin\//, '');
  if (name) return has(`refs/heads/${name}`) ? name : head.trim();
  return ['main', 'master'].find((b) => has(`refs/heads/${b}`)) ?? null;
}

// One of the design's five states per plan file, tested in table order:
// page stale, unpublished, behind, unverified, current. [{plan, state, url?, version?}]; version is the one this machine recorded.
export function states(projectDir, git = defaultGit) {
  const root = path.resolve(projectDir);
  const slugs = readSlugs(root);
  const dir = commonDirOf(root, git);
  const published = dir ? readPublished(dir) : {};
  const base = defaultBranch(root, git);
  return plans(root).map((plan) => {
    const text = read(path.join(root, plan));
    const slug = slugs[plan];
    const known = published[plan]?.hash;
    const out = { plan, state: 'current' };
    if (typeof slug?.url === 'string') out.url = slug.url;
    if (published[plan]?.version !== undefined) out.version = String(published[plan].version);
    if (pageHash(root, plan) !== textHash(text)) out.state = 'page stale';
    else if (typeof slug?.slug !== 'string') out.state = 'unpublished';
    else if (!known) out.state = 'unverified';
    else if (known !== textHash(base ? git(root, ['show', `${base}:${plan}`]) ?? text : text)) out.state = 'behind';
    return out;
  });
}

const older = (a, b) => {
  const n = (v) => String(v).split(/[-+]/)[0].split('.').map((x) => Number(x) || 0);
  const [x, y] = [n(a), n(b)];
  for (let i = 0; i < Math.max(x.length, y.length); i++) if ((x[i] || 0) !== (y[i] || 0)) return (x[i] || 0) < (y[i] || 0);
  return false;
};

// P4: 'out of date' only when the input hash differs and the installed plugin is not older than the recorded one;
// 'none' when there is no map or it cannot be checked.
export function mapState(projectDir, pluginDir = path.resolve(HERE, '..', '..')) {
  try {
    const m = /Plugin: (\S+) \| Input hash: `([0-9a-f]+)`/.exec(read(path.join(projectDir, MAP)));
    if (!m) return 'none';
    const now = mapInputs(pluginDir, projectDir);
    return now.hash !== m[2] && !older(now.version, m[1]) ? 'out of date' : 'current';
  } catch {
    return 'none';
  }
}

const isLight = (root) => detectMode(root, readConfig(root)) === 'light';
// Plain names are shown; any other name is only counted, so a file name cannot put text into the notice.
const names = (list) => {
  const all = list.map((s) => path.posix.basename(s.plan));
  const plain = all.filter((n) => /^[\w.-]{1,80}$/.test(n));
  const other = all.length - plain.length;
  return { count: all.length, text: [...plain, ...(other ? [`${other} other plan${other > 1 ? 's' : ''}`] : [])].join(', ') };
};

// Session start text, at most 300 characters; '' when everything is current or in light mode.
export function notice(projectDir, git = defaultGit, { pluginDir } = {}) {
  const root = path.resolve(projectDir);
  if (isLight(root)) return '';
  const all = states(root, git);
  const groups = [['page stale', 'Pages stale'], ['behind', 'Artifacts behind'], ['unverified', 'Artifacts unverified']]
    .map(([state, label]) => [label, names(all.filter((s) => s.state === state))]).filter(([, n]) => n.count);
  const map = mapState(root, pluginDir) === 'out of date';
  if (!groups.length && !map) return '';
  const build = (short) => `Visibility: ${[...groups.map(([l, n]) => (short ? `${l} ${n.count}` : `${l}: ${n.text}`)), ...(map ? ['harness map out of date'] : [])].join('. ')}. See guidebook:visibility.`;
  const text = build(false);
  return text.length <= NOTICE_MAX ? text : build(true).slice(0, NOTICE_MAX);
}

const out = (event, additionalContext) => `${JSON.stringify({ hookSpecificOutput: { hookEventName: event, additionalContext } })}\n`;

// PostToolUse: only a shell call with `git commit` costs anything (one git diff-tree).
function afterCommit(input, git) {
  if (!SHELLS.has(input.tool_name) || typeof input.tool_input?.command !== 'string' || !COMMIT.test(input.tool_input.command)) return '';
  if (typeof input.cwd !== 'string' || !input.cwd) return '';
  const root = findProjectRoot(input.cwd);
  if (isLight(root)) return '';
  const touched = (git(root, ['diff-tree', '--no-commit-id', '--name-only', '-r', 'HEAD']) || '').split('\n').map((l) => l.trim());
  const stale = plans(root).filter((p) => touched.includes(p) && pageHash(root, p) !== textHash(read(path.join(root, p))));
  if (!stale.length) return '';
  const text = `Plan committed with a stale page: ${names(stale.map((plan) => ({ plan }))).text}. Run page.mjs for it and commit the page (guidebook:visibility).`;
  return out('PostToolUse', text.slice(0, NOTICE_MAX));
}

// Hook entry: raw stdin text -> stdout text. Never throws, never prints a permission decision.
export function handle(raw, git = defaultGit, opts = {}) {
  try {
    const input = JSON.parse(raw);
    if (!input || typeof input !== 'object') return '';
    if (input.hook_event_name === 'PostToolUse') return afterCommit(input, git);
    if (input.hook_event_name !== 'SessionStart' || typeof input.cwd !== 'string' || !input.cwd) return '';
    const text = notice(findProjectRoot(input.cwd), git, opts);
    return text ? out('SessionStart', text) : '';
  } catch {
    return '';
  }
}

// Records a publish on this machine: the version and the page's hash.
export function record(projectDir, plan, version, git = defaultGit) {
  const root = path.resolve(projectDir);
  const rel = path.posix.normalize(String(plan).replace(/\\/g, '/'));
  const hash = pageHash(root, rel);
  const dir = commonDirOf(root, git);
  if (!version || !String(version).trim()) throw new Error('usage: node status.mjs published <plan> <version>');
  if (!hash) throw new Error(`no page with a hash for ${rel}`);
  if (!dir) throw new Error('not a git repository');
  writePublished(dir, rel, { version: String(version), hash });
  return { plan: rel, version: String(version), hash };
}

export async function main(argv) {
  const [a, b, c] = argv.slice(2);
  process.exitCode = 0;
  if (a === 'notice') {
    let raw;
    try { raw = await readStdin(); } catch { raw = null; }
    if (raw !== null) process.stdout.write(handle(raw));
    return;
  }
  try {
    if (a === 'published') {
      console.log(JSON.stringify(record(findProjectRoot(process.cwd()), b, c)));
    } else {
      if (!a || !fs.statSync(a).isDirectory()) throw new Error('usage: node status.mjs <projectDir> | notice | published <plan> <version>');
      const root = path.resolve(a);
      console.log(JSON.stringify({ mode: isLight(root) ? 'light' : 'full', plans: states(root), map: mapState(root) }));
    }
  } catch (e) {
    console.log(JSON.stringify({ error: String(e.message || e) }));
    process.exitCode = 1;
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) await main(process.argv);
