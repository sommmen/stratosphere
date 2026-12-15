import { createHash } from 'node:crypto';
import { existsSync, readdirSync, realpathSync } from 'node:fs';
import { isAbsolute, relative, resolve, sep } from 'node:path';
import { diagnostic, UsageError } from './diagnostics.mjs';
import { MAX_BYTES, readFileBounded } from './input.mjs';
import { checkSemantics } from './semantic.mjs';
import { schemaErrors } from './schemas.mjs';
import { parseStrict } from './yaml-strict.mjs';

export { UsageError };

export { MAX_BYTES };
const SLUG = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;

export const toPosix = path => path.split(sep).join('/');
export const utcToday = () => process.env.STRATOSPHERE_TODAY || new Date().toISOString().slice(0, 10);

export const readBounded = readFileBounded;

export function parseDocument(file, bytes, diagnostics) {
  let text;
  try {
    text = new TextDecoder('utf-8', { fatal: true, ignoreBOM: true }).decode(bytes);
  } catch {
    diagnostics.push(diagnostic('IV030', file, 'file is not valid UTF-8'));
    return undefined;
  }
  const parsed = parseStrict(text);
  if (parsed.problems.length > 0) {
    for (const problem of parsed.problems) diagnostics.push(diagnostic('IV030', file, problem));
    return undefined;
  }
  const errors = schemaErrors('intent', parsed.value);
  for (const error of errors) diagnostics.push(diagnostic('IV031', file, error.message, { pointer: error.pointer }));
  if (errors.length > 0) return undefined;
  return { file, text, bytes, sha256: createHash('sha256').update(bytes).digest('hex'), data: parsed.value, layer: parsed.value.layer, ancestors: [] };
}

const inside = (root, path) => {
  const rel = relative(root, path);
  return rel !== '' && !rel.startsWith('..') && !isAbsolute(rel);
};

function loadPinnedParent(realRoot, parent, diagnostics) {
  const file = parent.path;
  const fail = message => {
    diagnostics.push(diagnostic('IV040', 'intent.yaml', message, { pointer: '/parent' }));
    return undefined;
  };
  if (isAbsolute(file) || file.startsWith('/') || file.startsWith('\\') || file.split(/[\\/]/).includes('..')) {
    return fail(`parent path ${file} must be relative and stay inside the repository`);
  }
  const target = resolve(realRoot, file);
  if (!existsSync(target)) return fail(`parent file ${file} does not exist`);
  if (!inside(realRoot, realpathSync(target))) return fail(`parent path ${file} resolves outside the repository`);
  const bytes = readBounded(target, file);
  const actual = createHash('sha256').update(bytes).digest('hex');
  if (actual !== parent.sha256) {
    return fail(`parent ${file} hash is ${actual}, but intent.yaml pins ${parent.sha256}; update the pin after reviewing the change`);
  }
  const doc = parseDocument(toPosix(file), bytes, diagnostics);
  if (doc && doc.layer !== 'organization') return fail(`parent ${file} has layer ${doc.layer}, expected organization`);
  return doc;
}

function loadFeatures(realRoot, diagnostics) {
  const dir = resolve(realRoot, 'intent', 'features');
  if (!existsSync(dir)) return [];
  const docs = [];
  const names = readdirSync(dir, { withFileTypes: true }).filter(e => e.isFile() || e.isSymbolicLink()).map(e => e.name).filter(n => n.endsWith('.yaml')).sort();
  for (const name of names) {
    const file = `intent/features/${name}`;
    const slug = name.slice(0, -'.yaml'.length);
    const path = resolve(dir, name);
    if (!inside(realRoot, realpathSync(path))) {
      diagnostics.push(diagnostic('IV051', file, 'feature file resolves outside the repository'));
      continue;
    }
    if (!SLUG.test(slug)) {
      diagnostics.push(diagnostic('IV051', file, `feature slug ${slug} must be lowercase kebab-case`));
      continue;
    }
    const doc = parseDocument(file, readBounded(path, file), diagnostics);
    if (!doc) continue;
    if (doc.layer !== 'feature') {
      diagnostics.push(diagnostic('IV051', file, `files under intent/features must have layer feature, found ${doc.layer}`, { pointer: '/layer' }));
      continue;
    }
    doc.slug = slug;
    docs.push(doc);
  }
  return docs;
}

export function loadTree(root, { today = utcToday(), rootBytes } = {}) {
  const realRoot = realpathSync(root);
  if (!existsSync(resolve(realRoot, 'intent.yaml'))) {
    throw new UsageError(`no intent.yaml under ${toPosix(realRoot)}`, 'run with --root DIR pointing at a repository that has intent.yaml');
  }
  const diagnostics = [];
  const rootDoc = parseDocument('intent.yaml', rootBytes ?? readBounded(resolve(realRoot, 'intent.yaml'), 'intent.yaml'), diagnostics);
  if (rootDoc && rootDoc.layer !== 'repository') {
    diagnostics.push(diagnostic('IV051', 'intent.yaml', `the root file must have layer repository, found ${rootDoc.layer}`, { pointer: '/layer' }));
  }
  const orgDoc = rootDoc?.data.parent ? loadPinnedParent(realRoot, rootDoc.data.parent, diagnostics) : undefined;
  const features = loadFeatures(realRoot, diagnostics);
  const failed = diagnostics.length > 0 || !rootDoc;
  const docs = [orgDoc, rootDoc, ...features].filter(Boolean);
  if (failed) return { root: realRoot, docs, entries: [], byId: new Map(), diagnostics, today };

  for (const doc of docs) {
    if (doc.layer === 'repository') doc.ancestors = orgDoc ? [orgDoc] : [];
    if (doc.layer === 'feature') doc.ancestors = orgDoc ? [rootDoc, orgDoc] : [rootDoc];
  }
  const semantic = checkSemantics(docs, today);
  return { root: realRoot, docs, entries: semantic.entries, byId: semantic.byId, diagnostics: semantic.diagnostics, today };
}
