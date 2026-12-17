// On macOS both exemptions are off: a plain sed edit asks there, and inline code with * ? [ is sent back (denied).
import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, mkdirSync, realpathSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { run } from '../guard.mjs';

const ROOT = realpathSync.native(mkdtempSync(join(tmpdir(), 'gb-mac-')));
mkdirSync(join(ROOT, '.git'));
const REAL = Object.getOwnPropertyDescriptor(process, 'platform');
after(() => {
  Object.defineProperty(process, 'platform', REAL);
  rmSync(ROOT, { recursive: true, force: true });
});
const decide = (command, level) => {
  const out = run(JSON.stringify({ cwd: ROOT, tool_name: 'Bash', tool_input: { command } }),
    { findRoot: () => ROOT, readLevel: () => level, env: {} });
  return out ? JSON.parse(out).hookSpecificOutput.permissionDecision : 'pass';
};
const onPlatform = (platform, fn) => {
  Object.defineProperty(process, 'platform', { ...REAL, value: platform });
  try { return fn(); } finally { Object.defineProperty(process, 'platform', REAL); }
};
const COMMANDS = [
  "sed -i 's/a/b/' docs/x.md",
  'node -e "console.log([1,2].map(x=>x*2))"',
  'python -c "print([x*2 for x in a])"',
  "node -e \"console.log([1])\" && git commit -m \"$(cat <<'EOF'\nfix: a\nEOF\n)\"",
];

// inline code that only computes no longer passes on macOS; its unresolved glob character is sent back (denied) like other
// unreadable inline code, the rest asks
const SENT_BACK = new Set(COMMANDS.slice(1, 3));
for (const command of COMMANDS) {
  const expected = SENT_BACK.has(command) ? 'deny' : 'ask';
  test(`macOS ${expected === 'deny' ? 'sends back' : 'asks'}: ${JSON.stringify(command)}`, () => {
    for (const level of ['ask', 'auto']) assert.equal(onPlatform('darwin', () => decide(command, level)), expected, level);
  });
}
test('the same commands pass on linux, so the macOS rows test the platform check', () => {
  for (const command of COMMANDS) assert.equal(onPlatform('linux', () => decide(command, 'ask')), 'pass', command);
});
