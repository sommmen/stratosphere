import { UsageError } from './diagnostics.mjs';
import { numstatPaths } from './git.mjs';

const UNSUPPORTED = [
  [/^(diff --cc|diff --combined) /, 'combined diffs are not supported'],
  [/^(rename|copy) (from|to) /, 'rename and copy patches are not supported'],
  [/^(similarity|dissimilarity) index /, 'rename and copy patches are not supported'],
  [/^(Binary files |GIT binary patch)/, 'binary patches are not supported'],
];
const HEADER_LINE = /^(index |new file mode |deleted file mode |old mode |new mode |\+\+\+ )/;
const HUNK = /^@@ -\d+(?:,(\d+))? \+\d+(?:,(\d+))? @@/;

export function parsePatch(text, bytes) {
  if (text.length === 0) return { files: [], added: [], removed: [] };
  const lines = text.split('\n');
  if (lines.at(-1) === '') lines.pop();
  const sections = [];
  let current;
  let sawOld = false;
  let oldLeft = 0;
  let newLeft = 0;
  let run;
  const open = () => {
    current = { added: [], removed: [], runs: [], hunks: 0 };
    sections.push(current);
    sawOld = false;
    run = undefined;
  };
  lines.forEach((line, index) => {
    const fail = reason => new UsageError(`line ${index + 1}: ${reason}`);
    if (oldLeft > 0 || newLeft > 0) {
      const lead = line[0];
      if (lead === '\\') return;
      if (lead === '+') newLeft -= 1;
      else if (lead === '-') oldLeft -= 1;
      else if (lead === ' ' || line === '') { oldLeft -= 1; newLeft -= 1; }
      else throw fail('malformed hunk body');
      if (oldLeft < 0 || newLeft < 0) throw fail('hunk longer than its header');
      if (lead === '+') {
        current.added.push(line.slice(1));
        if (!run) { run = []; current.runs.push(run); }
        run.push(line.slice(1));
      } else {
        run = undefined;
        if (lead === '-') current.removed.push(line.slice(1));
      }
      return;
    }
    run = undefined;
    if (line.startsWith('\\')) return;
    for (const [pattern, reason] of UNSUPPORTED) if (pattern.test(line)) throw fail(reason);
    if (line.startsWith('diff --git ')) return open();
    if (line.startsWith('--- ')) {
      if (!current || sawOld || current.hunks) open();
      sawOld = true;
      return;
    }
    const hunk = HUNK.exec(line);
    if (hunk) {
      if (!current) throw fail('hunk before any file header');
      current.hunks += 1;
      oldLeft = Number(hunk[1] ?? 1);
      newLeft = Number(hunk[2] ?? 1);
      return;
    }
    if (current && !HEADER_LINE.test(line)) throw fail('unexpected line outside a hunk (payload beyond the declared hunk size?)');
  });
  if (oldLeft > 0 || newLeft > 0) throw new UsageError('the patch ends inside a hunk');
  const paths = numstatPaths(bytes);
  if (sections.length !== paths.length) throw new UsageError('the patch file sections could not be matched to paths');
  const files = paths.map((path, i) => ({ path, added: sections[i].added, removed: sections[i].removed, runs: sections[i].runs }));
  return {
    files,
    added: files.flatMap(f => f.added.map(line => ({ path: f.path, line }))),
    removed: files.flatMap(f => f.removed.map(line => ({ path: f.path, line }))),
  };
}
