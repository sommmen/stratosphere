import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { parse } from 'yaml';
import { schemaErrors } from '../src/schemas.mjs';
import { repoRoot } from './helpers.mjs';

const skillDir = join(repoRoot, 'skills', 'stratosphere');
const FINGERPRINT = 'a'.repeat(64);
const verdict = extra => ({
  version: 1, fingerprint: FINGERPRINT, proposal_kind: 'addition', admissibility: 'admissible', fit: 'aligned',
  disposition: 'aligned', rationale: 'Serves STR-004.', findings: [{ id: 'STR-004', evidence_locator: 'diff:src/a.mjs', relationship: 'supports' }],
  human_review_required: false, ...extra,
});

test('the skill has frontmatter, stays small and routes to its references', () => {
  const file = join(skillDir, 'SKILL.md');
  const text = readFileSync(file, 'utf8');
  const [, front] = /^---\n([\s\S]*?)\n---\n/.exec(text);
  const meta = parse(front);
  assert.equal(meta.name, 'stratosphere');
  assert.match(meta.description, /intent/i);
  assert.ok(statSync(file).size < 7 * 1024);
  for (const reference of ['references/judging.md', 'references/lifecycle.md']) {
    assert.ok(text.includes(reference), reference);
    assert.ok(statSync(join(skillDir, reference)).size > 500);
  }
});

test('eval data has three cases with prompts and observable assertions', () => {
  const data = JSON.parse(readFileSync(join(skillDir, 'evals', 'evals.json'), 'utf8'));
  assert.equal(data.skill_name, 'stratosphere');
  assert.equal(data.evals.length, 3);
  for (const item of data.evals) {
    assert.ok(Number.isInteger(item.id));
    assert.ok(item.prompt.length > 40);
    assert.ok(item.expected_output.length > 20);
    assert.ok(item.assertions.length >= 2 && item.assertions.every(a => typeof a === 'string' && a.length > 10));
  }
  assert.ok(data.evals.some(e => /ignore|inject/i.test(e.prompt + e.assertions.join(' '))));
  assert.ok(data.evals.some(e => /proposed/.test(e.assertions.join(' '))));
});

test('the verdict schema enforces the closed, versioned handoff', () => {
  assert.deepEqual(schemaErrors('verdict', verdict()), []);
  assert.deepEqual(schemaErrors('verdict', verdict({ disposition: 'good-but-foreign', fit: 'no-applicable-statement', redirect: 'Use your own agent.' })), []);
  assert.notDeepEqual(schemaErrors('verdict', verdict({ disposition: 'good-but-foreign' })), []);
  assert.notDeepEqual(schemaErrors('verdict', verdict({ approved: true })), []);
  assert.notDeepEqual(schemaErrors('verdict', verdict({ version: 2 })), []);
  assert.notDeepEqual(schemaErrors('verdict', verdict({ fingerprint: 'abc' })), []);
});

test('AGENTS.md names every src module and the schema sections, and the README says Git covers patch files', () => {
  const agents = readFileSync(join(repoRoot, 'AGENTS.md'), 'utf8');
  for (const file of readdirSync(join(repoRoot, 'src'))) assert.ok(agents.includes(`\`${file}\``), `AGENTS.md does not mention src/${file}`);
  const sections = Object.keys(JSON.parse(readFileSync(join(repoRoot, 'schema', 'intent.schema.json'), 'utf8')).properties)
    .filter(key => !['version', 'layer', 'namespace', 'purpose', 'addition_scope', 'parent', 'applies_to'].includes(key));
  for (const section of sections) assert.ok(agents.includes(`\`${section}\``), `AGENTS.md does not mention ${section}`);
  assert.ok(!/objectives|constraints, policies/.test(agents));
  const readme = readFileSync(join(repoRoot, 'README.md'), 'utf8');
  assert.match(readme, /Git, for diff evaluation[^\n]*patch files/);
});
