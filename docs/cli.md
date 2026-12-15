# CLI reference

```
node stratosphere.mjs [command] [options]
```

Requires Node 24+ and a frozen install (`pnpm install --frozen-lockfile`). One checkout can serve many repositories through `--root`. The CLI makes no network or model calls and never prompts.

## Global behaviour

- `--root DIR` repository to read (default: current directory). `--format toon|json` (default `toon`). `--help` per command, which does not read intent. Help goes through the same strict parser as every command, so an unknown flag, command or format together with `--help` or `help` exits 2. With `--format json`, help is one bare JSON document (`command: help`, `topic`, `usage`, `options`, and `commands` for the global help).
- Global flags (`--root`, `--format`, `--help`) may come before or after the command: `--root DIR validate` and `validate --root DIR` are the same. The command is the first token that is not a flag or a flag's value. Only global flags may precede it. A command-specific flag before the command (`--full index`, `--kind text evaluate`) or with no command at all (`--kind diff`) is rejected with exit 2 and a message naming the flag; put command-specific flags after the command. Command names are matched exactly (own properties only), so `constructor` and `__proto__` are unknown commands.
- No arguments, or only global flags (`--root DIR`, `--format json`), runs `index` and shows live data.
- TOON output ends with `next` hints and states limits (`limits`) and empty states (`0 results`). `--format json` prints exactly one bare JSON document, with no hints or prose, errors included.
- Lists preview at 10 rows and 160 characters; `--full` expands. Mandatory obligations, their IDs and failed criteria are never hidden.
- Unknown commands, flags, formats or missing values fail with exit 2 and a structured error: TOON mode prints `error:`/`hint:` on stderr, JSON mode prints `{"ok":false,"error":{"code","message","hint?"}}` on stdout.
- Exit codes: `0` success (also for reports with failed criteria), `1` invalid intent (diagnostics are printed), `2` usage, input or operational error.
- Inputs are limited to 1 MiB each, read with a bound of 1 MiB plus one byte, so an oversized file or stdin stream is rejected without being read in full. `--file` and the intent files must be regular files; a failing stdin read is an exit 2 error, never empty input. Paths in output use `/`. `STRATOSPHERE_TODAY=YYYY-MM-DD` fixes the UTC date used for exception expiry.

## Commands

### `index [--feature SLUG]... [--full]`

Purpose, namespace, `addition_scope`, pin, selected layers, counts (active entries, mandatory obligations, decisions, observations, exceptions, criteria, proposed), mandatory obligations with source and accepted exception IDs, then active statements, ordered tenets and non-goals. It selects layers only; it filters nothing by proposal.

### `show ID`

The full entry, layer and source file, refinement ancestry, outgoing references and incoming references (including exceptions and criteria). Unknown ID is exit 2.

### `validate`

YAML, schema and semantic checks across every layer and every feature file. Output `{ok, command, files, diagnostics}`; exit 1 when any diagnostic exists. Codes: `docs/format.md`.

### `next-id --prefix NAMESPACE`

The next free ID, one past the highest number in that namespace including retired and superseded entries (`NS-001` when none). Nothing is reserved.

### `update --from FILE [--write]`

Preview (default) or replace the root `intent.yaml` with a candidate. The candidate is validated together with the existing layers. It is rejected when it drops an ID (`IV070`), moves an ID between kinds (`IV071`), changes the layer or parent pin (`IV072`), revives a retired or superseded entry (`IV073`), or fails validation. Meaning changes to a live entry in place produce a warning; supersede instead. The report lists `added`, `modified`, `removed` and `warnings`, with `mode` `preview`, `write` or `no-op` (byte-identical candidate). `--write` rechecks the current bytes, writes a sibling temp file and renames it over `intent.yaml`; the candidate's comments are kept and the temp file is removed. There is no protection against concurrent writers beyond that recheck. Feature files and the pin are edited directly and checked with `validate`.

### `evaluate --kind diff|issue|text`

| Input | Flags |
|---|---|
| diff patch | `--file FILE` (standard Git patch). Git must be installed: paths come from `git apply --numstat`, and the patch is never applied. Payload lines beyond a hunk's declared size, truncated hunks and other malformed input are exit 2. |
| diff range | `--range A..B` or `A...B` where each side is `HEAD` or a hex commit ID, resolved in `--root` (which must be the top level of its Git repository; a non-repository or a nested directory is exit 2, and ambient `GIT_DIR`, `GIT_WORK_TREE`, `GIT_INDEX_FILE` and similar variables are ignored) with `git diff --no-ext-diff --no-textconv --no-color --no-renames`. Renames appear as delete plus add. |
| issue | `--file FILE` Markdown body, optional repeatable `--path P` for context. No remote lookup. |
| text | `--file FILE` or piped stdin, optional repeatable `--path P`. |

Binary, combined, rename-only and copy patches, malformed patches, empty text and oversized input are exit 2; a zero-byte diff is a valid empty proposal. `--feature SLUG` (repeatable) adds feature layers; a feature whose `applies_to` matches the proposal joins automatically, and skipped features are listed.

The report (`status: unjudged`) contains `input` (kind, source, size, `fingerprint`, paths, line counts), `ruleset` (layers with SHA-256, features), `counts`, `obligations` (active MUST/MUST NOT whose selector matched, with candidate accepted exception IDs), `candidates` (all matched active statements, tenets and non-goals with reasons), `criteria` (`manual|pass|fail|n/a` with minimal evidence), `limitations`, a `rubric` pointer and a pending `verdict` template conforming to `schema/verdict.schema.json`. The CLI does not decide: judging, exception verification and approval belong to the caller's agent and a human. Reports are deterministic: the same inputs produce the same bytes.

## AXI mapping

| Principle | Status |
|---|---|
| Token-efficient output | TOON by default via the official encoder |
| Minimal schemas, truncation, aggregates | Compact rows, 10-row/160-char previews, `--full`, `counts` |
| Definitive empty states | `0 results` |
| Structured errors and exit codes | Stable codes, exit 0/1/2, no prompts, unknown flags fail |
| Ambient context | Not applicable: the skill is opt-in, no hooks or background process |
| Content first, contextual disclosure, consistent help | No-arg index, `next` hints in TOON only, per-command `--help` |
