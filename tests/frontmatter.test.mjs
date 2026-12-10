import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { listAgents, listSkills, parseFrontmatter } from './helpers.mjs';

const MODELS = ['fable', 'opus', 'sonnet', 'haiku'];
const AGENT_LIMIT = 2500;
const SKILL_LIMIT = 6000;
const EXPECTED_AGENTS = ['planner', 'implementer', 'chore-runner', 'gate-reviewer', 'bug-analyst'];
const AGENT_MODELS = { planner: 'fable', implementer: 'sonnet', 'chore-runner': 'haiku', 'gate-reviewer': 'opus', 'bug-analyst': 'opus' };

test('the five agents exist', () => {
  const names = listAgents().map((f) => path.basename(f, '.md'));
  for (const n of EXPECTED_AGENTS) assert.ok(names.includes(n), `missing agents/${n}.md`);
});

for (const file of listAgents()) {
  const name = path.basename(file, '.md');
  test(`agent ${name}: frontmatter and size`, () => {
    // measure as LF: a CRLF checkout (Windows CI) adds one char per line
    const text = fs.readFileSync(file, 'utf8').replace(/\r\n/g, '\n');
    const fm = parseFrontmatter(text);
    assert.ok(fm, 'frontmatter missing or malformed');
    assert.equal(fm.data.name, name, 'name must equal the file name');
    assert.ok(fm.data.description, 'description missing');
    assert.ok(MODELS.includes(fm.data.model), `model must be one of ${MODELS.join(', ')}`);
    if ('tools' in fm.data) {
      assert.match(fm.data.tools, /^[A-Za-z]+(, [A-Za-z]+)*$/, 'tools must be comma-separated names');
    }
    if ('tools' in fm.data) {
      assert.ok(fm.data.tools.split(', ').includes('Skill'), 'an agent that declares tools must include Skill');
    }
    assert.equal(fm.data.model, AGENT_MODELS[name], `model for ${name} must match the design table`);
    assert.ok(fm.body.trim().length > 0, 'body missing');
    assert.ok(fm.body.length < AGENT_LIMIT, `body is ${fm.body.length} chars, limit ${AGENT_LIMIT}`);
  });
}

for (const file of listSkills()) {
  const name = path.basename(path.dirname(file));
  test(`skill ${name}: frontmatter and size`, () => {
    // measure as LF: a CRLF checkout (Windows CI) adds one char per line
    const text = fs.readFileSync(file, 'utf8').replace(/\r\n/g, '\n');
    const fm = parseFrontmatter(text);
    assert.ok(fm, 'frontmatter missing or malformed');
    assert.equal(fm.data.name, name, 'name must equal the folder name');
    assert.ok(fm.data.description, 'description missing');
    if (name === 'ponytail') return; // vendored, size not ours
    assert.ok(text.length < SKILL_LIMIT, `file is ${text.length} chars, limit ${SKILL_LIMIT}`);
  });
}

test('the model table covers exactly the five agents', () => {
  assert.deepEqual(Object.keys(AGENT_MODELS).sort(), [...EXPECTED_AGENTS].sort());
  assert.deepEqual(listAgents().map((f) => path.basename(f, '.md')).sort(), [...EXPECTED_AGENTS].sort());
});
