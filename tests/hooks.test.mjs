// hooks/hooks.json: parses, scripts exist, arguments and timeouts are right.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { ROOT } from './helpers.mjs';

const file = path.join(ROOT, 'hooks', 'hooks.json');
const load = () => JSON.parse(fs.readFileSync(file, 'utf8'));
const commands = () => {
  const out = [];
  for (const [event, groups] of Object.entries(load().hooks)) {
    for (const g of groups) for (const h of g.hooks) out.push({ event, matcher: g.matcher, ...h });
  }
  return out;
};

test('hooks.json parses and has a description', () => {
  const j = load();
  assert.equal(j.description, 'Guidebook: standing rules and autonomy guard');
  assert.deepEqual(Object.keys(j.hooks).sort(), ['PreToolUse', 'SessionStart', 'SubagentStart']);
});

test('every script path after ${CLAUDE_PLUGIN_ROOT}/ exists', () => {
  const all = commands();
  assert.equal(all.length, 3);
  for (const h of all) {
    assert.equal(h.type, 'command');
    const m = /\$\{CLAUDE_PLUGIN_ROOT\}\/([^"\s]+)/.exec(h.command);
    assert.ok(m, `no plugin script in: ${h.command}`);
    assert.ok(fs.existsSync(path.join(ROOT, ...m[1].split('/'))), `missing ${m[1]}`);
  }
});

test('SessionStart passes "session" and SubagentStart passes "subagent"', () => {
  const by = Object.fromEntries(commands().map((h) => [h.event, h.command]));
  assert.match(by.SessionStart, /inject\.mjs"? session$/);
  assert.match(by.SubagentStart, /inject\.mjs"? subagent$/);
  assert.match(by.PreToolUse, /guard\.mjs"?$/);
});

test('every hook has a timeout of 10', () => {
  for (const h of commands()) assert.equal(h.timeout, 10, h.event);
});

test('the PreToolUse matcher covers shells and file-editing tools exactly', () => {
  const pre = load().hooks.PreToolUse;
  assert.equal(pre.length, 1);
  assert.equal(pre[0].matcher, 'Bash|PowerShell|Edit|Write|MultiEdit|NotebookEdit');
});
