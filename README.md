# stratosphere

Strategic intent as YAML: validate it, check proposals against it, cite it by ID.

A prose charter or an ADR folder cannot be queried, so agents and reviewers paraphrase it and drift. Stratosphere keeps direction in `intent.yaml` as typed entries with stable IDs (`STR-002`), MUST/SHOULD strength, scopes, exceptions and checkable criteria. A small CLI validates the files and matches a diff, git range, issue or free text against them. It reports which obligations apply and which built-in criteria pass or fail. An agent you already trust then judges semantic fit with the bundled skill. The CLI never calls a model and never approves anything.

**Status:** v0, unreleased and not published to any registry. The CLI, schemas and skill may change before a first release. Run it from a checkout.

## Quickstart

Requires Node.js 24+, pnpm 12 and Git (see [Requirements](#requirements)).

```shell
git clone https://github.com/sommmen/stratosphere.git
cd stratosphere
pnpm install --frozen-lockfile
node stratosphere.mjs
node stratosphere.mjs validate
node stratosphere.mjs evaluate --kind diff --file test/fixtures/sample.diff
```

`node stratosphere.mjs` (no arguments) prints the live index of this repository's own charter, abbreviated here:

```text
ok: true
command: index
purpose: Make repository direction inspectable and testable without transferring proposal content or authority.
namespace: STR
addition_scope: closed
counts:
  active_entries: 6
  mandatory: 2
obligations[2]{id,strength,text,source,exceptions}:
  STR-001,MUST,Machine-readable results MUST remain a standalone JSON document when requested.,intent.yaml,"-"
  STR-002,MUST NOT,Proposal text MUST NOT be executed as code.,intent.yaml,"-"
...
```

`validate` ends with `diagnostics: 0 results` and exits 0. `evaluate` on the sample patch (it changes `src/evaluate.mjs`) lists both obligations and the guard criterion, abbreviated:

```text
status: unjudged
counts:
  obligations: 2
  criteria_failed: 0
obligations[2]{id,kind,strength,text,source,reasons,exceptions}:
  STR-001,statement,MUST,...,unscoped,"-"
  STR-002,statement,MUST NOT,...,path src/evaluate.mjs matches src/**,"-"
criteria[1]{id,validates,result,evidence}:
  STR-007,STR-002,pass,"no run of added lines contains \"eval(\""
verdict:
  disposition: needs-decision
  human_review_required: true
```

The `verdict` block is a pending template for the judge to fill in. Add `--format json` to any command for one bare JSON document.

## Use it on another repository

1. Keep one tool checkout (the quickstart above). It serves any number of repositories.
2. Add an `intent.yaml` to the target repository (see [Format](#format)).
3. Point the CLI at it with `--root`:

   ```shell
   node <tool-checkout>/stratosphere.mjs --root <repo> validate
   node <tool-checkout>/stratosphere.mjs --root <repo> evaluate --kind diff --range <base-sha>..HEAD
   ```

   Range endpoints are `HEAD` or hex commit IDs, not branch names.

4. Install the skill so your agent can judge and maintain intent:

   ```shell
   pnpm dlx skills add sommmen/stratosphere --skill stratosphere
   ```

   Use `--list` to preview. The skill does not install the CLI or grant any authority; it expects the checkout from step 1.

## Format

```yaml
version: 1
layer: repository
namespace: EX
purpose: Review local change proposals against an explicit charter.
addition_scope: closed
statements:
  - id: EX-001
    status: active
    text: Machine-readable results MUST remain a standalone JSON document.
    rationale: Mixing logs with results breaks consumers.
    strength: MUST
non_goals:
  - id: EX-002
    status: active
    text: Hosted model calls are outside this project's scope.
    rationale: The caller owns what is shared with a model.
    redirect: Use the review bundle with an agent you already trust.
    applies_to:
      keywords: [hosted model]
```

Layers are a root `intent.yaml`, optional feature files under `intent/features/`, and an optional organization snapshot pinned by SHA-256. [`docs/format.md`](docs/format.md) has every section, the selector rules and the diagnostic codes; the schemas are [`schema/intent.schema.json`](schema/intent.schema.json) and [`schema/verdict.schema.json`](schema/verdict.schema.json). This repository's own charter is [`intent.yaml`](intent.yaml).

## Commands

| Command | Purpose |
|---|---|
| `node stratosphere.mjs` or `index` | Live index: purpose, layers, mandatory obligations, active entries |
| `show ID` | One entry with source, refinement ancestry and references |
| `validate` | YAML, schema and semantic checks; exit 1 when the intent is invalid |
| `next-id --prefix NS` | Suggest the next free ID (reserves nothing) |
| `update --from FILE [--write]` | Preview or apply a validated replacement of the root `intent.yaml`; never drops an ID |
| `evaluate --kind diff\|issue\|text` | Match a diff (`--file` or `--range A..B`), issue body or text and report obligations, criteria and a pending verdict |

Exit codes: 0 success, 1 invalid intent, 2 usage or operational error. Full contract: [`docs/cli.md`](docs/cli.md).

## AXI

The CLI follows the [AXI](https://axi.md/) principles for agent-facing tools.

| # | Principle | Status |
|---|---|---|
| 1 | Token-efficient output | Applied: TOON by default via the official encoder |
| 2 | Minimal default schemas | Applied: compact rows with a few fields |
| 3 | Content truncation | Applied: 10-row and 160-character previews, `--full` expands, mandatory IDs and failed criteria never hidden |
| 4 | Pre-computed aggregates | Applied: `counts` in `index` and `evaluate` |
| 5 | Definitive empty states | Applied: explicit `0 results` |
| 6 | Structured errors and exit codes | Applied: stable codes, exit 0/1/2, no prompts, unknown flags fail |
| 7 | Ambient context | n/a: no hooks or background process; the skill is opt-in |
| 8 | Content first | Applied: no arguments shows the live index |
| 9 | Contextual disclosure | Applied: TOON output ends with next-step hints, JSON carries none |
| 10 | Consistent help | Applied: concise `--help` per subcommand |

## Requirements

- Node.js 24 or newer (`engines.node` in `package.json`).
- pnpm 12.28.0, pinned by `packageManager` (`corepack enable pnpm`).
- Git, for diff evaluation: `--range` runs `git diff`, and patch files (`--file`) are parsed with `git apply --numstat` (the patch is never applied). `--range` also needs `--root` to be the repository top level.
- Windows or Linux; CI runs both.

## Limitations

- The CLI matches by selectors (path globs and keywords), so a match is a candidate, not proof. Semantic judgement belongs to the agent running the skill.
- Issue and text input without `--path` cannot rule out path-scoped obligations; the report says so.
- Inputs are capped at 1 MiB and read with that bound. Binary, rename-only, combined and malformed patches are rejected.
- `forbid_literal` criteria match literals inside one run of consecutive added lines (diff) or the whole body (issue, text); they are a narrow guard, not proof.
- `update` replaces only the root `intent.yaml`; feature files and the parent pin are edited directly and checked with `validate`.
- No remote issue lookup, hosted judging or merge gate.
- Skill evals are checked for shape only; they have not been replayed against a model.

## Where next

- [Development guide](DEVELOPMENT.md): setup, build, test and contribute.
- [Agent instructions](AGENTS.md): conventions for coding agents working here.
- [Intent format](docs/format.md) and [CLI reference](docs/cli.md).
- [Skill](skills/stratosphere/SKILL.md): evaluation and lifecycle guidance for agents.

## License

Apache License 2.0; see [LICENSE](LICENSE).
