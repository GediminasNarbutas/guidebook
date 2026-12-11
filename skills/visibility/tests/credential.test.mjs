import assert from 'node:assert/strict';
import test from 'node:test';
import { findCredential, textHash } from '../status.mjs';

// Values are built at run time so no credential-shaped literal sits in the repository.
const gh = `ghp_${'a1B2'.repeat(9)}`;
const aws = `AKIA${'Q7ZX'.repeat(4)}`;
const sk = `sk-${'proj'.repeat(8)}`;

test('textHash gives one hash for CRLF, LF and a BOM', () => {
  const lf = 'a\nb\n';
  assert.equal(textHash('a\r\nb\r\n'), textHash(lf));
  assert.equal(textHash(`﻿${lf}`), textHash(lf));
  assert.match(textHash(lf), /^[0-9a-f]{64}$/);
  assert.notEqual(textHash('a\nc\n'), textHash(lf));
});

test('findCredential hits each kind and returns kind and line only', () => {
  const cases = {
    'github-token': `x\ntoken here ${gh}\n`,
    'aws-access-key': `a\nb\nid = ${aws}`,
    'private-key': '-----BEGIN RSA PRIVATE KEY-----\nabc',
    'api-key': `key: ${sk}`,
    assignment: 'ok\nok\nok\npassword = "hunter2xx"',
  };
  const lines = { 'github-token': 2, 'aws-access-key': 3, 'private-key': 1, 'api-key': 1, assignment: 4 };
  for (const [kind, text] of Object.entries(cases)) {
    const hit = findCredential(text);
    assert.deepEqual(hit, { kind, line: lines[kind] }, kind);
    assert.deepEqual(Object.keys(hit).sort(), ['kind', 'line']);
  }
});

test('findCredential hits token and secret assignments, JSON and quoted', () => {
  for (const text of ['"token": "abcdef123456"', "secret = 'abcdef123456'", 'client_secret: "abcdef123456"', 'PASSWORD="abcdef123456"']) {
    assert.equal(findCredential(text)?.kind, 'assignment', text);
  }
});

test('findCredential misses plain words, a commit SHA, a sha256 digest and an integrity value', () => {
  const sha = 'a'.repeat(20) + '0123456789'.repeat(2);
  assert.equal(sha.length, 40);
  const misses = [
    'The password is set by the owner; a token is needed; keep the secret safe.',
    `commit ${sha}`,
    `digest sha256:${'ab12'.repeat(16)}`,
    `integrity sha384-${'Ab1+'.repeat(16)}`,
    'password = ask the owner',
    'the risk-assessment-and-mitigation-plan-for-this-milestone',
  ];
  for (const text of misses) assert.equal(findCredential(text), null, text);
});
