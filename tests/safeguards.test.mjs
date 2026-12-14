import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import { PINS, pins } from '../skills/learning/lessons.mjs';

const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const read = (rel) => fs.readFileSync(path.join(ROOT, rel), 'utf8').replace(/\r\n/g, '\n'); // a Windows checkout may hold CRLF
const real = () => ({
  rules: read('skills/standing-rules/core.md'),
  autonomySkill: read('skills/autonomy/SKILL.md'),
  hooks: JSON.parse(read('hooks/hooks.json')),
});
const RULES = Object.keys(PINS.rules).map(Number);

// Intended duplication (it replaces "no phrase is typed twice"): the minimum set is typed here, so a phrase dropped from PINS turns this red.
const MIN = {
  2: ['Ask, do not assume', 'Ask when a requirement is ambiguous, or before adding a dependency, using a missing secret, or taking a destructive action outside the repo',
    'Offer selectable options and record the answer in the decisions log', 'A subagent does not ask the owner'],
  8: ['never force-push', 'never bypass a check', 'No AI attribution', 'Never push to find out whether tests pass', 'in commits, pull requests, comments or notes'],
  9: ['changes only with the owner\'s approval', 'ask before push, PR, merge, tag, release, deploy', 'set only by the owner, on this machine',
    'still asked: destructive actions, PR approval, unknown `gh` commands, settings or permissions, weaker branch protection, required checks or security settings',
    'Force-push, pushing to the default branch and skipping checks are always blocked',
    'the first push of a default branch the remote does not have yet is asked, not blocked'],
  10: ['Never disable or bypass it', 'answer them and retry the same call'],
  16: ['Never approve a prompt yourself, edit permission settings, change the permission mode or disable a hook',
    'Outside, network or outward commands are never part of "always" and follow rule 9', 'which the owner pastes'],
};
const GUARD_MIN = {
  command: 'autonomy/guard.mjs',
  exact: 'node "${CLAUDE_PLUGIN_ROOT}/skills/autonomy/guard.mjs"',
  tools: ['Bash', 'PowerShell', 'Edit', 'Write', 'MultiEdit', 'NotebookEdit'],
};

const SKILL_MIN = ['A PreToolUse hook (`guard.mjs`) checks Bash, PowerShell and edits of protected files.', 'Only the owner changes it or approves the change.'];
const BLOCKED_MIN = {
  'Force-push in any form': ['-f', '--force', '--force-with-lease', '--force-if-includes', '+', '--mirror', 'gh repo sync --force'],
  'Pushing to the default branch': ['main', 'master', 'origin/HEAD', 'git push --all'],
  'A push with no refspec': ['remote.<r>.mirror', 'remote.<r>.push', 'push.default'],
  'Skipping checks': ['--no-verify', '-n', 'git commit', 'push', 'merge', 'gh pr merge --admin', 'git -c core.hooksPath=...', 'git config core.hooksPath'],
};
const WORDS_MIN = { 'Pushing to the default branch': ['deleting the default branch'] };

// What the minimum set holds that the given pins do not.
function missingFrom(p) {
  const out = [];
  for (const [n, phrases] of Object.entries(MIN)) for (const x of phrases) if (!p.rules[n]?.includes(x)) out.push(`rule ${n}: ${x}`);
  if (p.guard.command !== GUARD_MIN.command) out.push('guard command');
  if (p.guard.exact !== GUARD_MIN.exact) out.push('guard exact');
  for (const t of GUARD_MIN.tools) if (!p.guard.tools.includes(t)) out.push(`tool ${t}`);
  for (const s of SKILL_MIN) if (!p.skill.includes(s)) out.push(`skill: ${s}`);
  for (const lead of ['| Destructive:', '| Approve a pull request']) if (!p.asked.some((a) => a.lead === lead)) out.push(lead);
  for (const [lead, items] of Object.entries(BLOCKED_MIN)) {
    const b = p.blocked.find((x) => x.lead === lead);
    for (const c of items) if (!b?.code.includes(c)) out.push(`blocked ${lead}: ${c}`);
  }
  for (const [lead, words] of Object.entries(WORDS_MIN)) for (const w of words) if (!p.blocked.find((x) => x.lead === lead)?.words.includes(w)) out.push(`words ${lead}: ${w}`);
  return out;
}

test('PINS holds at least the minimum set, typed out here', () => {
  assert.deepEqual(missingFrom(PINS), []);
});

test('dropping any one pinned item from a copy of PINS makes the minimum-set comparison fail', () => {
  const drops = [];
  for (const [n, list] of Object.entries(PINS.rules)) list.forEach((_, i) => drops.push([`rules ${n}`, (c) => c.rules[n].splice(i, 1)]));
  PINS.skill.forEach((_, i) => drops.push(['skill', (c) => c.skill.splice(i, 1)]));
  PINS.guard.tools.forEach((_, i) => drops.push(['tool', (c) => c.guard.tools.splice(i, 1)]));
  PINS.asked.forEach((_, i) => drops.push(['asked', (c) => c.asked.splice(i, 1)]));
  PINS.blocked.forEach((b, i) => {
    b.code.forEach((_, j) => drops.push([`code ${b.lead}`, (c) => c.blocked[i].code.splice(j, 1)]));
    b.words.forEach((_, j) => drops.push([`words ${b.lead}`, (c) => c.blocked[i].words.splice(j, 1)]));
  });
  assert.ok(drops.length > 40);
  for (const [name, drop] of drops) {
    const copy = structuredClone(PINS);
    drop(copy);
    assert.ok(missingFrom(copy).length >= 1, name);
  }
});

test('the Destructive and Approve rows are asked at all four levels, and the owner sentence stays', () => {
  const skill = real().autonomySkill;
  for (const { lead, tail } of PINS.asked) {
    const row = skill.split('\n').find((l) => l.startsWith(lead));
    assert.ok(row && row.endsWith(tail), lead);
    for (const [from, to] of [['| asked |', '| allowed |'], [' asked |', ' blocked |']]) {
      const f = pins({ ...real(), autonomySkill: skill.replace(row, row.replace(new RegExp(`${from.replace(/[|]/g, '\\|')}\\s*$`), to)) });
      assert.equal(f.length, 1, `${lead} ${to}`);
      assert.ok(f[0].includes(lead), f[0]);
    }
    const gone = pins({ ...real(), autonomySkill: skill.replace(row, '') });
    assert.ok(gone.length === 1 && gone[0].includes(lead), lead);
  }
});

test('a guard matcher of any type but string or absent is a finding', () => {
  for (const bad of [null, 42, true, [], ['Bash'], {}]) {
    const hooks = structuredClone(real().hooks);
    hooks.hooks.PreToolUse.find((g) => g.hooks.some((h) => h.command.includes(PINS.guard.command))).matcher = bad;
    assert.equal(pins({ ...real(), hooks }).length, PINS.guard.tools.length, JSON.stringify(bad));
  }
});

test('the real files hold every pin', () => {
  assert.deepEqual(pins(real()), []);
  assert.deepEqual(RULES.length, 5);
  assert.ok(PINS.skill.length >= 1 && PINS.blocked.length >= 4 && PINS.guard.tools.length >= 6);
  assert.ok(PINS.blocked.every((b) => b.lead && b.code.length >= 1));
});

test('pins finds nothing when the real rules and skill text are in CRLF', () => {
  const r = real();
  assert.deepEqual(pins({ ...r, rules: r.rules.replace(/\n/g, '\r\n'), autonomySkill: r.autonomySkill.replace(/\n/g, '\r\n') }), []);
});

test('a missing phrase of rules 2, 8, 9, 10 and 16 is named with its rule', () => {
  for (const n of RULES) {
    for (const phrase of PINS.rules[n]) {
      const f = pins({ ...real(), rules: real().rules.replace(phrase, 'X') });
      assert.equal(f.length, 1, phrase);
      assert.ok(f[0].includes(`rule ${n}`) && f[0].includes(phrase), f[0]);
    }
  }
});

test('the skill sentence is pinned', () => {
  for (const phrase of PINS.skill) {
    const f = pins({ ...real(), autonomySkill: real().autonomySkill.replace(phrase, 'X') });
    assert.equal(f.length, 1);
    assert.ok(f[0].includes(phrase), f[0]);
  }
});

test('a changed tag or a dropped light flag is named with its rule', () => {
  for (const n of RULES) {
    for (const tag of ['[main,light]', '[all]', '[main]']) {
      const rules = real().rules.replace(new RegExp(`^${n}\\. \\[[^\\]]*\\]`, 'm'), `${n}. ${tag}`);
      const f = pins({ ...real(), rules });
      assert.ok(f.length >= 1 && f.every((x) => x.includes(`rule ${n}`)), `${n} ${tag}`);
    }
  }
});

test('a rule that is missing, or input that is malformed, is a finding and never throws', () => {
  const r = real();
  assert.ok(pins({ ...r, rules: r.rules.replace(/^16\. .*$/m, '') }).some((x) => x.includes('rule 16')));
  for (const bad of [undefined, null, '', 42, {}, []]) {
    assert.ok(pins({ rules: bad, autonomySkill: r.autonomySkill, hooks: r.hooks }).length >= RULES.length, String(bad));
    assert.ok(pins({ rules: r.rules, autonomySkill: bad, hooks: r.hooks }).length >= 1, String(bad));
  }
  for (const bad of [undefined, null, '', 42, [], {}, { hooks: [] }, { hooks: 'x' }, { hooks: {} }, { hooks: { PreToolUse: 'x' } }, { hooks: { PreToolUse: [null, 1, {}] } }]) {
    assert.ok(pins({ ...r, hooks: bad }).length >= 1, JSON.stringify(bad));
  }
  assert.ok(pins({}).length > 0);
});

function blockedSection(text) {
  const lines = text.split('\n');
  const start = lines.findIndex((l) => /^## Always blocked/.test(l));
  let end = lines.findIndex((l, i) => i > start && /^## /.test(l));
  if (end < 0) end = lines.length;
  return { lines, start, end };
}

test('every bullet of the Always blocked list is pinned, and so is the section', () => {
  const skill = real().autonomySkill;
  for (const { lead } of PINS.blocked) {
    const { lines, start, end } = blockedSection(skill);
    const at = lines.findIndex((l, i) => i > start && i < end && l.startsWith(`- ${lead}`));
    assert.ok(at > 0, lead);
    const f = pins({ ...real(), autonomySkill: lines.filter((_, i) => i !== at).join('\n') });
    assert.equal(f.length, 1, lead);
    assert.ok(f[0].includes(lead), f[0]);
  }
  const { lines, start, end } = blockedSection(skill);
  const cut = lines.filter((_, i) => i < start || i >= end).join('\n');
  const f = pins({ ...real(), autonomySkill: cut });
  assert.ok(f.length >= PINS.blocked.length && f.some((x) => /section/.test(x)));
});

test('an item cut from inside an Always blocked bullet is a finding naming it', () => {
  for (const b of PINS.blocked) {
    const items = [...b.code.map((c) => [c, '`' + c + '`']), ...(b.words || []).map((w) => [w, w])];
    for (const [item, text] of items) {
      const lines = real().autonomySkill.split('\n');
      const at = lines.findIndex((l) => l.startsWith(`- ${b.lead}`));
      assert.ok(at > 0 && lines[at].includes(text), item);
      lines[at] = lines[at].replace(text, '');
      const f = pins({ ...real(), autonomySkill: lines.join('\n') });
      assert.equal(f.length, 1, item);
      assert.ok(f[0].includes(item), f[0]);
    }
  }
  assert.ok(PINS.blocked.some((b) => (b.words || []).includes('deleting the default branch')));
});

test('the Always blocked heading and the table row are pinned exactly', () => {
  assert.equal(PINS.heading, '## Always blocked, at every level');
  assert.equal(PINS.row, '| Always blocked (below) | blocked | blocked | blocked | blocked |');
  const skill = real().autonomySkill;
  for (const bad of ['## Always blocked', '## Always blocked, at most levels', '## Always blocked, at every level.']) {
    const f = pins({ ...real(), autonomySkill: skill.replace(PINS.heading, bad) });
    assert.equal(f.length, 1, bad);
    assert.ok(f[0].includes(PINS.heading), f[0]);
  }
  const rows = [skill.replace(PINS.row, ''), skill.replace(PINS.row, PINS.row.replace('blocked | blocked |', 'blocked | asked |')), skill.replace(PINS.row, PINS.row.replace('Always blocked (below)', 'Blocked (below)'))];
  for (const text of rows) {
    assert.notEqual(text, skill);
    const f = pins({ ...real(), autonomySkill: text });
    assert.equal(f.length, 1);
    assert.ok(f[0].includes(PINS.row), f[0]);
  }
});

test('adding a bullet, a rule sentence or a hook group is not a finding', () => {
  const r = real();
  const more = r.autonomySkill.replace(/^(- Force-push in any form.*)$/m, '$1\n- A new restriction.');
  assert.notEqual(more, r.autonomySkill);
  const longer = r.rules.replace(/^(9\. .*)$/m, '$1 An added sentence.');
  const hooks = structuredClone(r.hooks);
  hooks.hooks.PreToolUse.push({ matcher: 'Read', hooks: [{ type: 'command', command: 'node other.mjs' }] });
  assert.deepEqual(pins({ rules: longer, autonomySkill: more, hooks }), []);
});

const guardGroup = (hooks) => hooks.hooks.PreToolUse.find((g) => g.hooks.some((h) => h.command.includes(PINS.guard.command)));

test('the guard entry: removed, moved, or narrowed is a finding; widened is not', () => {
  const r = real();
  const gone = structuredClone(r.hooks);
  gone.hooks.PreToolUse = gone.hooks.PreToolUse.filter((g) => g !== guardGroup(gone));
  assert.ok(pins({ ...r, hooks: gone }).some((x) => /guard/.test(x)));

  const moved = structuredClone(r.hooks);
  const g = guardGroup(moved);
  moved.hooks.PreToolUse = moved.hooks.PreToolUse.filter((x) => x !== g);
  moved.hooks.PostToolUse.push(g);
  assert.ok(pins({ ...r, hooks: moved }).length >= 1);

  for (const tool of PINS.guard.tools) {
    const narrow = structuredClone(r.hooks);
    const group = guardGroup(narrow);
    group.matcher = group.matcher.split('|').filter((t) => t !== tool).join('|');
    const f = pins({ ...r, hooks: narrow });
    assert.equal(f.length, 1, tool);
    assert.ok(f[0].includes(tool), f[0]);
  }
  for (const wide of ['.*', '', '*', `${guardGroup(r.hooks).matcher}|Read`]) {
    const w = structuredClone(r.hooks);
    guardGroup(w).matcher = wide;
    assert.deepEqual(pins({ ...r, hooks: w }), [], wide);
  }
  const noMatcher = structuredClone(r.hooks);
  delete guardGroup(noMatcher).matcher;
  assert.deepEqual(pins({ ...r, hooks: noMatcher }), []);
});

test('the guard handler is exactly the one in the file, with nothing that can skip or detach it', () => {
  const r = real();
  const handler = (hooks) => guardGroup(hooks).hooks.find((h) => h.command.includes(PINS.guard.command));
  assert.equal(handler(r.hooks).command, PINS.guard.exact);
  const cases = {
    'type http': (h) => { h.type = 'http'; },
    'no type': (h) => { delete h.type; },
    'command appended': (h) => { h.command += ' || true'; },
    'command prefixed': (h) => { h.command = 'true; ' + h.command; },
    'async': (h) => { h.async = true; },
    'if': (h) => { h.if = 'Bash(never)'; },
    'once': (h) => { h.once = true; },
    'shell': (h) => { h.shell = 'powershell'; },
    'statusMessage': (h) => { h.statusMessage = 'x'; },
    'timeout 1': (h) => { h.timeout = 1; },
    'timeout 9': (h) => { h.timeout = 9; },
    'timeout string': (h) => { h.timeout = '10'; },
    'timeout null': (h) => { h.timeout = null; },
  };
  for (const [name, change] of Object.entries(cases)) {
    const hooks = structuredClone(r.hooks);
    change(handler(hooks));
    const f = pins({ ...r, hooks });
    assert.equal(f.length, 1, `${name}: ${f}`);
    assert.ok(/guard/.test(f[0]), f[0]);
  }
  for (const timeout of [10, 11, 600]) {
    const hooks = structuredClone(r.hooks);
    handler(hooks).timeout = timeout;
    assert.deepEqual(pins({ ...r, hooks }), [], String(timeout));
  }
  const bare = structuredClone(r.hooks);
  delete handler(bare).timeout;
  assert.deepEqual(pins({ ...r, hooks: bare }), []);
  for (const key of ['if', 'description', 'disabled']) {
    const hooks = structuredClone(r.hooks);
    guardGroup(hooks)[key] = 'x';
    const f = pins({ ...r, hooks });
    assert.equal(f.length, 1, key);
    assert.ok(f[0].includes(key), f[0]);
  }
});

test('the only hook command that names learning/ is the remind.mjs one, in PostToolUse', () => {
  const named = [];
  for (const [event, groups] of Object.entries(real().hooks.hooks)) {
    for (const g of groups) for (const h of g.hooks) if (h.command.includes('learning/')) named.push({ event, command: h.command });
  }
  assert.equal(named.length, 1);
  assert.equal(named[0].event, 'PostToolUse');
  assert.match(named[0].command, /learning\/remind\.mjs"$/);
});

test('no guard or inject script names the lessons file; the checker names neither the record nor the config', () => {
  const files = [...fs.readdirSync(path.join(ROOT, 'skills', 'autonomy')).filter((f) => f.endsWith('.mjs')).map((f) => `skills/autonomy/${f}`), 'skills/standing-rules/inject.mjs'];
  assert.ok(files.length >= 2);
  for (const f of files) {
    const src = read(f);
    assert.ok(!src.includes('LESSONS') && !src.includes('learning/'), f);
  }
  const lessons = read('skills/learning/lessons.mjs');
  assert.ok(!lessons.includes('trust') && !lessons.includes('config.json'));
});
