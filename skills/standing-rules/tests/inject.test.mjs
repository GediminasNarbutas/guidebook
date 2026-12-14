import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { spawnSync } from 'node:child_process';
import { parseRules, buildContext, stripTags, safePosition } from '../inject.mjs';
import { positionBlock } from '../../context-keeper/position.mjs';

const here = path.dirname(fileURLToPath(import.meta.url));
const injectPath = path.join(here, '..', 'inject.mjs');
// CRLF checkouts (Windows CI) add one char per line; measure sizes as LF
const rulesText = fs.readFileSync(path.join(here, '..', 'core.md'), 'utf8').replace(/\r\n/g, '\n');
const SKILLS = ['workflow', 'ask-first', 'model-routing', 'autonomy', 'context-keeper', 'ecc-map', 'ponytail', 'learning'];
const rules = parseRules(rulesText);
const bigPosition = 'P'.repeat(1500);
const tmp = () => fs.mkdtempSync(path.join(os.tmpdir(), 'gb-inj-'));

test('size cap: core.md at or under 7000 characters', () => {
  assert.ok(rulesText.length <= 7000, `length ${rulesText.length}`);
});

test('exactly 17 rules numbered 1 to 17', () => {
  assert.equal(rules.length, 17);
  assert.deepEqual(rules.map((r) => r.n), Array.from({ length: 17 }, (_, i) => i + 1));
});

test('rule 16 asks for a description of what each command does', () => {
  const r16 = rules.find((r) => r.n === 16).line;
  assert.match(r16, /description/);
  assert.match(r16, /what it does/);
});

test('rule 16 points to the approval offer and keeps its prohibitions; autonomy names the four options', () => {
  const r16 = rules.find((r) => r.n === 16).line;
  assert.match(r16, /always allow/);
  assert.match(r16, /approvals hook/);
  assert.match(r16, /passes it up/);
  assert.match(r16, /Never approve a prompt yourself, edit permission settings/);
  const autonomy = fs.readFileSync(path.join(here, '..', '..', 'autonomy', 'SKILL.md'), 'utf8');
  for (const o of ["I'll pick 'don't ask again' next time", 'Show me the line to paste', 'Not now', 'Never suggest for this']) {
    assert.ok(autonomy.includes(o), o);
  }
});

test('rule 8 forbids AI attribution in commits and pull requests', () => {
  const r8 = rules.find((r) => r.n === 8).line;
  assert.match(r8, /No AI attribution/);
  assert.match(r8, /Co-Authored-By/);
});

test('every rule has a valid tag set', () => {
  for (const r of rules) {
    assert.ok(['all', 'main'].includes(r.scope), `rule ${r.n} scope ${r.scope}`);
    assert.equal(typeof r.light, 'boolean');
  }
});

test('light rules are exactly 2, 8, 9, 10, 11, 12, 15, 16, 17', () => {
  assert.deepEqual(rules.filter((r) => r.light).map((r) => r.n), [2, 8, 9, 10, 11, 12, 15, 16, 17]);
});

test('every guidebook pointer names a known skill', () => {
  const found = [...rulesText.matchAll(/guidebook:([a-z-]+)/g)].map((m) => m[1]);
  assert.ok(found.length > 0);
  for (const f of found) assert.ok(SKILLS.includes(f), `unknown skill ${f}`);
});

test('no em dashes in core.md', () => {
  assert.ok(!rulesText.includes('\u2014'));
});

test('full mode session: header, 17 rules without tags, position', () => {
  const ctx = buildContext({ kind: 'session', mode: 'full', rulesText, position: 'POS-BLOCK', model: 'claude-opus-4' });
  assert.ok(ctx.startsWith('Guidebook standing rules (full mode)'));
  assert.ok(ctx.includes('POS-BLOCK'));
  assert.equal([...ctx.matchAll(/^\d+\. /gm)].length, 17);
  assert.doesNotMatch(ctx, /\[(all|main)(,light)?\]/);
  assert.doesNotMatch(ctx, /expect Opus/);
});

test('full mode adds a model line for a non-opus, non-fable model', () => {
  const ctx = buildContext({ kind: 'session', mode: 'full', rulesText, position: 'x', model: 'claude-sonnet-5-5' });
  assert.match(ctx, /expect Opus for orchestration and Fable for planning/);
  assert.match(ctx, /claude-sonnet-5-5/);
});

test('full mode: fable and opus (any case) get no model line', () => {
  for (const model of ['Claude-FABLE-1', 'claude-OPUS-4', undefined]) {
    const ctx = buildContext({ kind: 'session', mode: 'full', rulesText, position: 'x', model });
    assert.doesNotMatch(ctx, /expect Opus/);
  }
});

test('light mode session: only light rules, setup line, no position', () => {
  const ctx = buildContext({ kind: 'session', mode: 'light', rulesText, position: 'POS-BLOCK', model: 'claude-opus-4' });
  assert.ok(ctx.startsWith('Guidebook standing rules (light mode: no plan found in this project)'));
  assert.deepEqual([...ctx.matchAll(/^(\d+)\. /gm)].map((m) => Number(m[1])), [2, 8, 9, 10, 11, 12, 15, 16, 17]);
  assert.match(ctx, /No plan found in this project\. Offer the owner to run guidebook:setup\./);
  assert.doesNotMatch(ctx, /run project setup/i);
  assert.ok(!ctx.includes('POS-BLOCK'));
});

test('subagent full: only rules tagged all, no position', () => {
  const ctx = buildContext({ kind: 'subagent', mode: 'full', rulesText, position: 'POS-BLOCK' });
  assert.ok(ctx.startsWith('Guidebook rules for this agent'));
  const nums = [...ctx.matchAll(/^(\d+)\. /gm)].map((m) => Number(m[1]));
  assert.deepEqual(nums, rules.filter((r) => r.scope === 'all').map((r) => r.n));
  assert.ok(!ctx.includes('POS-BLOCK'));
  assert.ok(ctx.length < 3000, `length ${ctx.length}`);
});

test('subagent light: rules tagged both all and light', () => {
  const ctx = buildContext({ kind: 'subagent', mode: 'light', rulesText, position: '' });
  const nums = [...ctx.matchAll(/^(\d+)\. /gm)].map((m) => Number(m[1]));
  assert.deepEqual(nums, rules.filter((r) => r.scope === 'all' && r.light).map((r) => r.n));
});

test('size: every context stays under 9500 with the largest position block', () => {
  for (const kind of ['session', 'subagent']) {
    for (const mode of ['full', 'light']) {
      const ctx = buildContext({ kind, mode, rulesText, position: bigPosition, model: 'claude-sonnet-5-5-some-long-model-name' });
      assert.ok(ctx.length < 9500, `${kind}/${mode} ${ctx.length}`);
    }
  }
});

test('stripTags removes the bracket group only', () => {
  assert.equal(stripTags('3. [main] **X.** y [z]'), '3. **X.** y [z]');
});

function run(kind, input, cwd) {
  return spawnSync(process.execPath, [injectPath, kind], { input, encoding: 'utf8', cwd });
}

for (const source of ['startup', 'resume', 'clear', 'compact']) {
  test(`spawn session source=${source} prints SessionStart JSON`, () => {
    const root = tmp();
    fs.mkdirSync(path.join(root, '.guidebook'));
    const r = run('session', JSON.stringify({ source, cwd: root, model: 'claude-opus-4' }));
    assert.equal(r.status, 0);
    const out = JSON.parse(r.stdout);
    assert.equal(out.hookSpecificOutput.hookEventName, 'SessionStart');
    assert.match(out.hookSpecificOutput.additionalContext, /full mode/);
    assert.ok(out.hookSpecificOutput.additionalContext.length < 9500);
  });
}

test('spawn session in a folder without a plan is light', () => {
  const root = tmp();
  const r = run('session', JSON.stringify({ source: 'startup', cwd: root }));
  assert.equal(r.status, 0);
  assert.match(JSON.parse(r.stdout).hookSpecificOutput.additionalContext, /light mode/);
});

test('spawn subagent prints SubagentStart JSON', () => {
  const r = run('subagent', JSON.stringify({ agent_id: 'a1', agent_type: 'guidebook:implementer', cwd: tmp() }));
  assert.equal(r.status, 0);
  const out = JSON.parse(r.stdout);
  assert.equal(out.hookSpecificOutput.hookEventName, 'SubagentStart');
  assert.ok(out.hookSpecificOutput.additionalContext.length < 3000);
});

test('invalid stdin still injects the rules and notes it on stderr', () => {
  const r = run('session', 'this is not json', tmp());
  assert.equal(r.status, 0);
  assert.match(JSON.parse(r.stdout).hookSpecificOutput.additionalContext, /light mode/);
  assert.ok(r.stderr.length > 0);
});

test('stdin that is JSON but not an object still injects, using the process cwd', () => {
  for (const input of ['[]', 'null', '42', '"x"']) {
    const r = run('session', input, tmp());
    assert.equal(r.status, 0, input);
    assert.match(JSON.parse(r.stdout).hookSpecificOutput.additionalContext, /Guidebook standing rules/, input);
  }
});

test('a model that is not a string is ignored', () => {
  for (const model of [5, { a: 1 }, ['sonnet'], null]) {
    const ctx = buildContext({ kind: 'session', mode: 'full', rulesText, position: 'x', model });
    assert.doesNotMatch(ctx, /expect Opus/);
  }
  const root = tmp();
  fs.mkdirSync(path.join(root, '.guidebook'));
  const r = run('session', JSON.stringify({ cwd: root, model: 5 }));
  assert.match(JSON.parse(r.stdout).hookSpecificOutput.additionalContext, /full mode/);
});

test('safePosition: a failure inside the position block yields Position: unavailable', () => {
  const out = safePosition('/x', {}, () => { throw new Error('boom'); });
  assert.equal(out, 'Position: unavailable');
  const ctx = buildContext({ kind: 'session', mode: 'full', rulesText, position: out, model: 'claude-opus-4' });
  assert.match(ctx, /Position: unavailable/);
  assert.equal([...ctx.matchAll(/^\d+\. /gm)].length, 17);
});

test('unknown kind: exit 0, empty stdout, note on stderr', () => {
  const r = run('bogus', '{}');
  assert.equal(r.status, 0);
  assert.equal(r.stdout, '');
  assert.ok(r.stderr.length > 0);
});

test('empty stdin is tolerated: exits 0 and still emits JSON', () => {
  const r = run('subagent', '');
  assert.equal(r.status, 0);
  assert.equal(JSON.parse(r.stdout).hookSpecificOutput.hookEventName, 'SubagentStart');
});

test('rule wording: subagents report questions, scoped rules, default-branch exception', () => {
  const byN = (n) => rules.find((r) => r.n === n).line;
  assert.match(byN(2), /subagent does not ask the owner: it stops and reports the question to its caller/);
  assert.match(byN(6), /When you change behaviour/);
  assert.match(byN(7), /When you change behaviour/);
  assert.match(byN(9), /first push of a default branch the remote does not have yet is asked, not blocked/);
  assert.match(byN(9), /autonomy setting itself changes only with the owner's approval/);
  assert.match(byN(15), /Stop only when/);
  assert.match(byN(15), /A subagent that cannot continue reports to its caller/);
  assert.doesNotMatch(byN(5), /three failures/i);
  assert.equal(rules.find((r) => r.n === 16).scope, 'all');
  assert.equal(rules.find((r) => r.n === 16).light, true);
  assert.match(byN(16), /always allow/);
  assert.match(byN(16), /never approve a prompt yourself, edit permission settings/i);
  assert.match(byN(16), /See guidebook:autonomy\.$/);
});

test('rule 9 describes level auto and what it still asks', () => {
  const r9 = rules.find((r) => r.n === 9).line;
  assert.ok(r9.includes('Force-push, pushing to the default branch and skipping checks are always blocked'));
  for (const re of [/At `auto`/, /set only by the owner, on this machine/, /merge after green CI/, /destructive actions/i, /settings or permissions/, /branch protection, required checks or security settings/, /still asked/]) {
    assert.match(r9, re);
  }
  assert.match(r9, /See guidebook:autonomy\.$/);
});

test('rule 16 names the lines setup shows at auto as the one exception', () => {
  assert.match(rules.find((r) => r.n === 16).line, /never part of "always" and follow rule 9, except the lines setup shows at `auto`, which the owner pastes/);
});

test('rule 13: main scope, no light flag, names lessons and points to the learning skill', () => {
  const r = rules.find((x) => x.n === 13);
  assert.equal(r.scope, 'main');
  assert.equal(r.light, false);
  assert.match(r.line, /lessons/);
  assert.match(r.line, /See guidebook:context-keeper, guidebook:learning\.$/);
});

test('rule 17: main scope, light, pings and time limits wording', () => {
  const r = rules.find((x) => x.n === 17);
  assert.equal(r.scope, 'main');
  assert.equal(r.light, true);
  for (const re of [/PushNotification/, /Not for routine progress/, /With nothing to confirm, continue/, /rough estimate/, /two to three times/, /killed, restarted once, then reported/]) {
    assert.match(r.line, re);
  }
  assert.match(r.line, /See guidebook:workflow\.$/);
});

test('reviews: model-routing section names the reviewers; rules 3 and 5 point to it; gate point 4 names both gate reviewers', () => {
  const routing = fs.readFileSync(path.join(here, '..', '..', 'model-routing', 'SKILL.md'), 'utf8');
  const at = routing.indexOf('## Reviews');
  assert.ok(at > routing.indexOf('## Rules'), 'section after Rules');
  assert.ok(!routing.includes('## Pull request review'), 'old section is gone');
  const section = routing.slice(at, routing.indexOf('## Fable fallback'));
  for (const name of ['Fable', 'Opus', 'guidebook:gate-reviewer', 'ecc:code-review', 'ecc:security-reviewer']) {
    assert.ok(section.includes(name), name);
  }
  assert.match(rules.find((x) => x.n === 3).line, /Fable plans and does the senior pull request review \(Opus if Fable is unavailable\)/);
  const r5 = rules.find((x) => x.n === 5).line;
  assert.match(r5, /the engineer and security reviews report no HIGH or CRITICAL finding/);
  assert.match(r5, /A pull request merges only after the senior review of the whole of it, with no HIGH or CRITICAL finding open \(guidebook:model-routing\)\. A failed check goes through/);
  assert.ok(!/three reviews/.test(r5), 'no three reviews');
  const workflow = fs.readFileSync(path.join(here, '..', '..', 'workflow', 'SKILL.md'), 'utf8');
  const point4 = workflow.split('\n').find((l) => l.startsWith('4. ') && l.includes('HIGH'));
  assert.ok(point4 && point4.includes('guidebook:gate-reviewer') && point4.includes('ecc:security-reviewer'), 'gate point 4 names both reviewers');
});
