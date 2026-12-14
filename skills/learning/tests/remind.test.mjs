import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import { enabled, remind } from '../remind.mjs';
import { entry, HOSTILE, lessonsFile, SECRET, tmpProject, write } from './fixtures.mjs';

const REMIND = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'remind.mjs');
const MILESTONE = (n) => `Guidebook lessons: a milestone was committed. If it had a HIGH or CRITICAL finding, a fix that failed twice or an owner correction, record a lesson with its evidence.${n ? ` The lessons file holds ${n} ${n === 1 ? 'lesson' : 'lessons'}, open and closed: propose or retire the open ones at this gate, batched.` : ''} See guidebook:learning.`;
const BLOCKED = 'Guidebook lessons: a task was stopped as blocked. Record what failed and what was tried as a lesson with its evidence. See guidebook:learning.';
const expected = (text) => `${JSON.stringify({ hookSpecificOutput: { hookEventName: 'PostToolUse', additionalContext: text } })}\n`;

// A project in full mode inside a git repository, unless an option says otherwise.
function project({ config = '{}', lessons, git = true, full = true } = {}) {
  const root = tmpProject();
  if (git) fs.mkdirSync(path.join(root, '.git'));
  if (full) write(root, '.guidebook/config.json', config);
  if (lessons !== undefined) write(root, 'docs/LESSONS.md', lessons);
  return root;
}

// A git double: records every call, answers with the subject.
function fakeGit(subject) {
  const f = (root, args) => {
    f.calls.push(args);
    if (subject instanceof Error) throw subject;
    return `${subject}\n`;
  };
  f.calls = [];
  return f;
}

const input = (cwd, over = {}) => ({ tool_name: 'Bash', tool_input: { command: 'git commit -m "m3: panel"' }, cwd, ...over });

test('a command without git commit gives empty output and no git call', () => {
  const root = project();
  for (const command of ['ls', 'git status', 'git log -1', 'echo commit', '', 'git  commits']) {
    const git = fakeGit('m3: panel');
    assert.equal(remind(input(root, { tool_input: { command } }), { git }), '', command);
    assert.equal(git.calls.length, 0, command);
  }
  for (const tool_input of [undefined, null, {}, { command: 5 }, 'git commit']) {
    const git = fakeGit('m3: panel');
    assert.equal(remind(input(root, { tool_input }), { git }), '', String(tool_input));
    assert.equal(git.calls.length, 0);
  }
});

test('a git commit makes exactly one git call, log -1 --format=%s, as an argument array', () => {
  const root = project();
  for (const tool_name of ['Bash', 'PowerShell']) {
    const git = fakeGit('wip: nothing');
    remind(input(root, { tool_name }), { git });
    assert.equal(git.calls.length, 1);
    assert.deepEqual(git.calls[0], ['log', '-1', '--format=%s']);
  }
});

test('a milestone subject gives the milestone text with the count', () => {
  const root = project({ lessons: lessonsFile('clean') });
  for (const subject of ['m3: panel', 'm5b: pings', 'm10: ten', 'chore(m1): x', 'chore(m5b): pings', 'chore(m10): ten']) {
    assert.equal(remind(input(root), { git: fakeGit(subject) }), expected(MILESTONE(2)), subject);
  }
});

test('a blocked subject gives the blocked text', () => {
  const root = project({ lessons: lessonsFile('clean') });
  for (const subject of ['wip: blocked - x', 'wip(m2): blocked - x', 'wip(m12b): blocked']) {
    assert.equal(remind(input(root), { git: fakeGit(subject) }), expected(BLOCKED), subject);
  }
});

test('any other subject gives empty output', () => {
  const root = project({ lessons: lessonsFile('clean') });
  for (const subject of ['feat: m3: x', 'wip(m2): x', 'fix: unblocked', '', 'm3', 'm3:', 'M3: x', 'wip: blockedness', 'chore: wip: blocked',
    'chore: x', 'chore(release): version 0.6.0', 'docs(learning): m0: x', 'chore(m3):', 'chore(M3): x', 'chore(m): x', 'feat(m3): x']) {
    assert.equal(remind(input(root), { git: fakeGit(subject) }), '', subject);
  }
  assert.equal(remind(input(root), { git: () => null }), '');
});

test('the count is every L heading, open or closed, 0 for a missing file, and no other word of the file', () => {
  const count = (root) => JSON.parse(remind(input(root), { git: fakeGit('m1: x') })).hookSpecificOutput.additionalContext;
  assert.equal(count(project()), MILESTONE(0));
  assert.equal(count(project({ lessons: '' })), MILESTONE(0));
  const many = `# Lessons\n\n${[1, 2, 3, 4, 5].map((n) => entry(n, { status: 'proposed (Q1)' })).join('\n\n')}\n\n#### L9: not a lesson heading\n`;
  assert.equal(count(project({ lessons: many })), MILESTONE(5));
  assert.equal(count(project({ lessons: many.replace(/\n/g, '\r\n') })), MILESTONE(5));
  assert.equal(count(project({ lessons: `${entry(1)}\n` })), MILESTONE(1));
  assert.ok(!MILESTONE(0).includes('holds') && MILESTONE(1).includes('1 lesson,') && MILESTONE(5).includes('open and closed'));
  for (const kind of ['hostile', 'credential']) {
    const out = remind(input(project({ lessons: lessonsFile(kind) })), { git: fakeGit('m1: x') });
    assert.equal(out, expected(MILESTONE(2)), kind);
    assert.ok(!out.includes('ignore') && !out.includes(SECRET) && !out.includes(HOSTILE), kind);
  }
});

test('silent, with no git call: key off, light mode, no repository, a subagent, another tool', () => {
  const cases = {
    'lessonRemind false': [project({ config: '{"lessonRemind":false}' }), {}],
    'light mode': [project({ full: false }), {}],
    'no repository': [project({ git: false }), {}],
    'agent_id': [project(), { agent_id: 'a1' }],
    'Edit': [project(), { tool_name: 'Edit' }],
    'Read': [project(), { tool_name: 'Read' }],
    'no tool_name': [project(), { tool_name: undefined }],
    'no cwd': [project(), { cwd: undefined }],
    'empty cwd': [project(), { cwd: '' }],
  };
  for (const [name, [root, over]] of Object.entries(cases)) {
    const git = fakeGit('m3: panel');
    assert.equal(remind(input(root, over), { git }), '', name);
    assert.equal(git.calls.length, 0, name);
  }
});

test('on by default: a missing or malformed config and any value but false', () => {
  const configs = ['{}', '{"lessonRemind":true}', '{"lessonRemind":"false"}', '{"lessonRemind":0}', '{"lessonRemind":null}', '{"ping":false}', '{broken', '', '[]', 'null', '42', '\uFEFF{}'];
  for (const config of configs) {
    const root = project({ config });
    assert.equal(remind(input(root), { git: fakeGit('m3: panel') }), expected(MILESTONE(0)), JSON.stringify(config));
    assert.equal(enabled(root), true, JSON.stringify(config));
  }
  const missing = project({ full: false });
  write(missing, 'docs/PLAN.md', '# Plan\n');
  assert.equal(enabled(missing), true);
  assert.equal(remind(input(missing), { git: fakeGit('m3: panel') }), expected(MILESTONE(0)));
  assert.equal(enabled(project({ config: '\uFEFF{"lessonRemind":false}' })), false);
  assert.equal(enabled(project({ config: '{"lessonRemind":false}' })), false);
});

test('every output is the one JSON shape, at most 300 characters, with no decision field', () => {
  const lessons = `# Lessons\n\n${Array.from({ length: 3000 }, (_, i) => `### L${i + 1}: t`).join('\n')}\n`;
  for (const subject of ['m3: panel', 'wip: blocked - x', 'wip(m2): blocked - x']) {
    const out = remind(input(project({ lessons })), { git: fakeGit(subject) });
    assert.ok(out.endsWith('\n'));
    const j = JSON.parse(out);
    assert.deepEqual(Object.keys(j), ['hookSpecificOutput']);
    assert.deepEqual(Object.keys(j.hookSpecificOutput).sort(), ['additionalContext', 'hookEventName']);
    assert.equal(j.hookSpecificOutput.hookEventName, 'PostToolUse');
    assert.ok(j.hookSpecificOutput.additionalContext.length <= 300, subject);
    for (const word of ['decision', 'permissionDecision', 'updatedPermissions']) assert.ok(!out.includes(word), word);
  }
  assert.ok(MILESTONE(99999).length <= 300);
});

test('a git that throws, a config that cannot be read and a bad input give empty output', () => {
  assert.equal(remind(input(project()), { git: fakeGit(new Error('no git')) }), '');
  const unreadable = project({ full: false });
  fs.mkdirSync(path.join(unreadable, '.guidebook', 'config.json'), { recursive: true });
  const git = fakeGit('m3: panel');
  assert.equal(remind(input(unreadable), { git }), '');
  assert.equal(git.calls.length, 0);
  for (const bad of [undefined, null, '', 42, [], 'git commit', { tool_name: 'Bash' }, { tool_name: 'Bash', tool_input: { command: 'git commit' } }]) {
    assert.equal(remind(bad, { git: fakeGit('m3: x') }), '', JSON.stringify(bad));
  }
});

test('the CLI exits 0 with empty stdout for malformed, empty, non-object and huge stdin', () => {
  const huge = JSON.stringify({ tool_name: 'Bash', tool_input: { command: 'git commit'.padEnd(1_100_000, ' ') }, cwd: '.' });
  for (const stdin of ['{broken', '', '{}', '[]', '42', 'null', '"x"', huge]) {
    const r = spawnSync(process.execPath, [REMIND], { input: stdin, encoding: 'utf8' });
    assert.equal(r.status, 0, stdin.slice(0, 20));
    assert.equal(r.stdout, '', stdin.slice(0, 20));
  }
});

test('the source imports no network module, calls no fetch and names no write or the grant record', () => {
  const src = fs.readFileSync(REMIND, 'utf8');
  assert.ok(!/(?:from\s+|import\(|require\()\s*['"](?:node:)?(?:http|https|net|dgram|dns)['"/]/.test(src));
  assert.ok(!/\bfetch\b/.test(src));
  for (const word of ['trust', 'writeFile', 'appendFile', 'rename', 'unlink']) assert.ok(!src.includes(word), word);
  const members = [...src.matchAll(/\bfs\.(\w+)/g)].map((m) => m[1]);
  assert.ok(members.length > 0);
  for (const m of members) assert.ok(['readFileSync', 'existsSync'].includes(m), `fs.${m}`);
});
