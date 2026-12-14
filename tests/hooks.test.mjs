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
  assert.deepEqual(Object.keys(j.hooks).sort(), ['Notification', 'PermissionRequest', 'PostToolUse', 'PreToolUse', 'SessionStart', 'SubagentStart']);
});

test('every script path after ${CLAUDE_PLUGIN_ROOT}/ exists', () => {
  const all = commands();
  assert.equal(all.length, 9);
  for (const h of all) {
    assert.equal(h.type, 'command');
    const m = /\$\{CLAUDE_PLUGIN_ROOT\}\/([^"\s]+)/.exec(h.command);
    assert.ok(m, `no plugin script in: ${h.command}`);
    assert.ok(fs.existsSync(path.join(ROOT, ...m[1].split('/'))), `missing ${m[1]}`);
  }
});

test('SessionStart passes "session" and SubagentStart passes "subagent"', () => {
  const by = Object.fromEntries(commands().map((h) => [h.event, h.command]));
  assert.match(by.SubagentStart, /inject\.mjs"? subagent$/);
  assert.match(by.PreToolUse, /guard\.mjs"?$/);
  assert.match(by.PermissionRequest, /approvals\.mjs" request$/);
});

test('SessionStart holds inject.mjs session and status.mjs notice', () => {
  const list = commands().filter((h) => h.event === 'SessionStart').map((h) => h.command);
  assert.equal(list.length, 2);
  assert.ok(list.some((c) => /inject\.mjs"? session$/.test(c)));
  assert.ok(list.some((c) => /visibility\/status\.mjs" notice$/.test(c)));
});

test('every hook has a timeout of 10', () => {
  for (const h of commands()) assert.equal(h.timeout, 10, h.event);
});

test('the PreToolUse matcher covers shells and file-editing tools exactly', () => {
  const pre = load().hooks.PreToolUse;
  assert.equal(pre.length, 1);
  assert.equal(pre[0].matcher, 'Bash|PowerShell|Edit|Write|MultiEdit|NotebookEdit');
});

test('PermissionRequest and the approvals PostToolUse group use the PreToolUse matcher, one command each', () => {
  const h = load().hooks;
  assert.equal(h.PermissionRequest.length, 1);
  assert.equal(h.PermissionRequest[0].hooks.length, 1);
  assert.equal(h.PermissionRequest[0].matcher, h.PreToolUse[0].matcher);
  const approvals = h.PostToolUse.filter((g) => g.hooks.some((x) => /approvals\.mjs" done$/.test(x.command)));
  assert.equal(approvals.length, 1);
  assert.equal(approvals[0].hooks.length, 1);
  assert.equal(approvals[0].matcher, h.PreToolUse[0].matcher);
});

test('PostToolUse has a third group, matcher Bash|PowerShell, one command, running learning/remind.mjs', () => {
  const post = load().hooks.PostToolUse;
  assert.equal(post.length, 3);
  const remind = post.filter((g) => g.hooks.some((x) => /learning\/remind\.mjs"$/.test(x.command)));
  assert.equal(remind.length, 1);
  assert.equal(remind[0].matcher, 'Bash|PowerShell');
  assert.equal(remind[0].hooks.length, 1);
  assert.equal(remind[0].hooks[0].timeout, 10);
});

test('PostToolUse has a second group, matcher Bash|PowerShell, running status.mjs notice', () => {
  const post = load().hooks.PostToolUse;
  const notice = post.filter((g) => g.hooks.some((x) => /visibility\/status\.mjs" notice$/.test(x.command)));
  assert.equal(notice.length, 1);
  assert.equal(notice[0].matcher, 'Bash|PowerShell');
  assert.equal(notice[0].hooks.length, 1);
});

test('Notification has one group, one ping.mjs command, the five waiting types as matcher', () => {
  const n = load().hooks.Notification;
  assert.equal(n.length, 1);
  assert.equal(n[0].matcher, 'permission_prompt|idle_prompt|elicitation_dialog|elicitation_url_dialog|agent_needs_input');
  assert.equal(n[0].hooks.length, 1);
  assert.match(n[0].hooks[0].command, /visibility\/ping\.mjs"$/);
  assert.equal(n[0].hooks[0].timeout, 10);
});
