import { resolve } from 'node:path';
import { isMandatory } from './entries.mjs';
import { nextId, obligations, selectIntent, showEntry } from './intent.mjs';
import { evaluateProposal, prepareEvaluate } from './evaluate.mjs';
import { emptyAware, previewRows } from './output.mjs';
import { updateIntent } from './update.mjs';

const SECTION_COUNTS = ['decisions', 'observations', 'exceptions', 'criteria'];

export function indexCommand(tree, options) {
  const full = Boolean(options['--full']);
  const selection = selectIntent(tree, options['--feature'] ?? []);
  const root = tree.docs.find(d => d.layer === 'repository');
  const org = tree.docs.find(d => d.layer === 'organization');
  const active = kind => selection.entries.filter(e => e.kind === kind && e.data.status === 'active');
  const mandatory = obligations(selection);
  const rowOf = e => ({ id: e.id, strength: e.data.strength ?? '', text: e.data.text, source: e.doc.file });
  const statements = active('statement').filter(e => !isMandatory(e)).map(rowOf);
  const tenets = active('tenet').map(rowOf);
  const nonGoals = active('non_goal').map(e => ({ id: e.id, text: e.data.text, redirect: e.data.redirect, source: e.doc.file }));

  const counts = {
    active_entries: active('statement').length + active('tenet').length + active('non_goal').length,
    mandatory: mandatory.length,
    layers: selection.layers.length,
  };
  for (const section of SECTION_COUNTS) {
    const kind = section === 'criteria' ? 'criterion' : section.slice(0, -1);
    counts[section] = selection.entries.filter(e => e.kind === kind).length;
  }
  counts.proposed = selection.entries.filter(e => e.data.status === 'proposed').length;

  const document = {
    ok: true,
    command: 'index',
    purpose: root.data.purpose,
    namespace: root.data.namespace,
    addition_scope: root.data.addition_scope ?? 'open',
    pin: root.data.parent ?? null,
    layers: selection.layers.map(d => ({ layer: d.layer, file: d.file, namespace: d.data.namespace, purpose: d.data.purpose })),
    selected_features: selection.features,
    available_features: selection.availableFeatures,
    counts,
    obligations: mandatory.map(o => ({ id: o.id, strength: o.strength, text: o.text, source: o.source, exceptions: o.exceptions })),
    statements,
    tenets,
    non_goals: nonGoals,
  };
  if (org) document.organization = org.file;

  const limits = [];
  const view = { ...document };
  const rows = (name, list, textKeys, keep) => {
    view[name] = emptyAware(previewRows(list, { full, label: name, textKeys, limits, keep }));
  };
  rows('obligations', document.obligations.map(o => ({ ...o, exceptions: o.exceptions.join(' ') || '-' })), ['text'], () => true);
  rows('statements', statements, ['text']);
  rows('tenets', tenets, ['text']);
  rows('non_goals', nonGoals, ['text', 'redirect']);
  view.pin = document.pin ?? 'none (standalone)';
  view.selected_features = emptyAware(document.selected_features);
  view.available_features = emptyAware(document.available_features);
  const next = ['node stratosphere.mjs show <ID> for the full entry and its references'];
  if (!full && limits.length > 0) next.push('add --full to expand the previews');
  if (document.available_features.length > selection.features.length) next.push('add --feature <slug> to include a feature layer');
  next.push('node stratosphere.mjs validate to check the intent');
  return { json: document, toon: { ...view, ...(limits.length > 0 ? { limits } : {}), next } };
}

export function showCommand(tree, positionals) {
  const result = showEntry(tree, positionals[0]);
  const toon = {
    ...result,
    references_out: emptyAware(result.references_out),
    references_in: emptyAware(result.references_in),
    refinement_ancestry: emptyAware(result.refinement_ancestry),
    next: ['node stratosphere.mjs show <ID> for any referenced ID', 'node stratosphere.mjs next-id --prefix <NAMESPACE> before adding an entry'],
  };
  return { json: { ok: true, command: 'show', ...result }, toon: { ok: true, command: 'show', ...toon } };
}

export function nextIdCommand(tree, options) {
  const id = nextId(tree, options['--prefix']);
  const document = { ok: true, command: 'next-id', id };
  return { json: document, toon: { ...document, note: 'suggestion only, nothing is reserved', next: ['add the entry to a candidate file, then node stratosphere.mjs update --from <FILE>'] } };
}

export function validateCommand(tree) {
  const diagnostics = tree.diagnostics;
  const ok = diagnostics.length === 0;
  const json = { ok, command: 'validate', files: tree.docs.length, diagnostics };
  const toon = {
    ok,
    command: 'validate',
    files: tree.docs.length,
    diagnostics: diagnostics.length === 0 ? '0 results' : diagnostics,
    next: ok ? ['node stratosphere.mjs to review the effective intent'] : ['fix the listed diagnostics, then run validate again; codes are documented in docs/format.md'],
  };
  return { json, toon, exit: ok ? 0 : 1 };
}

export function evaluateCommand(tree, options, io) {
  const prepared = prepareEvaluate(options, io);
  const report = evaluateProposal(tree, prepared, options);
  const full = Boolean(options['--full']);
  const limits = [];
  const view = { ...report };
  view.obligations = emptyAware(previewRows(report.obligations.map(o => ({ ...o, exceptions: o.exceptions.join(' ') || '-', reasons: o.reasons.join('; ') })), { full, label: 'obligations', textKeys: ['text'], limits, keep: () => true }));
  const failedIds = new Set(report.criteria.filter(c => c.result === 'fail').map(c => c.validates));
  view.candidates = emptyAware(previewRows(
    report.candidates.map(c => ({ id: c.id, kind: c.kind, strength: c.strength, reasons: c.reasons.join('; '), text: c.text, source: c.source })),
    { full, label: 'candidates', textKeys: ['text', 'reasons'], limits, keep: row => report.obligations.some(o => o.id === row.id) || failedIds.has(row.id) },
  ));
  view.criteria = emptyAware(previewRows(report.criteria, { full, label: 'criteria', textKeys: ['evidence'], limits, keep: c => c.result === 'fail' }));
  view.limitations = emptyAware(report.limitations);
  view.ruleset = { ...report.ruleset, layers: report.ruleset.layers.map(l => l.file), features: { selected: emptyAware(report.ruleset.features.selected), matched: emptyAware(report.ruleset.features.matched), skipped: emptyAware(report.ruleset.features.skipped) } };
  view.verdict = { ...report.verdict, findings: '0 results' };
  const next = [
    'judge the proposal per skills/stratosphere/references/judging.md; use node stratosphere.mjs show <ID> for any listed ID',
    'return a verdict that conforms to schema/verdict.schema.json; this report approves nothing',
  ];
  if (limits.length > 0) next.push('add --full to expand the previews');
  return { json: report, toon: { ...view, ...(limits.length > 0 ? { limits } : {}), next } };
}

export function updateCommand(tree, options, io) {
  const report = updateIntent(tree.root, resolve(io.cwd, options['--from']), { write: Boolean(options['--write']), today: tree.today });
  if (!report.ok) {
    return {
      json: report,
      toon: { ...report, next: ['fix the diagnostics in the candidate, then preview again; IDs are never dropped, retire them with a status_reason'] },
      exit: 1,
    };
  }
  const list = ids => (ids.length === 0 ? '0 results' : ids);
  const next = report.mode === 'preview'
    ? ['add --write to replace intent.yaml with the candidate', 'node stratosphere.mjs validate afterwards']
    : report.mode === 'write' ? ['node stratosphere.mjs validate to confirm the written file'] : ['nothing to do: the candidate is byte-identical'];
  return {
    json: report,
    toon: { ...report, added: list(report.added), modified: list(report.modified), removed: list(report.removed), warnings: list(report.warnings), next },
  };
}
