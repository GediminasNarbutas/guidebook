// PostToolUse hook: after a milestone or blocked commit, remind the session to record lessons.
// Prints one of the fixed texts and a number, never lesson text. Writes nothing, never blocks, always exits 0.
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { readStdin } from '../autonomy/approvals.mjs';
import { findProjectRoot, mode, readConfig } from '../context-keeper/position.mjs';

const SHELLS = new Set(['Bash', 'PowerShell']);
const MILESTONE = /^(?:m\d+[a-z]?|chore\(m\d+[a-z]?\)): /;
const BLOCKED = /^wip(?:\(m\d+[a-z]?\))?: blocked(?:\s|$)/;
const TEXTS = {
  milestone: (n) => `Guidebook lessons: a milestone was committed. If it had a HIGH or CRITICAL finding, a fix that failed twice or an owner correction, record a lesson with its evidence.${n ? ` The lessons file holds ${n} ${n === 1 ? 'lesson' : 'lessons'}, open and closed: propose or retire the open ones at this gate, batched.` : ''} See guidebook:learning.`,
  blocked: () => 'Guidebook lessons: a task was stopped as blocked. Record what failed and what was tried as a lesson with its evidence. See guidebook:learning.',
};

// False when .guidebook/config.json holds "lessonRemind": false or cannot be read; a missing or malformed file is on.
export function enabled(projectDir) {
  let raw;
  try {
    raw = fs.readFileSync(path.join(projectDir, '.guidebook', 'config.json'), 'utf8').replace(/^\uFEFF/, '');
  } catch (err) {
    return err.code === 'ENOENT';
  }
  try {
    return JSON.parse(raw)?.lessonRemind !== false;
  } catch {
    return true;
  }
}

function defaultGit(root, args) {
  try {
    return execFileSync('git', args, { cwd: root, timeout: 5000, encoding: 'utf8', windowsHide: true, stdio: ['ignore', 'pipe', 'ignore'] });
  } catch {
    return null;
  }
}

// The number of `### L<n>` headings, open or closed; no other character of the file is read into the output.
function count(root) {
  try {
    return (fs.readFileSync(path.join(root, 'docs', 'LESSONS.md'), 'utf8').match(/^### L\d+:/gm) || []).length;
  } catch {
    return 0;
  }
}

// Hook entry: input object -> stdout text. Never throws, never prints a permission decision.
export function remind(input, { git = defaultGit } = {}) {
  try {
    if (!input || typeof input !== 'object' || input.agent_id != null || !SHELLS.has(input.tool_name)) return '';
    const command = input.tool_input?.command;
    if (typeof command !== 'string' || !command.includes('git commit') || typeof input.cwd !== 'string' || !input.cwd) return '';
    const root = findProjectRoot(input.cwd);
    if (!fs.existsSync(path.join(root, '.git')) || mode(root, readConfig(root)) === 'light' || !enabled(root)) return '';
    const subject = (git(root, ['log', '-1', '--format=%s']) || '').trim();
    const text = MILESTONE.test(subject) ? TEXTS.milestone(count(root)) : BLOCKED.test(subject) ? TEXTS.blocked() : '';
    return text ? `${JSON.stringify({ hookSpecificOutput: { hookEventName: 'PostToolUse', additionalContext: text } })}\n` : '';
  } catch {
    return '';
  }
}

export async function main() {
  process.exitCode = 0;
  try {
    const raw = await readStdin();
    if (raw !== null) process.stdout.write(remind(JSON.parse(raw)));
  } catch {
    // ignored: a reminder cannot block
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) await main();
