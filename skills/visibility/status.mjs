// Visibility state: committed slugs per project, published version and hash per machine.
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';

function readObject(file) {
  try {
    const v = JSON.parse(fs.readFileSync(file, 'utf8'));
    return v && typeof v === 'object' && !Array.isArray(v) ? v : {};
  } catch {
    return {};
  }
}

// {plan: {slug, url}} from <projectDir>/.guidebook/artifacts.json.
export function readSlugs(projectDir) {
  return readObject(path.join(projectDir, '.guidebook', 'artifacts.json'));
}

const publishedFile = (commonDir) => path.join(commonDir, 'guidebook', 'artifacts.json');

// {plan: {version, hash}} from <git common dir>/guidebook/artifacts.json; {} when missing or malformed.
export function readPublished(commonDir) {
  return readObject(publishedFile(commonDir));
}

export function writePublished(commonDir, plan, { version, hash }) {
  const file = publishedFile(commonDir);
  const all = readObject(file);
  all[plan] = { version, hash };
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, `${JSON.stringify(all, null, 2)}\n`);
}

// SHA-256 of the text with a BOM stripped and CRLF turned into LF.
export function textHash(text) {
  return crypto.createHash('sha256').update(text.replace(/^﻿/, '').replace(/\r\n/g, '\n')).digest('hex');
}

const CREDENTIALS = [
  ['github-token', /\b(?:gh[pousr]_[A-Za-z0-9]{36,}|github_pat_[A-Za-z0-9_]{22,})/],
  ['aws-access-key', /\b(?:AKIA|ASIA)[0-9A-Z]{16}\b/],
  ['private-key', /-----BEGIN (?:[A-Z]+ )*PRIVATE KEY-----/],
  ['api-key', /\bsk-[A-Za-z0-9_-]{20,}/],
  ['assignment', /[\w-]*(?:password|token|secret)[\w-]*["']?\s*[:=]\s*["'][^"'\s]{6,}["']/i],
];

// First value that looks like a credential: {kind, line} (1-based), never the value; null when none.
export function findCredential(text) {
  const lines = text.split(/\r?\n/);
  for (let i = 0; i < lines.length; i++) {
    for (const [kind, re] of CREDENTIALS) if (re.test(lines[i])) return { kind, line: i + 1 };
  }
  return null;
}
