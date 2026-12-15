import { spawnSync } from 'node:child_process';
import { realpathSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { UsageError } from './diagnostics.mjs';
import { MAX_BYTES } from './tree.mjs';

const AMBIENT = /^(GIT_DIR|GIT_WORK_TREE|GIT_INDEX_FILE|GIT_OBJECT_DIRECTORY|GIT_ALTERNATE_OBJECT_DIRECTORIES|GIT_CEILING_DIRECTORIES|GIT_COMMON_DIR|GIT_NAMESPACE|GIT_PREFIX|GIT_DISCOVERY_ACROSS_FILESYSTEM|GIT_CONFIG.*|GIT_EXTERNAL_DIFF|GIT_DIFF_OPTS|GIT_PAGER|GIT_ASKPASS|GIT_REPLACE_REF_BASE|GIT_NO_REPLACE_OBJECTS|GIT_GRAFT_FILE|GIT_SHALLOW_FILE)$/i;
const ENDPOINT = /^(?:HEAD|[0-9a-f]{4,64})$/;
const RANGE = /^([^.\s]+)(\.\.\.?)([^.\s]+)$/;

function gitEnv() {
  const env = Object.fromEntries(Object.entries(process.env).filter(([key]) => !AMBIENT.test(key)));
  return { ...env, GIT_TERMINAL_PROMPT: '0', GIT_OPTIONAL_LOCKS: '0', GIT_NO_LAZY_FETCH: '1' };
}

function git(args, { cwd, input } = {}) {
  const result = spawnSync('git', args, { cwd, input, env: gitEnv(), maxBuffer: MAX_BYTES * 8, windowsHide: true });
  if (result.error) {
    throw new UsageError(result.error.code === 'ENOENT' ? 'git is not installed or not on PATH' : `git failed: ${result.error.message}`);
  }
  return result;
}

const sameDirectory = (a, b) => {
  const [x, y] = [a, b].map(path => realpathSync.native(path).replace(/[\\/]+$/, ''));
  return process.platform === 'win32' || process.platform === 'darwin' ? x.toLowerCase() === y.toLowerCase() : x === y;
};

function requireTopLevel(root) {
  const result = git(['rev-parse', '--show-toplevel'], { cwd: root });
  if (result.status !== 0) {
    throw new UsageError(`${root} is not inside a git repository`, 'run --range against the repository root, or evaluate a patch file with --file');
  }
  const top = result.stdout.toString('utf8').trim();
  if (!sameDirectory(top, root)) {
    throw new UsageError(`${root} is nested inside the git repository at ${top}; --root must be the repository top level`, 'pass --root with the top-level directory, or evaluate a patch file with --file');
  }
}
const message = result => result.stderr.toString('utf8').trim().split('\n')[0] || `exit ${result.status}`;

export function renderRange(root, range) {
  const match = RANGE.exec(range);
  if (!match || !ENDPOINT.test(match[1]) || !ENDPOINT.test(match[3])) {
    throw new UsageError(`invalid range ${JSON.stringify(range)}`, 'use A..B or A...B where each side is HEAD or a hex commit ID');
  }
  const [, left, dots, right] = match;
  requireTopLevel(root);
  const resolved = [left, right].map(endpoint => {
    const result = git(['rev-parse', '--verify', '--quiet', `${endpoint}^{commit}`], { cwd: root });
    if (result.status !== 0) throw new UsageError(`cannot resolve ${endpoint} to a commit in ${root}`, message(result));
    const sha = result.stdout.toString('utf8').trim();
    if (endpoint !== 'HEAD' && !sha.startsWith(endpoint.toLowerCase())) {
      throw new UsageError(`${endpoint} is not a commit ID`, 'use HEAD or a hex commit ID');
    }
    return sha;
  });
  const diff = git([
    'diff', '--no-ext-diff', '--no-textconv', '--no-color', '--no-renames',
    '--src-prefix=a/', '--dst-prefix=b/', `${resolved[0]}${dots}${resolved[1]}`, '--',
  ], { cwd: root });
  if (diff.status !== 0) throw new UsageError(`git diff failed for ${range}`, message(diff));
  if (diff.stdout.length > MAX_BYTES) throw new UsageError(`range ${range} produces a diff over the ${MAX_BYTES} byte limit`);
  return diff.stdout;
}

export function parseNumstat(output) {
  const fields = output.split('\0');
  fields.pop();
  const rows = [];
  for (let i = 0; i < fields.length; i += 1) {
    const first = fields[i].indexOf('\t');
    const second = fields[i].indexOf('\t', first + 1);
    const row = { added: fields[i].slice(0, first), removed: fields[i].slice(first + 1, second), path: fields[i].slice(second + 1) };
    if (row.path === '') i += 2;
    rows.push(row);
  }
  return rows;
}
// Run outside any work tree so git apply does not filter paths by the current subdirectory.
export function numstatPaths(patchBytes) {
  const result = git(['apply', '--numstat', '-z', '--whitespace=nowarn', '-'], { cwd: tmpdir(), input: patchBytes });
  if (result.status !== 0) throw new UsageError('the patch is malformed', message(result));
  const paths = [];
  for (const { added, removed, path } of parseNumstat(result.stdout.toString('utf8'))) {
    if (added === '-' && removed === '-') throw new UsageError('binary patches are not supported');
    if (path === '') throw new UsageError('rename and copy patches are not supported', 'render renames as delete and add');
    paths.push(path);
  }
  return paths;
}