import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { parse } from 'yaml';
import { repoRoot } from './helpers.mjs';

const workflow = parse(readFileSync(join(repoRoot, '.github', 'workflows', 'ci.yml'), 'utf8'));
const rollup = workflow.jobs.ci.steps.find(step => step.run).run;
const candidates = process.platform === 'win32'
  ? [join(process.env.ProgramFiles ?? 'C:\\Program Files', 'Git', 'bin', 'bash.exe'), 'bash']
  : ['bash'];
const bash = candidates.find(candidate => spawnSync(candidate, ['--version'], { encoding: 'utf8' }).status === 0);

const runRollup = (event, results) => {
  const assignments = Object.entries({ EVENT_NAME: event, BUILD: results.build, WORKFLOW_LINT: results.lint, REVIEW_THREADS: results.threads })
    .map(([key, value]) => `${key}='${value}'`).join('\n');
  return spawnSync(bash, [], { input: `${assignments}\n${rollup}\n`, encoding: 'utf8' }).status;
};
test('the ci rollup passes the event name to its script', () => {
  assert.equal(workflow.jobs.ci.steps.find(step => step.run).env.EVENT_NAME, '${{ github.event_name }}');
});

test('the ci rollup requires review-threads success on pull requests and allows a skip elsewhere', { skip: bash === undefined && 'bash is not available' }, () => {
  const ok = { build: 'success', lint: 'success' };
  assert.equal(runRollup('pull_request', { ...ok, threads: 'success' }), 0);
  assert.equal(runRollup('pull_request', { ...ok, threads: 'skipped' }), 1);
  assert.equal(runRollup('pull_request', { ...ok, threads: 'failure' }), 1);
  assert.equal(runRollup('push', { ...ok, threads: 'skipped' }), 0);
  assert.equal(runRollup('merge_group', { ...ok, threads: 'skipped' }), 0);
  assert.equal(runRollup('push', { ...ok, threads: 'failure' }), 1);
  assert.equal(runRollup('push', { build: 'failure', lint: 'success', threads: 'skipped' }), 1);
  assert.equal(runRollup('push', { build: 'success', lint: 'skipped', threads: 'skipped' }), 1);
});
