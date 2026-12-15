import { diagnostic } from './diagnostics.mjs';
import { collectEntries, isMandatory } from './entries.mjs';
import { parseId } from './ids.mjs';

const ISO_DATE = /^(\d{4})-(\d{2})-(\d{2})$/;
const NORMATIVE = ['statement', 'tenet'];
const CITABLE = ['statement', 'tenet', 'non_goal'];

export function validDate(value) {
  const match = ISO_DATE.exec(value);
  if (!match) return false;
  const [, y, m, d] = match.map(Number);
  const date = new Date(Date.UTC(y, m - 1, d));
  return date.getUTCFullYear() === y && date.getUTCMonth() === m - 1 && date.getUTCDate() === d;
}

export function badGlob(glob) {
  return glob.startsWith('/') || glob.startsWith('\\') || /^[A-Za-z]:/.test(glob) || glob.includes('\\') ||
    glob.split('/').includes('..') || glob.trim() === '';
}

function findCycles(nodes, edges) {
  const cycles = [];
  const state = new Map();
  const stack = [];
  const visit = id => {
    state.set(id, 1);
    stack.push(id);
    for (const next of edges.get(id) ?? []) {
      if (state.get(next) === 1) cycles.push(stack.slice(stack.indexOf(next)));
      else if (!state.has(next)) visit(next);
    }
    stack.pop();
    state.set(id, 2);
  };
  for (const id of nodes) if (!state.has(id)) visit(id);
  return cycles;
}

export function checkSemantics(docs, today) {
  const diagnostics = [];
  const add = (code, entry, message, pointer) =>
    diagnostics.push(diagnostic(code, entry.doc.file, message, { id: entry.id, ...(pointer ? { pointer } : {}) }));
  const entries = docs.flatMap(collectEntries);
  const byId = new Map();

  for (const entry of entries) {
    if (byId.has(entry.id)) {
      add('IV001', entry, `duplicate ID ${entry.id} (first defined in ${byId.get(entry.id).doc.file})`, `${entry.pointer}/id`);
      continue;
    }
    byId.set(entry.id, entry);
    if (parseId(entry.id)?.namespace !== entry.doc.data.namespace) {
      add('IV002', entry, `ID ${entry.id} does not use the document namespace ${entry.doc.data.namespace}`, `${entry.pointer}/id`);
    }
  }

  const visible = (from, target) => target.doc === from.doc || from.doc.ancestors.includes(target.doc);
  const resolve = (entry, ref, kinds, pointer) => {
    const target = byId.get(ref);
    if (!target || !visible(entry, target)) {
      add('IV004', entry, `unknown or invisible reference ${ref}`, pointer);
    } else if (!kinds.includes(target.kind)) {
      add('IV005', entry, `${ref} is a ${target.kind}, expected ${kinds.join(' or ')}`, pointer);
    } else {
      return target;
    }
    return undefined;
  };

  const refines = new Map();
  for (const entry of entries) {
    const { data } = entry;
    (data.refines ?? []).forEach((ref, i) => {
      const parent = resolve(entry, ref, NORMATIVE, `${entry.pointer}/refines/${i}`);
      if (!parent) return;
      refines.set(entry.id, [...(refines.get(entry.id) ?? []), parent.id]);
      if (data.status === 'active' && parent.data.status !== 'active') {
        add('IV023', entry, `active ${entry.id} refines ${ref}, which is ${parent.data.status}`, `${entry.pointer}/refines/${i}`);
      }
    });
    (data.cites ?? []).forEach((ref, i) => resolve(entry, ref, CITABLE, `${entry.pointer}/cites/${i}`));
    (data.evidence ?? []).forEach((ref, i) => resolve(entry, ref, ['observation'], `${entry.pointer}/evidence/${i}`));
    if (data.validates) resolve(entry, data.validates, NORMATIVE, `${entry.pointer}/validates`);
    if (data.exception_to) resolve(entry, data.exception_to, NORMATIVE, `${entry.pointer}/exception_to`);
    if (data.status === 'retired' && !data.status_reason) {
      add('IV022', entry, `retired ${entry.id} needs a status_reason`, `${entry.pointer}/status_reason`);
    }
    for (const field of ['date', 'expires_on']) {
      if (data[field] !== undefined && !validDate(data[field])) {
        add('IV060', entry, `${field} must be a valid YYYY-MM-DD date`, `${entry.pointer}/${field}`);
      }
    }
  }

  const reported = new Set();
  for (const cycle of findCycles(refines.keys(), refines)) {
    const key = [...cycle].sort().join(',');
    if (reported.has(key)) continue;
    reported.add(key);
    const head = [...cycle].sort()[0];
    add('IV020', byId.get(head), `refinement cycle: ${[...cycle, cycle[0]].join(' -> ')}`);
  }

  const ancestorsOf = (start) => {
    const seen = new Set();
    const queue = [...(refines.get(start) ?? [])];
    while (queue.length > 0) {
      const id = queue.shift();
      if (seen.has(id)) continue;
      seen.add(id);
      queue.push(...(refines.get(id) ?? []));
    }
    return seen;
  };
  for (const entry of entries) {
    if (entry.data.strength !== 'MAY' || !['active', 'proposed'].includes(entry.data.status)) continue;
    const bound = [...ancestorsOf(entry.id)].find(id => isMandatory(byId.get(id)));
    if (bound) add('IV015', entry, `MAY ${entry.id} refines ${bound}, which is mandatory`, `${entry.pointer}/refines`);
  }

  const successors = new Map();
  const supersedes = new Map();
  for (const entry of entries) {
    const ref = entry.data.supersedes;
    if (!ref) continue;
    const target = byId.get(ref);
    const pointer = `${entry.pointer}/supersedes`;
    if (!target || target.doc !== entry.doc) {
      add('IV004', entry, `unknown supersedes target ${ref} in ${entry.doc.file}`, pointer);
    } else if (target.kind !== entry.kind) {
      add('IV021', entry, `${entry.id} supersedes ${ref}, which is a ${target.kind}`, pointer);
    } else if (target.data.status !== 'superseded') {
      add('IV021', entry, `${ref} must have status superseded`, pointer);
    } else {
      successors.set(ref, [...(successors.get(ref) ?? []), entry]);
    }
    if (target) supersedes.set(entry.id, [ref]);
  }
  for (const [ref, list] of successors) {
    for (const extra of list.slice(1)) add('IV021', extra, `${ref} already has successor ${list[0].id}`, `${extra.pointer}/supersedes`);
  }
  for (const cycle of findCycles(supersedes.keys(), supersedes)) {
    add('IV021', byId.get([...cycle].sort()[0]), `supersession cycle: ${[...cycle, cycle[0]].join(' -> ')}`);
  }

  const selectors = [];
  for (const doc of docs) if (doc.data.applies_to) selectors.push({ owner: { doc, id: undefined }, selector: doc.data.applies_to, pointer: '/applies_to' });
  for (const entry of entries) if (entry.data.applies_to) selectors.push({ owner: entry, selector: entry.data.applies_to, pointer: `${entry.pointer}/applies_to` });
  for (const { owner, selector, pointer } of selectors) {
    const problems = [
      ...(selector.paths ?? []).filter(badGlob).map(g => `path glob ${JSON.stringify(g)} must be relative, use / and contain no ..`),
      ...(selector.keywords ?? []).filter(k => k.trim() === '').map(() => 'keywords must not be blank'),
    ];
    for (const message of problems) {
      diagnostics.push(diagnostic('IV006', owner.doc.file, message, { ...(owner.id ? { id: owner.id } : {}), pointer }));
    }
  }

  for (const entry of entries) {
    if (entry.kind !== 'exception' || entry.data.status !== 'accepted') continue;
    const target = byId.get(entry.data.exception_to);
    if (!target) continue;
    if (target.data.status !== 'active') {
      add('IV061', entry, `accepted exception ${entry.id} targets ${target.id}, which is ${target.data.status}`, `${entry.pointer}/exception_to`);
    }
    if (isMandatory(target) && target.doc !== entry.doc) {
      add('IV063', entry, `accepted exception to mandatory ${target.id} must live in ${target.doc.file}`, `${entry.pointer}/exception_to`);
    }
    const expires = entry.data.expires_on;
    if (expires && validDate(expires) && expires <= today) {
      add('IV062', entry, `accepted exception ${entry.id} expired on ${expires}`, `${entry.pointer}/expires_on`);
    }
  }

  return { diagnostics, entries, byId };
}
