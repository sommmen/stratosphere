import { closeSync, fstatSync, openSync, readSync } from 'node:fs';
import { UsageError } from './diagnostics.mjs';

export const MAX_BYTES = 1024 * 1024;
const CHUNK = 64 * 1024;

export function readBoundedFrom(readInto, label) {
  const chunks = [];
  let total = 0;
  for (;;) {
    const buffer = Buffer.allocUnsafe(Math.min(CHUNK, MAX_BYTES + 1 - total));
    let count;
    try {
      count = readInto(buffer);
    } catch (error) {
      if (error.code === 'EOF') break;
      if (error.code === 'EAGAIN') {
        Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 10);
        continue;
      }
      throw new UsageError(`cannot read ${label}: ${error.code ?? error.message}`);
    }
    if (count === 0) break;
    total += count;
    if (total > MAX_BYTES) throw new UsageError(`${label} exceeds the ${MAX_BYTES} byte limit`);
    chunks.push(buffer.subarray(0, count));
  }
  return Buffer.concat(chunks, total);
}

export function readFileBounded(path, label = path) {
  let fd;
  try {
    fd = openSync(path, 'r');
  } catch (error) {
    throw new UsageError(`cannot read ${label}: ${error.code ?? error.message}`);
  }
  try {
    if (!fstatSync(fd).isFile()) throw new UsageError(`${label} must be a regular file`);
    return readBoundedFrom(buffer => readSync(fd, buffer, 0, buffer.length, null), label);
  } finally {
    closeSync(fd);
  }
}

export function readStdinBounded() {
  return readBoundedFrom(buffer => readSync(0, buffer, 0, buffer.length, null), 'stdin');
}