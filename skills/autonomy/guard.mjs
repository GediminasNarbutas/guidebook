#!/usr/bin/env node
// Autonomy guard: PreToolUse hook for Bash, PowerShell and the file-editing tools.
// Reads the hook JSON on stdin. Prints nothing for commands it does not object to,
// or one JSON decision (ask | deny). It never prints allow. Always exits 0.
// Editing .guidebook/config.json (the autonomy setting itself), the trust record, Claude Code settings,
// .claude.json or an installed plugin always asks. An unclear command with a known clear form (a push shape, a script
// the guard cannot read, a plain sed -i edit) is sent back to the agent instead (see settleRework and limits.md).
// Level comes from <project>/.guidebook/config.json, key "autonomy" (ask | push | merge | auto); a linked worktree with
// no config of its own takes the main work tree's (a broken config is ask, with no fallback). A level above ask
// holds only as far as the trust record <git common dir>/guidebook/trust.json grants it on this clone; the lower of
// the session project's and the cwd repository's level wins. A subagent gets merge at auto unless "autoSubagents"
// is true in both files. Under bypassPermissions, what auto would still ask is denied.
import { readFileSync, existsSync, realpathSync, statSync, lstatSync } from 'node:fs';
import { basename, dirname, isAbsolute, join, relative, resolve, posix } from 'node:path';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { SAFE_GIT_ARGS } from '../setup/detect.mjs';

const LEVELS = ['ask', 'push', 'merge', 'auto'];
const RANK = { pass: 0, ask: 1, deny: 2 };
const REWORK_DISCOUNT = 0.5; // a rework deny outranks an ask and yields to a real block
const MAX_LEN = 50000;
const MAX_DEPTH = 5;
const MAX_NODES = 3000;
const CFG = ".guidebook/config.json";

// ---------------------------------------------------------------- tokenizer
// Splits a command string into segments of words. Run in two modes because Bash and
// PowerShell quote differently (backslash vs backtick escapes); findings are merged.
function matchParen(src, open) {
  let depth = 1;
  for (let i = open + 1; i < src.length; i++) {
    const c = src[i];
    if (c === "'" || c === '"') {
      const j = src.indexOf(c, i + 1);
      if (j < 0) return src.length;
      i = j;
    } else if (c === '(') depth++;
    else if (c === ')' && --depth === 0) return i;
  }
  return src.length;
}

// word separators: space, tab, VT, FF, NBSP, U+2000 to U+200B, U+3000
function isSep(c) {
  const k = c.charCodeAt(0);
  return k === 32 || k === 9 || k === 11 || k === 12 || k === 0xa0 || (k >= 0x2000 && k <= 0x200b) || k === 0x3000;
}

// a bash brace list {a,b} the guard can expand: one level, commas, no range, quote, space or glob
function braceList(src, i) {
  let comma = false;
  for (let k = i + 1, lim = Math.min(src.length, i + 257); k < lim; k++) {
    const d = src[k];
    if (d === '}') return comma ? k : -1;
    if (d === ',') comma = true;
    else if (isSep(d) || '\'"\\$`{\n\r;|&()<>*?[]%'.includes(d) || (d === '.' && src[k + 1] === '.')) return -1;
  }
  return -1;
}

// word: v value, q quoted, dyn holds $ or a substitution, lit means the shell runs it as written
// (no unquoted $, substitution, glob, %, history ! or unexpanded brace)
function tokenize(src, mode) {
  const segments = [];
  const subs = [];
  let words = [];
  const commands = []; // every segment with its redirect targets
  let targets = [];
  let redirects = false; // an unquoted > somewhere
  let buf = '', has = false, quoted = false, dyn = false, lit = true, redirect = false, braces = 0, bs = -1, be = -1;
  const flush = () => {
    if (has) {
      if (redirect) { redirect = false; if (!/^(\d+|-)$/.test(buf)) targets.push(buf); } // target of > or <: not an argument
      else if (bs >= 0) {
        for (const item of buf.slice(bs + 1, be).split(',')) {
          const v = buf.slice(0, bs) + item + buf.slice(be + 1);
          if (v) words.push({ v, q: quoted, dyn, lit });
        }
      } else words.push({ v: buf, q: quoted, dyn, lit });
    }
    buf = ''; has = false; quoted = false; dyn = false; lit = true; braces = 0; bs = -1;
  };
  let afterPipe = false; // the next segment reads another command's output
  const endSeg = () => {
    flush();
    redirect = false;
    if (words.length) { words.piped = afterPipe; afterPipe = false; segments.push(words); }
    if (words.length || targets.length) commands.push({ words, targets });
    words = [];
    targets = [];
  };
  const n = src.length;
  let i = 0;
  while (i < n) {
    const c = src[i];
    if (c === "'") {
      has = true; quoted = true; i++;
      while (i < n && src[i] !== "'") buf += src[i++];
      i++;
      continue;
    }
    if (c === '"') {
      has = true; quoted = true; i++;
      while (i < n) {
        const d = src[i];
        if (d === '"') {
          if (mode === 'ps' && src[i + 1] === '"') { buf += '"'; i += 2; continue; }
          break;
        }
        if (mode === 'bash' && d === '\\' && i + 1 < n) {
          const e = src[i + 1];
          if ('"\\$`'.includes(e)) { buf += e; i += 2; continue; }
          if (e === '\n') { i += 2; continue; }
          buf += d; i++; continue;
        }
        if (mode === 'ps' && d === '`' && i + 1 < n) { buf += src[i + 1]; i += 2; continue; }
        if (d === '$' && src[i + 1] === '(') {
          const end = matchParen(src, i + 1);
          subs.push(src.slice(i + 2, end));
          buf += src.slice(i, end + 1); dyn = true; lit = false; i = end + 1; continue;
        }
        if (d === '`' && mode === 'bash') {
          const end = src.indexOf('`', i + 1);
          if (end > 0) { subs.push(src.slice(i + 1, end)); buf += src.slice(i, end + 1); dyn = true; lit = false; i = end + 1; continue; }
        }
        if (d === '$') { dyn = true; lit = false; }
        buf += d; i++;
      }
      i++;
      continue;
    }
    if (c === '\\' && mode === 'bash') {
      const e = src[i + 1];
      if (e === '\n') { i += 2; continue; }
      if (e === '\r' && src[i + 2] === '\n') { i += 3; continue; }
      if (e !== undefined) { buf += e; has = true; i += 2; continue; }
      i++; continue;
    }
    if (c === '`') {
      if (mode === 'ps') {
        const e = src[i + 1];
        if (e === '\n') { i += 2; continue; }
        if (e === '\r') { i += src[i + 2] === '\n' ? 3 : 2; continue; }
        if (e !== undefined) { buf += e; has = true; i += 2; continue; }
        i++; continue;
      }
      const end = src.indexOf('`', i + 1);
      if (end > 0) { subs.push(src.slice(i + 1, end)); buf += src.slice(i, end + 1); has = true; dyn = true; lit = false; i = end + 1; continue; }
      buf += c; has = true; i++; continue;
    }
    if (c === '$') {
      has = true; dyn = true; lit = false;
      if (src[i + 1] === '(') {
        const end = matchParen(src, i + 1);
        subs.push(src.slice(i + 2, end));
        buf += src.slice(i, end + 1); i = end + 1; continue;
      }
      if (src[i + 1] === '{') {
        const end = src.indexOf('}', i + 2);
        const stop = end < 0 ? n : end + 1;
        buf += src.slice(i, stop); i = stop; continue;
      }
      buf += c; i++; continue;
    }
    if (isSep(c)) { flush(); i++; continue; }
    if (c === '\n' || c === '\r' || c === ';' || c === '|' || c === '&' || c === '(' || c === ')') {
      endSeg();
      if (c === '|') afterPipe = true;
      i++; continue;
    }
    if (c === '>' || c === '<') {
      if (has && !quoted && /^\d+$/.test(buf)) { buf = ''; has = false; } else flush();
      while (src[i + 1] === '>' || src[i + 1] === '&' || src[i + 1] === '|') i++;
      redirect = true; redirects ||= c === '>'; i++; continue;
    }
    if (c === '#' && !has) {
      while (i < n && src[i] !== '\n') i++;
      continue;
    }
    if (c === '{') {
      if (mode === 'bash' && bs < 0) {
        const k = braceList(src, i);
        if (k > 0) { bs = buf.length; buf += src.slice(i, k + 1); be = buf.length - 1; has = true; i = k + 1; continue; }
      }
      if (has) { buf += c; braces++; if (mode === 'bash') lit = false; i++; continue; }
      // brace expansion {a,b}: a close brace within 256 characters, no space or quote inside
      let expand = false, comma = false;
      for (let k = i + 1, lim = Math.min(n, i + 257); k < lim; k++) {
        const d = src[k];
        if (d === '}') { expand = comma; break; }
        if (d === "'" || d === '"' || isSep(d) || d === '\n' || d === '\r') break;
        if (d === ',' || (d === '.' && src[k + 1] === '.')) comma = true;
      }
      if (expand) { buf += c; has = true; braces++; if (mode === 'bash') lit = false; i++; continue; }
      endSeg(); i++; continue;
    }
    if (c === '}') {
      if (braces > 0) { buf += c; braces--; i++; continue; }
      endSeg(); i++; continue;
    }
    if (mode === 'bash' && ('*?[]%'.includes(c) || (c === '!' && /[!\d\-$^#A-Za-z]/.test(src[i + 1] || '')))) lit = false;
    buf += c; has = true; i++;
  }
  endSeg();
  return { segments, subs, redirects, commands };
}

// ---------------------------------------------------------------- findings
// kind: deny | push | merge | tag (asked below auto) | approve, destructive, unsure, firstpush (asked at every level)
const F = (kind, action, label, extra = {}) => ({ kind, action, label, ...extra });

const TEXT = new Set([
  'echo', 'printf', 'grep', 'egrep', 'fgrep', 'rg', 'ag', 'ack', 'cat', 'bat', 'less', 'more', 'head', 'tail',
  'wc', 'sort', 'uniq', 'cut', 'tr', 'diff', 'cmp', 'ls', 'dir', 'type', 'which', 'where', 'whereis', 'man',
  'cd', 'pwd', 'mkdir', 'rmdir', 'rm', 'cp', 'mv', 'touch', 'test', '[', 'true', 'false', 'sleep',
  'write-host', 'write-output', 'write-error', 'write-warning', 'write-verbose', 'out-null', 'out-host',
  'out-file', 'select-string', 'sls', 'findstr', 'get-content', 'gc', 'get-childitem', 'gci', 'get-command',
  'gcm', 'set-location', 'sl', 'pushd', 'popd', 'chdir', 'set-content', 'add-content', 'new-item',
  'remove-item', 'copy-item', 'move-item', 'get-help',
]);
const WRAPPERS = new Set([
  'sh', 'bash', 'zsh', 'dash', 'ksh', 'fish', 'csh', 'tcsh', 'ash', 'busybox', 'cmd', 'powershell', 'pwsh',
  'wsl', 'ssh', 'sudo', 'doas', 'su', 'env', 'time', 'nohup', 'nice', 'ionice', 'timeout', 'xargs', 'eval',
  'exec', 'command', 'builtin', 'iex', 'invoke-expression', 'invoke-command', 'icm', 'start', 'start-process',
  'saps', 'call', 'runas', 'setsid', 'stdbuf', 'watch', 'parallel', 'find', 'flock', 'chroot', 'script',
]);
const KEYWORDS = new Set(['if', 'then', 'else', 'elif', 'do', 'while', 'until', '!', 'fi', 'done']);

function exeName(v) {
  const s = String(v).trim();
  const base = s.slice(Math.max(s.lastIndexOf('/'), s.lastIndexOf('\\')) + 1).toLowerCase();
  return base.replace(/\.(exe|cmd|bat|com)$/, '');
}
const UNRESOLVED_ARGS = 'These arguments are built at run time, so the guard cannot resolve them';
// PowerShell splat: @args, @name, or the bare @ left when the tokenizer meets @( ... )
const isSplat = (w) => !w.q && /^@([A-Za-z_]\w*)?$/.test(w.v);
const pref = (name, full, min) => name.length >= min && full.startsWith(name);

// flags and positionals of an argument list; vs = short flags taking a value, vl = long ones
function scan(args, vs, vl) {
  const flags = [];
  const pos = [];
  let end = false;
  for (let i = 0; i < args.length; i++) {
    const w = args[i];
    const t = w.v;
    if (end || t === '-' || !t.startsWith('-')) { pos.push(w); continue; }
    if (t === '--') { end = true; continue; }
    if (t.startsWith('--')) {
      const eq = t.indexOf('=');
      const name = (eq < 0 ? t.slice(2) : t.slice(2, eq)).toLowerCase();
      let value = eq < 0 ? null : t.slice(eq + 1);
      let word = w;
      if (eq < 0 && vl.has(name)) { word = args[i + 1]; value = word ? word.v : null; i++; }
      flags.push({ long: true, name, value, word });
      continue;
    }
    const chars = t.slice(1);
    for (let k = 0; k < chars.length; k++) {
      const ch = chars[k];
      if (vs.has(ch)) {
        let value = chars.slice(k + 1), word = w;
        if (!value) { word = args[i + 1]; value = word ? word.v : ''; i++; }
        flags.push({ long: false, name: ch, value, word });
        break;
      }
      flags.push({ long: false, name: ch, value: null });
    }
  }
  return { flags, pos };
}
const S = (s) => new Set(s.split(''));
const L = (s) => new Set(s.split(' '));
const VAL = {
  push: [S('o'), L('push-option repo receive-pack exec')],
  commit: [S('mFCct'), L('message file author date reuse-message reedit-message fixup squash template cleanup trailer pathspec-from-file')],
  merge: [S('mFsX'), L('message file strategy strategy-option into-name')],
  tag: [S('umF'), L('contains no-contains points-at merged no-merged sort format message file local-user cleanup')],
  config: [S(''), L('file blob type default')],
  other: [S(''), L('')],
};

// ---------------------------------------------------------------- git
// where `git -C <arg>` runs, or null when the guard cannot tell. Only a safe literal is trusted: nothing
// the shell would expand (~ * ? [ ] { } $ backtick, quotes), no leading + - =. Git changes into the
// physical directory, so on POSIX the result goes through realpath; on Windows a lexical resolve is used.
// A ':' is allowed only as a drive letter's; on Windows a rooted path without a drive is untrusted
// (Git Bash rewrites /c/... for native git).
const UNSAFE_PATH = /[~*?[\]{}$`()<>|&;!^#%"'\n\r]/;
function chdirLiteral(base, arg) {
  if (arg.dyn || UNSAFE_PATH.test(arg.v) || /^[-+=]/.test(arg.v)) return null;
  const drive = /^[a-z]:[\\/]/i.test(arg.v);
  if (arg.v.slice(drive ? 2 : 0).includes(':')) return null;
  if (process.platform === 'win32' && !drive && /^[\\/]/.test(arg.v)) return null;
  try {
    if (process.platform === 'win32') return resolve(base, arg.v);
    // walk the segments: a symlink is resolved before the `..` after it, as git's chdir does
    let cur = /^\//.test(arg.v) ? '/' : realpathSync(base);
    for (const seg of arg.v.split('/')) {
      if (seg === '' || seg === '.') continue;
      cur = seg === '..' ? dirname(cur) : realpathSync(join(cur, seg));
    }
    return realpathSync(cur);
  } catch {
    return null;
  }
}

// A command that starts with `cd <path> &&` (or ;) where the path is exactly the repository root: the shell stays in the same
// repository, so a push resolves as before. Decided on the raw text, not on tokens (the tokenizer ends a word at
// an unquoted } or CR, bash does not): the path is bare or quoted and made only of the ASCII characters below, a
// backslash only inside quotes and before a plain character. No .., ~, variable, glob or option. On Windows a drive
// path in either slash style or Git Bash's /c/..., compared without case. Returns the path as written, or null
const CD_CHARS = String.raw`[A-Za-z0-9_./:+@,=-]`;
const CD_QUOTED = String.raw`(?:${CD_CHARS}| |\\[A-Za-z0-9_. -])+`;
const CD_FIRST = new RegExp(String.raw`^[ \t]*cd[ \t]+(?:(${CD_CHARS}+)|"(${CD_QUOTED})"|'(${CD_QUOTED})')[ \t]*(?:&&|;)`);
function rootCdPath(text, root) {
  const m = root ? CD_FIRST.exec(text) : null;
  const raw = m && (m[1] ?? m[2] ?? m[3]);
  if (!raw || /^[-+=]/.test(raw)) return null;
  const win = process.platform === 'win32';
  const p = win ? raw.replace(/\\/g, '/').replace(/^\/([a-z])(?=\/|$)/i, '$1:') : raw;
  if (!(win ? /^[a-z]:\//i : /^\//).test(p) || p.slice(win ? 2 : 0).includes(':')) return null;
  if (p.split('/').includes('..')) return null;
  const [x, y] = [resolve(p), root].map((v) => (win ? v.toLowerCase() : v));
  return x === y ? raw : null;
}

// git settings that name a program to run or change where a push goes
const PROG_KEY = new RegExp('^(core\\.(editor|pager|sshcommand|fsmonitor|askpass|gitproxy)|sequence\\.editor|pager\\..+'
  + '|diff\\.external|diff\\..+\\.(textconv|command)|merge\\..+\\.driver|filter\\..+|credential\\..*|include\\..+'
  + '|includeif\\..+|alias\\..+)$', 'i');
// settings that change where a push goes: they matter when the same command pushes
const TARGET_KEY = /^(remote\..+|push\..+|branch\.(?!.*\.description$).+|url\..+)$/i;
const PUSHES = /\bpush\b(?![.\w=-])/i;
const PROG_LABEL = 'A git setting that names a program to run or changes where a push goes';
// Bash only: GIT_SSH_COMMAND set to `ssh` with only -o options from this exact list does not name another program. SSH_VALUE
// is the whole value; SSH_ASSIGN the whole assignment in the raw text: quoted once, then a space, `;` or the end
const SSH_VALUE = String.raw`ssh(?: -o (?:ServerAlive(?:Interval|CountMax)=\d+|ConnectTimeout=\d+|BatchMode=yes))+`;
const SSH_ASSIGN = new RegExp(String.raw`(^|[\s;&|(])GIT_SSH_COMMAND=(?:"${SSH_VALUE}"|'${SSH_VALUE}')(?=[ ;]|$)`, 'g');
const SSH_WHOLE = new RegExp(`^GIT_SSH_COMMAND=${SSH_VALUE}$`);
const PROG_ENV = /(^|[\s;&|(:])(GIT_EDITOR|GIT_PAGER|GIT_SSH_COMMAND|GIT_SSH|GIT_SEQUENCE_EDITOR|GIT_EXTERNAL_DIFF|GIT_ASKPASS|GIT_PROXY_COMMAND|GIT_CONFIG_COUNT|GIT_CONFIG_KEY_\d+|GIT_CONFIG_VALUE_\d+|GIT_CONFIG_PARAMETERS|GIT_CONFIG_GLOBAL|GIT_CONFIG_SYSTEM|GIT_CONFIG|RIPGREP_CONFIG_PATH)\s*=/i;
// git commands that move HEAD or change a push target: a later push with no refspec, HEAD or @ is unresolved
function movesHead(sub, rest, defaults) {
  const isDefault = (v) => defaults.has(v.replace(/(?:[~^]\d*)+$/, '').toLowerCase());
  const vs = rest.map((w) => w.v);
  if (sub === 'checkout' || sub === 'switch') {
    let created = false, target = false;
    for (let k = 0; k < vs.length; k++) {
      const v = vs[k];
      if (v === '--') break;
      if (/^(-t|--track)(=|$)/.test(v) || v === '-' || /^@\{-\d+\}$/.test(v)) return true;
      if (/^(-[bBcC]|--orphan)$/.test(v)) { created = true; if (vs[k + 1] && isDefault(vs[k + 1])) return true; k++; continue; }
      if (v.startsWith('-')) continue;
      if (!created && !target) { target = true; if (isDefault(v)) return true; }
    }
    return false;
  }
  if (sub === 'branch') return vs.some((v) => /^(-[mM]|--move)$/.test(v));
  if (sub === 'symbolic-ref') return vs.includes('HEAD');
  if (sub === 'remote') return ['set-url', 'set-head', 'rename'].includes(vs.find((v) => !v.startsWith('-')));
  return false;
}
function parseGit(args, c, out) {
  let i = 0;
  let foreign = c.foreign;
  let dir = c.dir;
  let pushTarget = false;
  while (i < args.length) {
    const t = args[i].v;
    if (isSplat(args[i])) { out.push(F('unsure', 'splat', UNRESOLVED_ARGS)); return; }
    if (t === '-c') {
      const val = args[i + 1] ? args[i + 1].v : '';
      if (/^core\.hookspath(=|$)/i.test(val)) {
        out.push(F('deny', 'skip-checks', 'Overriding git hooks (core.hooksPath)'));
      }
      if (/^alias\./i.test(val)) out.push(F('unsure', 'alias', 'A git alias defined with -c (it can run anything)'));
      const key = val.split('=')[0];
      if (PROG_KEY.test(key) || (TARGET_KEY.test(key) && args.some((w) => w.v === 'push'))) out.push(F('unsure', 'git-program', PROG_LABEL));
      if (/^(remote\..+\.(push|pushurl)|push\.default|remote\.pushdefault)(=|$)/i.test(val)) pushTarget = true;
      i += 2; continue;
    }
    if (t === '-C') {
      foreign = true;
      dir = dir && c.plain && args[i + 1] ? chdirLiteral(dir, args[i + 1]) : null;
      i += 2; continue;
    }
    if (/^--(git-dir|work-tree)/i.test(t)) { foreign = true; dir = null; i += t.includes('=') ? 1 : 2; continue; }
    if (/^--config-env/i.test(t)) {
      if (/hookspath/i.test(t + (args[i + 1] ? args[i + 1].v : ''))) {
        out.push(F('deny', 'skip-checks', 'Overriding git hooks (core.hooksPath)'));
      }
      i += t.includes('=') ? 1 : 2; continue;
    }
    if (t === '--namespace' || t === '--super-prefix' || t === '--attr-source') { i += 2; continue; }
    if (t.startsWith('-')) { i++; continue; }
    break;
  }
  if (!args[i]) return;
  if (!args[i].lit) out.push(F('unsure', 'dynamic-command', 'This git subcommand is built at run time, so the guard cannot resolve it'));
  const sub = args[i].v.toLowerCase();
  const rest = args.slice(i + 1);
  const [vs, vl] = VAL[sub] || VAL.other;
  const { flags, pos } = scan(rest, vs, vl);

  // skipping checks, on any subcommand
  const noVerify = flags.some((f) => f.long && pref(f.name, 'no-verify', 4));
  // -n means --no-verify on git commit only (on push it is a dry run, on merge it is no stat)
  const dashN = sub === 'commit' && flags.some((f) => !f.long && f.name === 'n');
  if (noVerify || dashN) out.push(F('deny', 'skip-checks', `Skipping checks (--no-verify) on git ${sub}`));

  if (sub === 'push' && pushTarget) {
    out.push(F('unsure', 'unknown-target', 'A -c override changes where this push goes, so the guard cannot resolve the target'));
  }
  if (sub === 'push' && rest.some(isSplat)) out.push(F('unsure', 'splat', UNRESOLVED_ARGS));
  const rwOK = sub === 'push' && reworkable(args.slice(0, i), flags, pos, rest, foreign, c);
  if (sub === 'push' && rest.some((w) => !w.lit)) {
    out.push(F('unsure', 'dynamic-command', UNRESOLVED_ARGS, rwOK ? { rework: REWORK_VAR } : {}));
  }
  if (sub === 'subtree' && rest.some((w) => w.v.toLowerCase() === 'push')) {
    out.push(F('unsure', 'unknown-target', 'git subtree push has a target the guard cannot resolve'));
  }
  if (sub === 'send-pack') out.push(F('unsure', 'unknown-target', 'git send-pack has a target the guard cannot resolve'));

  if (movesHead(sub, rest, c.defaults())) c.moved = true;
  if (sub === 'push') parsePush(flags, pos, { ...c, foreign, dir, rwOK }, out);
  else if (sub === 'tag') parseTag(flags, pos, out);
  else if (sub === 'config') {
    const key = pos.find((w) => /^core\.hookspath$/i.test(w.v));
    const readOnly = flags.some((f) => f.long && /^(get|get-all|get-regexp|list|unset|unset-all)$/.test(f.name))
      || flags.some((f) => !f.long && (f.name === 'l'));
    if (key && !readOnly) out.push(F('deny', 'skip-checks', 'Changing git hooks (core.hooksPath)'));
    const prog = pos.findIndex((w) => PROG_KEY.test(w.v) || (TARGET_KEY.test(w.v) && PUSHES.test(c.text || '')));
    if (prog >= 0 && pos.length > prog + 1 && !readOnly) out.push(F('unsure', 'git-program', PROG_LABEL));
    const alias = pos.findIndex((w) => /^alias\./i.test(w.v));
    if (alias >= 0 && pos.length > alias + 1 && !readOnly) {
      out.push(F('unsure', 'alias', 'A git alias defined with git config (it can run anything)'));
    }
  }
}

// a push whose target this same command changes first: git config of push settings or upstream, or
function retargeted(text) {
  if (/\bgit\b[^;&|\n]*\bconfig\b[^;&|\n]*\b(remote\.\S+\.(push|pushurl|mirror)|push\.default|remote\.pushdefault|branch\.\S+\.(merge|remote|pushremote))\b/i.test(text)
    || /\bgit\b[^;&|\n]*\bbranch\b[^;&|\n]*(\s-u\b|\s--set-upstream-to\b)/i.test(text)) return 'config';
  return null;
}

// What an unclear push is sent back with: a clear form of the same command. The reworked command is judged by the normal rules
// Only a short list of known-safe shapes is sent back (see reworkable); the form keeps the push's own flags, remote and refspec.
const KEEP = 'keep the same flags, remote and source:destination';
const AT_ROOT = 'with forward slashes in the path and nothing else in the command';
const TAILS = { BRANCH: '<branch>', HEAD: 'HEAD:refs/heads/<branch>', SRC: '<src>:refs/heads/<branch>' };
const reworkIn = (tail) => `write the push as \`git push <flags> <remote> ${TAILS[tail]}\`, rewriting only the push and keeping the rest of the command; ${KEEP}`;
const reworkAt = (tail) => `write the whole command as \`git -C <path> push <flags> <remote> ${TAILS[tail]}\`, ${AT_ROOT}; ${KEEP}`;
const REWORK_VAR = 'write the branch name out instead of the variable or special character, replacing only the variable and keeping the rest of the push and of the command as it is; never write out a secret';
const PUSH_FLAGS = new Set(['u', 'set-upstream', 'q', 'quiet', 'v', 'verbose']);
const REMOTE_NAME = /^[A-Za-z0-9_][A-Za-z0-9._-]*$/;
// Another repository: the whole raw text is ONE `cd <path>` (ending in &&, ; or a newline) and then exactly the push, or
// exactly `git --git-dir=<path> push ...` alone. Literal path, remote and refspec; nothing after the push. The path must
// not start with `-`, go back up (`..`) after a named folder, or hold a `worktrees` folder (see plainPath).
// PATH_WORD is a path as the cd-root rule reads it (CD_CHARS only): bare, or in double or single quotes
const PATH_WORD = String.raw`(?:${CD_CHARS}+|"${CD_CHARS}+"|'${CD_CHARS}+')`;
const PUSH_SHAPE = String.raw`push(?:[ ]+(?:-u|--set-upstream|-q|--quiet|-v|--verbose))*[ ]+[A-Za-z0-9_][A-Za-z0-9._-]*`
  + String.raw`(?:[ ]+[A-Za-z0-9_./-][A-Za-z0-9_./:-]*)?[ \t]*\n?$`;
const ELSEWHERE = new RegExp(String.raw`^cd[ ]+(?<cd>${PATH_WORD})[ ]*(?:&&|;|\n)[ ]*git[ ]+${PUSH_SHAPE}|^git[ ]+--git-dir(?:=|[ ]+)(?<gd>${PATH_WORD})[ ]+${PUSH_SHAPE}`);
function plainPath(word) {
  const p = word.replace(/^(["'])(.*)\1$/, '$2');
  if (p.startsWith('-')) return false;
  let named = false;
  for (const seg of p.split('/')) {
    if (seg.toLowerCase() === 'worktrees') return false;
    if (seg === '..' && named) return false;
    if (seg !== '..' && seg !== '.' && seg !== '') named = true;
  }
  return true;
}
function elsewhereShape(text) {
  const m = ELSEWHERE.exec(text);
  return Boolean(m) && plainPath(m.groups.cd ?? m.groups.gd);
}
// Does this push have a shape that is safe to send back? Everything else asks, as without the rework.
function reworkable(before, flags, pos, rest, elsewhere, c) {
  // exactly these flags: any other (--repo in any spelling, an abbreviation, -o, --dry-run, --tags ...) changes what the push does
  if (!flags.every((f) => f.value === null && PUSH_FLAGS.has(f.name) && (f.long ? f.name.length > 1 : f.name.length === 1))) return false;
  // the first plain argument is the remote: a literal, plain name; at most one refspec after it, never a bare colon
  if (!pos[0] || !pos[0].lit || !REMOTE_NAME.test(pos[0].v) || pos.length > 2 || pos.some((w) => w.v === ':')) return false;
  // a variable only in the refspec, one that holds no URL, user or assignment, and whose destination is not left to HEAD
  const dyn = rest.filter((w) => !w.lit);
  if (!dyn.every((w) => w === pos[1] && !/:\/\/|@|=/.test(w.v) && !/:(?:HEAD|@)?$/.test(w.v))) return false;
  const text = c.text || '';
  // another repository: Bash only (PowerShell has no cd form the guard reads)
  if (elsewhere) return !c.resplit && dyn.length === 0 && elsewhereShape(text);
  // this repository: no option before push, no assignment before a command (Bash NAME=, PowerShell $name =), no loop around
  // it (a loop word anywhere in the text, quotes included, asks)
  if (before.length || /(?:^|[;&|(\n])[ \t]*[A-Za-z_]\w*=/.test(text) || /\b(?:for|foreach|while|until|select)\b/i.test(text)) return false;
  return !(c.resplit && /\$[\w:]+[ \t]*[-+*/]?=/.test(text));
}
function parsePush(flags, pos, c, out) {
  let force = false, tags = false, follow = false, mirror = false, all = false, del = false, repo = null;
  for (const f of flags) {
    if (f.long) {
      const n = f.name;
      if (['force', 'force-with-lease', 'force-if-includes'].some((x) => pref(n, x, 2))) force = true;
      else if (pref(n, 'follow-tags', 3)) follow = true;
      else if (pref(n, 'tags', 2)) tags = true;
      else if (pref(n, 'mirror', 2)) mirror = true;
      else if (pref(n, 'all', 2) || pref(n, 'branches', 2)) all = true;
      else if (pref(n, 'delete', 2)) del = true;
      else if (pref(n, 'repo', 3)) repo = f.value;
    } else if (f.name === 'f') force = true;
    else if (f.name === 'd') del = true;
  }
  const push = () => out.push(F('push', 'push', 'Pushing a branch'));
  if (force) out.push(F('deny', 'force-push', 'Force-pushing'));
  if (mirror) out.push(F('deny', 'force-push', '`git push --mirror`'));
  if (all) out.push(F('deny', 'default-branch-push', '`git push --all` (it includes the default branch)'));

  const remote = repo || (pos[0] ? pos[0].v : null);
  const refs = repo ? pos : pos.slice(1);
  const target = c.foreign ? c.dir : undefined; // the repository the push runs in; null when unresolved
  // the project's own default branches are always protected (read first); a literal -C target adds its own
  let defaults = c.defaults(undefined);
  let resolved = target !== null;
  if (target) {
    const theirs = c.defaults(target);
    if (theirs === null) resolved = false;
    else defaults = new Set([...defaults, ...theirs]);
  }
  const current = c.foreign ? null : c.current();
  const usable = current && current !== 'HEAD' ? current : null;
  push();
  if (tags || follow) out.push(F('tag', 'tag', 'Pushing tags'));
  // --delete, -d, --prune or a :<dst> refspec removes a ref on the remote, tag or branch
  if (del || flags.some((f) => f.long && pref(f.name, 'prune', 3)) || refs.some((x) => /^\+?:./.test(x.v))) {
    out.push(F('destructive', 'ref-delete', 'Deleting a ref on a remote'));
  }

  const defaultPush = (branch, deleting, r = remote || 'origin') => {
    if (deleting) { out.push(F('deny', 'default-branch-delete', 'Deleting the default branch')); return; }
    if (resolved && !c.rootCdUsed && c.remoteHas(r, branch, target) === false) {
      out.push(F('firstpush', 'first-push',
        `The remote-tracking branch '${r}/${branch}' does not exist here, so this may be the first push of the default branch; the guard cannot confirm the remote lacks it`));
    } else out.push(F('deny', 'default-branch-push', 'Pushing to the default branch'));
  };
  // rework: the clear form of this push, only for a shape reworkable() accepts (in another repository git -C <path> must lead)
  const unsure = (tail) => out.push(F('unsure', 'unknown-target', 'This push has a target the guard cannot resolve',
    tail && c.rwOK ? { rework: (c.foreign ? reworkAt : reworkIn)(tail) } : {}));
  // which tail names the destination: HEAD, or no branch, with HEAD as the source; <src>:HEAD or <src>: with a named source
  const tailOf = (x) => {
    const w = x.v.replace(/^\+/, '');
    const ci = w.indexOf(':');
    const src = ci < 0 ? w : w.slice(0, ci);
    const noSrc = src === '' || src === 'HEAD' || src === '@';
    if (ci < 0) return noSrc ? 'HEAD' : 'BRANCH';
    const dst = w.slice(ci + 1);
    return dst === '' || dst === 'HEAD' || dst === '@' ? (noSrc ? 'HEAD' : 'SRC') : 'BRANCH';
  };
  const firstTail = refs.length === 0 ? 'HEAD' : (refs.map(tailOf).find((t) => t !== 'BRANCH') || 'BRANCH');
  // another repository the guard could not read (no literal -C, a cd, not a repository, a timeout, the call budget): any branch may be its default
  if (c.foreign && !resolved) unsure(target === null && !c.plain ? firstTail : undefined);
  const rt = retargeted(c.text || '');
  if (rt === 'config' || (c.moved && (refs.length === 0 || refs.some((x) => /(^|:)(HEAD|@)$/.test(x.v))))) {
    out.push(F('unsure', 'retarget', 'An earlier part of this command changes where this push goes'));
  }

  // the push config; nothing when it cannot be read
  const readConfig = () => {
    if (c.foreign && !target) return null; // unsure already
    const cfg = c.pushConfig(target);
    if (!cfg) unsure();
    return cfg;
  };
  const values = (cfg, k) => [cfg[k] ?? []].flat();
  // a destination that git config names
  const dest = (to, deleting, name) => {
    let d = to;
    if (d === 'HEAD' || d === '@') { if (!usable) { unsure(); return; } d = usable; }
    if (d.includes('*')) { out.push(F('deny', 'default-branch-push', 'Pushing a configured wildcard refspec (it includes the default branch)')); return; }
    if (/^refs\/tags\//i.test(d)) { out.push(F('tag', 'tag', 'Pushing a configured tag')); return; }
    const b = d.replace(/^(?:refs\/)?heads\//i, '');
    if (defaults.has(b.toLowerCase())) defaultPush(b, deleting, name);
    else if (deleting) out.push(F('destructive', 'ref-delete', 'Deleting a ref on a remote'));
  };
  // without ':' git sends a local branch where remote.<r>.push maps it, else, under push.default upstream, to its
  // upstream (also when branch.<b>.remote names another remote). HEAD and @ are not mapped
  const mappedPush = (spec) => {
    const b = spec.replace(/^(?:refs\/)?heads\//, '');
    if (b === 'HEAD' || b === '@' || b.startsWith('refs/')) return;
    const cfg = readConfig();
    if (!cfg) return;
    const ref = `refs/heads/${b}`;
    let found = false;
    for (const item of values(cfg, `remote.${remote}.push`)) {
      const ci = item.indexOf(':');
      if (item.startsWith('^') || ci < 0) continue;
      const src = item.slice(0, ci).replace(/^\+/, '');
      let to = item.slice(ci + 1);
      const star = src.indexOf('*');
      if (star < 0 ? src !== ref : !(ref.length >= src.length - 1 && ref.startsWith(src.slice(0, star)) && ref.endsWith(src.slice(star + 1)))) continue;
      if (!to) continue;
      if (star >= 0) to = to.replace('*', () => ref.slice(star, ref.length - (src.length - star - 1)));
      if (item.startsWith('+')) out.push(F('deny', 'force-push', 'Force-pushing (a configured + refspec)'));
      found = true;
      dest(to, false, remote);
    }
    const merge = values(cfg, `branch.${b}.merge`).at(-1);
    if (!found && merge && /^(upstream|tracking)$/i.test(values(cfg, 'push.default').at(-1) ?? '')) dest(merge, false, remote);
  };

  // without a refspec git follows its config: where to push, what, and whether to mirror
  const followConfig = () => {
    const cfg = readConfig();
    if (!cfg) return;
    const all_ = (k) => values(cfg, k);
    const last = (k) => all_(k).at(-1);
    const own = (k) => (usable ? last(`branch.${usable}.${k}`) : undefined);
    const name = remote || own('pushremote') || last('remote.pushdefault') || own('remote') || 'origin';
    const mirrored = last(`remote.${name}.mirror`);
    if (mirrored !== undefined && !/^(false|no|off|0)$/i.test(mirrored)) out.push(F('deny', 'force-push', 'Pushing to a remote set to mirror'));
    const specs = all_(`remote.${name}.push`);
    for (let spec of specs) {
      if (spec.startsWith('^')) continue;
      if (spec.startsWith('+')) { out.push(F('deny', 'force-push', 'Force-pushing (a configured + refspec)')); spec = spec.slice(1); }
      if (spec === ':') { out.push(F('deny', 'default-branch-push', 'A configured matching push (it includes the default branch)')); continue; }
      const ci = spec.indexOf(':');
      const to = ci < 0 ? spec : spec.slice(ci + 1);
      if (to) dest(to, ci === 0, name); else unsure();
    }
    if (specs.length || (tags && !follow)) return; // --tags alone pushes no branch
    const mode = String(last('push.default') ?? '').toLowerCase();
    if (mode === 'matching') out.push(F('deny', 'default-branch-push', 'push.default matching (it includes the default branch)'));
    else if ((mode === 'upstream' || mode === 'tracking') && own('merge')) dest(own('merge'), false, name);
  };

  if (refs.length === 0) {
    followConfig();
    if ((tags && !follow) || all || mirror) return;
    if (!usable) unsure('HEAD');
    else if (defaults.has(usable.toLowerCase())) defaultPush(usable, false);
    return;
  }
  for (let k = 0; k < refs.length; k++) {
    const r = refs[k];
    if (r.v === 'tag' && refs[k + 1]) { out.push(F('tag', 'tag', 'Pushing a tag')); k++; continue; }
    let s = r.v;
    if (s.startsWith('+')) { out.push(F('deny', 'force-push', 'Force-pushing (+ refspec)')); s = s.slice(1); }
    if (r.dyn) { out.push(F('unsure', 'unknown-target', 'This push has a target the guard cannot resolve', c.rwOK ? { rework: REWORK_VAR } : {})); continue; }
    let src = s, dst = s, deleting = del;
    const ci = s.indexOf(':');
    if (ci >= 0) { src = s.slice(0, ci); dst = s.slice(ci + 1); if (src === '') deleting = true; }
    if (dst === '') { unsure(tailOf(r)); continue; }
    // the destination decides what is a tag (without a colon it is the source)
    const tagged = () => out.push(F('tag', 'tag', 'Creating, deleting or pushing a tag'));
    if (/^refs\/tags\//i.test(dst) || (ci < 0 && /^v?\d+\.\d+/.test(s))) { tagged(); continue; }
    // git may create a tag from an unqualified destination; the branch checks below still run
    if (src.startsWith('refs/tags/') && !dst.startsWith('refs/')) tagged();
    if (ci < 0 && !deleting) mappedPush(s);
    if (dst.includes('*')) { out.push(F('deny', 'default-branch-push', 'Pushing a wildcard refspec (it includes the default branch)')); continue; }
    let branch = dst.replace(/^(?:refs\/)?heads\//i, ''); // git reads heads/x as refs/heads/x
    if (dst === 'HEAD' && ci >= 0) { unsure(tailOf(r)); continue; } // <src>:HEAD
    if (dst === 'HEAD') { if (!usable) { unsure(tailOf(r)); continue; } branch = usable; }
    else if (/^refs\/(?!heads\/)/i.test(dst)) continue; // other namespaces, e.g. refs/for/main
    branch = branch.replace(/(?:[~^]\d*)+$/, ''); // main~0, main^0
    if (defaults.has(branch.toLowerCase())) defaultPush(branch, deleting);
  }
}

function parseTag(flags, pos, out) {
  const LISTL = ['list', 'contains', 'no-contains', 'points-at', 'merged', 'no-merged', 'sort', 'format', 'column', 'no-column', 'ignore-case', 'verify'];
  const MAKEL = ['annotate', 'sign', 'local-user', 'message', 'file', 'delete', 'force', 'edit'];
  let list = false, make = false;
  for (const f of flags) {
    if (f.long) {
      if (MAKEL.some((x) => pref(f.name, x, 3))) make = true;
      else if (LISTL.some((x) => pref(f.name, x, 3))) list = true;
    } else if ('asumFdfe'.includes(f.name)) make = true;
    else if ('lniv'.includes(f.name)) list = true;
  }
  if (make || (!list && pos.length > 0)) out.push(F('tag', 'tag', 'Creating or deleting a tag'));
}

// ---------------------------------------------------------------- gh
// The sensitive list: section 2 of docs/specs/2026-12-12-automation-design.md. Any write here is destructive.
const DELETE_GROUPS = new Set(['issue', 'gist', 'codespace', 'cs', 'project', 'discussion', 'ssh-key', 'gpg-key']);
// package installers: a later gh word names a package, not a command
const INSTALLERS = new Set(['brew', 'winget', 'apt', 'apt-get', 'choco', 'scoop', 'npm', 'pip', 'pip3']);
const API_VAL = [S('XfFHqtp'), L('method field raw-field input header jq template preview cache hostname repo')];
const API_REPO = /^(?:repos\/[^/]+\/[^/]+|repositories\/[^/]+)$/;
const API_SENSITIVE = new RegExp('^(?:(?:repos/[^/]+/[^/]+|repositories/[^/]+)/(?:branches/.+/(?:protection|rename)'
  + '|rulesets|dependabot/secrets|codespaces/secrets|invitations|tags/protection|vulnerability-alerts|automated-security-fixes|private-vulnerability-reporting|code-scanning|secret-scanning'
  + '|actions/(?:permissions|secrets|variables|oidc)|environments|git/refs|contents|merges|pulls/[^/]+/merge|merge-upstream'
  + '|collaborators|transfer|keys|hooks))(?:/|$)');
// a write anywhere outside a repository (orgs, user, teams, an unknown path) is sensitive
const API_REPOS = /^(?:repos|repositories)(?:\/|$)/;
const API_REVIEWS = /^(?:repos\/[^/]+\/[^/]+|repositories\/[^/]+)\/pulls\/[^/]+\/reviews(?:\/|$)/;
const API_FIELD = /^(?:visibility|private|default_branch|archived)$|^security_and_analysis(?:\[|$)/i;
const MUTATION = /\b(?:createRef|updateRefs?|deleteRef|createCommitOnBranch|mergeBranch|archiveRepository|updateTeamsRepository|addPullRequestReview|submitPullRequestReview|(?:create|update|delete)(?:BranchProtectionRule|RepositoryRuleset|Environment))\b/i;
const DELETE_MUTATION = /\bdelete[A-Z]\w*/;
const EDIT_SENSITIVE = /^--(visibility|accept-visibility-change-consequences|enable-advanced-security|enable-secret-scanning|enable-secret-scanning-push-protection|default-branch)(=|$)/i;
// scheme and host, /api/v3, query, extra slashes and case do not change which endpoint is called
const apiPath = (v) => v.replace(/^[a-z]+:\/\/[^/]*(\/api\/v3)?/i, '').replace(/[?#].*$/, '')
  .replace(/\/+/g, '/').split('/').filter((x) => x !== '.').join('/').replace(/^\/|\/$/g, '').toLowerCase();
// a path built at run time, or spelled so that it names another endpoint than it reads
const unreadablePath = (w) => {
  const p = w.v.replace(/[?#].*$/, '').replace(/\{(owner|repo|branch)\}/g, 'x');
  return w.dyn || (!w.lit && /[$`*[\]{}%]/.test(p)) || /(^|\/)\.\.(\/|$)|%[0-9a-f]{2}/i.test(p);
};

function parseApi(args, out) {
  const t = args.map((w) => w.v);
  const { flags, pos } = scan(args, ...API_VAL);
  const [target, ...extra] = pos.slice(pos.findIndex((w) => w.v.toLowerCase() === 'api') + 1);
  const value = (f) => ({ text: String(f.value ?? '').replace(/^=/, ''), dyn: Boolean(f.word?.dyn), lit: f.word?.lit !== false });
  const methods = flags.filter((f) => f.name === 'X' || f.name === 'method').map(value);
  const fields = flags.filter((f) => ['f', 'F', 'field', 'raw-field'].includes(f.name)).map((f) => {
    const v = value(f);
    const eq = v.text.indexOf('=');
    return { ...v, key: eq < 0 ? v.text : v.text.slice(0, eq), val: eq < 0 ? '' : v.text.slice(eq + 1) };
  });
  const input = flags.some((f) => f.name === 'input');
  const method = methods.length ? methods[methods.length - 1].text.toUpperCase() : null;
  const write = method ? method !== 'GET'
    : input || fields.length > 0 || t.some((a) => /^(--field|--raw-field|--input)(=|$)/.test(a) || /^-[fF]/.test(a));
  const path = apiPath(target ? target.v : '');
  // only the literal spelling gets the read-only query pass below
  const literalGql = t.slice(1).find((a) => !a.startsWith('-')) === 'graphql' && target?.v === 'graphql';
  const risky = () => out.push(F('destructive', 'api-write',
    'Calling gh api to delete, to change protection, access or security, or with a request the guard cannot read,'));
  const plainWrite = () => out.push(F('tag', 'api-write', 'Calling a write endpoint with gh api'));

  if (literalGql || path === 'graphql') {
    const unreadable = input || extra.some((w) => !w.lit)
      || fields.some((f) => (f.key === 'query' && (f.dyn || f.val.startsWith('@'))) || (f.dyn && !/^[\w[\]]+=/.test(f.text)));
    if (unreadable) return risky();
    if (!write) return;
    if (literalGql && !method && !t.some((a) => /mutation/i.test(a) || /=@/.test(a))) return;
    const queries = fields.filter((f) => f.key === 'query').map((f) => f.val).join('\n');
    const named = MUTATION.test(queries) || DELETE_MUTATION.test(queries);
    if (/\bmergePullRequest\b/i.test(queries)) out.push(F('unsure', 'pr-merge', 'Merging a pull request with a GraphQL mutation'));
    if (/\benablePullRequestAutoMerge\b/i.test(queries)) {
      out.push(F('merge', 'pr-merge', 'Enabling auto-merge on a pull request'));
      // every mutation takes `input:`; with no other one this is a merge and nothing more
      // strings, then comments and commas, which GraphQL ignores: none of them may hide a call
      const calls = fields.filter((f) => f.key === 'query')
        .map((f) => f.val.replace(/"""(?:\\"""|[\s\S])*?"""|"(?:\\.|[^"\\\n])*"|#[^\n\r]*|,/g, ' '))
        .join('\n').match(/\w+(?=\s*\(\s*input\s*:)/g) || [];
      if (method !== 'DELETE' && !named && calls.length && calls.every((n) => /^enablePullRequestAutoMerge$/i.test(n))) return;
    }
    return method === 'DELETE' || named ? risky() : plainWrite();
  }
  if (!write) return;
  const sensitive = input || method === 'DELETE' || !target || unreadablePath(target) || !API_REPOS.test(path)
    || methods.some((m) => m.dyn || !m.lit) || fields.some((f) => f.dyn) || extra.some((w) => !w.lit)
    || API_SENSITIVE.test(path) || (API_REPO.test(path) && fields.some((f) => API_FIELD.test(f.key)));
  // a review that approves, or whose event is read from a file
  if (API_REVIEWS.test(path) && fields.some((f) => f.key === 'event' && /^(approve$|@)/i.test(f.val))) {
    out.push(F('approve', 'pr-approve', 'Approving a pull request'));
  }
  return sensitive ? risky() : plainWrite();
}

// built-in commands: `gh help` and `gh help reference` of gh 2.104.0, plus their built-in aliases (cs, ext, rs, at).
// `co` is left out: it is a default alias the owner can redefine
const GH_BUILTIN = new Set(('agent-task alias api at attestation auth browse cache codespace cs completion config copilot discussion '
  + 'ext extension extensions gist gpg-key help issue label licenses org pr preview project release repo rs ruleset run search secret '
  + 'skill ssh-key status variable version workflow').split(' '));

function parseGh(args, out) {
  const t = args.map((w) => w.v);
  if (args.some(isSplat)) out.push(F('unsure', 'splat', UNRESOLVED_ARGS));
  const p = [];
  for (let i = 0; i < t.length && p.length < 3; i++) {
    const a = t[i];
    if (a === '-R' || a === '--repo' || a === '--hostname') { i++; continue; }
    if (a.startsWith('-')) continue;
    // the third word matters for two groups only
    if (!args[i].lit && (p.length < 2 || (p[0] === 'repo' && ['deploy-key', 'autolink'].includes(p[1])))) out.push(F('unsure', 'dynamic-command', 'This gh command is built at run time, so the guard cannot resolve it'));
    p.push(a.toLowerCase());
  }
  const [g, verb, third] = p;
  if (g && !GH_BUILTIN.has(g)) out.push(F('unsure', 'gh-alias', 'This gh command is not built in (an alias or extension), so the guard cannot tell what it runs'));
  // `new` is gh's alias of create for pr, release and repo
  const v = verb === 'new' && ['pr', 'release', 'repo'].includes(g) ? 'create' : verb;
  const has = (...names) => t.some((a) => names.includes(a.toLowerCase()));
  if (g === 'pr') {
    if (['create', 'edit', 'ready', 'comment', 'reopen'].includes(v)) {
      out.push(F('push', 'pr-update', 'Opening or updating a pull request'));
    } else if (v === 'merge') {
      out.push(F('merge', 'pr-merge', 'Merging a pull request'));
      if (t.some((a) => /^--admin(=|$)/i.test(a))) out.push(F('deny', 'skip-checks', 'Merging with --admin (skips required checks)'));
    } else if (v === 'review' && (has('--approve') || t.some((a) => /^(--approve=|-[A-Za-z]*a[A-Za-z]*(=|$))/.test(a)))) {
      out.push(F('approve', 'pr-approve', 'Approving a pull request'));
    } else if (v === 'close' && scan(args, S('cR'), L('comment repo')).flags.some((f) => (f.long
      ? f.name === 'delete-branch' && f.value !== 'false' : f.name === 'd'))) {
      out.push(F('destructive', 'ref-delete', 'Closing a pull request and deleting its branch'));
    } else if (v === 'update-branch' && t.some((a) => /^--rebase(=(?!false$).*)?$/i.test(a))) {
      out.push(F('destructive', 'pr-change', 'Rebasing a pull request branch (it rewrites the branch)'));
    } else if (['update-branch', 'lock'].includes(v)) {
      out.push(F('tag', 'pr-change', `Changing a pull request (gh pr ${v})`));
    }
  } else if (DELETE_GROUPS.has(g) && /(^|-)delete$/.test(v || '')) {
    out.push(F('destructive', 'repo-change', `Deleting with gh ${g} ${v}`));
  } else if ((g === 'skill' && v === 'publish') || (g === 'gist' && ['create', 'new'].includes(v)
    && scan(args, S('df'), L('desc filename')).flags.some((f) => (f.long ? f.name === 'public' : f.name === 'p') && f.value !== 'false'))) {
    out.push(F('tag', 'publish', `Publishing with gh ${g} ${v}`));
  } else if (g === 'release' && ['create', 'edit', 'upload'].includes(v)) {
    out.push(F('tag', 'release', 'Creating or changing a release'));
  } else if (g === 'release' && ['delete', 'delete-asset'].includes(v)) {
    out.push(F('destructive', 'release', 'Deleting a release or its asset'));
  } else if (g === 'workflow' && ['run', 'enable', 'disable'].includes(v)) {
    out.push(F('tag', 'workflow-run', `Running or switching a workflow (gh workflow ${v})`));
  } else if (g === 'run' && ['cancel', 'rerun', 'delete'].includes(v)) {
    out.push(F('tag', 'workflow-run', `Changing a workflow run (gh run ${v})`));
  } else if ((g === 'secret' || g === 'variable') && ['set', 'delete', 'remove'].includes(v)) {
    out.push(F('destructive', 'repo-change', `Changing a secret or variable (gh ${g} ${v})`));
  } else if ((g === 'repo' && v === 'deploy-key' && ['add', 'delete'].includes(third)) || (g === 'ssh-key' && v === 'add')) {
    out.push(F('destructive', 'repo-change', 'Changing a key that can push (gh repo deploy-key or gh ssh-key)'));
  } else if ((g === 'repo' && v === 'autolink' && ['create', 'new'].includes(third)) || (['label', 'cache'].includes(g) && v === 'delete')) {
    out.push(F('tag', 'repo-change', `Changing a repository (gh ${g} ${v})`));
  } else if (g === 'repo' && ['delete', 'archive'].includes(v)) {
    out.push(F('destructive', 'repo-change', `Deleting or archiving a repository (gh repo ${v})`));
  } else if (g === 'repo' && v === 'sync' && t.some((a) => /^--force(=(?!false$).*)?$/i.test(a))) {
    out.push(F('deny', 'force-push', 'Force-syncing a repository (gh repo sync --force)'));
  } else if (g === 'repo' && ['edit', 'sync'].includes(v) && (args.some((w) => !w.lit) || (v === 'edit' && t.some((a) => EDIT_SENSITIVE.test(a))))) {
    out.push(F('destructive', 'repo-change', `Changing visibility, a security setting or the default branch, or unreadable arguments (gh repo ${v}),`));
  } else if (g === 'repo' && ['create', 'edit', 'rename', 'sync', 'unarchive'].includes(v)) {
    out.push(F('tag', 'repo-change', `Changing a repository (gh repo ${v})`));
  } else if (g === 'api') parseApi(args, out);
}

// ---------------------------------------------------------------- walking the command
const DEFINES = /\b(?:alias|function|filter|set-alias|sal|nal|new-alias)\b|\w\s*\(\s*\)/i;
// PowerShell computed call: & (...), .(...), iex (...)
const PS_CALL = /(?:^|[\s;|{(])[&.]\s*\(|\b(?:iex|invoke-expression)\s*\(/i;
const UNRESOLVED = new Set(['dynamic-command', 'stdin-code', 'piped-args', 'definition', 'git-program']);
const esc = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
// deny-class markers: a force-push, a push naming a default branch (main~0, HEAD:main, :main), skipped checks
function dangerous(raw, defaults) {
  const names = [...defaults].map(esc).join('|');
  const text = raw.replace(/\\[ntr]/g, ' '); // printf escapes: \tpush is push
  return /--force|\bmirror\b|\+refs\/|--no-verify|--admin|hookspath/i.test(text)
    || new RegExp(`\\bpush\\b[^;&|\\n]*?(\\b(${names})\\b|[\\s,'"]-[A-Za-z]*f|[\\s,'"]\\+[\\w/])`, 'i').test(text);
}
// outward words, for a command the guard did not resolve into a literal git or gh command
const OUTWARD_TEXT = /\bpush\b|\bpr\s+merge\b|\bpr\s+review\b[^\n]*--approve|\brelease\s+(?:create|new)\b/i;
const OUTWARD_KINDS = new Set(['push', 'merge', 'approve', 'tag', 'destructive', 'firstpush', 'deny']);
// consumers that only print or filter text: a pipe into one of them cannot run the text
// [options that take a value, other allowed options]; any other option may run code (sort --compress-program, rg --pre)
const GREP = ['ABCe', /^-[cvinlrEFwxHhoqs]+$/];
const TEXT_ONLY = {
  head: ['nc', /^-([fq]|\d+)$/], tail: ['nc', /^-([fq]|\d+)$/], grep: GREP, egrep: GREP, fgrep: GREP,
  rg: ['e', /^(-[cvinlwF]+|--no-heading)$/], sort: ['kt', /^-[rnu]+$/], uniq: ['', /^-[cdu]+$/], wc: ['', /^-[lcwm]+$/],
  cut: ['dfc', /^$/], cat: ['', /^-n$/], nl: ['', /^-n$/], tr: ['', /^$/], less: ['', /^$/], more: ['', /^$/],
  column: ['', /^$/], findstr: ['', /^$/],
};
const PS_TEXT_ONLY = new Set(['select-object', 'select-string', 'out-host', 'out-null', 'measure-object']);
const PLAIN = /^[\w.*,-]+$/;
function textOnly(words) {
  const nm = words[0].toLowerCase();
  const rest = words.slice(1);
  if (PS_TEXT_ONLY.has(nm)) {
    for (let k = 0; k < rest.length; k++) {
      const w = rest[k];
      if (/^-(simplematch|line)$/i.test(w)) continue;
      if (/^-(first|last|skip|pattern|property)$/i.test(w)) { if (!PLAIN.test(rest[k + 1] || '')) return false; k++; continue; }
      if (w.startsWith('-') || !PLAIN.test(w)) return false;
    }
    return true;
  }
  if (!Object.hasOwn(TEXT_ONLY, nm)) return false;
  const [valued, allowed] = TEXT_ONLY[nm];
  for (let k = 0; k < rest.length; k++) {
    const w = rest[k];
    if (/[{}$`]/.test(w)) return false;
    if (!w.startsWith('-') || w === '-') continue;
    const m = /^-([A-Za-z])(\d*)$/.exec(w);
    if (m && valued.includes(m[1])) { if (!m[2]) k++; continue; }
    if (!allowed.test(w)) return false;
  }
  return true;
}
// shell structure that can feed text to code: a heredoc, here-string, < input, <( or >(, a background &, a
// subshell or substitution, or a pipe into anything but a bare text-only consumer (plain > redirects do not count)
function triggers(text) {
  const outside = text.replace(/'[^']*'|"(?:\\.|[^"\\])*"/g, '_').replace(/&&|\|\|/g, ' ');
  if (/[<()`]|>\(/.test(outside)) return true;
  if (/&/.test(outside.replace(/\d*>&\d*|&>>?/g, ' '))) return true;
  return outside.split('|').slice(1).some((seg) => {
    const words = seg.trim().split(/\s+/);
    return !(/^[A-Za-z-]+$/.test(words[0] || '') && textOnly(words));
  });
}
// a heredoc read by cat or git is data (a commit message), not code
const DATA_HEREDOC = /\b(?:cat|git)\b[^\n]*<<-?\s*(['"]?)(\w{1,64})(?!\w)\1[^\n]*\n[\s\S]*?\n\s*\2(?=\s|$|\))/g;

function evalString(str, c, depth, weak, out) {
  if (++c.nodes > MAX_NODES) throw new Error('command too complex');
  if (depth > MAX_DEPTH) {
    if (/\b(git|gh)\b/i.test(str)) out.push(F('unsure', 'nested', 'This command is nested too deeply to inspect', { weak: true }));
    return;
  }
  // a function or alias that runs git or gh: later words may call it
  // (quoted text and weak strings are data, not code; alias.name is a git config key, judged in parseGit)
  const bare = str.replace(/'[^']*'|"(?:\\.|[^"\\])*"/g, '_').replace(/\balias\.|--?filter\b/gi, '');
  if (!weak && DEFINES.test(bare) && /\b(git|gh)\b/i.test(str)) {
    out.push(F('unsure', 'definition', 'This command defines a function or alias that runs git or gh'));
  }
  for (const mode of ['bash', 'ps']) {
    const { segments, subs } = tokenize(str, mode);
    segments.forEach((seg, k) => { c.atStart = depth === 0 && k === 0; evalSegment(seg, c, depth, weak, out); });
    c.atStart = false;
    for (const s of subs) evalString(s, c, depth + 1, weak, out);
  }
}

// a push inside another program or a nested string is not a command the agent can rewrite: record that fact, settleRework decides
function markNested(out, from) {
  for (let k = from; k < out.length; k++) out[k] = { ...out[k], nested: true };
}

function withWeak(out, from, weak) {
  if (!weak) return;
  for (let k = from; k < out.length; k++) out[k] = { ...out[k], weak: true };
}

// NAME=value, or PowerShell $name=value, $env:NAME=value
const ASSIGN = /^(?:\$(?:[A-Za-z_]\w*:)?)?[A-Za-z_][A-Za-z0-9_]*=/;
const SP_PARAMS = ['argumentlist', 'args', 'filepath', 'wait', 'nonewwindow', 'passthru', 'verb', 'workingdirectory',
  'windowstyle', 'usenewenvironment', 'credential', 'loaduserprofile', 'redirectstandardinput',
  'redirectstandardoutput', 'redirectstandarderror'];
// Start-Process arguments: drop its own parameters, split array elements on commas
function flattenStartProcess(rest) {
  const flat = [];
  for (const x of rest) {
    if (!x.q && x.v.length >= 3 && x.v.startsWith('-') && !x.v.includes(',')) {
      const nm = x.v.slice(1).toLowerCase();
      if (SP_PARAMS.some((p) => p.startsWith(nm))) continue;
    }
    for (const part of x.v.split(',')) if (part) flat.push({ v: part, q: x.q, dyn: x.dyn, lit: x.lit });
  }
  return flat;
}

// the guard does not track directories: any cd-family word in the text makes a `git -C` target untrusted; only a cd-family command (or one inside a
// function or alias definition) makes a push foreign, so a commit message saying "cd" changes nothing
const CD_RE = /\b(?:cd|pushd|popd|chdir|set-location|sl|push-location|pop-location)\b/i;
const CD = new Set(['cd', 'pushd', 'popd', 'chdir', 'set-location', 'sl', 'push-location', 'pop-location']);
// PowerShell also reads cd.., cd\, cd/, cd~ (no space) and a bare drive word such as D: as a change of folder
const PS_CD = /^(?:cd(?:\.\.|[\\/~])|[a-z]:$)/i;
// a `git -C` target is trusted only when the whole command is, token by token, `git -C <path>... push <args>`:
// a path is bare or quoted without quotes, % $ ` or \ inside; push arguments use only [A-Za-z0-9._/:+@^~-],
// with no PowerShell splat (@name). Anything else (shell syntax, --%, -c, other global options) is untrusted.
const C_PATH = String.raw`(?:[^\s"'%$\`\\]+|"[^"'%$\`\\\n\r]+"|'[^"'%\\\n\r]+')`;
const PUSH_ARG = String.raw`(?!@[A-Za-z_])[A-Za-z0-9._/:+@^~-]+`;
const PLAIN_GIT = new RegExp(String.raw`^[gG][iI][tT](?:\.[eE][xX][eE])?(?:[ \t]+-C[ \t]+${C_PATH})+[ \t]+push(?:[ \t]+${PUSH_ARG})*$`);
const plainGit = (cmd) => PLAIN_GIT.test(cmd.trim());
const PS_VAR = /^\$(?:[A-Za-z_]\w*:)?[A-Za-z_]\w*$/;
// test brackets; PowerShell ForEach-Object, Where-Object and $? (a number in bash)
const LIT_OK = new Set(['[', '[[', '%', '?', '$?']);
// PowerShell condition such as ($x -eq 0) or ($_.Length -gt 1): in bash git and gh would stop at the
// unknown flag (-or is left out: git reads it as -o r)
const PS_COND = /^\$(?:[A-Za-z_]\w*:)?[A-Za-z_]\w*(?:\.\w+)*$/;
const PS_OP = /^-(eq|ne|gt|ge|lt|le|like|notlike|match|notmatch|contains|notcontains|in|notin|is|isnot|and|xor|not)$/i;
const DYNAMIC = 'This command runs a program the guard cannot resolve';
// ---------------------------------------------------------------- code runners
// A shell, interpreter, source, . or iex runs code. The guard sees that code only as an inline argument it
// can evaluate or as a literal script path; anything else (stdin, a pipe, a device, <(...), a file written
// in the same command, cmd /v) is unsure.
const SHELL_RE = /^(r|y)?(ba|z|da|k|mk|a|c|tc|fi)?sh\d*$/;
const OTHER_SHELLS = new Set(['nu', 'elvish', 'xonsh', 'osh', 'oil']);
const INTERP_RE = /^(python[\d.]*|py|node|deno|bun|perl|ruby|php|lua|rscript|osascript)$/;
const isRunner = (nm) => SHELL_RE.test(nm) || OTHER_SHELLS.has(nm) || INTERP_RE.test(nm)
  || ['pwsh', 'powershell', 'cmd', 'source', '.', 'iex', 'invoke-expression'].includes(nm);
const PRE = new Set(['env', 'sudo', 'doas', 'busybox', 'xargs', 'nice', 'time', 'timeout', 'exec', 'command',
  'builtin', 'watch', 'nohup', 'setsid', 'stdbuf', 'ionice', 'unbuffer', 'winpty', 'start', 'systemd-run',
  'runuser', 'su', 'script', 'ssh', 'chroot', 'flock', 'wsl', 'parallel']);
const PS_VALUED = ['executionpolicy', 'windowstyle', 'workingdirectory', 'outputformat', 'inputformat',
  'configurationname', 'configurationfile', 'version', 'psconsolefile', 'settingsfile', 'custompipename'];
const UNSURE = { unsure: true };
const VERSION = /^(--?version|--?help|-\?)$/i;

// a script path that is really stdin, a pipe or a device
const badPath = (w) => !w.lit || w.v === '-' || specialPath(w);
// a device, a pipe or a console
function specialPath(w) {
  const raw = w.v.replace(/\\/g, '/');
  if (/^\/\/[.?]\//.test(raw)) return true; // \\.\pipe\x, \\?\
  const base = raw.slice(raw.lastIndexOf('/') + 1).toLowerCase();
  if (/^(con|conin\$|conout\$)(\.|$)/.test(base)) return true;
  const n = posix.resolve('/', raw).toLowerCase();
  return n === '/dev' || n === '/proc' || n.startsWith('/dev/') || n.startsWith('/proc/');
}
// the script path is written, or made a named pipe, in the same command
const normPath = (p) => posix.resolve('/', p.replace(/\\/g, '/')).toLowerCase();
const noExt = (p) => p.replace(/\.(cmd|bat|ps1)$/, '');
const WRITERS = /^(tee|mkfifo|mknod|set-content|add-content|out-file|sc|ac|new-item|ni|cp|mv|ln|curl|wget|chmod|install|touch)$/i;
// paths written, made executable or made a named pipe anywhere in the command (memoised on c); c.gitInternal
// is set when one of them is inside a .git directory (hooks, config)
function collectWrites(c) {
  if (c.written) return c.written;
  const { written, gitInternal } = writesIn(c.text || '');
  c.written = written;
  if (gitInternal) c.gitInternal = true;
  return c.written;
}
const REDIRECT_TARGET = />\|?\s*(['"]?)([^\s'";&|)<>]+)\1/g;
function writesIn(text) {
  const written = new Set();
  let gitInternal = false;
  const add = (t) => {
    if (!t) return;
    const n = normPath(t.includes('$') ? t.slice(t.lastIndexOf('/') + 1) : t);
    written.add(n); written.add(noExt(n));
    if (/\/\.git\//.test(normPath(t))) gitInternal = true;
  };
  for (const m of text.matchAll(REDIRECT_TARGET)) add(m[2]);
  for (const m of text.matchAll(/\[(?:system\.)?io\.file\]::\w+\(\s*['"]([^'"]+)['"]/gi)) add(m[1]);
  for (const seg of text.split(/[;&|\n]/)) {
    const ws = seg.trim().split(/\s+/).map((w) => w.replace(/^['"]|['"]$/g, ''));
    const nm = (ws[0] || '').toLowerCase();
    if (WRITERS.test(nm)) ws.slice(1).forEach(add);
    else if (nm === 'dd') ws.filter((w) => /^of=/.test(w)).forEach((w) => add(w.slice(3)));
    else if (nm === 'sed' && ws.some((w) => /^(-[nErsz]*i|--in-place)/.test(w))) ws.slice(1).forEach(add);
  }
  return { written, gitInternal };
}
// The file this command runs was written by a heredoc in it: outside the heredoc bodies, every write is the redirect of a
// line that opens a heredoc (`cat > file <<EOF`). Memoised on c.
const HEREDOC = /(?<!<)<<-?[ \t]*(['"]?)(\w{1,64})(?!\w)\1[^\n]*\n[\s\S]*?\n[ \t]*\2(?=\s|$|\))/g;
function heredocScript(c) {
  if (c.hd !== undefined) return c.hd;
  const head = c.text.replace(HEREDOC, (m) => m.slice(0, m.indexOf('\n')));
  const into = new Set();
  for (const line of head.split('\n')) {
    if (!/(?<!<)<<(?!<)/.test(line)) continue;
    for (const m of line.matchAll(REDIRECT_TARGET)) { const n = normPath(m[2]); into.add(n); into.add(noExt(n)); }
  }
  const { written, gitInternal } = writesIn(head);
  c.hd = !gitInternal && written.size > 0 && [...written].every((p) => into.has(p));
  return c.hd;
}
function writtenHere(c, path) {
  const written = collectWrites(c);
  const n = normPath(path);
  return written.has(n) || written.has(noExt(n));
}
// ---- sed -i as a text edit. Null or false means "cannot tell": the command is then judged as before.
// A sed script of s, d and p commands only. e and w (command or flag), r, a, {} and anything else do not match; nor
// does a delimiter inside [...], nor a set that starts with ], which sed versions
// read differently. A text must match in one way only, or the time explodes. d: the delimiter, as regex source
const sedPattern = (d) => String.raw`(?:\\.|\[(?:\^(?!\])|(?![\^\]]))(?:\[:\w+:\]|(?!${d})[^\][\\\n])+\]|(?!${d})[^\\\n[])*`;
const SED_ADDR = String.raw`(?:\d+|\$|\/${sedPattern('/')}\/I?)`;
const SED_SUBST = String.raw`s([/|#,:@%!~+])${sedPattern('\\1')}\1(?:\\.|(?!\1)[^\\\n])*\1[gpiImM\d]*`;
const SED_SCRIPT = new RegExp(String.raw`^(?:[ \t;\n]*(?:${SED_ADDR}(?:,${SED_ADDR})?(?:[ \t]*!)?[ \t]*)?(?:${SED_SUBST}|[dp])[ \t]*(?=[;\n]|$))+[ \t;\n]*$`);
const SED_MAX = 2000; // characters of one script
// folders and files whose edits are judged elsewhere: never a plain project path
const KEPT = /^\.(?:git|guidebook|claude|claude\.json)[. ]*$/i;
// a literal path inside the project and outside those, also after a cd to another such path
function projectPath(root, w) {
  if (!root || !w.lit || !w.v || UNSAFE_PATH.test(w.v) || /^[-+=@]|,/.test(w.v)) return false;
  let p = w.v.replace(/\\/g, '/');
  if (process.platform === 'win32') p = p.replace(/^\/([a-z])(?=\/)/i, '$1:');
  if (ROOTED.test(p)) p = relative(root, resolve(p)).replace(/\\/g, '/');
  return !isAbsolute(p) && !p.split('/').some((x) => x === '..' || x.includes(':') || KEPT.test(x));
}
// a plain sed command ({ inPlace }), or null: known options, literal scripts as above, project paths
function plainSed(c, ws) {
  if (ws[0].v !== 'sed') return null;
  const scripts = [];
  const files = [];
  let inPlace = false;
  for (let k = 1; k < ws.length; k++) {
    const { v } = ws[k];
    if (v === '-e' && !files.length && ws[k + 1]) scripts.push(ws[++k]);
    else if (/^(-[nErsz]*i|--in-place)$/.test(v)) inPlace = true;
    else if (!v.startsWith('-')) files.push(ws[k]);
    else if (!/^-[nErsz]+$/.test(v)) return null;
  }
  if (!scripts.length) scripts.push(...files.splice(0, 1));
  const plain = scripts.length && files.length && scripts.every((w) => w.lit && w.v.length <= SED_MAX && SED_SCRIPT.test(w.v))
    && files.every((w) => projectPath(c.root, w));
  return plain ? { inPlace, files: files.map((w) => w.v) } : null;
}
// Commands that run nothing and load nothing, whatever file they get. Only beside these is a sed -i a text edit and
// inline code inert: anything else could run the edited file or change what the code loads. Not printf: -v sets a variable
const READS = new Set(['cat', 'diff', 'echo', 'egrep', 'fgrep', 'get-content', 'grep', 'head', 'ls', 'pwd',
  'select-object', 'select-string', 'tail', 'true', 'wc']);
const GIT_PLAIN = new Set(['add', 'commit', 'diff', 'log', 'show', 'status']);
// git options that write a file or run a configured program
const GIT_ACTS = /^--(?:ou|ext|textc)/;
const plainRead = (ws) => READS.has(ws[0].v.toLowerCase())
  || (ws[0].v === 'git' && ws[1] !== undefined && GIT_PLAIN.has(ws[1].v) && !ws.some((w) => GIT_ACTS.test(w.v)));
// The shell syntax both exemptions accept, one piece at a time: plain characters, '...', "..." without $ or backtick,
// && || | ; and newline, an output to the null device or another stream, and the message form "$(cat <<'EOF' ... )".
// Anything else (${, $', #, &, <, a lone backslash, a glob, an odd space) could hide a command from the tokenizer
const PLAIN_SHELL = new RegExp(String.raw`[\w \t\n./:=,@%+~^;-]+|'[^']*'|"(?:[^"$\x60\\]|\\[^\n])*"|&&|\|\|?`
  + String.raw`|(?:>&[12]|> ?(?:\/dev\/null|\$null))(?=[ \t\n;|&]|$)`
  + String.raw`|(?<message>"\$\(cat <<'(\w+)'\n(?:(?!\2)[^\n]*\n)*\2\n[ \t]*\)")`, 'y');
// PowerShell also expands after a backslash, ends strings at curly quotes and reads --% and @' ... '@ raw
const PS_ODD = /[$@\u2018-\u201f]|--%/;
// the text with each message form as "$m", the only word left that is not literal, or null when it holds other syntax
function plainShell(text, ps) {
  if (ps && PS_ODD.test(text.replace(/> ?\$null/g, ''))) return null;
  let out = '';
  PLAIN_SHELL.lastIndex = 0;
  while (PLAIN_SHELL.lastIndex < text.length) {
    const m = PLAIN_SHELL.exec(text);
    if (!m) return null;
    out += m.groups.message ? '"$m"' : m[0];
  }
  return out;
}
// every word is literal, except the message form as the value of git commit -m
const plainWords = (ws) => ws.every((w, k) => w.lit
  || (w.v === '$m' && ws[0].v === 'git' && ws[1].v === 'commit' && /^-a?m$/.test(ws[k - 1].v)));
// the text is plain shell without a blocked word, and every command passes test as both shells split it;
// never on macOS, whose sed reads the word after -i as a suffix and whose older bash may read the message form differently
function everyCommand(c, test) {
  if (process.platform === 'darwin') return false;
  const text = plainShell(c.text, c.resplit);
  return text !== null && ['bash', 'ps'].every((mode) => tokenize(text, mode).segments.every((ws) => plainWords(ws) && test(ws)))
    && !dangerous(c.text, c.defaults());
}
// the command edits files with a plain sed -i and beside that only reads, changes folder in the project or commits
function onlyEditsText(c) {
  if (!c.root || !/\bsed\b/.test(c.text)) return false;
  let edits = false;
  return everyCommand(c, (ws) => {
    const sed = plainSed(c, ws);
    if (sed) { edits ||= sed.inPlace; return true; }
    return plainRead(ws) || (ws[0].v === 'cd' && ws.length === 2 && projectPath(c.root, ws[1]));
  }) && edits;
}
// SETUP: a file a check loads or is configured by; editing one beside the check changes what the check runs
const SETUP = /(?:^|\/)(?:package(?:-lock)?\.json|npm-shrinkwrap\.json|pnpm-workspace\.yaml|turbo\.json|tsconfig[^/]*\.json|cargo\.(?:toml|lock)|go\.(?:mod|sum)|pytest\.ini|pyproject\.toml|setup\.(?:cfg|py)|tox\.ini|conftest\.py|(?:gnu)?makefile|build\.rs|[^/]*\.setup\.[^/]*|\.pnp\.cjs|rust-toolchain(?:\.toml)?|vitest\.workspace\.[^/]*|\.env[^/]*|[^/]*\.config\.[^/]*|\.[\w-]*rc(?:\.[^/]*)?)$|(?:^|\/)(?:\.cargo|\.husky|node_modules)\//i;
const SHIPPY = /publish|deploy|release|push|upload|ship/i; // a program path that names a release step
// CHECKS: a program counts as a local check only when its whole text matches, from its first word (nothing before it such
// as env, time or sudo, and no option that loads a file)
const CHECKS = /^(?:npm test|npm run (?:test|lint|build|check)|node --test|node [\w.][\w./-]*\.(?:mjs|cjs|js)|pytest|cargo test|go test(?: \.\/\.\.\.)?)$/;
// separateCalls: is this the exact shape that is sent back to be run as two calls? A plain sed -i edit beside programs that
// are all local checks, in a command with no git or gh text, no cd and no heredoc, where no program is the edited file under
// any spelling (resolved against the working folder). Not on macOS, where the edit asks on its own.
function separateCalls(c) {
  if (c.sep !== undefined) return c.sep;
  c.sep = false;
  if (!c.root || c.cwd === null || process.platform === 'darwin' || CD_RE.test(c.text)
    || /\b(git|gh)\b/i.test(c.text) || !/\bsed\b/.test(c.text)) return false;
  const text = plainShell(c.text, c.resplit);
  if (text === null) return false;
  const win = process.platform === 'win32';
  const at = (p) => {
    const q = resolve(c.cwd, win ? p.replace(/\\/g, '/').replace(/^\/([a-z])(?=\/)/i, '$1:') : p);
    // Windows ignores trailing dots and spaces in every part of a name
    return win ? q.toLowerCase().split(/[\\/]/).map((seg) => seg.replace(/[. ]+$/, '')).join('\\') : q;
  };
  const noExt = (p) => p.replace(/\.[^./\\]+$/, '');
  const prog = [];
  const edited = [];
  let edits = false;
  for (const ws of tokenize(text, 'bash').segments) {
    if (!plainWords(ws)) return false;
    const sed = plainSed(c, ws);
    if (sed) { edits ||= sed.inPlace; edited.push(...sed.files.flatMap((v) => [at(v), noExt(at(v))])); } else if (!plainRead(ws)) prog.push(ws);
  }
  c.sep = edits && prog.length > 0 && !edited.some((p) => SETUP.test(p.replace(/\\/g, '/'))) && prog.every((ws) => CHECKS.test(ws.map((w) => w.v).join(' '))
    && !ws.some((w) => writtenHere(c, w.v) || SHIPPY.test(w.v) || edited.includes(at(w.v)) || edited.includes(noExt(at(w.v)))));
  return c.sep;
}
// commands that only read a path as data: a written path handed to them is not a run
const DATA_GIT = new Set(['add', 'diff', 'apply', 'commit']);
const MAKERS = new Set(['make', 'gmake', 'just', 'ninja', 'task']);

// where a wrapper's command starts: an index, or a result when it has none
function afterWrapper(nm, ws, j) {
  const a = (k) => (ws[k] ? ws[k].v : undefined);
  let k = j + 1;
  const skipFlags = (valued) => {
    while (k < ws.length && a(k).startsWith('-') && a(k) !== '--') { k += valued.test(a(k)) ? 2 : 1; }
    if (a(k) === '--') k++;
  };
  if (nm === 'su' || nm === 'runuser' || nm === 'script') {
    for (let m = j + 1; m < ws.length; m++) {
      const v = a(m);
      if (/^--command=/.test(v)) return UNSURE;
      if (v === '--command' || (/^-[A-Za-z]*c$/.test(v) && v !== '-c' ? true : v === '-c')) return ws[m + 1] ? { code: m + 1 } : UNSURE;
      if (nm !== 'script' && (isRunner(exeName(v)) || /^(git|gh)$/.test(exeName(v)))) return m;
    }
    return UNSURE; // a login shell or a recorded shell reading stdin
  }
  if (nm === 'ssh') {
    skipFlags(/^-[BbcDEeFIiJLlmOoPpQRSWw]$/);
    if (k >= ws.length) return UNSURE; // no host
    return k + 1 < ws.length ? k + 1 : UNSURE; // no command: a remote shell reading stdin
  }
  if (nm === 'chroot') {
    skipFlags(/^--(userspec|groups)$/);
    return k + 1 < ws.length ? k + 1 : UNSURE;
  }
  if (nm === 'flock') {
    for (let m = j + 1; m < ws.length; m++) if (/^(-c|--command)$/.test(a(m))) return ws[m + 1] ? { code: m + 1 } : UNSURE;
    skipFlags(/^(-w|-E|--timeout|--conflict-exit-code)$/);
    return k + 1 < ws.length ? k + 1 : null;
  }
  if (nm === 'wsl') {
    while (k < ws.length && a(k).startsWith('-')) {
      if (/^(-e|--exec|--)$/.test(a(k))) { k++; break; }
      k += /^(-d|-u|--cd|--distribution|--user)$/.test(a(k)) ? 2 : 1;
    }
    return k < ws.length ? k : UNSURE;
  }
  if (nm === 'parallel') {
    skipFlags(/^(-j|-a|-S|-P|--jobs|--arg-file|--sshlogin)$/);
    return k < ws.length && a(k) !== ':::' && a(k) !== '::::' ? k : UNSURE; // no command: runs its input lines
  }
  return k; // generic wrappers: options are skipped by the caller
}

const CODE_OPT = { python: /^-c$/, node: /^(-e|--eval|-p|--print)$/, deno: /^(-e|--eval)$/, bun: /^(-e|--eval|-p|--print)$/,
  perl: /^-[eE]$/, ruby: /^-e$/, php: /^-r$/, lua: /^-e$/, rscript: /^-e$/, osascript: /^-e$/ };
const VAL_OPT = { python: /^-[WXQ]$/, node: /^(-r|--require|--import|--loader|-C|--conditions)$/, ruby: /^-[Ir]$/,
  php: /^-[dc]$/, perl: /^-[IM]$/, lua: /^-l$/ };

// ---- inline node and python code that only computes or reads: * ? [ ] % ! { in it are not read as shell text.
// Code is inert when nothing is left, beside the uses in ok, that can load, run, write or hide something. The list is
// wide on purpose: a match only means the code is judged as before.
const CODE_HIDES = String.raw`[$\x60]|\\[xuUN0-7\n]|\bgit|\bgh\b|guidebook|claude|trust\.json|exec|eval|spawn|fork|popen|system|write|append|import|\bos\b`;
const INERT = {
  node: {
    ok: /\b(?:const|let|var)\s+fs\s*=\s*require\((['"])(?:node:)?fs\1\)|(?:\brequire\((['"])(?:node:)?fs\2\)|\bfs)\.(?:readFileSync|existsSync|readdirSync|statSync)\b|\bprocess\.argv\b/g,
    bad: new RegExp(String.raw`${CODE_HIDES}|require|\bfs\b|process|Function|constructor|__|global|Reflect|module|child|unlink|\brm|rename|copy|mkdir|truncate|link|chmod|chown|fromCharCode|fromCodePoint|getOwnPropertyNames|concat|\bjoin\b(?!\(\s*(?:'[,;| ]+'|"[,;| ]+")?\s*\))|setEngine|atob|Buffer|\b(?:vm|net|https?|http2|tls|dgram|cluster|repl|inspector|wasi|sqlite|fetch|dns|this)\b|WebSocket|EventSource|[Ww]orker|WebAssembly`),
  },
  python: {
    ok: /\bimport (?:re|json|sys|math)(?:, ?(?:re|json|sys|math))*(?=\s*(?:;|\n|$))|\bopen\((['"])[\w./ :-]*\1(?:, ?encoding=(['"])[\w-]+\2)?\)|\bsys\.(?:argv|stdin)\b/g,
    bad: new RegExp(String.raw`${CODE_HIDES}|\bopen\b|__|compile|attr|globals|locals|vars|\bsys\b|modules|builtins|subprocess|shutil|pathlib|codecs|ctypes|breakpoint|chr\(|bltns|\benum\b|copyreg|functools|\._`),
  },
};
const CODE_MAX = 10000; // characters
// node -e <code> or python -c <code>, all literal, no option after the code (node reads those too)
function inertCode(c, ws) {
  const kind = { node: 'node', python: 'python', python3: 'python', py: 'python' }[ws[0].v];
  if (!kind || !ws[2] || !CODE_OPT[kind].test(ws[1].v) || !ws[2].q) return false;
  if (!ws.every((w) => w.lit) || ws.slice(3).some((w) => w.v.startsWith('-'))) return false;
  const code = ws[2].v;
  if (code.length > CODE_MAX || code.normalize('NFKC') !== code) return false; // python reads full-width letters as plain ones
  if (c.resplit && code.includes('"')) return false;
  const { ok, bad } = INERT[kind];
  const rest = code.replace(ok, ' ');
  const glued = rest.replace(/\\(?=[A-Za-z])/g, '').replace(/['"](?:\s*\+)?\s*['"]/g, ''); // 'ex' + 'ec' is exec
  return !bad.test(rest) && !bad.test(glued);
}
// every command is inert code, reads or changes folder (memoised on c). Python loads modules from the current folder,
// so there no cd stands beside an import
const onlyInertCode = (c) => (c.inert ??= !(/\bimport\b/.test(c.text) && CD_RE.test(c.text))
  && everyCommand(c, (ws) => plainRead(ws) || (ws[0].v === 'cd' && ws.length === 2) || inertCode(c, ws)));

// null: no code runner here; { unsure }; { code: index } inline code word; { path: index } script path
function runner(ws) {
  let r = -1;
  for (let j = 0; j < ws.length; j++) {
    const v = ws[j].v;
    const nm = exeName(v);
    if (nm === 'command' && /^-[vV]$/.test(ws[j + 1] ? ws[j + 1].v : '')) return null; // a lookup
    if (isRunner(nm)) { r = j; break; }
    if (PRE.has(nm)) {
      const next = afterWrapper(nm, ws, j);
      if (next === null || typeof next === 'object') return next;
      j = next - 1; continue;
    }
    if (j > 0 && (v.startsWith('-') || ASSIGN.test(v) || /^\d/.test(v) || ws[j - 1].v.startsWith('-'))) continue;
    return null;
  }
  if (r < 0) return null;
  const nm = exeName(ws[r].v);
  const a = ws.slice(r + 1);
  const at = (k) => ({ code: r + 1 + k });
  const script = (k) => ({ path: r + 1 + k });
  if (nm === 'source' || nm === '.') return a[0] ? script(0) : UNSURE;
  if (nm === 'iex' || nm === 'invoke-expression') {
    const k = a.findIndex((w) => !w.v.startsWith('-'));
    return k < 0 ? UNSURE : at(k);
  }
  if (nm === 'cmd') {
    for (let k = 0; k < a.length; k++) {
      const v = a[k].v;
      if (/^\/v/i.test(v)) return UNSURE; // delayed expansion: !name! is resolved at run time
      if (/^\/[ck]$/i.test(v)) return a[k + 1] && a[k + 1].v !== '-' ? at(k + 1) : UNSURE;
      if (!v.startsWith('/')) break;
    }
    return UNSURE;
  }
  if (INTERP_RE.test(nm)) {
    const kind = nm.startsWith('python') || nm === 'py' ? 'python' : nm;
    if (a.length && a.every((w) => VERSION.test(w.v) || /^-[vV]$/.test(w.v))) return {};
    for (let k = 0; k < a.length; k++) {
      const v = a[k].v;
      if (v === '-') return UNSURE;
      if (CODE_OPT[kind] && CODE_OPT[kind].test(v)) return a[k + 1] ? at(k + 1) : UNSURE;
      if (kind === 'python' && v === '-m') return {};
      if (kind === 'node' && /^--(test|check)$/.test(v)) return {};
      if ((kind === 'deno' || kind === 'bun') && v === 'eval') return a[k + 1] ? at(k + 1) : UNSURE;
      if (v.startsWith('-')) { if (VAL_OPT[kind] && VAL_OPT[kind].test(v)) k++; continue; }
      if ((kind === 'deno' || kind === 'bun') && ['run', 'x', 'test'].includes(v)) continue;
      return script(k);
    }
    return UNSURE; // reads its program from stdin
  }
  if (a.length && a.every((w) => VERSION.test(w.v))) return {};
  if (nm === 'pwsh' || nm === 'powershell') {
    for (let k = 0; k < a.length; k++) {
      const v = a[k].v;
      if (!v.startsWith('-')) return badPath(a[k]) ? UNSURE : at(k); // a command (5.1) or a script (7)
      const n = v.replace(/^-+/, '').toLowerCase();
      if (n === 'c' || (n.length >= 3 && 'command'.startsWith(n))) return a[k + 1] && a[k + 1].v !== '-' ? at(k + 1) : UNSURE;
      if (n === 'f' || (n.length >= 2 && 'file'.startsWith(n))) return a[k + 1] ? script(k + 1) : UNSURE;
      if (n === 'e' || n === 'ec' || (n.length >= 2 && 'encodedcommand'.startsWith(n))) return {}; // decoded below
      if (['ep', 'ex', 'w', 'wd', 'o', 'of', 'if', 'v'].includes(n) || (n.length >= 3 && PS_VALUED.some((x) => x.startsWith(n)))) k++;
    }
    return UNSURE;
  }
  // POSIX shells, fish, nu, elvish, xonsh, osh
  let code = false, stdin = false, k = 0;
  for (; k < a.length; k++) {
    const v = a[k].v;
    if (v === '--') { k++; break; }
    if (v === '-') { stdin = true; break; }
    if (v.startsWith('--')) {
      if (/^--(rcfile|init-file|init-command)$/.test(v)) k++;
      else if (/^--command=/.test(v)) return at(k);
      else if (v === '--command') code = true;
      continue;
    }
    if (/^[-+]./.test(v)) {
      const l = v.slice(1);
      if (l.includes('c')) code = true;
      if (/[si]/.test(l)) stdin = true;
      if (/[oOC]/.test(l)) k++; // the option takes a value
      continue;
    }
    break;
  }
  if (stdin) return UNSURE;
  if (code) return a[k] && a[k].v !== '-' ? at(k) : UNSURE;
  return a[k] ? script(k) : UNSURE;
}

// The programs whose quoted argument is data, never run (a trust list; a text tool that can run a program is not on it):
// find without -exec, -execdir, -ok and -okdir, and node, python or python3 after a literal script path that follows them
// directly. The text tools grep, rg, ls, cat, head, tail and wc return before their arguments are read.
// A script path under node_modules is not trusted: it can be a package manager that runs its arguments (npm exec -c).
function neverRuns(ws, j, pathAt) {
  if (ws[0].v === 'find') return !ws.some((x) => /^-(exec|execdir|ok|okdir)$/.test(x.v));
  return ['node', 'python', 'python3'].includes(ws[0].v) && pathAt === 1 && ws[1].lit && j > pathAt
    && !/node_modules/i.test(ws[1].v);
}
// The program word of a quoted glob is harmless only as a plain word: no path (/ \ ..), and, read as a glob or brace word, it
// cannot stand for git, gh or a shell. A brace holding .. is never dropped.
const RUNNERS = ['git', 'gh', 'sh', 'bash', 'zsh', 'dash', 'ksh', 'csh', 'tcsh', 'fish', 'ash', 'pwsh', 'powershell', 'cmd'];
function braceAlternatives(word) {
  const m = /\{([^{}]*)\}/.exec(word);
  if (!m) return [word];
  const inside = m[1].includes(',') ? m[1].split(',') : [m[1]];
  return inside.flatMap((alt) => braceAlternatives(word.slice(0, m.index) + alt + word.slice(m.index + m[0].length)));
}
function cannotRun(word) {
  if (/[\\/]|\.\./.test(word)) return false;
  if (word.length > 200 || (word.match(/\{/g) || []).length > 4) return false;
  return !braceAlternatives(word).some((alt) => RUNNERS.some((name) => globMatches(alt.toLowerCase(), name)));
}

// ---------------------------------------------------------------- scripts sent back
// The forms an unreadable script is sent back with: neither names a way past a check, and a script written to a file and
// run by its full path is judged by the normal rules like any other command.
const SCRIPT_FORM = 'change files with the edit tools, read them with the read tools, or write the script to a file and run it in a call of its own by its full path; a git, GitHub, deploy or settings step does not go into a script: run it as its own command, where it is judged';
const PATH_FORM = 'write the script path out in full instead of the variable';
const script = (rework) => ({ rework, script: true });
// git or gh as a word, unless it is a folder inside a path (C:/WORK/git/x); `/usr/bin/git` as a program counts
const gitWord = (t) => [...t.matchAll(/\b(?:git|gh)\b/gi)]
  .some((m) => !(/[\\/]/.test(t[m.index - 1] ?? '') && /[\\/]/.test(t[m.index + m[0].length] ?? '')));
const sendable = (c) => (c.sendable ??= !gitWord(c.text) && !OUTWARD_TEXT.test(c.text) && !dangerous(c.text, c.defaults()));
// nothing piped or read in outside quotes
const noInput = (c) => !/[|<]/.test(c.text.replace(/'[^']*'|"(?:\\.|[^"\\])*"/g, '_'));

function evalSegment(words, c, depth, weak, out) {
  const ws = words.slice();
  while (ws.length) {
    const w = ws[0];
    const am = ASSIGN.exec(w.v);
    if (am) {
      if (/^GIT_CONFIG_(PARAMETERS|KEY_\d+)=/i.test(w.v) && /hookspath/i.test(w.v)) {
        out.push(F('deny', 'skip-checks', 'Overriding git hooks (core.hooksPath)'));
      }
      const val = w.v.slice(am[0].length);
      const spaced = [...val].some(isSep);
      // c="git push origin f": the value may be run later, so judge it as a weak finding
      if (spaced && !(!c.resplit && SSH_WHOLE.test(w.v))) evalString(val, c, depth + 1, true, out);
      // PowerShell: $r=git push origin f runs git
      if (w.v.startsWith('$') && val && !spaced) {
        ws[0] = { v: val, q: w.q, dyn: w.dyn, lit: !/[$`*?[\]{}%]/.test(val) }; continue;
      }
      ws.shift(); continue;
    }
    // PowerShell: $r = git push origin f, $env:X += 1
    if (PS_VAR.test(w.v) && ws[1] && /^[-+*/%]?=$/.test(ws[1].v)) { ws.splice(0, 2); continue; }
    if (!w.q && KEYWORDS.has(w.v.toLowerCase())) { ws.shift(); continue; }
    break;
  }
  if (!ws.length) return;
  // a program named by $, a substitution, a glob or an unexpanded brace: the guard cannot tell what runs
  const cond = PS_COND.test(ws[0].v) && ws[1] && PS_OP.test(ws[1].v);
  if (!ws[0].lit && !LIT_OK.has(ws[0].v) && !cond) out.push(F('unsure', 'dynamic-command', DYNAMIC, { program: ws[0].v }));
  const c0 = exeName(ws[0].v);
  if (c.textEdit && depth === 0 && c0 === 'sed') return;
  // a code runner that starts its command, at the top level and not fed by another program, in a text with no git, gh,
  // outward or blocked words: an unclear script of its own can be sent back (see the forms above)
  const sendBack = depth === 0 && !weak && !words.piped && words[0] === ws[0] && isRunner(c0) && sendable(c);
  // a file written in this same command and then run or handed to a program, a build tool reading a
  // written or named file (none of it when the command only edits text), or a text tool told to run a program
  const [sub, verb] = ws.slice(1).filter((w) => !w.v.startsWith('-')).map((w) => w.v.toLowerCase());
  const dataOnly = TEXT.has(c0) || Object.hasOwn(TEXT_ONLY, c0) || PS_TEXT_ONLY.has(c0) || WRITERS.test(c0)
    || (c0 === 'git' && DATA_GIT.has(sub))
    || (c0 === 'gh' && (['pr', 'issue', 'api', 'release'].includes(sub) || (sub === 'repo' && verb === 'view')));
  // gh extension install/create/upgrade from a local path or a folder written here runs local code
  const ghExt = c0 === 'gh' && /^ext(ension)?s?$/.test(sub || '') && ['install', 'create', 'upgrade'].includes(verb)
    && ws.slice(3).some((w) => !w.v.startsWith('-') && (!w.lit || /^(\.\.?|~)([\\/]|$)|^[\\/]|^[A-Za-z]:/.test(w.v)
      || [...collectWrites(c)].some((t) => t === normPath(w.v) || t.startsWith(`${normPath(w.v)}/`))));
  // a file written in this command and then run or handed to a program, or a build tool told to read a file: the guard
  // cannot see what the file holds (a plain sed edit beside a local check is sent back to be split, see separateCalls)
  const ranWritten = !c.textEdit && ((ws[0].lit && writtenHere(c, ws[0].v)) || ghExt
    || (!dataOnly && ws.slice(1).some((w) => w.lit && writtenHere(c, w.v)))
    || (MAKERS.has(c0) && (ws.some((w) => /^(-f|--file|--makefile|--justfile)/.test(w.v)) || collectWrites(c).size > 0)));
  const namesProgram = (c0 === 'sort' && ws.some((w) => /^--comp/.test(w.v)))
    || ((c0 === 'rg' || c0 === 'grep') && ws.some((w) => /^--pr/.test(w.v)));
  if (ranWritten || namesProgram) {
    const heredocRun = sendBack && ranWritten && !namesProgram && !ghExt && !MAKERS.has(c0) && heredocScript(c);
    out.push(F('unsure', 'stdin-code', 'This runs a program or file the guard cannot see',
      ranWritten && !namesProgram && separateCalls(c) ? { rework: 'run the program in a call of its own, apart from the edit' }
        : heredocRun ? script(SCRIPT_FORM) : {}));
    c.complex = true;
  }
  const from = out.length;
  // the first command of the whole text, as written there: the one cd that leaves the repository as it is
  const rootCd = depth === 0 && c.atStart && c.rootCd && ws[0].v === 'cd' && ws.length === 2 && ws[1].v === c.rootCd;
  if (rootCd) c.rootCdUsed = true;
  if ((CD.has(c0) || (c.resplit && PS_CD.test(ws[0].v))) && !rootCd) { c.dir = null; c.foreign = true; }
  if (c0 === 'git') { parseGit(ws.slice(1), c, out); if (depth > 0 || weak) markNested(out, from); }
  else if (c0 === 'gh') parseGh(ws.slice(1), out);
  else if (TEXT.has(c0)) return;
  else {
    const wrapper = WRAPPERS.has(c0);
    const w2 = weak || !wrapper;
    const args = ws.slice(1);
    let run = runner(ws);
    // the form this runner's own finding is sent back with, or null
    let back = null;
    const pathAt = run && run.path !== undefined ? run.path : -1;
    // a plain variable in the script path (not a substitution), nothing piped or read in
    const pathWord = pathAt >= 0 ? ws[pathAt] : null;
    const plainVariable = pathWord && !pathWord.lit && pathWord.dyn && /\$[\w{]/.test(pathWord.v) && !/\$\(|`/.test(pathWord.v);
    const varPath = Boolean(sendBack && plainVariable && noInput(c));
    if (pathWord) {
      const trusted = (!pathWord.lit && c.quiet) || !(badPath(pathWord) || writtenHere(c, pathWord.v));
      run = trusted ? {} : UNSURE;
      if (run === UNSURE && sendBack) {
        const wroteByHeredoc = pathWord.lit && !specialPath(pathWord) && heredocScript(c); // a file a heredoc here wrote
        back = varPath ? PATH_FORM : wroteByHeredoc ? SCRIPT_FORM : null;
      }
    } else if (run && run.unsure && sendBack && c.text.includes('<<') && !ws.some(specialPath)) {
      back = SCRIPT_FORM; // fed by a heredoc or here-string
    }
    if (run || PRE.has(c0) || wrapper) c.complex = true;
    if (run && run.unsure) {
      out.push(F('unsure', 'stdin-code', 'This runs code from its input or a special file, which the guard cannot see', back ? script(back) : {}));
    }
    const codeAt = run && run.code !== undefined ? run.code : -1;
    // set -H, set -o history: later !! and !name words rerun earlier commands
    if (c0 === 'set' && args.some((x, k) => /^-[A-Za-z]*H/.test(x.v)
      || (/^-[A-Za-z]*o$/.test(x.v) && /^(history|histexpand)$/.test(args[k + 1] ? args[k + 1].v : '')))) {
      out.push(F('unsure', 'dynamic-command', 'History expansion is switched on, so later words can rerun earlier commands'));
    }
    for (let j = 0; j < ws.length; j++) {
      const w = ws[j];
      const nm = exeName(w.v);
      if (j > 0 && CD.has(nm)) { c.dir = null; c.foreign = true; } // builtin cd, command cd, sudo cd
      if (j > 0 && wrapper && !w.lit) out.push(F('unsure', 'dynamic-command', DYNAMIC,
        j === pathAt && varPath ? script(PATH_FORM) : j === codeAt && sendBack ? script(SCRIPT_FORM) : {}));
      if (j > 0 && (nm === 'git' || nm === 'gh')) {
        const rest = ws.slice(j + 1);
        const f0 = out.length;
        const sp = c0 === 'start-process' || c0 === 'saps' || c0 === 'start';
        const argv = sp ? flattenStartProcess(rest) : rest;
        if (sp && argv.some((x) => x.dyn || isSplat(x))) out.push(F('unsure', 'splat', UNRESOLVED_ARGS));
        if (nm === 'git') parseGit(argv, c, out); else parseGh(argv, out);
        // a word in another program's arguments (brew install gh jq) is not a gh alias call
        if (INSTALLERS.has(c0) && !(c0 === 'npm' && /^(exec|x|run)/.test(sub || ''))) {
          for (let k = out.length - 1; k >= f0; k--) if (out[k].action === 'gh-alias') out.splice(k, 1);
        }
        withWeak(out, f0, w2);
        markNested(out, f0); // git run by another program (ssh, docker exec, wsl, sudo ...) is not the command to rewrite
        if (['xargs', 'find', 'parallel'].includes(c0)) {
          out.push(F('unsure', 'piped-args', 'This push gets its arguments from another command', { weak: true }));
        }
        if (c0 === 'start-process' || c0 === 'saps') {
          const q = rest.find((x) => /\s/.test(x.v));
          if (q) evalString(`${nm} ${q.v}`, c, depth + 1, w2, out);
        }
        break;
      }
      const f1 = out.length;
      if (j === codeAt || /\s/.test(w.v) || /[;|&`]|\$\(/.test(w.v)) evalString(w.v, c, depth + 1, w2, out);
      const dropDynamic = (only = () => true) => {
        for (let k = out.length - 1; k >= f1; k--) if (out[k].action === 'dynamic-command' && only(out[k])) out.splice(k, 1);
      };
      if (j === codeAt && depth === 0 && out.slice(f1).some((f) => f.action === 'dynamic-command') && onlyInertCode(c)) dropDynamic();
      // inline code the guard cannot read: sent back to be written to a file or edited with the tools
      if (j === codeAt && sendBack) {
        for (let k = f1; k < out.length; k++) if (out[k].action === 'dynamic-command' && !out[k].weak) out[k] = { ...out[k], ...script(SCRIPT_FORM) };
      }
      // a quoted pattern (a ? * [ { % or ! at the start of a word) for a program that never runs its argument: the glob alone is no
      // program. Only the finding for that glob word goes; one from parseGit or parseGh stays
      const quotedText = w.q && w.lit && !/[$`]/.test(w.v) && !OUTWARD_TEXT.test(w.v) && !dangerous(w.v, c.defaults());
      if (depth === 0 && j > 0 && j !== codeAt && quotedText && neverRuns(ws, j, pathAt)) {
        dropDynamic((f) => typeof f.program === 'string' && f.label === DYNAMIC && cannotRun(f.program));
      }
      // inline code with outward text that gave no outward finding of its own: other findings do not cover it
      if (j === codeAt && OUTWARD_TEXT.test(w.v) && /\b(git|gh)\b/i.test(c.text) && !out.slice(f1).some((f) => OUTWARD_KINDS.has(f.kind))) {
        out.push(F('unsure', 'unresolved-outward', 'This inline code has an outward git or gh step the guard cannot resolve'));
      }
      if (j > 0 && (c0 === 'powershell' || c0 === 'pwsh') && /^-e(nc(odedcommand)?)?$/i.test(w.v) && ws[j + 1]) {
        let text = null;
        try { text = Buffer.from(ws[j + 1].v, 'base64').toString('utf16le'); } catch { /* handled below */ }
        if (text && /^[\x09\x0a\x0d\x20-\x7e]+$/.test(text)) evalString(text, c, depth + 1, w2, out);
        else out.push(F('unsure', 'encoded', 'This encoded PowerShell command cannot be inspected', { weak: true }));
      }
    }
    return;
  }
  withWeak(out, from, weak);
}

// ---------------------------------------------------------------- decisions
function decide(f, level) {
  let decision;
  if (f.kind === 'deny') decision = 'deny';
  else if (f.kind === 'merge') decision = level === 'merge' || level === 'auto' ? 'pass' : 'ask';
  else if (f.kind === 'push') decision = level === 'ask' ? 'ask' : 'pass';
  else if (f.kind === 'tag') decision = level === 'auto' ? 'pass' : 'ask';
  else decision = 'ask';
  // an unclear command with a known clear form is sent back, at every level (settleRework kept the form or removed it)
  const rework = Boolean(f.rework);
  if (rework) decision = 'deny';
  const where = `autonomy level '${level}', set in ${CFG}, key autonomy`;
  let reason = null;
  if (rework) {
    reason = `${f.label}. This command is unclear, not always blocked: it is sent back unrun. Rework it: ${f.rework}. The reworked command is then judged by the normal rules and may still ask the owner or be blocked.`;
  } else if (decision === 'deny') {
    reason = f.label.startsWith('Always blocked:')
      ? `${f.label}; if you intend it, run it yourself.`
      : `${f.label} is always blocked by guidebook at every autonomy level; if you intend it, run it yourself.`;
  } else if (decision === 'ask') {
    if (f.kind === 'deny') {
      reason = `${f.label} was found inside a quoted or wrapped string and is normally always blocked, so it needs your approval instead (${where}).`;
      decision = 'ask';
    } else if (f.kind === 'tag') reason = `${f.label} needs your approval below autonomy level 'auto' (${where}).`;
    else if (f.kind === 'destructive') reason = `${f.label} needs your approval at every autonomy level, as it can destroy something or weaken protection (${where}).`;
    else if (f.kind === 'approve') reason = `${f.label} needs your approval at every autonomy level, as a merge may depend on it (${where}).`;
    else if (f.kind === 'firstpush') reason = `${f.label}, so it needs your approval at every autonomy level (${where}).`;
    else if (f.kind === 'unsure') reason = `${f.label}, so it needs your approval (${where}).`;
    else reason = `${f.label} needs your approval at ${where}.`;
  }
  if (f.weak && decision === 'deny') {
    decision = 'ask';
    reason = `${f.label} was found inside a quoted or wrapped string and is normally always blocked, so it needs your approval instead (${where}).`;
  }
  return { decision, action: decision === 'pass' ? null : f.action, reason, rework };
}

// The one place that decides whether a send-back is kept. Findings only record facts (a candidate `rework`, `nested`);
// this returns a new list in which each rework is kept or removed. root: null means outside a repository, undefined
// means the caller did not say (the send-back stands). A condition may later be limited to some findings in its own line.
function settleRework(findings, { text, level, root, rework }) {
  const strip = (f) => (f.rework ? { ...f, rework: undefined } : f);
  const settled = findings.map((f) => (
    f.nested // a push in another program or a nested string is not a command the agent can rewrite
    || rework === false // the caller asks what the command would be without a send-back
    || root === null // outside a repository nothing can be rewritten into a form the guard reads
    // a heredoc may hold what the guard cannot read: the owner decides, except for the send-back of a script itself (f.script)
    || (text.includes('<<') && !f.script)
      ? strip(f) : f));
  // a command whose only problem is its form is sent back: when something else in it needs the owner, it asks as before
  // (a plain push finding is the push itself, or a clear push beside it: the rework still stands)
  const needsOwner = settled.some((f) => f.kind !== 'push' && !f.rework && decide(f, level).decision === 'ask');
  return needsOwner ? settled.map(strip) : settled;
}

// Bash only: `timeout <number>[smhd]` in front of a command that is, as a whole, `git -C <path> push ...` (see plainGit) is
// judged as that command alone. A timeout option, another wrapper or anything else in the text is left as it is.
const TIMEOUT_FIRST = /^[ \t]*timeout[ \t]+\d+(?:\.\d+)?[smhd]?[ \t]+(?=git(?:\.exe)?[ \t]+-C[ \t])/i;
const untimed = (text, resplit) => {
  const m = resplit ? null : TIMEOUT_FIRST.exec(text);
  return m && plainGit(text.slice(m[0].length)) ? text.slice(m[0].length) : text;
};

export function classify(rawCommand, opts = {}) {
  const command = untimed(String(rawCommand), opts.resplit === true);
  const level = LEVELS.includes(opts.level) ? opts.level : 'ask';
  const memo = {};
  const lazy = (k, fn) => () => (k in memo ? memo[k] : (memo[k] = fn()));
  const dbRaw = opts.defaultBranches;
  const curRaw = opts.currentBranch;
  const rhRaw = opts.remoteHasBranch;
  const root = typeof opts.root === 'string' && typeof opts.cwd === 'string' && !opts.resplit ? resolve(opts.root) : null;
  const c = {
    cwd: typeof opts.cwd === 'string' ? opts.cwd : null,
    nodes: 0,
    // Windows PowerShell splits an argument again at its double quotes
    resplit: opts.resplit === true,
    // the project folder, or null when the shell stands outside it or in .git
    root: projectPath(root, { lit: true, v: opts.cwd }) ? root : null,
    dir: typeof opts.cwd === 'string' && opts.cwd && !/\bGIT_(DIR|WORK_TREE)\b/i.test(command) && !CD_RE.test(command)
      ? resolve(opts.cwd) : null,
    foreign: (CD_RE.test(command) && DEFINES.test(command)) || /\bGIT_(DIR|WORK_TREE)\b/i.test(command),
    plain: plainGit(String(command)),
    defaults: (dir) => {
      const k = `d:${dir || ''}`;
      if (!(k in memo)) {
        const raw = typeof dbRaw === 'function' ? dbRaw(dir) : dbRaw;
        const set = new Set(['main', 'master']);
        for (const x of Array.isArray(raw) ? raw : []) if (typeof x === 'string' && x) set.add(x.toLowerCase());
        // a failed lookup in another repository (null) makes that target unresolved; for the project it adds nothing
        memo[k] = raw === null && dir ? null : set;
      }
      return memo[k];
    },
    current: lazy('c', () => {
      const v = typeof curRaw === 'function' ? curRaw() : curRaw;
      return typeof v === 'string' && v ? v : null;
    }),
    // git config as { key: values }; null when it cannot be read
    pushConfig: (dir) => {
      const k = `p:${dir || ''}`;
      const raw = opts.pushConfig;
      if (!(k in memo)) memo[k] = typeof raw === 'function' ? raw(dir) : raw === undefined ? {} : raw;
      return memo[k];
    },
    remoteHas: (r, b, dir) => {
      const k = `r:${dir || ''}\0${r}\0${b}`;
      if (!(k in memo)) memo[k] = typeof rhRaw === 'function' ? rhRaw(r, b, dir) : rhRaw === undefined ? true : rhRaw;
      return memo[k];
    },
  };
  const out = [];
  const text = String(command);
  c.text = text;
  c.rootCd = rootCdPath(text, c.root);
  // no git or gh text and nothing fed on stdin: a script path built at run time is not a concern
  c.quiet = !/\b(git|gh)\b/i.test(text) && noInput(c);
  collectWrites(c);
  c.textEdit = onlyEditsText(c);
  if (c.gitInternal) {
    out.push(F('unsure', 'stdin-code', "This writes into git's own files (hooks or config)"));
    c.complex = true;
  }
  const envText = c.resplit ? text : text.replace(SSH_ASSIGN, '$1 ');
  if (PROG_ENV.test(envText) && /\b(git|rg)\b/i.test(text)) out.push(F('unsure', 'git-program', PROG_LABEL));
  if (PS_CALL.test(text)) out.push(F('unsure', 'dynamic-command', 'This command calls a program computed at run time, which the guard cannot resolve'));
  evalString(text, c, 0, false, out);
  // catch-all: a runner, pipe, redirect, background job, subshell or unresolved finding with git or gh text
  const unresolved = out.some((f) => UNRESOLVED.has(f.action));
  const complex = unresolved || c.complex || triggers(text);
  const scan = text.replace(DATA_HEREDOC, '');
  const gitText = /\b(git|gh)\b/i.test(scan);
  const names = [...c.defaults()].map(esc).join('|');
  const retarget = out.some((f) => f.action === 'retarget')
    && new RegExp(`\\b(${names})\\b|\\bmirror\\b|\\+refs\\/|\\s\\+\\S`, 'i').test(text);
  if (retarget || (unresolved && dangerous(text, c.defaults())) || (complex && gitText && dangerous(scan, c.defaults()))) {
    out.push(F('deny', 'unresolved-dangerous', 'Always blocked: a command the guard cannot resolve, carrying a force-push, default-branch push or skipped checks'));
  } else if (complex && gitText && OUTWARD_TEXT.test(scan)
    && !out.some((f) => ['push', 'merge', 'approve', 'tag', 'firstpush', 'deny'].includes(f.kind))) {
    out.push(F('unsure', 'unresolved-outward', 'This command has an outward git or gh step the guard cannot resolve'));
  }
  let best = { decision: 'pass', action: null, reason: null };
  for (const f of settleRework(out, { text, level, root: opts.root, rework: opts.rework })) {
    const d = decide(f, level);
    // among equal asks, the destructive one gives the reason
    // a real block is shown before a rework request
    const rank = (x) => RANK[x.decision] - (x.rework ? REWORK_DISCOUNT : 0);
    if (rank(d) > rank(best) || (f.kind === 'destructive' && d.decision === best.decision)) best = d;
  }
  return best;
}

// ---------------------------------------------------------------- project and config
export function findRoot(cwd) {
  let dir = resolve(cwd);
  for (;;) {
    if (existsSync(join(dir, '.git'))) return dir;
    const up = dirname(dir);
    if (up === dir) return resolve(cwd);
    dir = up;
  }
}

const jsonObject = (file) => {
  const j = JSON.parse(readFileSync(file, 'utf8').replace(/^\uFEFF/, ''));
  return j && typeof j === 'object' && !Array.isArray(j) ? j : {};
};

// One time limit for all git lookups of a hook call, safely under the hook's 10 s timeout. late: something went unread
export const GIT_LIMIT_MS = 6000;
function gitClock(limit = GIT_LIMIT_MS) {
  const end = Date.now() + limit;
  const clock = {
    late: false,
    git(args, opts) {
      const left = end - Date.now();
      if (left <= 0) { clock.late = true; throw new Error('out of time'); }
      try {
        return execFileSync('git', args, {
          ...opts, timeout: Math.min(2000, left), encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'], windowsHide: true,
        });
      } catch (e) {
        if (Date.now() >= end) clock.late = true;
        throw e;
      }
    },
  };
  return clock;
}

// The git common dir of the clone, looked up once per call: the trust record and a worktree's fallback config both use it.
// The environment must not point git at another repository.
function commonDirLookup(root, clock) {
  let found;
  return () => {
    if (!found) {
      try {
        const env = Object.fromEntries(Object.entries(process.env).filter(([k]) => !/^git_(dir|common_dir|work_tree)$/i.test(k)));
        found = { dir: resolve(root, clock.git([...SAFE_GIT_ARGS, 'rev-parse', '--git-common-dir'], { cwd: root, env }).trim()) };
      } catch (error) {
        found = { error };
      }
    }
    if (found.error) throw found.error;
    return found.dir;
  };
}

// The owner's grant of a level on this clone. It sits outside the work tree, so no commit or clone carries it.
// Returns the record's path (null when git cannot tell) and its content ({} when there is none).
function trustRecord(root, commonDir) {
  if (!existsSync(join(root, '.git'))) return { file: null, record: {} };
  let file = null;
  try {
    file = join(commonDir(), 'guidebook', 'trust.json');
    return { file, record: jsonObject(file) };
  } catch {
    return { file, record: {} };
  }
}

// The autonomy config of this work tree. Only a linked worktree (.git is a file) with no config of its own takes the main
// work tree's: the parent of the common dir, and only when that dir is named .git (a submodule's is not). A config that
// exists but cannot be read throws: there is no fallback for it, and a dangling link counts as one that exists.
function readConfig(root, commonDir) {
  const own = join(root, '.guidebook', 'config.json');
  if (lstatSync(own, { throwIfNoEntry: false }) || !statSync(join(root, '.git')).isFile()) return jsonObject(own);
  const common = commonDir();
  if (basename(common) !== '.git') throw new Error('no config');
  return jsonObject(join(dirname(common), '.guidebook', 'config.json'));
}

// the level that holds: the config's, lowered to what the record grants. missing: the record that would grant one
function levelInfo(root, subagent, clock = gitClock()) {
  try {
    const commonDir = commonDirLookup(root, clock);
    const config = readConfig(root, commonDir);
    const want = LEVELS.indexOf(config.autonomy);
    if (want <= 0) return { level: 'ask' };
    const { file, record } = trustRecord(root, commonDir);
    if (clock.late) return { level: 'ask' };
    const granted = LEVELS.indexOf(record.autonomy);
    if (granted <= 0) return { level: 'ask', missing: file || '<git common dir>/guidebook/trust.json' };
    const level = LEVELS[Math.min(want, granted)];
    if (level === 'auto' && subagent && !(config.autoSubagents === true && record.autoSubagents === true)) return { level: 'merge' };
    return { level };
  } catch {
    return { level: 'ask' };
  }
}
export const readLevel = (root, subagent = false) => levelInfo(root, subagent).level;

// at most four git calls for the project and four for a target repository, 2 s each within the limit, no network
function gitContext(root, clock) {
  const calls = { p: 0, t: 0 };
  const run = (args, dir) => {
    const k = dir ? 't' : 'p';
    if (calls[k] >= 4) return { ok: false, status: null, text: '' };
    calls[k]++;
    try {
      const text = clock.git(args, { cwd: dir || root });
      return { ok: true, status: 0, text: text.trim() };
    } catch (e) {
      return { ok: false, status: typeof e.status === 'number' ? e.status : null, text: '' };
    }
  };
  return {
    defaultBranches: (dir) => {
      // for-each-ref exits 0 with no output when origin/HEAD is absent; null means the lookup itself failed
      const r = run(['for-each-ref', '--format=%(symref:short)', 'refs/remotes/origin/HEAD'], dir);
      if (!r.ok) return null;
      return r.text ? [r.text.replace(/^origin\//, '')] : [];
    },
    pushConfig: (dir) => {
      const r = run(['config', '--list', '-z'], dir);
      if (!r.ok) return null;
      const cfg = Object.create(null);
      for (const entry of r.text.split('\0').filter(Boolean)) {
        const nl = entry.indexOf('\n');
        (cfg[nl < 0 ? entry : entry.slice(0, nl)] ||= []).push(nl < 0 ? 'true' : entry.slice(nl + 1));
      }
      return cfg;
    },
    currentBranch: () => {
      const r = run(['rev-parse', '--abbrev-ref', 'HEAD']);
      return r.ok && r.text ? r.text : null;
    },
    // false only when git says the remote-tracking ref does not exist; anything else is "exists"
    remoteHasBranch: (remote, branch, dir) => {
      if (!/^[\w.-]+$/.test(remote) || remote.startsWith('-') || remote.includes('..')) return true;
      if (/[\s~^:?*[\\]|\.\.|^-/.test(branch)) return true;
      const r = run(['rev-parse', '--verify', '--quiet', `refs/remotes/${remote}/${branch}`], dir);
      return r.ok || r.status !== 1;
    },
  };
}

const format = (decision, reason) => JSON.stringify({
  hookSpecificOutput: { hookEventName: 'PreToolUse', permissionDecision: decision, permissionDecisionReason: reason },
}) + '\n';

// returns the text to print ('' for nothing); never throws
const EDIT_TOOLS = new Set(['Edit', 'Write', 'MultiEdit', 'NotebookEdit']);
const CONFIG_REASON = 'Changing the autonomy setting needs your approval.';
const TRUST_REASON = 'Changing the trust record, which grants an autonomy level on this clone, needs your approval.';
const CLAUDE_REASON = 'Changing Claude Code settings, permissions, hooks or installed plugins needs your approval.';
const READERS = new Set(['cat', 'type', 'less', 'more', 'head', 'tail', 'bat', 'get-content', 'gc', 'jq', 'grep',
  'select-string', 'ls', 'dir', 'test', 'test-path', 'stat']);

// true when a file path is <something>/.guidebook/config.json (case-insensitive, any slash style)
export function isConfigPath(file, cwd) {
  const flat = String(file).replace(/\\/g, '/');
  const full = resolve(cwd, flat).replace(/\\/g, '/').replace(/\/+/g, '/').toLowerCase();
  return /(^|\/)\.guidebook\/config\.json(:[^/]*)?[. ]*$/.test(full);
}

// Files a shell command may only read without approval. dir: the text cannot involve the file without it;
// refers: one part of the command names it; apart: the folder and the file are named in different places.
// gitReads: matches a part whose git diff, show, log, status and blame are reads; gitAdds: so is git add
const CONFIG_FILE = {
  gitReads: /(?:)/,
  gitAdds: true,
  gitIgnores: true,
  dir: /\.guidebook/,
  refers: /\.guidebook\/config\.json|\.guidebook\/?[^\s]{0,40}[*?[$]/,
  apart: (t) => t.includes('config.json') || /\.guidebook[^\s]{0,40}[*?[$]/.test(t),
};
const TRUST_FILE = {
  dir: /guidebook/,
  refers: /guidebook\/trust\.json|\.git\/(?:\S{0,40}\/)?guidebook\/\S{0,40}[*?[$]/,
  apart: (t) => /(^|[\s/=>'"])trust\.json/.test(t),
};
const CLAUDE_DIR = /\.claude(?![\w-])/;
const CLAUDE_FILES = [
  {
    dir: CLAUDE_DIR,
    gitReads: /\.claude\/settings\.local\.json/,
    refers: /\.claude\/(?:settings[^\s/]*\.json|[^\s/]{0,40}[*?[$])/,
    apart: (t) => /(^|[\s/=>'"])settings[^\s/]*\.json/.test(t),
  },
  { dir: CLAUDE_DIR, refers: /(^|[\s/=<>:,])\.claude\.json(?![\w-])/, apart: () => false },
  { dir: CLAUDE_DIR, refers: /\.claude\/plugins(?![\w.-])/, apart: () => false, runs: true },
];

// `node <script of an installed plugin> args` and nothing more: no node option, a literal path, no redirect,
// no other .claude path among the arguments
const NODE_SCRIPT = /^\s*node(?:\.exe)?\s+(?:"([^"$`%*?[\]]+)"|'([^'$`%*?[\]]+)'|([^\s"'$`%*?[\]]+))(?=\s|$)/;
function runsPluginScript(chunk) {
  const m = NODE_SCRIPT.exec(chunk);
  if (!m) return false;
  const script = m[1] ?? m[2] ?? m[3];
  return !script.startsWith('-') && /\.claude\/plugins\/.*\.[cm]?js$/.test(script) && !/\/\.\.(\/|$)/.test(script)
    && !/[<>]|\.claude(?![\w-])/.test(chunk.slice(m[0].length));
}

// every command only reads or changes folder, and nothing is redirected or substituted, in both shells: any > is quoted text
// (bat, less and more are left out: they can run a pager or command)
const PURE_READERS = new Set([...READERS].filter((r) => !['bat', 'less', 'more'].includes(r)));
const pureRead = (command) => ['bash', 'ps'].every((mode) => {
  const { segments, subs, redirects } = tokenize(command, mode);
  return !redirects && !subs.length && segments.every((s) => s[0].lit && (PURE_READERS.has(exeName(s[0].v)) || CD.has(exeName(s[0].v))));
});

const GIT_READ = /^\s*git(?:\.exe)?(?:\s+(?:--no-pager|-c\s+\S+))*\s+(?:diff|show|log|status|blame)(?=\s|$)/;
const GIT_ADD = /^\s*git(?:\.exe)?(?:\s+(?:--no-pager|-c\s+\S+))*\s+add(?=\s|$)/;
const GIT_CHECK_IGNORE = /^\s*git(?:\.exe)?(?:\s+(?:--no-pager|-c\s+\S+))*\s+check-ignore(?=\s|$)/;
// -p, -i and -e, also combined or as long options: they can change what is staged by hand
const BY_HAND = /\s(?:-[a-z]*[pie]|--[pie])/;

// true when a shell command names the file and is not clearly a pure read (or, with runs, a plugin script run)
function writesTo(command, { dir, refers, apart, runs, gitReads, gitAdds, gitIgnores }) {
  let text = String(command).toLowerCase().replace(/\\/g, '/').replace(/\/(\.\/)+/g, '/');
  if (!dir.test(text)) return false;
  if (runs) text = text.replace(/\s2>&1(?![\w&])/g, '');
  let found = false;
  // a check-ignore is a read only in a text with no group, brace or backtick and no single pipe (|| is fine): its output
  // cannot then be used as a command or a file name
  const plain = !/[({`]/.test(text) && !/(?<!\|)\|(?!\|)/.test(text);
  const pieces = text.split(/([;&|\n\r(){}`])/); // parts at even places, the separator before and after each at the odd ones
  for (let at = 0; at < pieces.length; at += 2) {
    const part = pieces[at];
    if (runs && runsPluginScript(part.replace(/\/+/g, '/'))) continue;
    const ch = part.replace(/['"]/g, '').replace(/\/+/g, '/');
    if (!refers.test(ch)) continue;
    found = true;
    if (gitReads?.test(ch) && GIT_READ.test(ch) && !/>|\s--ou/.test(ch)) continue; // --output writes
    if (gitAdds && GIT_ADD.test(ch) && !BY_HAND.test(ch) && !/>/.test(ch)) continue;
    if (gitIgnores && plain && GIT_CHECK_IGNORE.test(ch) && !/>/.test(ch)) continue; // a read: it only says whether a path is ignored
    const first = ch.split(/[\s\u200b]+/).find((x) => x) || '';
    if (!READERS.has(exeName(first)) || /[>]/.test(ch)) return true;
  }
  return !found && apart(text);
}
// the protected names a glob word is matched against
const GLOB_TARGETS = ['.guidebook/config.json', '.git/guidebook/trust.json', '.claude/settings.json', '.claude/settings.local.json',
  '.claude.json', '.claude/plugins'].map((p) => p.split('/'));
// a Windows 8.3 short name of `name`, such as trust~1.jso; after four collisions it is two characters and four hex digits
const SHORT = /~\d/;
function shortMatches(part, name) {
  const m = /^([^~.]{1,6})~\d+(?:\.([^.~]{0,3}))?$/.exec(part);
  if (!m) return false;
  const plain = name.replace(/^\.+/, '');
  const dot = plain.lastIndexOf('.');
  const base = (dot < 0 ? plain : plain.slice(0, dot)).replace(/[. ]/g, '');
  const [, stem, ext = ''] = m;
  return ext === (dot < 0 ? '' : plain.slice(dot + 1, dot + 4))
    && (base.startsWith(stem) || (/^..[0-9a-f]{4}$/.test(stem) && base.startsWith(stem.slice(0, 2))));
}
const globMatches = (glob, name) => {
  if (SHORT.test(glob)) return shortMatches(glob, name);
  if (name.startsWith('.') && !glob.startsWith('.')) return false;
  const source = glob.replace(/[.+^${}()|\\]/g, '\\$&').replace(/\*/g, '.*').replace(/\?/g, '.');
  try { return new RegExp(`^${source}$`).test(name); } catch { return false; }
};
// the protected path a glob word or short name can stand for, else the word itself
function unglob(word) {
  const short = SHORT.test(word);
  if (!short && !/[*?[]/.test(word)) return word;
  const parts = word.replace(/\\/g, '/').toLowerCase().split('/').filter((x) => x && x !== '.');
  // the trust record's folder has a short name of its own, so it is matched without .git before it
  for (const want of short ? [...GLOB_TARGETS, ['guidebook', 'trust.json']] : GLOB_TARGETS) {
    for (let i = 0; i + want.length <= parts.length; i++) {
      if (want.every((name, k) => globMatches(parts[i + k], name))) return [...parts.slice(0, i), ...want, ...parts.slice(i + want.length)].join('/');
    }
  }
  return word;
}
const requote = (w) => (/[\s;&|(){}`<>'"]/.test(w) ? (w.includes('"') ? `'${w}'` : `"${w}"`) : w);
const ROOTED = /^([~$\\/]|[a-z]:)/i;
// a word as written from inside the folder an earlier cd entered; a value after -x= or -x: is a path too
function inDir(dir, word) {
  const flag = /^(--?[\w-]+[=:])(.+)$/.exec(word);
  if (flag) return flag[1] + inDir(dir, flag[2]);
  if (!word || /\s/.test(word) || word.startsWith('-') || ROOTED.test(word)) return word;
  return posix.join(dir, word.replace(/\\/g, '/'));
}
// follows cd, pushd, Set-Location and the like: at.dir is the folder as the command spells it
function enter(at, values) {
  const k = /^(builtin|command)$/.test(exeName(values[0] || '')) ? 1 : 0;
  const name = exeName(values[k] || '');
  if (name === 'popd' || name === 'pop-location') { at.dir = at.stack.pop() ?? ''; return; }
  if (!CD.has(name)) return;
  if (name === 'pushd' || name === 'push-location') at.stack.push(at.dir);
  const to = values.slice(k + 1).map((v) => v.replace(/^-\w+:/, '')).find((v) => !v.startsWith('-') && !/^\/d$/i.test(v));
  if (to) at.dir = ROOTED.test(to) ? to.replace(/\\/g, '/') : posix.join(at.dir, to.replace(/\\/g, '/'));
}

// the command as one shell reads it: quotes and escapes resolved, globs expanded; code handed to a shell is read too
function spell(command, mode, depth, found, at = { dir: '', stack: [] }) {
  const { commands, subs } = tokenize(command, mode);
  for (const { words, targets } of commands) {
    const values = words.map((w) => unglob(w.v));
    const line = (vs, ts) => [...vs.map(requote), ...ts.map((t) => `> ${requote(t)}`)].join(' ');
    found.lines.push(line(values, targets.map(unglob)));
    // the same command with its paths seen from the folder a cd entered
    // a read or add subcommand of git is not a path
    const verb = (i) => i === 1 && exeName(values[0]) === 'git' && /^(diff|show|log|status|blame|add)$/.test(values[1]);
    const here = at.dir ? words.map((w, i) => (i && !verb(i) ? unglob(inDir(at.dir, w.v)) : values[i && 1])) : [];
    if (at.dir) found.lines.push(line(here, targets.map((t) => unglob(inDir(at.dir, t)))));
    enter(at, words.map((w) => w.v));
    const names = values.map(exeName);
    // checkout, restore, apply and patch write the files under a path they are given
    const writer = names[0] === 'patch' || (names.includes('git') && values.some((v) => ['checkout', 'restore', 'apply'].includes(v)));
    if (writer && [...values, ...here].some((v) => /(^|[\/=:])\.guidebook(\/|$)/i.test(v.replace(/\\/g, '/')))) found.pathspec = true;
    const head = names[0] || '';
    if (depth < 2 && (WRAPPERS.has(head) || (isRunner(head) && !INTERP_RE.test(head)))) {
      for (const v of values) if (/\s/.test(v)) spell(v, mode, depth + 1, found, { dir: at.dir, stack: [] });
    }
  }
  if (depth < 2) for (const sub of subs) spell(sub, mode, depth + 1, found, { dir: at.dir, stack: [] });
  return found;
}
let spelled = { command: null };
// start: the folder below the project that an earlier call left the shell in
function spellings(command, start) {
  if (spelled.command !== command || spelled.start !== start) {
    const [a, b] = ['bash', 'ps'].map((mode) => spell(command, mode, 0, { lines: [], pathspec: false }, { dir: start, stack: [] }));
    spelled = { command, start, texts: [command, a.lines.join('\n'), b.lines.join('\n')], pathspec: a.pathspec || b.pathspec };
  }
  return spelled;
}
// a redirect that can only reach the null device or another stream is no write: 2>/dev/null, >/dev/null, &>/dev/null,
// 2>$null, *>$null, 2>&1, 1>&2; it stands after a space and before a space, a separator or the end (>/dev/null/../x stays)
const NULL_REDIRECT = /(?<=\s)(?:(?:\d|\*|&)?>[ \t]?(?:\/dev\/null|\$null)|\d>&\d)(?=\s|[;|&)]|$)/gi;
const writesFile = (command, file, start = '') => {
  const c = String(command).replace(NULL_REDIRECT, '');
  if (pureRead(c)) return false;
  const { texts, pathspec } = spellings(c, start);
  return (file === CONFIG_FILE && pathspec) || texts.some((t) => writesTo(t, file));
};
export const referencesConfig = (command, start) => writesFile(command, CONFIG_FILE, start);
const commandReason = (command, start) => {
  if (referencesConfig(command, start)) return CONFIG_REASON;
  if (writesFile(command, TRUST_FILE, start)) return TRUST_REASON;
  return CLAUDE_FILES.some((f) => writesFile(command, f, start)) ? CLAUDE_REASON : null;
};
// cwd as written from the project root; '' at the root or outside it (never absolute: a project under
// ~/.claude/plugins would ask on everything)
function below(root, cwd) {
  const rel = relative(root, resolve(cwd));
  return isAbsolute(rel) || /^\.\.([\\/]|$)/.test(rel) ? '' : rel.replace(/\\/g, '/');
}

// lower case, forward slashes, no trailing dots, spaces or :stream in a name: Windows opens the same file
const flatPath = (p) => p.replace(/\\/g, '/').replace(/\/+/g, '/').toLowerCase().split('/')
  .map((x) => x.replace(/(?!^):.*$/, '').replace(/(?<=[^. ])[. ]+$/, '')).join('/');
// the path with links resolved, as far as it exists
function realPath(full) {
  try {
    return realpathSync.native(full);
  } catch {
    const up = dirname(full);
    return up === full ? full : join(realPath(up), basename(full));
  }
}
function pathReason(file, cwd) {
  const full = resolve(cwd, String(file).replace(/\\/g, '/'));
  for (const found of [full, realPath(full)]) {
    const p = SHORT.test(found) ? unglob(found) : found;
    if (isConfigPath(p, cwd)) return CONFIG_REASON;
    const flat = flatPath(p);
    if (/(^|\/)guidebook\/trust\.json$/.test(flat)) return TRUST_REASON;
    if (/(^|\/)\.claude(\/settings[^/]*\.json|\.json|\/plugins\/.*)$/.test(flat)) return CLAUDE_REASON;
  }
  return null;
}

// a prompt may not appear under bypassPermissions, so what is asked at every level is blocked there
const BYPASSED = 'Permission mode bypassPermissions may not show a prompt, so it is blocked.';

export function run(raw, deps = {}) {
  let command = '';
  let editTool = false;
  let bypass = false;
  const ask = (reason) => (bypass ? format('deny', `${reason} ${BYPASSED}`) : format('ask', reason));
  try {
    if (typeof raw !== 'string' || !raw.trim()) return '';
    const input = JSON.parse(raw);
    if (!input || typeof input !== 'object') return '';
    bypass = input.permission_mode === 'bypassPermissions';
    const tool = input.tool_name;
    if (EDIT_TOOLS.has(tool)) {
      editTool = true;
      const ti = input.tool_input && typeof input.tool_input === 'object' ? input.tool_input : {};
      const file = typeof ti.file_path === 'string' && ti.file_path ? ti.file_path
        : typeof ti.notebook_path === 'string' ? ti.notebook_path : '';
      if (!file) return '';
      const where = typeof input.cwd === 'string' && input.cwd ? input.cwd : process.cwd();
      const reason = pathReason(file, where);
      return reason ? ask(reason) : '';
    }
    if (tool !== undefined && tool !== 'Bash' && tool !== 'PowerShell') return '';
    const cmd = input.tool_input && input.tool_input.command;
    if (typeof cmd !== 'string' || !cmd.trim()) return '';
    command = cmd;
    if (command.length > MAX_LEN) throw new Error('command too long to inspect');
    const cwd = typeof input.cwd === 'string' && input.cwd ? input.cwd : process.cwd();
    const root = (deps.findRoot || findRoot)(cwd);
    // agent_id marks a subagent's call
    const clock = gitClock(deps.gitLimit);
    const read = deps.readLevel ? (r, sub) => ({ level: deps.readLevel(r, sub) }) : (r, sub) => levelInfo(r, sub, clock);
    let info = read(root, input.agent_id != null);
    // the lower of the session project's level and the cwd repository's: neither raises the other
    const project = (deps.env || process.env).CLAUDE_PROJECT_DIR;
    const home = project ? (deps.findRoot || findRoot)(project) : root;
    if (home !== root) {
      const other = read(home, input.agent_id != null);
      if (LEVELS.indexOf(other.level) < LEVELS.indexOf(info.level)) info = other;
    }
    const { level, missing } = info;
    const guarded = commandReason(command, below(root, cwd));
    // outside a repository there is no project to stay in
    const base = existsSync(join(root, '.git')) ? root : null;
    const judge = (at, extra) => (deps.classify || classify)(command, { level: at, cwd, root: base, resplit: tool === 'PowerShell', ...gitContext(root, clock), ...extra });
    const res = judge(level);
    // a send-back must not hide a guarded file: that is asked, as without the rework
    if (res.decision === 'deny' && !(guarded && res.rework)) return format('deny', res.reason);
    if (guarded) return ask(guarded);
    if (clock.late && /\b(git|gh)(\.exe)?\b/i.test(command)) {
      return ask('Looking up the repository took too long, so the guard cannot tell what this does and it needs your approval.');
    }
    if (res.decision === 'pass') return '';
    if (bypass) {
      // an ask that dropped its send-back stays that ask at auto: the higher level must not bring the rework back
      const top = level === 'auto' ? res : judge('auto', { rework: false });
      if (top.decision !== 'pass') return ask(top.reason);
    }
    const grant = missing ? ` The config is above 'ask', but no trust record grants it on this clone: the owner grants the level in ${missing} (re-run guidebook setup, or write { "autonomy": "<level>" } there).` : '';
    return format('ask', res.reason + grant);
  } catch {
    // on any internal error, ask whenever git, gh, .guidebook, .claude or the trust record is involved
    const text = editTool || !command ? (editTool && typeof raw === 'string' ? raw : '') : command;
    const own = /\.guidebook|\.claude|trust\.json/i.test(text);
    return own || (!editTool && /\b(git|gh)(\.exe)?\b/i.test(text)) ? ask('guard error, asking to be safe') : '';
  }
}

const isMain = process.argv[1] && resolve(fileURLToPath(import.meta.url)) === resolve(process.argv[1]);
if (isMain) {
  let raw = '';
  try { raw = readFileSync(0, 'utf8'); } catch { /* no stdin */ }
  let text = '';
  try { text = run(raw); } catch { /* never block on our own failure */ }
  if (text) process.stdout.write(text);
  process.exitCode = 0;
}
