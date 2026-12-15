import { test } from 'node:test';
import assert from 'node:assert/strict';
import { join } from 'node:path';
import { parseNumstat } from '../src/git.mjs';
import { HEADER, runJson, tree } from './helpers.mjs';

const FILE_HEADER = 'diff --git a/src/x.mjs b/src/x.mjs\n--- a/src/x.mjs\n+++ b/src/x.mjs\n';
const patch = (...lines) => `${FILE_HEADER}${lines.join('\n')}\n`;
const criterionTree = (t, literal) => tree(t, {
  'intent.yaml': `${HEADER}statements:\n  - {id: T-001, status: active, text: x, rationale: r, strength: MUST}\n` +
    `criteria:\n  - id: T-002\n    status: active\n    validates: T-001\n    text: guard\n    check:\n      kind: forbid_literal\n      literal: ${JSON.stringify(literal)}\n`,
});
const evaluateDiff = (t, root, text) => {
  const dir = tree(t, { 'p.diff': text });
  return runJson(['evaluate', '--kind', 'diff', '--file', join(dir, 'p.diff'), '--root', root]);
};

test('numstat parsing keeps tabs inside file names', () => {
  assert.deepEqual(parseNumstat('1\t2\tdir/a\tb.txt\0-\t-\tbin.png\0'), [
    { added: '1', removed: '2', path: 'dir/a\tb.txt' },
    { added: '-', removed: '-', path: 'bin.png' },
  ]);
  assert.deepEqual(parseNumstat('0\t0\t\0old\0new\0'), [{ added: '0', removed: '0', path: '' }]);
});

test('a patch for a file name containing a tab keeps the whole path', (t) => {
  const root = criterionTree(t, 'never');
  const text = 'diff --git "a/a\\tb.txt" "b/a\\tb.txt"\nnew file mode 100644\n--- /dev/null\n+++ "b/a\\tb.txt"\n@@ -0,0 +1 @@\n+x\n';
  const { status, json } = evaluateDiff(t, root, text);
  assert.equal(status, 0, JSON.stringify(json));
  assert.deepEqual(json.input.paths, ['a\tb.txt']);
});

test('patch parsing rejects payload beyond the declared hunk and truncated hunks', (t) => {
  const root = criterionTree(t, 'never');
  const cases = {
    extraAdded: patch('@@ -1 +1 @@', '-x', '+y', '+z'),
    extraContext: patch('@@ -1 +1 @@', '-x', '+y', ' w'),
    extraRemoved: patch('@@ -1 +1 @@', '-x', '+y', '-w'),
    extraBetweenFiles: patch('@@ -1 +1 @@', '-x', '+y', '+z') + patch('@@ -1 +1 @@', '-a', '+b'),
    truncatedAtEnd: patch('@@ -1,2 +1,2 @@', '-x', '+y'),
    truncatedBeforeNextFile: patch('@@ -1,2 +1,2 @@', '-x', '+y') + patch('@@ -1 +1 @@', '-a', '+b'),
  };
  for (const [name, text] of Object.entries(cases)) {
    const result = evaluateDiff(t, root, text);
    assert.equal(result.status, 2, name);
    assert.equal(result.json.error.code, 'usage', name);
  }
  assert.equal(evaluateDiff(t, root, patch('@@ -1 +1 @@', '-x', '+y')).status, 0);
  assert.equal(evaluateDiff(t, root, patch('@@ -1 +1 @@', '-x', '+y', '\\ No newline at end of file')).status, 0);
});

test('forbid_literal finds a multiline literal in issue and text bodies', (t) => {
  const root = criterionTree(t, 'danger(\nnow)');
  const hit = runJson(['evaluate', '--kind', 'text', '--root', root], { input: 'before\r\ndanger(\r\nnow)\r\nafter\r\n' }).json;
  assert.equal(hit.criteria[0].result, 'fail');
  assert.match(hit.criteria[0].evidence, /line 2/);
  assert.ok(hit.criteria[0].evidence.length < 200);
  const miss = runJson(['evaluate', '--kind', 'text', '--root', root], { input: 'danger(\nlater\nnow)' }).json;
  assert.equal(miss.criteria[0].result, 'pass');
});

test('forbid_literal spans consecutive added lines of one file, not context or removed lines', (t) => {
  const root = criterionTree(t, 'danger(\nnow)');
  const consecutive = evaluateDiff(t, root, patch('@@ -0,0 +1,2 @@', '+danger(', '+now)'));
  assert.equal(consecutive.json.criteria[0].result, 'fail');
  assert.match(consecutive.json.criteria[0].evidence, /^src\/x\.mjs: /);
  const split = evaluateDiff(t, root, patch('@@ -1,2 +1,4 @@', '+danger(', ' context', '+now)', ' tail'));
  assert.equal(split.json.criteria[0].result, 'pass');
  const removedBetween = evaluateDiff(t, root, patch('@@ -1,2 +1,3 @@', '+danger(', '-old', '+now)', ' tail'));
  assert.equal(removedBetween.status, 0);
  assert.equal(removedBetween.json.criteria[0].result, 'pass');
});

test('the fingerprint distinguishes path lists that only differ by separators', (t) => {
  const root = criterionTree(t, 'never');
  const run = paths => runJson(['evaluate', '--kind', 'text', '--root', root, ...paths.flatMap(p => ['--path', p])], { input: 'same body' }).json.input.fingerprint;
  assert.notEqual(run(['a', 'b']), run(['a\nb']));
  assert.equal(run(['b', 'a']), run(['a', 'b']));
});
