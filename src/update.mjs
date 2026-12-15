import { randomBytes } from 'node:crypto';
import { chmodSync, renameSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { UsageError } from './diagnostics.mjs';
import { diagnostic } from './diagnostics.mjs';
import { collectEntries } from './entries.mjs';
import { loadTree, readBounded } from './tree.mjs';

const MEANING_FIELDS = ['text', 'strength', 'prefer_over', 'redirect', 'check', 'validates', 'exception_to', 'allows', 'condition'];
const sameBytes = (a, b) => Buffer.compare(a, b) === 0;
const index = doc => new Map(collectEntries(doc).map(e => [e.id, e]));
const stable = value => JSON.stringify(value ?? null);

function compare(current, candidate) {
  const diagnostics = [];
  const warnings = [];
  const before = index(current);
  const after = index(candidate);
  const added = [];
  const modified = [];
  const removed = [];
  for (const [id, entry] of before) {
    const next = after.get(id);
    if (!next) {
      removed.push(id);
      diagnostics.push(diagnostic('IV070', 'intent.yaml', `${id} was dropped; retire it with a status_reason instead`, { id }));
    } else if (next.kind !== entry.kind) {
      diagnostics.push(diagnostic('IV071', 'intent.yaml', `${id} moved from ${entry.kind} to ${next.kind}; IDs keep their kind`, { id }));
    } else if (stable(entry.data) !== stable(next.data)) {
      modified.push(id);
      const closed = ['retired', 'superseded'].includes(entry.data.status);
      if (closed && entry.data.status !== next.data.status) {
        diagnostics.push(diagnostic('IV073', 'intent.yaml', `${id} was ${entry.data.status} and cannot change status; add a new ID instead`, { id }));
      } else if (!closed && MEANING_FIELDS.some(f => stable(entry.data[f]) !== stable(next.data[f]))) {
        warnings.push(`${id}: meaning fields changed in place; supersede with a new ID unless this is only a wording fix`);
      }
    }
  }
  for (const id of after.keys()) if (!before.has(id)) added.push(id);
  return { diagnostics, warnings, added: added.sort(), modified: modified.sort(), removed: removed.sort() };
}

export function updateIntent(root, candidatePath, { write = false, today, beforeReplace, tempName } = {}) {
  let candidateBytes;
  try {
    candidateBytes = readBounded(candidatePath, 'the candidate file');
  } catch (error) {
    if (error instanceof UsageError) throw error;
    throw new UsageError(`cannot read the candidate file: ${error.code ?? error.message}`);
  }
  const target = resolve(root, 'intent.yaml');
  const currentBytes = readBounded(target, 'intent.yaml');
  const current = loadTree(root, { today });
  const candidate = loadTree(root, { today, rootBytes: candidateBytes });
  const base = { ok: true, command: 'update', source: 'intent.yaml' };

  const diagnostics = [...candidate.diagnostics];
  const candidateRoot = candidate.docs.find(d => d.file === 'intent.yaml');
  const currentRoot = current.docs.find(d => d.file === 'intent.yaml');
  let delta = { diagnostics: [], warnings: [], added: [], modified: [], removed: [] };
  if (current.diagnostics.length > 0) {
    throw new UsageError('the current intent is invalid; run validate and fix it before updating', current.diagnostics[0].message);
  }
  if (candidateRoot && currentRoot) {
    if (candidateRoot.layer !== 'repository') {
      diagnostics.push(diagnostic('IV072', 'intent.yaml', 'update only replaces the root repository document', { pointer: '/layer' }));
    }
    if (stable(candidateRoot.data.parent) !== stable(currentRoot.data.parent)) {
      diagnostics.push(diagnostic('IV072', 'intent.yaml', 'the parent pin cannot change through update; edit it directly and run validate', { pointer: '/parent' }));
    }
    delta = compare(currentRoot, candidateRoot);
  } else if (!candidateRoot && diagnostics.length === 0) {
    diagnostics.push(diagnostic('IV031', 'intent.yaml', 'the candidate could not be read as intent'));
  }
  diagnostics.push(...delta.diagnostics);
  if (diagnostics.length > 0) return { ...base, ok: false, mode: write ? 'write' : 'preview', diagnostics };

  const changed = !sameBytes(candidateBytes, currentBytes);
  const mode = !changed ? 'no-op' : write ? 'write' : 'preview';
  const report = { ...base, mode, changed, added: delta.added, modified: delta.modified, removed: delta.removed, warnings: delta.warnings, bytes_before: currentBytes.length, bytes_after: candidateBytes.length };
  if (!changed || !write) return report;

  const temp = tempName ?? `${target}.${process.pid}.${randomBytes(4).toString('hex')}.tmp`;
  let created = false;
  try {
    writeFileSync(temp, candidateBytes, { flag: 'wx', mode: 0o600 });
    created = true;
    beforeReplace?.();
    if (!sameBytes(readBounded(target, 'intent.yaml'), currentBytes)) throw new UsageError('intent.yaml changed since it was read; nothing was written', 'rerun the preview');
    chmodSync(temp, statSync(target).mode & 0o777);
    renameSync(temp, target);
    created = false;
  } finally {
    if (created) rmSync(temp, { force: true });
  }
  return report;
}
