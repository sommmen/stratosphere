import { test } from 'node:test';
import assert from 'node:assert/strict';
import { decode } from '@toon-format/toon';
import { chmodSync, readdirSync, readFileSync, statSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { schemaErrors } from '../src/schemas.mjs';
import { updateIntent } from '../src/update.mjs';
import { HEADER, TODAY, fixtures, git, repoRoot, runCli, runJson, scratch, tree, writeFiles } from './helpers.mjs';

const many = count => HEADER + 'statements:\n' +
  Array.from({ length: count }, (_, i) => `  - {id: T-${String(i + 1).padStart(3, '0')}, status: active, text: "${'long text '.repeat(30)}", rationale: r, strength: SHOULD}\n`).join('') +
  '  - {id: T-900, status: active, text: Never leak., rationale: r, strength: MUST NOT}\n';

test('no arguments print the live TOON index of the repository charter', () => {
  const result = runCli([]);
  assert.equal(result.status, 0, result.stderr);
  const doc = decode(result.stdout);
  assert.equal(doc.command, 'index');
  assert.equal(doc.counts.active_entries, 6);
  assert.equal(doc.counts.mandatory, 2);
  assert.deepEqual(doc.obligations.map(o => o.id), ['STR-001', 'STR-002']);
  assert.ok(doc.next.length > 0);
  assert.ok(!/^usage:/im.test(result.stdout));
});

test('--format json emits one bare document without hints', () => {
  const { status, stdout, json } = runJson(['index']);
  assert.equal(status, 0);
  assert.equal(stdout.trim().split('\n').length, 1);
  assert.equal(json.ok, true);
  assert.equal(json.next, undefined);
  assert.equal(json.counts.active_entries, 6);
});

test('index previews long lists with a size hint, --full expands, and never hides mandatory IDs', (t) => {
  const root = tree(t, { 'intent.yaml': many(14) });
  const preview = decode(runCli(['index', '--root', root]).stdout);
  assert.ok(preview.statements.length <= 10);
  assert.ok(preview.statements.every(s => s.text.length <= 161));
  assert.match(preview.limits[0], /10 of 14/);
  assert.match(preview.limits[0], /--full/);
  assert.deepEqual(preview.obligations.map(o => o.id), ['T-900']);

  const full = decode(runCli(['index', '--root', root, '--full']).stdout);
  assert.equal(full.statements.length, 14);
  assert.equal(full.limits, undefined);
  assert.ok(full.statements[0].text.length > 200);
});

test('empty sections report an explicit 0 results', (t) => {
  const root = tree(t, { 'intent.yaml': HEADER });
  const out = runCli(['index', '--root', root]).stdout;
  assert.match(out, /0 results/);
  const doc = decode(out);
  assert.equal(doc.counts.active_entries, 0);
});

test('show returns an entry with refinement ancestry and references in and out', () => {
  const { status, json } = runJson(['show', 'STR-002']);
  assert.equal(status, 0);
  assert.equal(json.entry.id, 'STR-002');
  assert.equal(json.source, 'intent.yaml');
  assert.deepEqual(json.references_in.map(r => [r.id, r.field]), [['STR-007', 'validates']]);

  const missing = runJson(['show', 'STR-999']);
  assert.equal(missing.status, 2);
  assert.equal(missing.json.ok, false);
  assert.equal(missing.json.error.code, 'usage');
});

test('next-id suggests the next number without reserving it', (t) => {
  assert.equal(runJson(['next-id', '--prefix', 'STR']).json.id, 'STR-008');
  const root = tree(t, { 'intent.yaml': HEADER });
  assert.equal(runJson(['next-id', '--prefix', 'T', '--root', root]).json.id, 'T-001');
  const retired = tree(t, { 'intent.yaml': HEADER + 'statements:\n  - {id: T-041, status: retired, status_reason: gone, text: x, rationale: y, strength: SHOULD}\n' });
  assert.equal(runJson(['next-id', '--prefix', 'T', '--root', retired]).json.id, 'T-042');
  assert.equal(runJson(['next-id', '--prefix', 'bad']).status, 2);
});

test('validate succeeds on the repository charter and exits 1 with diagnostics on an invalid tree', () => {
  const ok = runJson(['validate']);
  assert.equal(ok.status, 0);
  assert.equal(ok.json.ok, true);
  assert.deepEqual(ok.json.diagnostics, []);

  const bad = runJson(['validate', '--root', join(fixtures, 'invalid')]);
  assert.equal(bad.status, 1);
  assert.equal(bad.json.ok, false);
  const cycle = bad.json.diagnostics.find(d => d.code === 'IV020');
  assert.equal(cycle.file, 'intent.yaml');
  assert.ok(cycle.id);

  const toon = runCli(['validate', '--root', join(fixtures, 'invalid')]);
  assert.equal(toon.status, 1);
  assert.match(toon.stdout, /IV020/);
});

test('unknown flags, formats, commands and missing values fail loudly with exit 2', () => {
  for (const args of [['index', '--bogus'], ['index', '--format', 'xml'], ['bogus'], ['index', '--root'], ['show'], ['validate', 'extra'], ['evaluate', '--kind', 'diff']]) {
    const toon = runCli(args);
    assert.equal(toon.status, 2, args.join(' '));
    assert.match(toon.stderr, /error/);
    assert.equal(toon.stdout, '');
    const json = runCli([...args, '--format', 'json']);
    assert.equal(json.status, 2, args.join(' '));
    assert.equal(JSON.parse(json.stdout).ok, false);
  }
  const xml = runCli(['index', '--format', 'xml', '--format', 'json']);
  assert.equal(JSON.parse(xml.stdout).error.code, 'usage');
});

test('each subcommand has concise help that needs no intent file', (t) => {
  const empty = tree(t, {});
  for (const [command, needle] of [['index', '--feature'], ['show', 'ID'], ['validate', 'validate'], ['next-id', '--prefix'], ['update', '--write'], ['evaluate', '--range']]) {
    const result = runCli([command, '--help'], { cwd: empty });
    assert.equal(result.status, 0, command);
    assert.ok(result.stdout.includes(needle), command);
    assert.ok(result.stdout.split('\n').length < 30);
  }
  assert.match(runCli(['--help'], { cwd: empty }).stdout, /evaluate/);
});

test('a missing intent.yaml is a structured operational error, not a stack trace', (t) => {
  const result = runCli([], { cwd: tree(t, {}) });
  assert.equal(result.status, 2);
  assert.match(result.stderr, /intent\.yaml/);
  assert.ok(!/at .*\.mjs:\d+/.test(result.stderr));
  assert.ok(repoRoot);
});

const SAMPLE_DIFF = join(fixtures, 'sample.diff');
const SAMPLE_DIFF_TEXT = readFileSync(SAMPLE_DIFF, 'utf8');
const SAMPLE_ISSUE = join(fixtures, 'sample-issue.md');
const ids = list => list.map(item => item.id);
const verdictOk = verdict => assert.deepEqual(schemaErrors('verdict', verdict), []);

test('evaluate diff file lists obligations, passes the literal check and hands over an unjudged verdict', () => {
  const { status, json } = runJson(['evaluate', '--kind', 'diff', '--file', SAMPLE_DIFF]);
  assert.equal(status, 0);
  assert.deepEqual(ids(json.obligations), ['STR-001', 'STR-002']);
  assert.ok(json.obligations[1].reasons.some(r => r.includes('src/evaluate.mjs')));
  assert.deepEqual(json.criteria.map(c => [c.id, c.result]), [['STR-007', 'pass']]);
  assert.ok(!ids(json.candidates).includes('STR-003'));
  assert.equal(json.input.kind, 'diff');
  assert.deepEqual(json.input.paths, ['src/evaluate.mjs']);
  assert.match(json.input.fingerprint, /^[a-f0-9]{64}$/);
  assert.equal(json.verdict.disposition, 'needs-decision');
  assert.equal(json.verdict.fingerprint, json.input.fingerprint);
  verdictOk(json.verdict);
  assert.deepEqual(runJson(['evaluate', '--kind', 'diff', '--file', SAMPLE_DIFF]).json, json);
});

test('evaluate issue file and stdin text match keywords and report the missing path context', () => {
  const issue = runJson(['evaluate', '--kind', 'issue', '--file', SAMPLE_ISSUE]).json;
  assert.ok(ids(issue.candidates).includes('STR-003'));
  assert.ok(issue.limitations.some(l => /path context/.test(l)));
  verdictOk(issue.verdict);

  const withPath = runJson(['evaluate', '--kind', 'issue', '--file', SAMPLE_ISSUE, '--path', 'src\\a.mjs', '--path', 'schema/x.json']).json;
  assert.deepEqual(withPath.input.paths, ['schema/x.json', 'src/a.mjs']);
  assert.ok(ids(withPath.obligations).includes('STR-002'));
  assert.ok(!withPath.limitations.some(l => /path context/.test(l)));

  const text = runJson(['evaluate', '--kind', 'text'], { input: 'Please explain the STABLE ids\r\n' }).json;
  assert.ok(ids(text.candidates).includes('STR-004'));
  assert.equal(text.input.source, 'stdin');
  verdictOk(text.verdict);
});

test('evaluate reports no match as an explicit empty state and forbid_literal fail and n/a', (t) => {
  const none = runJson(['evaluate', '--kind', 'text'], { input: 'unrelated words' }).json;
  assert.deepEqual(ids(none.obligations), ['STR-001']);
  assert.deepEqual(none.criteria, []);
  const toon = runCli(['evaluate', '--kind', 'text'], { input: 'unrelated words' }).stdout;
  assert.match(toon, /criteria: 0 results/);

  const bad = tree(t, { 'p.diff': SAMPLE_DIFF_TEXT.replace("'data'", "eval('data')") });
  const fail = runJson(['evaluate', '--kind', 'diff', '--file', join(bad, 'p.diff')]).json;
  assert.equal(fail.criteria[0].result, 'fail');
  assert.match(fail.criteria[0].evidence, /src\/evaluate\.mjs.*eval\(/);
  assert.equal(fail.counts.criteria_failed, 1);

  const removed = tree(t, { 'r.diff': 'diff --git a/src/x.mjs b/src/x.mjs\n--- a/src/x.mjs\n+++ b/src/x.mjs\n@@ -1 +1 @@\n-eval(1)\n+safe(1)\n' });
  assert.equal(runJson(['evaluate', '--kind', 'diff', '--file', join(removed, 'r.diff')]).json.criteria[0].result, 'pass');

  const deleteOnly = tree(t, { 'd.diff': 'diff --git a/src/x.mjs b/src/x.mjs\ndeleted file mode 100644\n--- a/src/x.mjs\n+++ /dev/null\n@@ -1 +0,0 @@\n-eval(1)\n' });
  assert.equal(runJson(['evaluate', '--kind', 'diff', '--file', join(deleteOnly, 'd.diff')]).json.criteria[0].result, 'n/a');

  const empty = tree(t, { 'e.diff': '' });
  const emptyResult = runJson(['evaluate', '--kind', 'diff', '--file', join(empty, 'e.diff')]);
  assert.equal(emptyResult.status, 0);
  assert.equal(emptyResult.json.input.files_changed, 0);
});

test('evaluate rejects malformed, binary, rename and oversized proposals with exit 2', (t) => {
  const cases = {
    garbage: 'not a patch\n',
    truncatedHunk: 'diff --git a/a b/a\n--- a/a\n+++ b/a\n@@ -1,2 +1,2 @@\n-x\n',
    binary: 'diff --git a/a.png b/a.png\nnew file mode 100644\nindex 0000000..1111111\nBinary files /dev/null and b/a.png differ\n',
    rename: 'diff --git a/a b/b\nsimilarity index 100%\nrename from a\nrename to b\n',
    combined: 'diff --cc a\nindex 1,2..3\n--- a/a\n+++ b/a\n@@@ -1 -1 +1 @@@\n',
  };
  const dir = tree(t, Object.fromEntries(Object.entries(cases).map(([k, v]) => [`${k}.diff`, v])));
  for (const name of Object.keys(cases)) {
    const result = runJson(['evaluate', '--kind', 'diff', '--file', join(dir, `${name}.diff`)]);
    assert.equal(result.status, 2, name);
    assert.equal(result.json.error.code, 'usage', name);
  }
  const big = tree(t, { 'big.md': 'x'.repeat(1024 * 1024 + 1) });
  assert.equal(runJson(['evaluate', '--kind', 'issue', '--file', join(big, 'big.md')]).status, 2);
  assert.equal(runJson(['evaluate', '--kind', 'text'], { input: '' }).status, 2);
  assert.equal(runJson(['evaluate', '--kind', 'issue', '--file', join(dir, 'missing.md')]).status, 2);
  assert.equal(runJson(['evaluate', '--kind', 'diff', '--file', SAMPLE_DIFF, '--range', 'a..b']).status, 2);
  assert.equal(runJson(['evaluate', '--kind', 'text', '--range', 'a..b']).status, 2);
});

test('evaluate truncates candidate previews but never hides obligations; --full expands', (t) => {
  const entries = Array.from({ length: 14 }, (_, i) => `  - {id: T-${String(i + 1).padStart(3, '0')}, status: active, text: t, rationale: r, strength: SHOULD}\n`).join('');
  const root = tree(t, { 'intent.yaml': HEADER + 'statements:\n' + entries + '  - {id: T-900, status: active, text: m, rationale: r, strength: MUST}\n' });
  const out = decode(runCli(['evaluate', '--kind', 'text', '--root', root], { input: 'hello' }).stdout);
  assert.ok(out.candidates.length <= 11);
  assert.ok(out.candidates.some(c => c.id === 'T-900'));
  assert.match(out.limits[0], /candidates: showing \d+ of 15/);
  const full = decode(runCli(['evaluate', '--kind', 'text', '--root', root, '--full'], { input: 'hello' }).stdout);
  assert.equal(full.candidates.length, 15);
  assert.ok(out.next.length > 0);
});

test('feature layers join evaluation when selected or when their selector matches', (t) => {
  const feature = 'version: 1\nlayer: feature\nnamespace: T-F\npurpose: Checkout.\napplies_to: {paths: ["src/checkout/**"]}\n' +
    'statements:\n  - {id: T-F-001, status: active, text: m, rationale: r, strength: MUST}\n';
  const root = tree(t, { 'intent.yaml': HEADER, 'intent/features/checkout.yaml': feature });
  const text = (args) => runJson(['evaluate', '--kind', 'text', '--root', root, ...args], { input: 'hi' }).json;
  assert.deepEqual(ids(text([]).obligations), []);
  assert.equal(text([]).ruleset.features.skipped[0].slug, 'checkout');
  assert.deepEqual(ids(text(['--path', 'src/checkout/a.mjs']).obligations), ['T-F-001']);
  assert.deepEqual(text(['--path', 'src/checkout/a.mjs']).ruleset.features.matched, ['checkout']);
  assert.deepEqual(ids(text(['--feature', 'checkout']).obligations), ['T-F-001']);
  assert.equal(runJson(['evaluate', '--kind', 'text', '--root', root, '--feature', 'nope'], { input: 'hi' }).status, 2);
});

test('git range evaluation resolves a local range without a shell and reports bad ranges', (t) => {
  const repo = scratch(t, 'git-');
  git(repo, ['init', '-q', '-b', 'main']);
  writeFiles(repo, { 'intent.yaml': readFileSync(join(repoRoot, 'intent.yaml')), 'src/evaluate.mjs': 'export const a = 1;\n' });
  git(repo, ['add', '-A']);
  git(repo, ['commit', '-q', '-m', 'base']);
  const base = git(repo, ['rev-parse', 'HEAD']);
  writeFiles(repo, { 'src/evaluate.mjs': 'export const a = eval("1");\n', 'src/new.mjs': 'export const b = 2;\n' });
  git(repo, ['add', '-A']);
  git(repo, ['commit', '-q', '-m', 'change']);
  const head = git(repo, ['rev-parse', 'HEAD']);

  for (const range of [`${base}..${head}`, `${base}..HEAD`, `${base.slice(0, 10)}...HEAD`]) {
    const { status, json } = runJson(['evaluate', '--kind', 'diff', '--range', range, '--root', repo]);
    assert.equal(status, 0, range);
    assert.deepEqual(json.input.paths, ['src/evaluate.mjs', 'src/new.mjs'], range);
    assert.equal(json.input.source, 'range');
    assert.deepEqual(json.criteria.map(c => c.result), ['fail'], range);
    assert.ok(ids(json.obligations).includes('STR-002'));
    verdictOk(json.verdict);
  }
  const same = runJson(['evaluate', '--kind', 'diff', '--range', 'HEAD..HEAD', '--root', repo]);
  assert.equal(same.status, 0);
  assert.equal(same.json.input.files_changed, 0);

  for (const range of ['main..HEAD', 'HEAD~1..HEAD', `${base}`, `${base}..${head}..${head}`, 'deadbeefdeadbeef..HEAD', '--output=x..HEAD', `${base};id..HEAD`]) {
    const bad = runJson(['evaluate', '--kind', 'diff', '--range', range, '--root', repo]);
    assert.equal(bad.status, 2, range);
    assert.equal(bad.json.ok, false, range);
  }
});

const CURRENT = '# keep this comment\n' + HEADER + 'statements:\n  - {id: T-001, status: active, text: Original., rationale: r, strength: SHOULD}\n';
const withExtra = CURRENT + '  - {id: T-002, status: active, text: Added., rationale: r, strength: MAY}\n';

test('guarded intent update previews, writes, no-ops and rejects unsafe candidates', (t) => {
  const root = tree(t, { 'intent.yaml': CURRENT, 'candidate.yaml': '# candidate comment\n' + withExtra.slice(CURRENT.indexOf('version')) });
  const target = join(root, 'intent.yaml');
  const args = [...['update', '--from', join(root, 'candidate.yaml'), '--root', root]];

  const preview = runJson(args);
  assert.equal(preview.status, 0);
  assert.deepEqual([preview.json.mode, preview.json.changed, preview.json.added, preview.json.removed, preview.json.modified], ['preview', true, ['T-002'], [], []]);
  assert.equal(readFileSync(target, 'utf8'), CURRENT);
  assert.match(runCli(args).stdout, /next/);

  const written = runJson([...args, '--write']);
  assert.equal(written.status, 0);
  assert.equal(written.json.mode, 'write');
  const after = readFileSync(target, 'utf8');
  assert.match(after, /^# candidate comment\n/);
  assert.match(after, /T-002/);
  assert.deepEqual(readdirSync(root).sort(), ['candidate.yaml', 'intent.yaml']);
  assert.equal(runJson(['validate', '--root', root]).status, 0);

  const again = runJson([...args, '--write']);
  assert.equal(again.status, 0);
  assert.equal(again.json.changed, false);
  assert.equal(again.json.mode, 'no-op');
  assert.equal(readFileSync(target, 'utf8'), after);
});

test('guarded intent update rejects dropped IDs, moved kinds and invalid candidates without touching the file', (t) => {
  const modified = CURRENT.replace('Original.', 'Reworded.');
  const files = {
    'intent.yaml': CURRENT,
    'dropped.yaml': HEADER,
    'moved.yaml': HEADER + 'tenets:\n  - {id: T-001, status: active, text: x, rationale: r, strength: SHOULD, prefer_over: y}\n',
    'invalid.yaml': HEADER + 'statements:\n  - {id: T-001, status: active, text: x, rationale: r, strength: nope}\n',
    'cycle.yaml': HEADER + 'statements:\n  - {id: T-001, status: active, text: x, rationale: r, strength: SHOULD, refines: [T-001]}\n',
    'feature.yaml': 'version: 1\nlayer: feature\nnamespace: T\npurpose: x\napplies_to: {keywords: [a]}\n',
    'reworded.yaml': modified,
    'dup.yaml': CURRENT + CURRENT.slice(CURRENT.indexOf('  - {id')),
  };
  const root = tree(t, files);
  const run = (name, extra = []) => runJson(['update', '--from', join(root, name), '--root', root, ...extra]);

  const dropped = run('dropped.yaml', ['--write']);
  assert.equal(dropped.status, 1);
  assert.ok(dropped.json.diagnostics.some(d => d.code === 'IV070' && d.id === 'T-001'));
  assert.ok(runJson(['update', '--from', join(root, 'dropped.yaml'), '--root', root]).status === 1);
  assert.ok(run('moved.yaml', ['--write']).json.diagnostics.some(d => d.code === 'IV071'));
  assert.ok(run('invalid.yaml', ['--write']).json.diagnostics.some(d => d.code === 'IV031'));
  assert.ok(run('cycle.yaml', ['--write']).json.diagnostics.some(d => d.code === 'IV020'));
  assert.ok(run('feature.yaml', ['--write']).json.diagnostics.some(d => d.code === 'IV072'));
  assert.ok(run('dup.yaml', ['--write']).json.diagnostics.some(d => d.code === 'IV001'));
  assert.equal(run('missing.yaml').status, 2);
  assert.equal(readFileSync(join(root, 'intent.yaml'), 'utf8'), CURRENT);

  const reworded = run('reworded.yaml');
  assert.equal(reworded.status, 0);
  assert.deepEqual(reworded.json.modified, ['T-001']);
});

test('guarded intent update refuses to replace a file that changed after it was read', (t) => {
  const root = tree(t, { 'intent.yaml': CURRENT, 'candidate.yaml': withExtra });
  const candidate = join(root, 'candidate.yaml');
  const raced = () => writeFileSync(join(root, 'intent.yaml'), CURRENT + '# raced\n');
  assert.throws(() => updateIntent(root, candidate, { write: true, today: TODAY, beforeReplace: raced }), /changed/);
  assert.equal(readFileSync(join(root, 'intent.yaml'), 'utf8'), CURRENT + '# raced\n');
  assert.deepEqual(readdirSync(root).sort(), ['candidate.yaml', 'intent.yaml']);
});
test('guarded intent update lets the owner ratify a proposed entry but not revive a retired one', (t) => {
  const proposed = HEADER + 'statements:\n  - {id: T-001, status: proposed, text: x, rationale: r, strength: SHOULD}\n';
  const retired = HEADER + 'statements:\n  - {id: T-001, status: retired, status_reason: gone, text: x, rationale: r, strength: SHOULD}\n';
  const active = proposed.replace('proposed', 'active');
  const root = tree(t, { 'intent.yaml': proposed, 'active.yaml': active, 'revive.yaml': active, 'r/intent.yaml': retired });
  assert.equal(runJson(['update', '--from', join(root, 'active.yaml'), '--root', root]).status, 0);
  const revive = runJson(['update', '--from', join(root, 'revive.yaml'), '--root', join(root, 'r')]);
  assert.equal(revive.status, 1);
  assert.ok(revive.json.diagnostics.some(d => d.code === 'IV073'));
});

test('global flags may come before or after the command', (t) => {
  const root = tree(t, { 'intent.yaml': HEADER + 'statements:\n  - {id: T-001, status: active, text: x, rationale: r, strength: MUST}\n' });
  const flagFirst = runJson(['--root', root, 'validate']);
  assert.equal(flagFirst.status, 0, flagFirst.stderr);
  assert.equal(flagFirst.json.command, 'validate');
  assert.equal(runCli(['--format', 'json', '--root', root, 'validate']).status, 0);
  assert.deepEqual(runCli(['--format', 'json', '--root', root, 'validate']).stdout, runCli(['validate', '--root', root, '--format', 'json']).stdout);

  const show = runCli(['--format', 'json', '--root', root, 'show', 'T-001']);
  assert.equal(show.status, 0, show.stderr);
  assert.equal(JSON.parse(show.stdout).id, 'T-001');
  assert.equal(JSON.parse(runCli(['--root', root, '--format=json', 'next-id', '--prefix', 'T']).stdout).id, 'T-002');

  const alone = runCli(['--root', root]);
  assert.equal(alone.status, 0, alone.stderr);
  assert.equal(decode(alone.stdout).command, 'index');
  assert.equal(decode(runCli(['--root', root, '--full']).stdout).command, 'index');
  assert.equal(JSON.parse(runCli(['--format', 'json']).stdout).command, 'index');

  assert.match(runCli(['--root', root, 'validate', '--help']).stdout, /usage: node stratosphere.mjs validate/);
  assert.match(runCli(['--root', root, '--help']).stdout, /commands/);
});

test('a command-specific flag without a command still fails loudly', (t) => {
  const root = tree(t, { 'intent.yaml': HEADER });
  for (const args of [['--kind', 'diff'], ['--prefix', 'T'], ['--root', root, '--from', 'x'], ['--root', root, 'STR-001'], ['--root', root, '--full', 'validate']]) {
    const result = runCli(args);
    assert.equal(result.status, 2, args.join(' '));
    assert.match(result.stderr, /error/);
  }
  assert.equal(runCli(['--root', root, 'bogus']).status, 2);
  assert.equal(runCli(['--root', root, '--format', 'xml', 'validate']).status, 2);
});

test('help goes through the strict parser: unknown flags and formats exit 2', () => {
  for (const args of [['help', '--typo'], ['--help', '--format', 'xml'], ['validate', '--help', '--bogus'], ['help', 'validate', '--nope'], ['help', 'nope'], ['help', 'validate', 'extra'], ['--help', '--root']]) {
    const result = runCli(args);
    assert.equal(result.status, 2, args.join(' '));
    assert.match(result.stderr, /error/, args.join(' '));
    assert.equal(result.stdout, '', args.join(' '));
  }
  assert.equal(runCli(['help']).status, 0);
  assert.equal(runCli(['help', 'validate']).status, 0);
  assert.equal(runCli(['validate', '--help', '--format', 'toon']).status, 0);
});

test('help honours --format json with one bare structured document', () => {
  const command = runJson(['validate', '--help']);
  assert.equal(command.status, 0);
  assert.equal(command.stdout.trim().split('\n').length, 1);
  assert.equal(command.json.ok, true);
  assert.equal(command.json.command, 'help');
  assert.equal(command.json.topic, 'validate');
  assert.match(command.json.usage, /node stratosphere\.mjs validate/);
  const global = runJson(['--help']);
  assert.equal(global.json.topic, null);
  assert.ok(global.json.commands.some(c => c.name === 'evaluate' && c.summary));
  assert.deepEqual(runJson(['help', 'validate']).json, command.json);
});

test('inherited object names are not commands', () => {
  for (const name of ['constructor', '__proto__', 'toString', 'hasOwnProperty']) {
    for (const args of [[name], ['help', name], ['--root', '.', name]]) {
      const result = runCli(args);
      assert.equal(result.status, 2, args.join(' '));
      assert.match(result.stderr, /unknown command/, args.join(' '));
    }
  }
});

test('only global flags may precede a command; without a command the index flags apply', (t) => {
  const root = tree(t, { 'intent.yaml': HEADER });
  for (const args of [['--full', 'index'], ['--feature', 'a', 'index'], ['--kind', 'text', 'evaluate'], ['--prefix=T', 'next-id']]) {
    const result = runCli(['--root', root, ...args]);
    assert.equal(result.status, 2, args.join(' '));
    assert.match(result.stderr, /must (come )?after the command|after the command/, args.join(' '));
  }
  assert.equal(runCli(['--root', root, '--format', 'json', 'validate']).status, 0);
  assert.equal(runCli(['--root', root, '--full']).status, 0);
  assert.equal(runCli(['index', '--root', root, '--full']).status, 0);
  assert.equal(runCli(['--root', root, 'next-id', '--prefix', 'T']).status, 0);
});

test('git range evaluation requires --root to be the repository top level and ignores ambient GIT_ variables', (t) => {
  const outer = scratch(t, 'outer-');
  git(outer, ['init', '-q', '-b', 'main']);
  const charter = readFileSync(join(repoRoot, 'intent.yaml'));
  writeFiles(outer, { 'intent.yaml': charter, 'sub/intent.yaml': charter, 'a.txt': '1\n' });
  git(outer, ['add', '-A']);
  git(outer, ['commit', '-q', '-m', 'one']);
  writeFiles(outer, { 'a.txt': '2\n' });
  git(outer, ['commit', '-q', '-am', 'two']);

  const nested = runJson(['evaluate', '--kind', 'diff', '--range', 'HEAD..HEAD', '--root', join(outer, 'sub')]);
  assert.equal(nested.status, 2);
  assert.match(nested.json.error.message, /top level|nested/);

  const plain = tree(t, { 'intent.yaml': charter });
  const notRepo = runJson(['evaluate', '--kind', 'diff', '--range', 'HEAD..HEAD', '--root', plain]);
  assert.equal(notRepo.status, 2);
  assert.match(notRepo.json.error.message, /git repository/);

  const redirected = runJson(['evaluate', '--kind', 'diff', '--range', 'HEAD..HEAD', '--root', plain], { env: { GIT_DIR: join(outer, '.git'), GIT_WORK_TREE: outer } });
  assert.equal(redirected.status, 2);
  assert.match(redirected.json.error.message, /git repository/);

  const parent = git(outer, ['rev-parse', 'HEAD~1']);
  const ok = runJson(['evaluate', '--kind', 'diff', '--range', `${parent}..HEAD`, '--root', outer], { env: { GIT_DIR: join(plain, 'nowhere'), GIT_INDEX_FILE: join(plain, 'idx') } });
  assert.equal(ok.status, 0, JSON.stringify(ok.json));
  assert.deepEqual(ok.json.input.paths, ['a.txt']);
});

test('guarded intent update never deletes a file it did not create', (t) => {
  const root = tree(t, { 'intent.yaml': CURRENT, 'candidate.yaml': withExtra, 'stray.tmp': 'precious' });
  const tempName = join(root, 'stray.tmp');
  assert.throws(() => updateIntent(root, join(root, 'candidate.yaml'), { write: true, today: TODAY, tempName }), /EEXIST|exist/);
  assert.equal(readFileSync(tempName, 'utf8'), 'precious');
  assert.equal(readFileSync(join(root, 'intent.yaml'), 'utf8'), CURRENT);
});

test('guarded intent update creates a private temp file and keeps the target mode', { skip: process.platform === 'win32' }, (t) => {
  const root = tree(t, { 'intent.yaml': CURRENT, 'candidate.yaml': withExtra });
  chmodSync(join(root, 'intent.yaml'), 0o640);
  let tempMode;
  const spy = () => {
    const temp = readdirSync(root).find(name => name.endsWith('.tmp'));
    tempMode = statSync(join(root, temp)).mode & 0o777;
  };
  updateIntent(root, join(root, 'candidate.yaml'), { write: true, today: TODAY, beforeReplace: spy });
  assert.equal(tempMode & 0o077, 0);
  assert.equal(statSync(join(root, 'intent.yaml')).mode & 0o777, 0o640);
});
