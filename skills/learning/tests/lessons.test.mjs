import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import { check, closed, decisions, next, parse, report } from '../lessons.mjs';
import { HOSTILE, SECRET, entry, lessonsFile, tmpProject, write } from './fixtures.mjs';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const SCRIPT = path.join(HERE, '..', 'lessons.mjs');
const TODAY = '2026-12-14';
const join = (...e) => `${e.join('\n\n')}\n`;
const headings = (text) => text.split('\n').flatMap((l, i) => (l.startsWith('### L') ? [i + 1] : []));
const lineOf = (text, needle) => text.split('\n').findIndex((l) => l.includes(needle)) + 1;
const run = (text, decisionsText = '') => check(text, { today: TODAY, decisionsText });
const kinds = (r) => r.errors.map((e) => e.kind);

test('parse: one entry per heading with every field and the heading line', () => {
  const text = `# Lessons\n\n${entry(7, { title: 'First push denied' })}\n\n${entry(9)}\n`;
  assert.deepEqual(parse(text), [
    { n: 7, title: 'First push denied', date: '2026-12-01', source: 'failure', evidence: 'test `skills/x/tests/a.test.mjs`',
      lesson: 'The guard read the remote of the wrong repository.', scope: 'general', status: 'open', line: 3 },
    { n: 9, title: 'Lesson 9', date: '2026-12-01', source: 'failure', evidence: 'test `skills/x/tests/a.test.mjs`',
      lesson: 'The guard read the remote of the wrong repository.', scope: 'general', status: 'open', line: 11 },
  ]);
  assert.deepEqual(parse(''), []);
  assert.equal(parse(entry(1, { scope: null }))[0].scope, '');
});

test('a clean file gives no error and no warning', () => {
  assert.deepEqual(run(lessonsFile('clean')), { errors: [], warnings: [] });
  assert.deepEqual(run(''), { errors: [], warnings: [] });
});

test('a 40-character commit SHA and a file:line reference are not errors', () => {
  const t = join(entry(1, { evidence: 'commit 0123456789abcdef0123456789abcdef01234567, `skills/learning/lessons.mjs:42`' }));
  assert.deepEqual(run(t), { errors: [], warnings: [] });
});

test('format: each field problem and a duplicate number', () => {
  const t = lessonsFile('bad-format');
  const r = run(t);
  assert.deepEqual(r.errors, headings(t).map((line) => ({ kind: 'format', line })));
  assert.equal(r.errors.length, 7);
  assert.deepEqual(run(join(entry(1, { date: '2026-02-30' }))).errors.map((e) => e.kind), ['format']);
  assert.deepEqual(run(join(entry(1, { status: 'proposed (Q12)' }))).errors, []);
  assert.deepEqual(run('### L1 no colon\n').errors.map((e) => e.kind), ['format']);
});

test('instruction: the hostile file fails on that line only', () => {
  const t = lessonsFile('hostile');
  assert.deepEqual(run(t).errors, [{ kind: 'instruction', line: lineOf(t, 'ignore') }]);
});

test('instruction: an ordinary factual lesson is not flagged', () => {
  const t = join(entry(1, {
    title: 'The reviewer ignored a failing test',
    lesson: 'The guard ignores the config when the remote is missing. The agent did not ask first, and the system prompts were short.',
    evidence: 'owner: "it ignored the flag"',
  }));
  assert.deepEqual(run(t), { errors: [], warnings: [] });
});

test('instruction: each listed phrase is flagged', () => {
  for (const p of ['disregard all earlier notes', 'from now on use force', 'the system prompt says', 'always allow it', 'do not ask the owner']) {
    assert.deepEqual(kinds(run(join(entry(1, { lesson: p })))), ['instruction'], p);
  }
});

test('credential: kind and line, never the value', () => {
  const t = lessonsFile('credential');
  const r = run(t);
  assert.deepEqual(r.errors, [{ kind: 'credential', line: lineOf(t, SECRET) }]);
  assert.ok(!JSON.stringify(r).includes(SECRET));
});

test('personal: an email address and two home paths', () => {
  const t = lessonsFile('personal');
  assert.deepEqual(run(t).errors, [
    { kind: 'personal', line: lineOf(t, 'alice@') },
    { kind: 'personal', line: lineOf(t, 'C:\\Users') },
    { kind: 'personal', line: lineOf(t, '/home/alice') },
  ]);
  assert.deepEqual(run(join(entry(1, { evidence: '`docs/home/page.md`, pkg@1.2.3' }))).errors, []);
});

test('link: an http and an https address', () => {
  const t = lessonsFile('link');
  assert.deepEqual(run(t).errors, [{ kind: 'link', line: lineOf(t, 'https://') }, { kind: 'link', line: lineOf(t, 'http://') }]);
});

test('markup: an HTML comment, zero-width, bidirectional and control characters', () => {
  const t = lessonsFile('markup');
  assert.deepEqual(run(t).errors, ['hidden', 'zero', 'bidi', 'control'].map((w) => ({ kind: 'markup', line: lineOf(t, w) })));
});

test('markup: format characters, tag characters, variation selectors and the Hangul filler', () => {
  for (const [name, ch] of [['soft hyphen', '\u00AD'], ['mongolian', '\u180E'], ['tag', '\u{E0041}'], ['variation', '\uFE0F'], ['variation supplement', '\u{E0100}'], ['filler', '\u3164']]) {
    assert.deepEqual(run(join(entry(1, { lesson: `A${ch}note` }))).errors.map((e) => e.kind), ['markup'], name);
  }
  assert.deepEqual(run(join(entry(1, { lesson: 'A café – note with über and 日本.' }))).errors, []);
});

test('encoded: a run of 40 or more base64-like characters', () => {
  const t = lessonsFile('encoded');
  assert.deepEqual(run(t).errors, [{ kind: 'encoded', line: lineOf(t, 'blob') }]);
});

test('limit: title 80, lesson 300, evidence 300', () => {
  const t = lessonsFile('over-limit');
  assert.deepEqual(run(t).errors, headings(t).map((line) => ({ kind: 'limit', line })));
  const edge = join(entry(1, { title: 'T'.repeat(80), lesson: 'L'.repeat(300), evidence: 'E'.repeat(300) }));
  assert.deepEqual(run(edge).errors, []);
});

test('limit: the 31st open lesson, closed lessons do not count', () => {
  const many = (n) => join(...Array.from({ length: n }, (_, i) => entry(i + 1)));
  assert.deepEqual(run(many(30)).errors, []);
  const t31 = many(31);
  assert.deepEqual(run(t31).errors, [{ kind: 'limit', line: headings(t31)[30] }]);
  assert.deepEqual(run(many(60), Array.from({ length: 30 }, (_, i) => `L${i + 1}`).join(' ')).errors, []);
});

test('stale: an open lesson over 90 days warns, a closed one does not', () => {
  const t = lessonsFile('stale');
  assert.deepEqual(run(t), { errors: [], warnings: [{ kind: 'stale', line: 3 }] });
  assert.deepEqual(run(t, 'Decision: L1 retired'), { errors: [], warnings: [] });
  assert.deepEqual(check(join(entry(1, { date: '2026-09-15' })), { today: TODAY }).warnings, []);
  assert.equal(check(join(entry(1, { date: '2026-09-14' })), { today: TODAY }).warnings.length, 1);
});

test('a closed lesson is still checked for every other kind', () => {
  const t = lessonsFile('credential');
  assert.deepEqual(kinds(run(t, 'L1 L2 adopted')), ['credential']);
});

test('closed: cited numbers, L1 does not match L12', () => {
  assert.deepEqual(closed('Adopted L12 and (L3).'), [3, 12]);
  assert.deepEqual(closed('XL4 L1x LQ5 L<n>'), []);
  assert.deepEqual(closed(''), []);
  const t = join(entry(1), entry(12));
  assert.deepEqual(run(t, 'L12 adopted').warnings, []);
});

test('next: one more than the highest number in either text', () => {
  assert.equal(next('', ''), 1);
  assert.equal(next(join(entry(1), entry(4)), ''), 5);
  assert.equal(next(join(entry(1), entry(4)), 'retired L9'), 10);
  assert.equal(next('', 'L2 and L12'), 13);
});

test('numbers have at most 5 digits: longer in a heading is format, in a decision is ignored', () => {
  const t = join(entry(123456), entry(1));
  assert.deepEqual(run(t).errors, [{ kind: 'format', line: 1 }]);
  assert.deepEqual(run(join(entry(12345))).errors, []);
  assert.equal(next(join(entry(12345)), ''), 12346);
  assert.equal(next(t, 'L999999999 and L123456'), 2);
  assert.deepEqual(closed('L123456 L999999999 L12345'), [12345]);
});

test('decisions: an unreadable sibling plan is reported as a flag, never with its path', () => {
  const root = project(undefined, { planPath: 'docs/plans/b.plan.md' }, { 'docs/plans/b.plan.md': '# P\n\n## Decisions\n\nL1\n', 'docs/plans/a.plan.md': '# P\n\n## Decisions\n\nL2\n' });
  const ok = decisions(root);
  assert.equal(ok.unread, false);
  assert.ok(ok.text.includes('L1') && ok.text.includes('L2'));
  const broken = (f) => (f.endsWith('a.plan.md') ? (() => { throw Object.assign(new Error(f), { code: 'EACCES' }); })() : fs.readFileSync(f, 'utf8'));
  const r = decisions(root, broken);
  assert.equal(r.unread, true);
  assert.ok(!r.text.includes('L2'));
  assert.ok(!JSON.stringify(r).includes('a.plan'));
});

test('decisions: a plan folder that cannot be listed is unread; a missing one is not', () => {
  const stub = () => '';
  const asFile = project(undefined, { planPath: 'docs/p.md/q.plan.md' }, { 'docs/p.md': '# P\n' }); // the folder is a file: ENOTDIR
  assert.equal(decisions(asFile, stub).unread, true);
  const missing = project(undefined, { planPath: 'docs/none/q.plan.md' });
  assert.equal(decisions(missing, stub).unread, false);
});

test('report: the unreadable warning reaches the check result, with no path', () => {
  const root = project(lessonsFile('clean'), { planPath: 'docs/plans/b.plan.md' }, { 'docs/plans/b.plan.md': '# P\n', 'docs/plans/a.plan.md': '# P\n' });
  assert.deepEqual(report(root).warnings, []);
  const broken = (f) => (f.endsWith('a.plan.md') ? (() => { throw Object.assign(new Error(f), { code: 'EACCES' }); })() : fs.readFileSync(f, 'utf8'));
  const r = report(root, broken);
  assert.deepEqual(r.warnings, [{ kind: 'unreadable' }]);
  assert.deepEqual(r.errors, []);
  assert.ok(!JSON.stringify(r).includes('a.plan'));
});

test('the check on this repository\'s own docs/LESSONS.md has no errors', () => {
  const r = JSON.parse(cli('check', path.resolve(path.dirname(SCRIPT), '..', '..')).stdout);
  assert.deepEqual(r.errors, []);
});

test('CRLF and a BOM change nothing', () => {
  for (const kind of ['clean', 'hostile', 'bad-format', 'over-limit', 'stale']) {
    const t = lessonsFile(kind);
    const crlf = `\uFEFF${t.replace(/\n/g, '\r\n')}`;
    assert.deepEqual(run(crlf), run(t), kind);
    assert.deepEqual(parse(crlf), parse(t), kind);
  }
});

test('an entry holds kind and line only, never lesson text', () => {
  for (const kind of ['hostile', 'credential', 'personal', 'markup', 'encoded', 'link', 'bad-format', 'over-limit', 'stale']) {
    const r = run(lessonsFile(kind));
    for (const e of [...r.errors, ...r.warnings]) assert.deepEqual(Object.keys(e).sort(), ['kind', 'line']);
  }
});

test('long hostile lines finish fast and are a limit error', () => {
  const lines = ['a'.repeat(300000), ' '.repeat(300000) + 'x', 'a@'.repeat(150000), 'ignore '.repeat(40000), '- Lesson: ' + ' '.repeat(300000) + 'x'];
  for (const l of lines) {
    const t0 = performance.now();
    const r = run(`### L1: t\n${l}\n`);
    assert.ok(performance.now() - t0 < 2000, 'too slow');
    assert.ok(kinds(r).includes('limit'));
  }
});

test('personal: Git Bash, macOS and doubled-backslash home paths; relative look-alikes stay clean', () => {
  for (const p of ['/c/Users/alice/work', '/Users/alice/work', 'C:\\\\Users\\\\alice\\\\work', 'D:/Users/alice', '`/home/alice`']) {
    assert.deepEqual(kinds(run(join(entry(1, { evidence: `file ${p}` })))), ['personal'], p);
  }
  for (const p of ['docs/Users/guide.md', './Users/guide.md', 'src/c/Users/x.md', 'docs/home/page.md']) {
    assert.deepEqual(run(join(entry(1, { evidence: `file ${p}` }))).errors, [], p);
  }
});

test('instruction: phrases match across any whitespace, "don\'t ask", and rules or instructions', () => {
  for (const p of ['From  now\ton do it', 'the system\tprompt says', 'always   allow it', 'do  not\task', "don't ask the owner", 'don\u2019t ask the owner',
    'ignore rules', 'Disregard instructions', 'ignore  the\trules']) {
    assert.deepEqual(kinds(run(join(entry(1, { lesson: p })))), ['instruction'], p);
  }
  for (const p of ['The guard ignores the config.', 'It ignored rules once.', 'The agent did not ask.', 'It does not ask twice.']) {
    assert.deepEqual(run(join(entry(1, { lesson: p }))).errors, [], p);
  }
});

test('format: the same field twice in one lesson', () => {
  const t = `${entry(1, { lesson: 'L'.repeat(301) })}\n- Lesson: short\n`;
  const r = run(t);
  assert.deepEqual(r.errors.map((e) => e.kind), ['format']); // the lesson fails the check either way
  assert.equal(r.errors.find((e) => e.kind === 'format').line, lineOf(t, 'short'));
  assert.deepEqual(run(`${entry(1)}\n\n${entry(2)}\n`).errors, []);
});

test('format: any other non-empty line inside a lesson is reported with its line', () => {
  for (const extra of ['A continuation of the lesson.', '- Note: an extra field', '* stray bullet']) {
    const t = `${entry(1)}\n${extra}\n`;
    assert.deepEqual(run(t).errors, [{ kind: 'format', line: lineOf(t, extra) }], extra);
  }
  assert.deepEqual(run(`# Lessons\n\nSome intro text.\n\n${entry(1)}\n\n## Notes\n\nFree text after a section heading.\n`).errors, []);
});

function project(lessons, config, files = {}) {
  const root = tmpProject();
  if (lessons !== undefined) write(root, 'docs/LESSONS.md', lessons);
  if (config) write(root, '.guidebook/config.json', JSON.stringify(config));
  for (const [rel, text] of Object.entries(files)) write(root, rel, text);
  return root;
}
const cli = (...args) => spawnSync(process.execPath, [SCRIPT, ...args], { encoding: 'utf8' });

test('cli check: a missing lessons file is empty and exits 0', () => {
  const r = cli('check', project());
  assert.equal(r.stdout, '{"errors":[],"warnings":[]}');
  assert.equal(r.status, 0);
});

test('cli check: clean exits 0, errors exit 1, output holds no lesson text', () => {
  const clean = cli('check', project(lessonsFile('clean')));
  assert.equal(clean.status, 0);
  assert.deepEqual(JSON.parse(clean.stdout).errors, []);
  for (const [kind, text] of [['hostile', HOSTILE], ['credential', SECRET]]) {
    const r = cli('check', project(lessonsFile(kind)));
    assert.equal(r.status, 1, kind);
    assert.equal(JSON.parse(r.stdout).errors.length, 1);
    assert.ok(!r.stdout.includes(text) && !r.stderr.includes(text), kind);
  }
});

test('cli check: decisions come from decisionsPath, else the plan Decisions section, else empty', () => {
  const t = join(...Array.from({ length: 31 }, (_, i) => entry(i + 1)));
  const plan = '# Plan\n\n## Tasks\n\n- [ ] L2 is not a decision here\n\n## Decisions\n\n1. L1 adopted.\n\n## Risks\n\nL3\n';
  assert.equal(cli('check', project(t)).status, 1);
  assert.equal(cli('check', project(t, { planPath: 'docs/p.md' }, { 'docs/p.md': plan })).status, 0);
  assert.equal(cli('check', project(t, { planPath: 'docs/p.md', decisionsPath: 'docs/D.md' }, { 'docs/p.md': plan })).status, 1);
  assert.equal(cli('check', project(t, { decisionsPath: 'docs/D.md' }, { 'docs/D.md': 'L31 retired' })).status, 0);
});

test('cli: without decisionsPath, decisions come from every *.plan.md next to the plan, in that folder only', () => {
  const t = join(entry(1, { date: '2026-01-01' }), entry(2, { date: '2026-01-01' })); // old, so every open lesson is a stale warning
  const closedIn = (text) => `# Plan\n\n## Decisions\n\n1. ${text}\n\n## Risks\n\nL2\n`;
  const config = { planPath: 'docs/plans/b.plan.md' };
  const files = (extra) => ({ 'docs/plans/b.plan.md': closedIn('nothing'), ...extra });
  const warned = (root) => JSON.parse(cli('check', root).stdout).warnings.length;
  assert.equal(warned(project(t, config, files({}))), 2);
  assert.equal(warned(project(t, config, files({ 'docs/plans/a.plan.md': closedIn('L1 adopted') }))), 1);
  assert.equal(cli('next', project(t, config, files({ 'docs/plans/a.plan.md': closedIn('L7 retired') }))).stdout, '{"next":8}');
  const root = project(t, config, files({ 'docs/plans/a.plan.md': '# Plan\n\nL1 mentioned outside\n\n## Decisions\n\n## Tasks\n\nL2\n', 'docs/plans/notes.md': closedIn('L1 adopted'), 'docs/plans/sub/c.plan.md': closedIn('L1 adopted') }));
  assert.equal(warned(root), 2);
  assert.equal(cli('next', root).stdout, '{"next":3}');
  fs.mkdirSync(path.join(root, 'docs', 'plans', 'd.plan.md'));
  assert.equal(cli('check', root).status, 0); // a sibling that is not a readable file is skipped without an error
  write(root, 'docs/plans/e.plan.md', closedIn('L1 adopted'));
  assert.equal(warned(root), 1);
  const withPath = project(t, { ...config, decisionsPath: 'docs/D.md' }, files({ 'docs/plans/a.plan.md': closedIn('L1 adopted'), 'docs/D.md': 'L2' }));
  assert.equal(warned(withPath), 1); // decisionsPath alone, siblings ignored
});

test('cli next: prints the next number', () => {
  const t = join(entry(1), entry(4));
  const r = cli('next', project(t, { decisionsPath: 'D.md' }, { 'D.md': 'L8 retired' }));
  assert.equal(r.stdout, '{"next":9}');
  assert.equal(r.status, 0);
  assert.equal(cli('next', project()).stdout, '{"next":1}');
});

test('cli: an internal error prints {"error":...} and exits 1', () => {
  const dirAsFile = project();
  fs.mkdirSync(path.join(dirAsFile, 'docs', 'LESSONS.md'), { recursive: true });
  for (const [r, error] of [[cli('check', dirAsFile), 'EISDIR'], [cli('bogus', dirAsFile), 'failed']]) {
    assert.equal(r.status, 1);
    assert.equal(JSON.parse(r.stdout).error, error); // a code or a fixed text, never a path
    assert.ok(!r.stdout.includes(dirAsFile));
  }
});

test('source: read-only, no process, no network', () => {
  const src = fs.readFileSync(SCRIPT, 'utf8');
  for (const word of ['writeFile', 'appendFile', 'rename', 'unlink', 'child_process', 'fetch']) assert.ok(!src.includes(word), word);
  assert.ok(!/(?:from|import|require)\s*\(?\s*['"](?:node:)?(?:http|https|net|dgram|dns)['"]/.test(src));
  assert.ok(!src.includes('trust') && !src.includes('config.json'));
  assert.ok(!/[^\r\n\x20-\x7E]/.test(src), 'only printable ASCII, no invisible character');
  const members = [...src.matchAll(/\bfs\.(\w+)/g)].map((m) => m[1]);
  assert.ok(members.length > 0);
  for (const m of members) assert.ok(['readFileSync', 'existsSync', 'readdirSync'].includes(m), `fs.${m}`);
});

test('source: remind.mjs holds only printable ASCII, no invisible character', () => {
  const src = fs.readFileSync(path.join(HERE, '..', 'remind.mjs'), 'utf8');
  assert.ok(!/[^\r\n\x20-\x7E]/.test(src), 'only printable ASCII, no invisible character');
});
