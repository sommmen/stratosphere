import { createHash } from 'node:crypto';
import { resolve } from 'node:path';
import { UsageError } from './diagnostics.mjs';
import { isMandatory } from './entries.mjs';
import { parsePatch } from './diff.mjs';
import { renderRange } from './git.mjs';
import { selectIntent } from './intent.mjs';
import { matchSelector } from './match.mjs';
import { readBounded } from './tree.mjs';

export const KINDS = ['diff', 'issue', 'text'];
const NORMATIVE = ['statement', 'tenet', 'non_goal'];

const sha256 = value => createHash('sha256').update(value).digest('hex');
const normalizeEol = text => text.replace(/\r\n?/g, '\n');
const flat = text => String(text).replace(/\s+/g, ' ').trim();

function decode(bytes, label) {
  try {
    return normalizeEol(new TextDecoder('utf-8', { fatal: true, ignoreBOM: true }).decode(bytes));
  } catch {
    throw new UsageError(`${label} is not valid UTF-8`);
  }
}

export function prepareEvaluate(options, io) {
  const kind = options['--kind'];
  if (!KINDS.includes(kind)) throw new UsageError(`unknown kind ${kind}`, `kinds: ${KINDS.join(', ')}`);
  const file = options['--file'];
  const range = options['--range'];
  if (range !== undefined && kind !== 'diff') throw new UsageError('--range only applies to --kind diff');
  if (kind === 'diff') {
    if ((file === undefined) === (range === undefined)) throw new UsageError('diff needs exactly one of --file or --range');
    if (options['--path']) throw new UsageError('--path only applies to issue and text proposals; a diff names its own paths');
  }
  if (kind === 'issue' && file === undefined) throw new UsageError('issue needs --file');
  if (range !== undefined) return { kind, source: 'range', range };
  if (file !== undefined) {
    let bytes;
    try {
      bytes = readBounded(resolve(io.cwd, file), file);
    } catch (error) {
      if (error instanceof UsageError) throw error;
      throw new UsageError(`cannot read ${file}: ${error.code ?? error.message}`);
    }
    return { kind, source: 'file', bytes };
  }
  return { kind, source: 'stdin', bytes: io.readStdin() };
}

function normalizePath(path) {
  return path.replace(/\\/g, '/').replace(/^\.\//, '');
}

function buildProposal(prepared, tree, options) {
  const { kind, source } = prepared;
  if (kind === 'diff') {
    const bytes = source === 'range' ? renderRange(tree.root, prepared.range) : prepared.bytes;
    const text = decode(bytes, 'the patch');
    const patch = parsePatch(text, Buffer.from(text));
    const payload = [...patch.added, ...patch.removed].map(x => x.line).join('\n');
    return {
      kind, source, body: text, patch,
      paths: [...new Set(patch.files.map(f => f.path))].sort(),
      keywordText: payload.toLowerCase(),
      stats: { files_changed: patch.files.length, added_lines: patch.added.length, removed_lines: patch.removed.length },
    };
  }
  const body = decode(prepared.bytes, 'the proposal');
  if (body.trim() === '') throw new UsageError(`the ${kind} proposal is empty`, kind === 'text' ? 'pipe text on stdin or pass --file' : undefined);
  return {
    kind, source, body,
    paths: [...new Set((options['--path'] ?? []).map(normalizePath))].sort(),
    keywordText: body.toLowerCase(),
    stats: {},
  };
}

const fingerprintOf = proposal => sha256(JSON.stringify({ kind: proposal.kind, paths: proposal.paths, body: proposal.body }));

const EXCERPT = 120;

function lineOf(text, index) {
  return text.slice(0, index).split('\n').length;
}

function checkCriterion(criterion, proposal) {
  const { check } = criterion.data;
  if (!check) return { result: 'manual', evidence: 'no built-in check; the judge verifies this criterion' };
  const literal = normalizeEol(check.literal);
  if (proposal.kind === 'diff') {
    if (proposal.patch.added.length === 0) return { result: 'n/a', evidence: 'the diff adds no payload lines' };
    for (const file of proposal.patch.files) {
      for (const run of file.runs) {
        const joined = run.join('\n');
        const at = joined.indexOf(literal);
        if (at >= 0) return { result: 'fail', evidence: `${file.path}: ${flat(joined.slice(at, at + EXCERPT))}` };
      }
    }
    return { result: 'pass', evidence: `no run of added lines contains ${JSON.stringify(check.literal)}` };
  }
  const at = proposal.body.indexOf(literal);
  return at >= 0
    ? { result: 'fail', evidence: `line ${lineOf(proposal.body, at)}: ${flat(proposal.body.slice(at, at + EXCERPT))}` }
    : { result: 'pass', evidence: `the body does not contain ${JSON.stringify(check.literal)}` };
}
const pendingVerdict = fingerprint => ({
  version: 1,
  fingerprint,
  proposal_kind: 'unknown',
  admissibility: 'undecided',
  fit: 'unknown',
  disposition: 'needs-decision',
  rationale: 'Pending: the CLI only reports mechanical matches; a judge must decide.',
  findings: [],
  human_review_required: true,
});

export function evaluateProposal(tree, prepared, options) {
  const proposal = buildProposal(prepared, tree, options);
  const fingerprint = fingerprintOf(proposal);
  const explicit = [...new Set(options['--feature'] ?? [])].sort();
  const features = tree.docs.filter(d => d.layer === 'feature');
  for (const slug of explicit) {
    if (!features.some(f => f.slug === slug)) {
      throw new UsageError(`unknown feature ${slug}`, `available features: ${features.map(f => f.slug).join(', ') || 'none'}`);
    }
  }
  const matched = [];
  const skipped = [];
  for (const doc of features.filter(f => !explicit.includes(f.slug))) {
    const hit = matchSelector(doc.data.applies_to, proposal);
    if (hit.matched) matched.push(doc.slug);
    else skipped.push({ slug: doc.slug, reason: 'applies_to did not match the proposal' });
  }
  const selection = selectIntent(tree, [...explicit, ...matched]);
  const { today } = tree;

  const candidates = [];
  for (const entry of selection.entries) {
    if (!NORMATIVE.includes(entry.kind) || entry.data.status !== 'active') continue;
    const hit = matchSelector(entry.data.applies_to, proposal);
    if (!hit.matched) continue;
    candidates.push({
      id: entry.id, kind: entry.kind, strength: entry.data.strength ?? '', text: entry.data.text,
      source: entry.doc.file, reasons: hit.reasons,
      ...(entry.kind === 'non_goal' ? { redirect: entry.data.redirect } : {}),
    });
  }
  const candidateIds = new Set(candidates.map(c => c.id));
  const obligations = candidates
    .filter(c => isMandatory(tree.byId.get(c.id)))
    .map(c => ({
      ...c,
      exceptions: selection.entries
        .filter(x => x.kind === 'exception' && x.data.status === 'accepted' && x.data.exception_to === c.id &&
          !(x.data.expires_on && x.data.expires_on <= today) && matchSelector(x.data.applies_to, proposal).matched)
        .map(x => x.id),
    }));
  const criteria = selection.entries
    .filter(e => e.kind === 'criterion' && e.data.status === 'active' && candidateIds.has(e.data.validates))
    .map(e => ({ id: e.id, validates: e.data.validates, ...checkCriterion(e, proposal) }));

  const limitations = [];
  if (proposal.kind !== 'diff' && proposal.paths.length === 0) {
    limitations.push('no path context supplied (--path); path-scoped obligations are not ruled out by this report');
  }
  if (proposal.kind === 'diff' && proposal.stats.files_changed === 0) limitations.push('the diff is empty; only unscoped entries can apply');
  const root = tree.docs.find(d => d.layer === 'repository');
  const counts = {
    candidates: candidates.length,
    obligations: obligations.length,
    criteria: criteria.length,
    criteria_failed: criteria.filter(c => c.result === 'fail').length,
    criteria_manual: criteria.filter(c => c.result === 'manual').length,
  };
  return {
    ok: true,
    command: 'evaluate',
    status: 'unjudged',
    input: { kind: proposal.kind, source: proposal.source, bytes: Buffer.byteLength(proposal.body), fingerprint, paths: proposal.paths, ...proposal.stats },
    ruleset: {
      schema: 'intent v1',
      addition_scope: root.data.addition_scope ?? 'open',
      layers: selection.layers.map(d => ({ layer: d.layer, file: d.file, sha256: d.sha256 })),
      features: { selected: explicit, matched, skipped },
    },
    counts,
    obligations,
    candidates,
    criteria,
    limitations,
    rubric: { verdict_schema: 'schema/verdict.schema.json', version: 1, guide: 'skills/stratosphere/references/judging.md' },
    verdict: pendingVerdict(fingerprint),
  };
}
