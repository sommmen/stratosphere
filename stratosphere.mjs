#!/usr/bin/env node
import { run } from './src/cli.mjs';
import { readStdinBounded } from './src/input.mjs';

process.exitCode = run(process.argv.slice(2), {
  cwd: process.cwd(),
  readStdin: () => (process.stdin.isTTY ? Buffer.alloc(0) : readStdinBounded()),
  stdout: text => process.stdout.write(text),
  stderr: text => process.stderr.write(text),
});
