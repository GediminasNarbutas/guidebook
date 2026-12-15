// Runs every local check in order and stops at the first failure.
// Written by guidebook:setup. Edit the steps to change the check.
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

process.chdir(fileURLToPath(new URL('..', import.meta.url)));

const steps = [
  [
    "test",
    "npm test"
  ]
];

if (steps.length === 0) console.log("check: Add the project's check commands to scripts/check.mjs: none are configured.");
for (const [name, command] of steps) {
  console.log(`check: ${name}: ${command}`);
  const r = spawnSync(command, { shell: true, stdio: 'inherit' });
  if (r.status !== 0) {
    console.error(`check: ${name} failed`);
    process.exit(r.status ?? 1);
  }
}
console.log('check: passed');
