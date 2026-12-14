import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { findProjectRoot, readConfig, mode, positionBlock } from '../position.mjs';

let hasGit = true;
try { execFileSync('git', ['--version'], { stdio: 'ignore' }); } catch { hasGit = false; }
const gitSkip = hasGit ? false : 'git is not installed';

const tmp = () => fs.mkdtempSync(path.join(os.tmpdir(), 'gb-pos-'));
const write = (root, rel, text) => {
  const p = path.join(root, rel);
  fs.mkdirSync(path.dirname(p), { recursive: true });
  fs.writeFileSync(p, text);
};
const git = (root, ...args) => execFileSync('git', args, { cwd: root, stdio: 'ignore' });
const initRepo = (root) => {
  git(root, 'init', '-b', 'main');
  git(root, 'config', 'user.email', 't@example.com');
  git(root, 'config', 'user.name', 't');
  git(root, 'config', 'commit.gpgsign', 'false');
};
const commitAll = (root) => { git(root, 'add', '-A'); git(root, 'commit', '-m', 'init'); };
const cfg = (over = {}) => ({ autonomy: 'ask', planPath: 'docs/PLAN.md', questionsPath: 'docs/OPEN-QUESTIONS.md', ...over });

const PLAN_MID = `# Plan\n\n### M1 Done thing\n- [x] one\n- [x] two\n\n### M2 Current thing\n- [x] three\n- [ ] write the parser\n- [ ] later\n`;
const PLAN_DONE = `# Plan\n\n### M1 Done thing\n- [x] one\n- [x] two\n`;

test('findProjectRoot walks up to the folder with .git', () => {
  const root = tmp();
  fs.mkdirSync(path.join(root, '.git'));
  const deep = path.join(root, 'a', 'b');
  fs.mkdirSync(deep, { recursive: true });
  assert.equal(findProjectRoot(deep), root);
});

test('findProjectRoot falls back to cwd when no .git above', () => {
  const root = tmp();
  const deep = path.join(root, 'x');
  fs.mkdirSync(deep);
  const found = findProjectRoot(deep);
  // A .git above the temp dir (unlikely) would be legitimate; accept only cwd or an ancestor with .git.
  assert.ok(found === deep || fs.existsSync(path.join(found, '.git')));
});

test('readConfig defaults when missing', () => {
  const root = tmp();
  assert.deepEqual(readConfig(root), cfg());
});

test('readConfig falls back to defaults when malformed', () => {
  const root = tmp();
  write(root, '.guidebook/config.json', '{not json');
  assert.deepEqual(readConfig(root), cfg());
});

test('readConfig merges valid keys over defaults', () => {
  const root = tmp();
  write(root, '.guidebook/config.json', JSON.stringify({ autonomy: 'push', planPath: 'p.md' }));
  assert.deepEqual(readConfig(root), cfg({ autonomy: 'push', planPath: 'p.md' }));
});

test('mode: light without .guidebook or plan', () => {
  const root = tmp();
  assert.equal(mode(root, readConfig(root)), 'light');
});

test('mode: full with .guidebook folder', () => {
  const root = tmp();
  fs.mkdirSync(path.join(root, '.guidebook'));
  assert.equal(mode(root, readConfig(root)), 'full');
});

test('mode: full with plan file', () => {
  const root = tmp();
  write(root, 'docs/PLAN.md', PLAN_DONE);
  assert.equal(mode(root, readConfig(root)), 'full');
});

test('position: no plan file', () => {
  const root = tmp();
  const out = positionBlock(root, readConfig(root));
  assert.match(out, /no plan/i);
  assert.ok(out.length <= 1500);
});

test('position: all tasks ticked', () => {
  const root = tmp();
  write(root, 'docs/PLAN.md', PLAN_DONE);
  const out = positionBlock(root, readConfig(root));
  assert.match(out, /all tasks ticked/i);
});

test('position: mid-milestone names milestone and first unchecked task', () => {
  const root = tmp();
  write(root, 'docs/PLAN.md', PLAN_MID);
  const out = positionBlock(root, readConfig(root));
  assert.match(out, /M2 Current thing/);
  assert.match(out, /write the parser/);
  assert.doesNotMatch(out, /later/);
  assert.doesNotMatch(out, /all tasks ticked/i);
});

test('position: counts open questions', () => {
  const root = tmp();
  write(root, 'docs/PLAN.md', PLAN_MID);
  write(root, 'docs/OPEN-QUESTIONS.md', '# Open\n\n### Q1: a\ntext\n\n### Q7: b\n\n## not a question\n### Qx: nope\n');
  const out = positionBlock(root, readConfig(root));
  assert.match(out, /open questions: 2/i);
});

test('position: custom planPath is honoured', () => {
  const root = tmp();
  write(root, 'plans/x.md', PLAN_MID);
  const out = positionBlock(root, cfg({ planPath: 'plans/x.md' }));
  assert.match(out, /write the parser/);
});

test('position: block is capped at 1500 characters', () => {
  const root = tmp();
  write(root, 'docs/PLAN.md', `### ${'H'.repeat(3000)}\n- [ ] ${'t'.repeat(3000)}\n`);
  const out = positionBlock(root, readConfig(root));
  assert.ok(out.length <= 1500, `length ${out.length}`);
});

test('position: git failure gives unknown, never throws', () => {
  const root = tmp(); // not a repo; also covers a missing git binary shape
  write(root, 'docs/PLAN.md', PLAN_MID);
  const out = positionBlock(root, readConfig(root));
  assert.match(out, /branch: unknown/i);
});

test('position: clean repo', { skip: gitSkip }, () => {
  const root = tmp();
  initRepo(root);
  write(root, 'docs/PLAN.md', PLAN_MID);
  commitAll(root);
  const out = positionBlock(root, readConfig(root));
  assert.match(out, /branch: main/i);
  assert.match(out, /clean/i);
});

test('position: dirty tree counts changed files', { skip: gitSkip }, () => {
  const root = tmp();
  initRepo(root);
  write(root, 'docs/PLAN.md', PLAN_MID);
  commitAll(root);
  write(root, 'a.txt', 'a');
  write(root, 'b.txt', 'b');
  const out = positionBlock(root, readConfig(root));
  assert.match(out, /dirty \(2 changed files\)/i);
});

test('position: question headings inside a fenced code block are not counted', () => {
  const root = tmp();
  write(root, 'docs/PLAN.md', PLAN_MID);
  write(root, 'docs/OPEN-QUESTIONS.md', '# Open\n\n### Q1: a\n\n### Q2: b\n\n```\n### Q3: example\n```\n\n~~~md\n### Q4: example\n~~~\n');
  assert.match(positionBlock(root, readConfig(root)), /open questions: 2/i);
});

test('position: two question headings count 2', () => {
  const root = tmp();
  write(root, 'docs/PLAN.md', PLAN_MID);
  write(root, 'docs/OPEN-QUESTIONS.md', '### Q3: a\n\n### Q9: b\n');
  assert.match(positionBlock(root, readConfig(root)), /open questions: 2/i);
});

test('position: fenced headings and checkboxes are ignored', () => {
  const root = tmp();
  write(root, 'docs/PLAN.md', '### M1 Real milestone\n- [x] a\n```\n# Example\n- [ ] example task in fence\n```\n- [ ] real task\n');
  const out = positionBlock(root, readConfig(root));
  assert.match(out, /Milestone: M1 Real milestone/);
  assert.match(out, /Next task: real task/);
  assert.doesNotMatch(out, /example/);
});

test('position: tilde fences are ignored too', () => {
  const root = tmp();
  write(root, 'docs/PLAN.md', '### M1 x\n~~~\n- [ ] in fence\n~~~\n- [ ] outside\n');
  assert.match(positionBlock(root, readConfig(root)), /Next task: outside/);
});

test('position: milestone is the nearest M heading, not a later sub-heading', () => {
  const root = tmp();
  write(root, 'docs/PLAN.md', '### M2 Current\n#### Notes\n- [ ] task\n');
  assert.match(positionBlock(root, readConfig(root)), /Milestone: M2 Current/);
});

test('position: no M heading gives Milestone: unknown', () => {
  const root = tmp();
  write(root, 'docs/PLAN.md', '# Plan\n## Phase one\n- [ ] task\n');
  assert.match(positionBlock(root, readConfig(root)), /Milestone: unknown/);
});

test('position: nested checkboxes count as tasks', () => {
  const root = tmp();
  write(root, 'docs/PLAN.md', '### M1 x\n- [x] parent\n  - [ ] nested task\n');
  assert.match(positionBlock(root, readConfig(root)), /Next task: nested task/);
});

test('position: detached HEAD prints the short sha', { skip: gitSkip }, () => {
  const root = tmp();
  initRepo(root);
  write(root, 'docs/PLAN.md', PLAN_MID);
  commitAll(root);
  git(root, 'checkout', '--detach');
  assert.match(positionBlock(root, readConfig(root)), /Branch: detached at [0-9a-f]{4,}/);
});

test('readConfig keeps only valid values', () => {
  const root = tmp();
  write(root, '.guidebook/config.json', JSON.stringify({ autonomy: 'yolo', planPath: 5, decisionsPath: null, questionsPath: ['x'] }));
  assert.deepEqual(readConfig(root), cfg());
});

test('readConfig accepts string paths and a valid autonomy', () => {
  const root = tmp();
  write(root, '.guidebook/config.json', JSON.stringify({ autonomy: 'merge', decisionsPath: 'd.md', questionsPath: 'q.md' }));
  assert.deepEqual(readConfig(root), cfg({ autonomy: 'merge', decisionsPath: 'd.md', questionsPath: 'q.md' }));
});

test('readConfig accepts auto and reads AUTO as ask', () => {
  const root = tmp();
  write(root, '.guidebook/config.json', JSON.stringify({ autonomy: 'auto' }));
  assert.equal(readConfig(root).autonomy, 'auto');
  write(root, '.guidebook/config.json', JSON.stringify({ autonomy: 'AUTO' }));
  assert.equal(readConfig(root).autonomy, 'ask');
});

test('position: a level with no grant on this clone is said to act lower', { skip: gitSkip }, () => {
  const root = tmp();
  initRepo(root);
  write(root, 'a.txt', 'a');
  commitAll(root);
  const block = (autonomy) => positionBlock(root, cfg({ autonomy }));
  const grant = (autonomy) => write(root, '.git/guidebook/trust.json', JSON.stringify({ autonomy }));
  assert.doesNotMatch(block('ask'), /trust record/);
  for (const level of ['push', 'merge', 'auto']) {
    const text = block(level);
    assert.match(text, /acts as 'ask' here/, level);
    assert.match(text, /trust record/, level);
    assert.match(text, /re-run guidebook setup.*guidebook[\\/]trust\.json.*guard asks/, level);
  }
  grant('merge');
  assert.match(block('auto'), /acts as 'merge' here/);
  assert.doesNotMatch(block('merge'), /trust record/);
  assert.doesNotMatch(block('push'), /trust record/);
  grant('auto');
  assert.doesNotMatch(block('auto'), /trust record/);
});
