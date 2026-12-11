import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import { enabled, ping } from '../ping.mjs';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const PING = path.join(HERE, '..', 'ping.mjs');
const BELL = '{"terminalSequence":"\\u0007"}';
const TYPES = ['permission_prompt', 'idle_prompt', 'elicitation_dialog', 'elicitation_url_dialog', 'agent_needs_input'];

const dirs = [];
function project(config) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'gb-ping-'));
  dirs.push(root);
  if (config !== undefined) {
    fs.mkdirSync(path.join(root, '.guidebook'));
    fs.writeFileSync(path.join(root, '.guidebook', 'config.json'), config);
  }
  return root;
}
test.after(() => dirs.forEach((d) => fs.rmSync(d, { recursive: true, force: true })));

// A spawn double: records calls, returns a child that records unref.
function fakeSpawn({ throws = false } = {}) {
  const calls = [];
  const kids = [];
  const spawn = (cmd, args, options) => {
    calls.push({ cmd, args, options });
    if (throws) throw new Error('no powershell');
    const kid = { unrefs: 0, unref() { this.unrefs++; } };
    kids.push(kid);
    return kid;
  };
  spawn.calls = calls;
  spawn.kids = kids;
  return spawn;
}
const input = (extra = {}) => ({ hook_event_name: 'Notification', notification_type: 'idle_prompt', message: 'Claude is waiting', cwd: project(), ...extra });

test('each of the five types prints exactly the bell', () => {
  for (const t of TYPES) {
    assert.equal(ping(input({ notification_type: t }), { platform: 'linux', spawn: fakeSpawn() }), BELL);
  }
});

test('win32: one detached, hidden spawn of powershell.exe by absolute path with a fixed argument array', () => {
  const spawn = fakeSpawn();
  assert.equal(ping(input(), { platform: 'win32', spawn, env: { PATH: 'x', SystemRoot: 'D:\\Win' } }), BELL);
  assert.equal(spawn.calls.length, 1);
  const { cmd, args, options } = spawn.calls[0];
  assert.equal(cmd, 'D:\\Win\\System32\\WindowsPowerShell\\v1.0\\powershell.exe');
  assert.deepEqual(args.slice(0, 4), ['-NoProfile', '-NonInteractive', '-WindowStyle', 'Hidden']);
  assert.equal(args[4], '-Command');
  assert.equal(args.length, 6);
  assert.equal(typeof args[5], 'string');
  assert.equal(options.detached, true);
  assert.equal(options.windowsHide, true);
  assert.equal(options.stdio, 'ignore');
  assert.equal(spawn.kids[0].unrefs, 1);
});

test('win32: without SystemRoot the program is C:\\Windows powershell.exe', () => {
  const spawn = fakeSpawn();
  ping(input(), { platform: 'win32', spawn, env: {} });
  assert.equal(spawn.calls[0].cmd, 'C:\\Windows\\System32\\WindowsPowerShell\\v1.0\\powershell.exe');
});

test('the child gets a minimal environment, not the whole one', () => {
  const spawn = fakeSpawn();
  const env = { PATH: 'x', SECRET: 's', SystemRoot: 'C:\\W', TEMP: 't', TMP: 'u', USERPROFILE: 'p' };
  ping(input({ message: 'hi' }), { platform: 'win32', spawn, env });
  assert.deepEqual(spawn.calls[0].options.env, {
    SystemRoot: 'C:\\W', TEMP: 't', TMP: 'u', USERPROFILE: 'p', GUIDEBOOK_PING_TEXT: 'hi', GUIDEBOOK_PING_TITLE: 'guidebook',
  });
});

test('the text drops bidi controls and lone surrogates and is cut by code points', () => {
  const spawn = fakeSpawn();
  ping(input({ message: 'a\u202eb\u2066c\u200fd\ud800e\udc00f' }), { platform: 'win32', spawn, env: {} });
  assert.equal(spawn.calls[0].options.env.GUIDEBOOK_PING_TEXT, 'abcdef');
  const s2 = fakeSpawn();
  ping(input({ message: 'x'.repeat(119) + '\u{1F600}' + 'y' }), { platform: 'win32', spawn: s2, env: {} });
  assert.equal(s2.calls[0].options.env.GUIDEBOOK_PING_TEXT, 'x'.repeat(119) + '\u{1F600}');
});

test('the text drops invisible format characters and tag characters', () => {
  for (const ch of ['؜', '​', '‌', '‍', ' ', ' ', '⁠', '⁤', '⁯', '﻿', '\u{E0000}', '\u{E0041}', '\u{E007F}']) {
    const spawn = fakeSpawn();
    ping(input({ message: `a${ch}b` }), { platform: 'win32', spawn, env: {} });
    assert.equal(spawn.calls[0].options.env.GUIDEBOOK_PING_TEXT, 'ab', `U+${ch.codePointAt(0).toString(16)}`);
  }
});

test('a config with a UTF-8 BOM is read', () => {
  assert.equal(enabled(project('\ufeff{"ping": false}')), false);
});

test('the argument array is byte-identical for any message; the text travels only in the environment', () => {
  const a = fakeSpawn();
  const b = fakeSpawn();
  ping(input({ message: 'first' }), { platform: 'win32', spawn: a, env: { PATH: 'x' } });
  ping(input({ message: "'; Remove-Item -Recurse * #" }), { platform: 'win32', spawn: b, env: { PATH: 'x' } });
  assert.deepEqual(a.calls[0].args, b.calls[0].args);
  assert.equal(a.calls[0].options.env.GUIDEBOOK_PING_TEXT, 'first');
  assert.equal(a.calls[0].options.env.GUIDEBOOK_PING_TITLE, 'guidebook');
  assert.ok(!JSON.stringify(a.calls[0].args).includes('first'));
  assert.ok(!JSON.stringify(b.calls[0].args).includes('Remove-Item'));
});

test('the text drops control characters and is cut to 120 characters', () => {
  const spawn = fakeSpawn();
  ping(input({ message: 'a\nb\tc\u001b[31md\u0007e' + 'x'.repeat(200) }), { platform: 'win32', spawn, env: {} });
  const text = spawn.calls[0].options.env.GUIDEBOOK_PING_TEXT;
  assert.ok(text.startsWith('abc[31mde'));
  assert.equal(Array.from(text).length, 120);
  assert.doesNotMatch(text, /[\u0000-\u001f\u007f-\u009f]/);
});

test('a missing, empty or non-string message gives the notification type as text', () => {
  for (const message of [undefined, '', '\n\t', 5]) {
    const spawn = fakeSpawn();
    ping(input({ message, notification_type: 'permission_prompt' }), { platform: 'win32', spawn, env: {} });
    assert.equal(spawn.calls[0].options.env.GUIDEBOOK_PING_TEXT, 'permission_prompt');
  }
});

test('linux and darwin never spawn and still print the bell', () => {
  for (const platform of ['linux', 'darwin']) {
    const spawn = fakeSpawn();
    assert.equal(ping(input(), { platform, spawn }), BELL);
    assert.equal(spawn.calls.length, 0);
  }
});

test('any other notification type, or none, gives empty output and no spawn', () => {
  for (const extra of [{ notification_type: 'auth_success' }, { notification_type: undefined }, { notification_type: 7 }]) {
    const spawn = fakeSpawn();
    assert.equal(ping(input(extra), { platform: 'win32', spawn }), '');
    assert.equal(spawn.calls.length, 0);
  }
  assert.equal(ping(null), '');
  assert.equal(ping('x'), '');
});

test('ping: false in the config is off; anything else is on', () => {
  const off = project('{"ping": false}');
  const spawn = fakeSpawn();
  assert.equal(enabled(off), false);
  assert.equal(ping(input({ cwd: off }), { platform: 'win32', spawn }), '');
  assert.equal(spawn.calls.length, 0);
  for (const cfg of [undefined, '{', '[]', 'null', '{"ping": true}', '{"ping": "false"}', '{"ping": 0}', '{}']) {
    const root = project(cfg);
    assert.equal(enabled(root), true, String(cfg));
    assert.equal(ping(input({ cwd: root }), { platform: 'linux', spawn }), BELL, String(cfg));
  }
});

test('the config is found from a subfolder of the project', () => {
  const root = project('{"ping": false}');
  fs.mkdirSync(path.join(root, '.git'));
  fs.mkdirSync(path.join(root, 'sub'));
  assert.equal(ping(input({ cwd: path.join(root, 'sub') }), { platform: 'linux' }), '');
});

test('a spawn that throws still prints the bell', () => {
  assert.equal(ping(input(), { platform: 'win32', spawn: fakeSpawn({ throws: true }), env: {} }), BELL);
});

test('the source imports no network module and calls no fetch', () => {
  const src = fs.readFileSync(PING, 'utf8');
  assert.doesNotMatch(src, /(?:from\s+|import\s*\(\s*|require\s*\(\s*)['"](?:node:)?(?:http|https|http2|net|dgram|dns|tls)(?:\/[\w/]+)?['"]/);
  assert.doesNotMatch(src, /\bfetch\s*\(/);
});

function run(stdin, cwd) {
  return spawnSync(process.execPath, [PING], { input: stdin, encoding: 'utf8', cwd });
}

test('CLI: ping false, malformed, empty and non-object stdin exit 0 with empty stdout', () => {
  const off = project('{"ping": false}');
  const cases = [
    JSON.stringify({ hook_event_name: 'Notification', notification_type: 'idle_prompt', message: 'x', cwd: off }),
    '{',
    '',
    '[]',
    '"text"',
    'null',
  ];
  for (const c of cases) {
    const r = run(c, off);
    assert.equal(r.status, 0, c);
    assert.equal(r.stdout, '', c);
  }
});
