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
  assert.equal(j.description, 'Guidebook: standing rules, autonomy guard and approval suggestions');
  assert.deepEqual(Object.keys(j.hooks).sort(), ['PermissionRequest', 'PostToolUse', 'PreToolUse', 'SessionStart', 'SubagentStart']);
});

test('every script path after ${CLAUDE_PLUGIN_ROOT}/ exists', () => {
  const all = commands();
  assert.equal(all.length, 5);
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
  assert.match(by.PermissionRequest, /approvals\.mjs" request$/);
  assert.match(by.PostToolUse, /approvals\.mjs" done$/);
});

test('every hook has a timeout of 10', () => {
  for (const h of commands()) assert.equal(h.timeout, 10, h.event);
});

test('the PreToolUse matcher covers shells and file-editing tools exactly', () => {
  const pre = load().hooks.PreToolUse;
  assert.equal(pre.length, 1);
  assert.equal(pre[0].matcher, 'Bash|PowerShell|Edit|Write|MultiEdit|NotebookEdit');
});

test('PermissionRequest and PostToolUse use the PreToolUse matcher, one entry each', () => {
  const h = load().hooks;
  for (const ev of ['PermissionRequest', 'PostToolUse']) {
    assert.equal(h[ev].length, 1, ev);
    assert.equal(h[ev][0].hooks.length, 1, ev);
    assert.equal(h[ev][0].matcher, h.PreToolUse[0].matcher, ev);
  }
});
