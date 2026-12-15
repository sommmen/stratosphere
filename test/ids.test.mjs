import { test } from 'node:test';
import assert from 'node:assert/strict';
import { parseId } from '../src/ids.mjs';
import { loadTree } from '../src/tree.mjs';
import { HEADER, TODAY, runJson, tree } from './helpers.mjs';

const stmt = id => `  - {id: ${id}, status: active, text: t, rationale: r, strength: SHOULD}\n`;
const load = (t, body) => loadTree(tree(t, { 'intent.yaml': HEADER + body }), { today: TODAY });

test('the ID parser splits namespace and sequence exactly', () => {
  assert.deepEqual(parseId('T-001'), { namespace: 'T', sequence: 1n });
  assert.deepEqual(parseId('ORG-CHK-0042'), { namespace: 'ORG-CHK', sequence: 42n });
  assert.deepEqual(parseId('T-123456789012345678901234567890'), { namespace: 'T', sequence: 123456789012345678901234567890n });
  for (const bad of ['T-000', 'T-0000', 'T-01', 'T-1', 't-001', 'T-', 'T-A', '-001', 'T--001', 'T-001x']) assert.equal(parseId(bad), undefined, bad);
});

test('an ID must use the document namespace exactly, not as a prefix', (t) => {
  const nested = load(t, 'statements:\n' + stmt('T-A-001'));
  assert.ok(nested.diagnostics.some(d => d.code === 'IV002' && d.id === 'T-A-001'), JSON.stringify(nested.diagnostics));
  assert.deepEqual(load(t, 'statements:\n' + stmt('T-001')).diagnostics, []);
});

test('sequence zero is rejected by the schema', (t) => {
  for (const id of ['T-000', 'T-0000']) {
    const result = load(t, 'statements:\n' + stmt(id));
    assert.ok(result.diagnostics.some(d => d.code === 'IV031' && d.pointer === '/statements/0/id'), id);
  }
  assert.deepEqual(load(t, 'statements:\n' + stmt('T-010')).diagnostics, []);
});

test('next-id increments without precision loss and widens past three digits', (t) => {
  const root = tree(t, { 'intent.yaml': HEADER + 'statements:\n' + stmt('T-123456789012345678901234567890') });
  assert.equal(runJson(['next-id', '--prefix', 'T', '--root', root]).json.id, 'T-123456789012345678901234567891');
  const wide = tree(t, { 'intent.yaml': HEADER + 'statements:\n' + stmt('T-999') });
  assert.equal(runJson(['next-id', '--prefix', 'T', '--root', wide]).json.id, 'T-1000');
});

test('next-id counts only the exact namespace', (t) => {
  const child = 'version: 1\nlayer: feature\nnamespace: T-A\npurpose: Child.\napplies_to: {keywords: [x]}\nstatements:\n' + stmt('T-A-009');
  const root = tree(t, { 'intent.yaml': HEADER + 'statements:\n' + stmt('T-002'), 'intent/features/a.yaml': child });
  assert.equal(runJson(['next-id', '--prefix', 'T', '--root', root]).json.id, 'T-003');
  assert.equal(runJson(['next-id', '--prefix', 'T-A', '--root', root]).json.id, 'T-A-010');
});