import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import { PINS, pins } from '../skills/learning/lessons.mjs';

const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const read = (rel) => fs.readFileSync(path.join(ROOT, rel), 'utf8');
const real = () => ({
  rules: read('skills/standing-rules/core.md'),
  autonomySkill: read('skills/autonomy/SKILL.md'),
  hooks: JSON.parse(read('hooks/hooks.json')),
});
const RULES = Object.keys(PINS.rules).map(Number);

test('the real files hold every pin', () => {
  assert.deepEqual(pins(real()), []);
  assert.deepEqual(RULES.length, 5);
  assert.ok(PINS.skill.length >= 1 && PINS.blocked.length >= 4 && PINS.guard.tools.length >= 6);
  assert.ok(PINS.blocked.every((b) => b.lead && b.code.length >= 1));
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
