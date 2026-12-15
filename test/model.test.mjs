import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { selectIntent, obligations } from '../src/intent.mjs';
import { loadTree } from '../src/tree.mjs';
import { join } from 'node:path';
import { HEADER, TODAY, fixtures, tree } from './helpers.mjs';

const load = (t, files) => loadTree(tree(t, files), { today: TODAY });
const one = (t, text) => load(t, { 'intent.yaml': text });

test('strict parsing rejects duplicate keys, anchors, aliases, tags, merge keys, non-string keys and extra documents', (t) => {
  const bad = {
    duplicate: HEADER + 'statements: []\nstatements: []\n',
    anchor: HEADER + 'non_goals: []\nstatements:\n  - &a\n    id: T-001\n',
    alias: HEADER + 'x: &a 1\ny: *a\n',
    tag: HEADER + 'x: !!str y\n',
    merge: HEADER + 'x: {<<: {a: 1}}\n',
    numericKey: HEADER + '1: x\n',
    multiDoc: HEADER + '---\nversion: 1\n',
    syntax: 'version: [1\n',
  };
  for (const [name, text] of Object.entries(bad)) {
    const result = one(t, text);
    assert.ok(result.diagnostics.some(d => d.code === 'IV030' && d.file === 'intent.yaml' && d.severity === 'error'), name);
  }
});

test('schema errors carry IV031, the file and a pointer', (t) => {
  const cases = {
    unknownField: [HEADER + 'bogus: 1\n', '/'],
    badStrength: [HEADER + 'statements:\n  - {id: T-001, status: active, text: a, rationale: b, strength: must}\n', '/statements/0/strength'],
    missingRationale: [HEADER + 'statements:\n  - {id: T-001, status: active, text: a, strength: MUST}\n', '/statements/0'],
    badId: [HEADER + 'statements:\n  - {id: t-1, status: active, text: a, rationale: b, strength: MUST}\n', '/statements/0/id'],
    tenetMust: [HEADER + 'tenets:\n  - {id: T-001, status: active, text: a, rationale: b, strength: MUST, prefer_over: c}\n', '/tenets/0/strength'],
    versionTwo: ['version: 2\nlayer: repository\nnamespace: T\npurpose: x\n', '/version'],
    featureOnRoot: [HEADER + 'applies_to: {keywords: [x]}\n', '/'],
  };
  for (const [name, [text, pointer]] of Object.entries(cases)) {
    const result = one(t, text);
    const hit = result.diagnostics.find(d => d.code === 'IV031' && d.pointer?.startsWith(pointer));
    assert.ok(hit, `${name}: ${JSON.stringify(result.diagnostics)}`);
    assert.equal(hit.file, 'intent.yaml');
  }
});

test('a valid minimal charter loads without diagnostics', (t) => {
  const result = one(t, HEADER);
  assert.deepEqual(result.diagnostics, []);
  assert.equal(result.docs.length, 1);
});

const stmt = (id, extra = '', strength = 'SHOULD', status = 'active') =>
  `  - {id: ${id}, status: ${status}, text: t, rationale: r, strength: ${strength}${extra}}\n`;
const has = (result, code, id) => result.diagnostics.some(d => d.code === code && (id === undefined || d.id === id));

test('semantic rules: duplicate IDs, namespace, unknown and wrong-kind references', (t) => {
  const dup = one(t, HEADER + 'statements:\n' + stmt('T-001') + stmt('T-001') + 'observations:\n  - {id: T-001, status: recorded, date: "2026-01-01", text: x}\n');
  assert.ok(has(dup, 'IV001', 'T-001'));

  const ns = one(t, HEADER + 'statements:\n' + stmt('OTHER-001'));
  assert.ok(has(ns, 'IV002', 'OTHER-001'));

  const unknown = one(t, HEADER + 'statements:\n' + stmt('T-001', ', refines: [T-009]') +
    'decisions:\n  - {id: T-002, status: accepted, date: "2026-01-01", outcome: accept, text: x, rationale: y, revisit_if: z, cites: [T-001, T-008]}\n');
  assert.ok(has(unknown, 'IV004', 'T-001'));
  assert.ok(has(unknown, 'IV004', 'T-002'));

  const wrongKind = one(t, HEADER + 'statements:\n' + stmt('T-001', ', refines: [T-002]') +
    'non_goals:\n  - {id: T-002, status: active, text: x, rationale: y, redirect: z}\n' +
    'criteria:\n  - {id: T-003, status: active, validates: T-002, text: x}\n' +
    'exceptions:\n  - {id: T-004, status: proposed, exception_to: T-002, applies_to: {keywords: [a]}, condition: c, allows: a, rationale: r, revisit_if: v}\n');
  for (const id of ['T-001', 'T-003', 'T-004']) assert.ok(has(wrongKind, 'IV005', id), id);
});

test('semantic rules: MAY may not relax a MUST, directly or transitively', (t) => {
  const direct = one(t, HEADER + 'statements:\n' + stmt('T-001', '', 'MUST NOT') + stmt('T-002', ', refines: [T-001]', 'MAY'));
  assert.ok(has(direct, 'IV015', 'T-002'));

  const transitive = one(t, HEADER + 'statements:\n' + stmt('T-001', '', 'MUST') + stmt('T-002', ', refines: [T-001]') + stmt('T-003', ', refines: [T-002]', 'MAY'));
  assert.ok(has(transitive, 'IV015', 'T-003'));
  assert.ok(!has(transitive, 'IV015', 'T-002'));

  const fine = one(t, HEADER + 'statements:\n' + stmt('T-001') + stmt('T-002', ', refines: [T-001]', 'MAY'));
  assert.deepEqual(fine.diagnostics, []);
});

test('semantic rules: refinement cycles (IV020) including the shipped invalid fixture', (t) => {
  const self = one(t, HEADER + 'statements:\n' + stmt('T-001', ', refines: [T-001]'));
  assert.ok(has(self, 'IV020'));
  const fixture = loadTree(join(fixtures, 'invalid'), { today: TODAY });
  const cycle = fixture.diagnostics.filter(d => d.code === 'IV020');
  assert.ok(cycle.length > 0);
  assert.equal(cycle[0].file, 'intent.yaml');
  assert.ok(['INV-001', 'INV-002'].includes(cycle[0].id));
});

test('semantic rules: supersession and retirement lifecycle', (t) => {
  const ok = one(t, HEADER + 'statements:\n' + stmt('T-001', ', supersedes: T-002') + stmt('T-002', '', 'SHOULD', 'superseded'));
  assert.deepEqual(ok.diagnostics, []);

  const notSuperseded = one(t, HEADER + 'statements:\n' + stmt('T-001', ', supersedes: T-002') + stmt('T-002'));
  assert.ok(has(notSuperseded, 'IV021', 'T-001'));

  const twoSuccessors = one(t, HEADER + 'statements:\n' + stmt('T-001', ', supersedes: T-003') + stmt('T-002', ', supersedes: T-003') + stmt('T-003', '', 'SHOULD', 'superseded'));
  assert.ok(has(twoSuccessors, 'IV021'));

  const crossKind = one(t, HEADER + 'statements:\n' + stmt('T-001', ', supersedes: T-002') +
    'non_goals:\n  - {id: T-002, status: superseded, text: x, rationale: y, redirect: z}\n');
  assert.ok(has(crossKind, 'IV021', 'T-001'));

  const cycle = one(t, HEADER + 'statements:\n' + stmt('T-001', ', supersedes: T-002', 'SHOULD', 'superseded') + stmt('T-002', ', supersedes: T-001', 'SHOULD', 'superseded'));
  assert.ok(has(cycle, 'IV021'));

  const noReason = one(t, HEADER + 'statements:\n' + stmt('T-001', '', 'SHOULD', 'retired'));
  assert.ok(has(noReason, 'IV022', 'T-001'));
  const withReason = one(t, HEADER + 'statements:\n' + stmt('T-001', ', status_reason: gone', 'SHOULD', 'retired'));
  assert.deepEqual(withReason.diagnostics, []);

  const inactiveParent = one(t, HEADER + 'statements:\n' + stmt('T-001', ', status_reason: gone', 'SHOULD', 'retired') + stmt('T-002', ', refines: [T-001]'));
  assert.ok(has(inactiveParent, 'IV023', 'T-002'));
});

test('semantic rules: selectors reject absolute and traversal globs', (t) => {
  for (const glob of ['/etc/**', '../x/**', 'a/../b', 'C:/x', '\\\\share']) {
    const result = one(t, HEADER + 'statements:\n' + stmt('T-001', `, applies_to: {paths: ["${glob.replaceAll('\\', '\\\\')}"]}`));
    assert.ok(has(result, 'IV006', 'T-001'), glob);
  }
});

test('semantic rules: dates and stale accepted exceptions', (t) => {
  const exception = (id, status, to, extra = '') =>
    `  - {id: ${id}, status: ${status}, exception_to: ${to}, applies_to: {keywords: [a]}, condition: c, allows: a, rationale: r, revisit_if: v${extra}}\n`;
  const base = HEADER + 'statements:\n' + stmt('T-001', '', 'MUST') + stmt('T-002', ', status_reason: gone', 'MUST', 'retired') + 'exceptions:\n';

  const badDate = one(t, base + exception('T-003', 'proposed', 'T-001', ', expires_on: "2026-02-30"'));
  assert.ok(has(badDate, 'IV060', 'T-003'));

  const expired = one(t, base + exception('T-003', 'accepted', 'T-001', `, expires_on: "${TODAY}"`));
  assert.ok(has(expired, 'IV062', 'T-003'));

  const notYet = one(t, base + exception('T-003', 'accepted', 'T-001', ', expires_on: "2026-06-16"'));
  assert.deepEqual(notYet.diagnostics, []);

  const proposedExpired = one(t, base + exception('T-003', 'proposed', 'T-001', ', expires_on: "2020-01-01"'));
  assert.deepEqual(proposedExpired.diagnostics, []);

  const inactiveTarget = one(t, base + exception('T-003', 'accepted', 'T-002'));
  assert.ok(has(inactiveTarget, 'IV061', 'T-003'));
});

const sha = text => createHash('sha256').update(Buffer.from(text)).digest('hex');
const ORG = 'version: 1\nlayer: organization\nnamespace: ORG\npurpose: Org rules.\nstatements:\n' +
  '  - {id: ORG-001, status: active, text: Secrets MUST NOT be committed., rationale: Harm., strength: MUST NOT}\n' +
  '  - {id: ORG-002, status: active, text: Prefer small changes., rationale: Review., strength: SHOULD}\n';
const rootWithPin = (hash, extra = '') => `${HEADER}parent: {path: intent/organization.yaml, sha256: "${hash}"}\n${extra}`;
const FEATURE = 'version: 1\nlayer: feature\nnamespace: T-CHK\npurpose: Checkout.\napplies_to: {paths: ["src/checkout/**"]}\n' +
  'statements:\n  - {id: T-CHK-001, status: active, text: Totals MUST round half up., rationale: Money., strength: MUST, refines: [ORG-002]}\n';

test('pinned parent and feature scope', (t) => {
  const files = {
    'intent/organization.yaml': ORG,
    'intent.yaml': rootWithPin(sha(ORG)) + 'statements:\n' + stmt('T-001', ', refines: [ORG-002]', 'MAY'),
    'intent/features/checkout.yaml': FEATURE,
  };
  const loaded = load(t, files);
  assert.deepEqual(loaded.diagnostics, []);
  assert.deepEqual(loaded.docs.map(d => d.file), ['intent/organization.yaml', 'intent.yaml', 'intent/features/checkout.yaml']);

  const base = selectIntent(loaded, []);
  assert.deepEqual(base.layers.map(l => l.file), ['intent/organization.yaml', 'intent.yaml']);
  assert.deepEqual(obligations(base).map(o => [o.id, o.source]), [['ORG-001', 'intent/organization.yaml']]);

  const scoped = selectIntent(loaded, ['checkout']);
  assert.deepEqual(obligations(scoped).map(o => o.id), ['ORG-001', 'T-CHK-001']);
  assert.throws(() => selectIntent(loaded, ['missing']), /unknown feature/);

  const stale = load(t, { ...files, 'intent/organization.yaml': ORG.replace('Org rules.', 'Changed.') });
  assert.ok(stale.diagnostics.some(d => d.code === 'IV040' && d.file === 'intent.yaml' && /hash/.test(d.message)));

  const missing = load(t, { 'intent.yaml': rootWithPin(sha(ORG)) });
  assert.ok(missing.diagnostics.some(d => d.code === 'IV040' && /does not exist/.test(d.message)));

  const wrongLayer = load(t, { 'intent/organization.yaml': HEADER, 'intent.yaml': rootWithPin(sha(HEADER)) });
  assert.ok(wrongLayer.diagnostics.some(d => d.code === 'IV040' && /expected organization/.test(d.message)));

  const traversal = load(t, { 'intent.yaml': HEADER + `parent: {path: ../org.yaml, sha256: "${'0'.repeat(64)}"}\n` });
  assert.ok(traversal.diagnostics.some(d => d.code === 'IV040' && /inside the repository/.test(d.message)));

  const upward = load(t, { ...files, 'intent/organization.yaml': ORG + '  - {id: ORG-003, status: active, text: x, rationale: y, strength: SHOULD, refines: [T-001]}\n' });
  assert.ok(upward.diagnostics.some(d => d.code === 'IV040'), 'pin must change with the org file');
  const orgSees = (() => {
    const org = ORG + '  - {id: ORG-003, status: active, text: x, rationale: y, strength: SHOULD, refines: [T-001]}\n';
    return load(t, { 'intent/organization.yaml': org, 'intent.yaml': rootWithPin(sha(org)) + 'statements:\n' + stmt('T-001') });
  })();
  assert.ok(orgSees.diagnostics.some(d => d.code === 'IV004' && d.id === 'ORG-003'), 'an ancestor cannot reference its descendants');

  const bad = load(t, { ...files, 'intent/features/Checkout.yaml': FEATURE, 'intent/features/other.yaml': FEATURE.replace('layer: feature', 'layer: repository').replace('applies_to: {paths: ["src/checkout/**"]}\n', '') });
  assert.ok(bad.diagnostics.some(d => d.code === 'IV051'));
});

test('accepted exceptions are listed next to their obligation, proposed ones are not', (t) => {
  const exception = (id, status, extra = '') =>
    `  - {id: ${id}, status: ${status}, exception_to: T-001, applies_to: {keywords: [a]}, condition: c, allows: a, rationale: r, revisit_if: v${extra}}\n`;
  const loaded = load(t, { 'intent.yaml': HEADER + 'statements:\n' + stmt('T-001', '', 'MUST') + stmt('T-002') + 'exceptions:\n' +
    exception('T-003', 'accepted') + exception('T-004', 'proposed') + exception('T-005', 'accepted', ', expires_on: "2026-06-01"') });
  assert.ok(loaded.diagnostics.some(d => d.code === 'IV062' && d.id === 'T-005'));
  const [only] = obligations(selectIntent(loaded, []));
  assert.equal(only.id, 'T-001');
  assert.deepEqual(only.exceptions, ['T-003']);
});

test('a %YAML directive other than 1.2 is rejected before scalars are interpreted', (t) => {
  const body = 'version: 01\nlayer: repository\nnamespace: T\npurpose: Test.\n';
  for (const directive of ['%YAML 1.1\n---\n', '%YAML 1.0\n---\n', '%YAML 1.3\n---\n']) {
    const result = one(t, directive + body);
    assert.ok(result.diagnostics.some(d => d.code === 'IV030' && /%YAML/.test(d.message)), directive);
  }
  const ok = one(t, '%YAML 1.2\n---\n' + HEADER);
  assert.deepEqual(ok.diagnostics, []);
});
