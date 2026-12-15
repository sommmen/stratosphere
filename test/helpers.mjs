import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { spawnSync } from 'node:child_process';

export const repoRoot = fileURLToPath(new URL('..', import.meta.url));
export const cliPath = join(repoRoot, 'stratosphere.mjs');
export const fixtures = join(repoRoot, 'test', 'fixtures');
export const TODAY = '2026-06-15';

export const HEADER = 'version: 1\nlayer: repository\nnamespace: T\npurpose: Test charter.\n';

export function scratch(t, prefix = 'tree-') {
  const base = join(repoRoot, '.scratch');
  mkdirSync(base, { recursive: true });
  const dir = mkdtempSync(join(base, prefix));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  return dir;
}

export function writeFiles(dir, files) {
  for (const [name, content] of Object.entries(files)) {
    const target = join(dir, ...name.split('/'));
    mkdirSync(dirname(target), { recursive: true });
    writeFileSync(target, content);
  }
  return dir;
}

export function tree(t, files) {
  return writeFiles(scratch(t), files);
}

export function runCli(args, { cwd = repoRoot, input, env = {} } = {}) {
  const result = spawnSync(process.execPath, [cliPath, ...args], {
    cwd,
    input,
    encoding: 'utf8',
    env: { ...process.env, STRATOSPHERE_TODAY: TODAY, ...env },
  });
  return { status: result.status, stdout: result.stdout, stderr: result.stderr };
}

export function runJson(args, options) {
  const result = runCli([...args, '--format', 'json'], options);
  return { ...result, json: JSON.parse(result.stdout) };
}

export function git(dir, args) {
  const result = spawnSync('git', ['-c', 'commit.gpgsign=false', '-c', 'core.autocrlf=false', ...args], {
    cwd: dir,
    encoding: 'utf8',
    env: {
      ...process.env,
      GIT_AUTHOR_NAME: 'Test', GIT_AUTHOR_EMAIL: 'test@example.com',
      GIT_COMMITTER_NAME: 'Test', GIT_COMMITTER_EMAIL: 'test@example.com',
      GIT_CONFIG_NOSYSTEM: '1',
    },
  });
  if (result.status !== 0) throw new Error(`git ${args.join(' ')} failed: ${result.stderr}`);
  return result.stdout.trim();
}
