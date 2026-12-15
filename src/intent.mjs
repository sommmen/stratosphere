import { UsageError } from './diagnostics.mjs';
import { isMandatory, KIND_LABEL } from './entries.mjs';
import { formatId, NAMESPACE, parseId } from './ids.mjs';

export function selectIntent(tree, features = []) {
  const slugs = [...new Set(features)].sort();
  const available = tree.docs.filter(d => d.layer === 'feature');
  for (const slug of slugs) {
    if (!available.some(d => d.slug === slug)) {
      const known = available.map(d => d.slug).join(', ') || 'none';
      throw new UsageError(`unknown feature ${slug}`, `available features: ${known}`);
    }
  }
  const layers = tree.docs.filter(d => d.layer !== 'feature' || slugs.includes(d.slug));
  const files = new Set(layers.map(d => d.file));
  return {
    tree,
    layers,
    features: slugs,
    availableFeatures: available.map(d => d.slug).sort(),
    entries: tree.entries.filter(e => files.has(e.doc.file)),
  };
}

const isLive = (entry, today) => entry.data.status === 'accepted' && !(entry.data.expires_on && entry.data.expires_on <= today);

export function obligations(selection) {
  const { today } = selection.tree;
  return selection.entries
    .filter(e => e.kind === 'statement' && e.data.status === 'active' && isMandatory(e))
    .map(e => ({
      id: e.id,
      strength: e.data.strength,
      text: e.data.text,
      source: e.doc.file,
      layer: e.doc.layer,
      applies_to: e.data.applies_to,
      exceptions: selection.entries
        .filter(x => x.kind === 'exception' && x.data.exception_to === e.id && isLive(x, today))
        .map(x => x.id),
    }));
}

export function nextId(tree, prefix) {
  if (!NAMESPACE.test(prefix)) {
    throw new UsageError(`invalid namespace prefix ${prefix}`, 'use uppercase segments such as STR or ORG-CHK');
  }
  let max = 0n;
  for (const entry of tree.entries) {
    const parsed = parseId(entry.id);
    if (parsed?.namespace === prefix && parsed.sequence > max) max = parsed.sequence;
  }
  return formatId(prefix, max + 1n);
}
const REFERENCE_FIELDS = ['refines', 'cites', 'evidence', 'validates', 'exception_to', 'supersedes'];

function outgoing(entry) {
  return REFERENCE_FIELDS.flatMap(field => [entry.data[field]].flat().filter(Boolean).map(id => ({ field, id })));
}

export function showEntry(tree, id) {
  const entry = tree.byId.get(id);
  if (!entry) throw new UsageError(`unknown ID ${id}`, 'run `node stratosphere.mjs` to list IDs');
  const references_out = outgoing(entry);
  const references_in = tree.entries
    .flatMap(other => outgoing(other).filter(r => r.id === id).map(r => ({ field: r.field, id: other.id, kind: other.kind })))
    .sort((a, b) => a.id.localeCompare(b.id));
  const ancestry = [];
  const seen = new Set();
  const queue = [...(entry.data.refines ?? [])];
  while (queue.length > 0) {
    const next = queue.shift();
    if (seen.has(next)) continue;
    seen.add(next);
    ancestry.push(next);
    queue.push(...(tree.byId.get(next)?.data.refines ?? []));
  }
  return {
    id,
    kind: entry.kind,
    label: KIND_LABEL[entry.kind],
    layer: entry.doc.layer,
    source: entry.doc.file,
    entry: entry.data,
    refinement_ancestry: ancestry,
    references_out,
    references_in,
  };
}
