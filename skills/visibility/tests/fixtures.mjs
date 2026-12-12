// Test helper, not a test: temp projects for visibility tests.
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

export function write(root, rel, text) {
  const p = path.join(root, rel);
  fs.mkdirSync(path.dirname(p), { recursive: true });
  fs.writeFileSync(p, text);
}

const json = (o) => `${JSON.stringify(o, null, 2)}\n`;
const PLAN = 'docs/plans/app.plan.md';
const planText = (task) => `# App plan\n\n### M0 Start\n\n- [ ] ${task}\n`;
const claudeMd = (rule) => `# Rules\n\n<!-- guidebook:start -->\n${rule}\n<!-- guidebook:end -->\n`;

const full = () => ({
  '.guidebook/config.json': json({ planPath: PLAN }),
  [PLAN]: planText('First task'),
  'CLAUDE.md': claudeMd('Autonomy: ask.'),
});

const KINDS = {
  light: () => ({ 'README.md': '# Demo\n' }),
  full,
  // The page's hash meta no longer matches the plan text.
  'stale-page': () => ({
    ...full(),
    'docs/plans/app.plan.html': '<!doctype html>\n<title>App plan</title>\n<meta name="guidebook:hash" content="0000">\n',
  }),
  published: () => ({
    ...full(),
    '.guidebook/artifacts.json': json({ [PLAN]: { slug: 'slug-1', url: 'https://example.invalid/a/slug-1' } }),
  }),
  'two-worktrees': full,
};

// Files each kind holds; the second worktree of two-worktrees is checked separately.
export const KIND_FILES = Object.fromEntries(Object.entries(KINDS).map(([k, f]) => [k, Object.keys(f())]));

// Only a folder this process made, directly inside the OS temp folder and named gb-vis-*, is ever removed.
const made = [];
export function cleanup() {
  const tmp = fs.realpathSync.native(os.tmpdir());
  while (made.length) {
    const root = made.pop();
    try {
      if (path.dirname(fs.realpathSync.native(root)) === tmp && path.basename(root).startsWith('gb-vis-')) fs.rmSync(root, { recursive: true, force: true });
    } catch { /* already gone */ }
  }
}
process.on('exit', cleanup);

function git(cwd, ...args) {
  return execFileSync('git', ['-c', 'user.name=t', '-c', 'user.email=t@example.invalid', '-c', 'commit.gpgsign=false', ...args], { cwd, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] }).trim();
}

// Absolute git common directory of any worktree of a repository.
export const commonDir = (cwd) => path.resolve(cwd, git(cwd, 'rev-parse', '--git-common-dir'));

// The second worktree of a two-worktrees project lives beside it.
export const worktreeOf = (root) => `${root}-wt`;

export function makeProject(kind) {
  if (!KINDS[kind]) throw new Error(`unknown project kind: ${kind}`);
  const root = fs.realpathSync.native(fs.mkdtempSync(path.join(os.tmpdir(), `gb-vis-${kind}-`)));
  made.push(root);
  for (const [rel, text] of Object.entries(KINDS[kind]())) write(root, rel, text);
  if (kind === 'two-worktrees') {
    const wt = worktreeOf(root);
    made.push(wt);
    git(root, 'init', '-q', '-b', 'main');
    git(root, 'add', '-A');
    git(root, 'commit', '-q', '-m', 'init');
    git(root, 'worktree', 'add', '-q', '-b', 'other', wt);
    write(wt, PLAN, planText('Other task'));
    write(wt, 'CLAUDE.md', claudeMd('Autonomy: auto.'));
    git(wt, 'add', '-A');
    git(wt, 'commit', '-q', '-m', 'differ');
  }
  return root;
}
