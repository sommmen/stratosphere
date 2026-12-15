import { test } from 'node:test';
import assert from 'node:assert/strict';
import { decode } from '@toon-format/toon';
import { join } from 'node:path';
import { readBoundedFrom } from '../src/input.mjs';
import { MAX_BYTES } from '../src/tree.mjs';
import { HEADER, fixtures, runCli, runJson, tree } from './helpers.mjs';

const mustRows = count => Array.from({ length: count }, (_, i) =>
  `  - {id: T-${String(i + 1).padStart(3, '0')}, status: active, text: "${'must text '.repeat(30)}", rationale: r, strength: MUST}\n`).join('');
const manyMust = HEADER + 'statements:\n' + mustRows(12) +
  'exceptions:\n  - {id: T-013, status: accepted, exception_to: T-011, applies_to: {keywords: [hello]}, condition: c, allows: a, rationale: r, revisit_if: v}\n';

test('index and evaluate list every mandatory obligation, capping only the text preview', (t) => {
  const root = tree(t, { 'intent.yaml': manyMust });
  const index = decode(runCli(['index', '--root', root]).stdout);
  assert.equal(index.obligations.length, 12);
  assert.equal(index.obligations[10].id, 'T-011');
  assert.equal(index.obligations[10].exceptions, 'T-013');
  assert.ok(index.obligations.every(o => o.text.length <= 161));
  assert.ok(!(index.limits ?? []).some(l => l.startsWith('obligations: showing')));

  const evaluated = decode(runCli(['evaluate', '--kind', 'text', '--root', root], { input: 'hello' }).stdout);
  assert.equal(evaluated.obligations.length, 12);
  assert.equal(evaluated.obligations[10].id, 'T-011');
  assert.equal(evaluated.obligations[10].exceptions, 'T-013');
  assert.equal(evaluated.candidates.length, 12);

  const full = decode(runCli(['index', '--root', root, '--full']).stdout);
  assert.ok(full.obligations[0].text.length > 200);
});

test('every command except validate and help reports an invalid tree with exit 1 before reading input', (t) => {
  const invalid = join(fixtures, 'invalid');
  const candidate = tree(t, { 'c.yaml': 'version: 1\n' });
  const cases = [
    ['show', 'INV-001'],
    ['next-id', '--prefix', 'INV'],
    ['index'],
    ['evaluate', '--kind', 'diff', '--file', join(candidate, 'missing.diff')],
    ['evaluate', '--kind', 'text'],
    ['update', '--from', join(candidate, 'c.yaml')],
  ];
  for (const args of cases) {
    const result = runJson([...args, '--root', invalid], { input: '' });
    assert.equal(result.status, 1, args.join(' '));
    assert.ok(result.json.diagnostics.some(d => d.code === 'IV020'), args.join(' '));
    assert.equal(result.json.ok, false);
  }
  assert.match(runCli(['show', 'INV-001', '--root', invalid]).stdout, /IV020/);
  assert.equal(runCli(['validate', '--root', invalid]).status, 1);
  assert.equal(runCli(['evaluate', '--help', '--root', invalid]).status, 0);
});

test('bounded reading stops at the limit plus one byte and surfaces read failures', () => {
  let requested = 0;
  const endless = (buffer) => {
    requested += buffer.length;
    buffer.fill(97);
    return buffer.length;
  };
  assert.throws(() => readBoundedFrom(endless, 'stdin'), /exceeds/);
  assert.ok(requested <= MAX_BYTES + 1, `requested ${requested}`);

  const chunks = [Buffer.from('ab'), Buffer.from('cd')];
  const finite = (buffer) => {
    const next = chunks.shift();
    if (!next) return 0;
    next.copy(buffer);
    return next.length;
  };
  assert.equal(readBoundedFrom(finite, 'stdin').toString(), 'abcd');

  const broken = () => { throw Object.assign(new Error('boom'), { code: 'EIO' }); };
  assert.throws(() => readBoundedFrom(broken, 'stdin'), /cannot read stdin.*EIO/);
  const eof = () => { throw Object.assign(new Error('eof'), { code: 'EOF' }); };
  assert.equal(readBoundedFrom(eof, 'stdin').length, 0);
});

test('proposal and intent files must be regular files within the limit, and stdin has a limit', (t) => {
  const dir = tree(t, { 'ok.md': 'hello', 'big.md': 'x'.repeat(MAX_BYTES + 1) });
  const asDirectory = runJson(['evaluate', '--kind', 'issue', '--file', dir]);
  assert.equal(asDirectory.status, 2);
  assert.match(asDirectory.json.error.message, /regular file/);
  assert.match(runJson(['evaluate', '--kind', 'issue', '--file', join(dir, 'big.md')]).json.error.message, /limit/);
  const stdin = runJson(['evaluate', '--kind', 'text'], { input: 'x'.repeat(MAX_BYTES + 1) });
  assert.equal(stdin.status, 2);
  assert.match(stdin.json.error.message, /limit/);
  const atLimit = runJson(['evaluate', '--kind', 'text'], { input: 'x'.repeat(MAX_BYTES) });
  assert.equal(atLimit.status, 0);

  const dirAsIntent = tree(t, { 'intent.yaml/keep.txt': 'x' });
  const intent = runJson(['validate', '--root', dirAsIntent]);
  assert.equal(intent.status, 2);
  assert.match(intent.json.error.message, /regular file/);
});
