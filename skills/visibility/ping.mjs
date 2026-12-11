// Notification hook: a terminal bell everywhere and a Windows toast when a session waits on the owner.
// Local only: no network. Never throws, always exits 0.
import { spawn as nodeSpawn } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { readStdin } from '../autonomy/approvals.mjs';
import { findProjectRoot } from '../context-keeper/position.mjs';

const TYPES = new Set(['permission_prompt', 'idle_prompt', 'elicitation_dialog', 'elicitation_url_dialog', 'agent_needs_input']);
const BELL = '{"terminalSequence":"\\u0007"}';
const TEXT_MAX = 120;
const TITLE = 'guidebook';
// Fixed script: the text is read from the environment as XML text nodes, never built into the command.
const TOAST = [
  "$ErrorActionPreference = 'Stop'",
  '[void][Windows.UI.Notifications.ToastNotificationManager, Windows.UI.Notifications, ContentType = WindowsRuntime]',
  '[void][Windows.Data.Xml.Dom.XmlDocument, Windows.Data.Xml.Dom.XmlDocument, ContentType = WindowsRuntime]',
  '$x = New-Object Windows.Data.Xml.Dom.XmlDocument',
  `$x.LoadXml('<toast><visual><binding template="ToastText02"><text id="1"/><text id="2"/></binding></visual></toast>')`,
  '$t = $x.GetElementsByTagName("text")',
  '[void]$t.Item(0).AppendChild($x.CreateTextNode($env:GUIDEBOOK_PING_TITLE))',
  '[void]$t.Item(1).AppendChild($x.CreateTextNode($env:GUIDEBOOK_PING_TEXT))',
  '$n = New-Object Windows.UI.Notifications.ToastNotification $x',
  `[Windows.UI.Notifications.ToastNotificationManager]::CreateToastNotifier('{1AC14E77-02E7-4E5D-B744-2EB1AE5198B7}\\WindowsPowerShell\\v1.0\\powershell.exe').Show($n)`,
].join('; ');

// False only when .guidebook/config.json holds "ping": false; a missing or malformed file is on.
export function enabled(projectDir) {
  try {
    return JSON.parse(fs.readFileSync(path.join(projectDir, '.guidebook', 'config.json'), 'utf8')).ping !== false;
  } catch {
    return true;
  }
}

// Hook entry: input object -> stdout text. Prints the bell; on win32 also starts a detached, hidden toast.
export function ping(input, { platform = process.platform, spawn = nodeSpawn, env = process.env } = {}) {
  try {
    if (!input || typeof input !== 'object' || !TYPES.has(input.notification_type)) return '';
    if (typeof input.cwd === 'string' && input.cwd && !enabled(findProjectRoot(input.cwd))) return '';
    if (platform === 'win32') {
      try {
        const clean = typeof input.message === 'string' ? input.message.replace(/[\u0000-\u001f\u007f-\u009f]/g, '').slice(0, TEXT_MAX) : '';
        const child = spawn('powershell.exe', ['-NoProfile', '-NonInteractive', '-WindowStyle', 'Hidden', '-Command', TOAST], {
          detached: true,
          windowsHide: true,
          stdio: 'ignore',
          env: { ...env, GUIDEBOOK_PING_TEXT: clean.trim() ? clean : input.notification_type, GUIDEBOOK_PING_TITLE: TITLE },
        });
        child.on?.('error', () => {});
        child.unref();
      } catch {
        // the bell still goes out
      }
    }
    return BELL;
  } catch {
    return '';
  }
}

export async function main() {
  process.exitCode = 0;
  try {
    const raw = await readStdin();
    if (raw !== null) process.stdout.write(ping(JSON.parse(raw)));
  } catch {
    // ignored: a notification hook cannot block
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) await main();
