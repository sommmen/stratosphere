# Intent format (v1)

Intent is YAML 1.2 that stays inside the JSON data model. `schema/intent.schema.json` (JSON Schema Draft 2020-12, closed objects, no remote references) describes it, and `node stratosphere.mjs validate` adds the rules a schema cannot express. Files are UTF-8, at most 1 MiB.

## Files and layers

| File | `layer` | Notes |
|---|---|---|
| `intent.yaml` | `repository` | Required root. May set `parent` and `addition_scope`. |
| `intent/features/<slug>.yaml` | `feature` | Optional. Slug is lowercase kebab-case. Requires `applies_to`. |
| any repo-relative path | `organization` | Optional trusted snapshot named by the root's `parent`. |

A feature inherits the root and the organization. A document can reference its own entries and its ancestors' entries, never a descendant's. A root without `parent` is standalone.

```yaml
parent:
  path: intent/organization.yaml
  sha256: "<64 lowercase hex digits of the exact file bytes>"
```

Quote the digest: an unquoted all-digit value is read as a number. The CLI hashes the exact bytes before parsing and fails (`IV040`) when the file is missing, outside the repository (absolute, `..` or a symlink escape), not an `organization` document, or no longer matches the pin. Store snapshots with LF line endings and update the pin deliberately after reviewing a change: `Get-FileHash -Algorithm SHA256 <file>` or `sha256sum <file>`.

## Strict YAML

Rejected as `IV030`: a `%YAML` directive other than 1.2, duplicate keys, anchors, aliases, explicit tags, merge keys (`<<`), non-string keys, more than one document, invalid UTF-8 and syntax errors.

## Document fields

Required: `version: 1`, `layer`, `namespace` (uppercase segments such as `STR` or `ORG-CHK`), `purpose` (one or two sentences). Optional: `addition_scope: open|closed` (root only, default `open`; `closed` means an addition must serve a documented goal, while fixing a regression of documented behaviour needs none), `parent` (root only), `applies_to` (feature only, required there).

## Entries

IDs are `<NAMESPACE>-<number>`: the number has at least three digits and is not zero (`T-000` is invalid). IDs are unique across every section and layer, never renumbered or reused. The namespace part must equal the document's namespace exactly, so namespace `T` does not accept `T-A-001` (that belongs to namespace `T-A`). `next-id` uses the same parser and arbitrary-precision arithmetic.

| Section | Required | Optional |
|---|---|---|
| `statements` | `id`, `status` (`active\|proposed\|retired\|superseded`), `text`, `rationale`, `strength` (`MUST\|MUST NOT\|SHOULD\|SHOULD NOT\|MAY`) | `applies_to`, `refines`, `status_reason`, `supersedes` |
| `tenets` | as statements, `strength` only `SHOULD\|SHOULD NOT`, plus `prefer_over` | same |
| `non_goals` | `id`, `status`, `text`, `rationale`, `redirect` | `applies_to`, `revisit_if`, `status_reason`, `supersedes` |
| `decisions` | `id`, `status` (`proposed\|accepted\|retired\|superseded`), `date`, `outcome` (`accept\|decline\|park`), `text`, `rationale`, `revisit_if`, `cites` | `evidence` (observation IDs), `status_reason`, `supersedes` |
| `observations` | `id`, `status` (`recorded\|retired\|superseded`), `date`, `text` | `cites`, `status_reason`, `supersedes` |
| `exceptions` | `id`, `status` (`proposed\|accepted\|retired\|superseded`), `exception_to`, `applies_to`, `condition`, `allows`, `rationale`, `revisit_if` | `expires_on` (UTC date, exclusive), `status_reason`, `supersedes` |
| `criteria` | `id`, `status`, `validates`, `text` | `check: {kind: forbid_literal, literal: <non-empty string>}`, `status_reason`, `supersedes` |

Use `MUST` and `MUST NOT` only for harm or interoperability and explain the stakes in `rationale`. Tenet order breaks soft ties inside a layer. Dates are ISO `YYYY-MM-DD` strings (quote them).

### Selectors

```yaml
applies_to:
  kinds: [diff, issue, text]   # optional
  paths: ["src/**"]            # optional, case-sensitive, `/` separated; `*` stays in a segment, `**` crosses segments
  keywords: [hosted model]     # optional, case-insensitive literals
```

Absent selector means "all". `kinds` restricts first; then, when `paths` or `keywords` are given, any path hit or keyword hit matches. Lists must be non-empty; absolute or `..` globs are rejected (`IV006`). For diffs, keywords are searched in added and removed payload lines only (never headers or context). A feature selector gates all its entries unless the feature is chosen with `--feature`; entry selectors still apply. Selectors are hints for the judge, not proof of relevance.

### Lifecycle rules

`supersedes` names one same-kind, same-document entry whose status is `superseded` and that has no other successor. `retired` needs `status_reason`. An `active` entry must not refine an inactive one. `MAY` must not refine a `MUST`/`MUST NOT`, directly or transitively. An accepted exception must target an active statement or tenet, an exception to a `MUST`/`MUST NOT` lives in the target's document, and an accepted exception is stale on or after `expires_on`. `proposed` and historical exceptions grant nothing.

### Criteria

Only `active` criteria on matched, active targets run. Without `check` the result is `manual`. `forbid_literal` is a case-sensitive substring test. For issue and text it searches the whole normalized body (LF line endings), so a multiline literal works. For a diff it searches each run of consecutive added lines in one file, joined with `\n`; a context line, a removed line or a hunk boundary ends the run, so a literal cannot span them. The result is `n/a` when a diff adds nothing. Evidence quotes at most 120 characters. Criteria never run code.

## Diagnostics

Every diagnostic has `code`, `severity` (`error`), `file`, optional `pointer` (JSON Pointer) and `id`, and `message`. The "today" used for expiry is the UTC date, overridable with `STRATOSPHERE_TODAY=YYYY-MM-DD` for reproducible runs.

| Code | Meaning |
|---|---|
| `IV001` | Duplicate ID |
| `IV002` | ID namespace is not exactly the document namespace |
| `IV004` | Unknown or not-visible reference (`refines`, `cites`, `evidence`, `validates`, `exception_to`, `supersedes`) |
| `IV005` | Reference points at the wrong kind of entry |
| `IV006` | Invalid selector (absolute, traversal or blank glob/keyword) |
| `IV015` | `MAY` refines a `MUST`/`MUST NOT` |
| `IV020` | Refinement cycle |
| `IV021` | Invalid supersession (target not `superseded`, other kind, second successor, cycle) |
| `IV022` | `retired` without `status_reason` |
| `IV023` | Active entry refines an inactive one |
| `IV030` | Parse error or forbidden YAML feature |
| `IV031` | Schema violation |
| `IV040` | Parent pin problem (missing, escaping, wrong layer, hash mismatch) |
| `IV051` | Scope or layer problem (feature file with another layer, bad slug, root not `repository`, symlink escape) |
| `IV060` | Invalid date |
| `IV061` | Accepted exception targets inactive intent |
| `IV062` | Accepted exception expired |
| `IV063` | Accepted exception to a mandatory entry lives outside the target's document |
| `IV070` | `update` would drop an ID |
| `IV071` | `update` would move an ID to another kind |
| `IV072` | `update` would change the layer or the parent pin |
| `IV073` | `update` would revive a retired or superseded entry |

## Verdict schema

`schema/verdict.schema.json` describes the judge's closed, versioned output: `fingerprint`, `proposal_kind`, `admissibility`, `fit`, `disposition`, `rationale`, `findings`, `human_review_required` and a `redirect` (required for `good-but-foreign`). `evaluate` emits a pending template (`undecided`, `unknown`, `needs-decision`) under `verdict`. See `skills/stratosphere/references/judging.md`.
