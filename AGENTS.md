# Repository guidance

## Overview

Stratosphere is a standalone strategic intent framework. Strategic intent is
stored as YAML in seven sections (`statements`, `tenets`, `non_goals`,
`decisions`, `observations`, `exceptions`, `criteria`). Entries are
ID-addressed, and statements and tenets carry RFC 2119 strength. Documents are
layered as an optional pinned organization snapshot, a repository charter and
feature scopes.

The repository ships three things:

- a Node 24 ESM CLI (`stratosphere.mjs`) that validates intent against JSON
  Schema and mechanically evaluates a diff, an issue body or free text against
  it, emitting a verdict for a judge to act on;
- an agent skill under `skills/stratosphere/` that judges fit and manages
  intent through the CLI;
- the schemas and format documentation that define the contracts.

The CLI is deterministic and never calls a hosted model. Judging is the
caller's own agent's job.

## Project structure

- `stratosphere.mjs`: CLI entry point (`validate`, `index`, `show`,
  `next-id`, `evaluate`, guarded intent updates).
- `src/`: core modules, no bundler. `cli.mjs` and `args.mjs` dispatch and parse
  arguments, `commands.mjs` builds each command's output, `tree.mjs` loads the
  layers (root, pinned parent, features), `diagnostics.mjs` defines the
  diagnostic and usage-error shapes, `entries.mjs` lists the entry sections,
  `yaml-strict.mjs` and `schemas.mjs`
  parse and schema-check one file, `semantic.mjs` holds the cross-entry rules,
  `ids.mjs` parses IDs, `intent.mjs` selects layers and answers `show` and
  `next-id`, `evaluate.mjs` with `match.mjs`, `diff.mjs` and `git.mjs` match a
  proposal, `update.mjs` applies guarded replacements, `input.mjs` reads
  bounded input and `output.mjs` renders TOON and JSON.
- `intent.yaml`: the repository's own charter, validated by the CLI.
- `schema/`: `intent.schema.json` and `verdict.schema.json`, the contracts.
- `docs/format.md`: the intent file format. `docs/cli.md`: CLI reference.
- `skills/stratosphere/`: the distributable agent skill (`SKILL.md`,
  `references/`, `evals/evals.json`).
- `test/`: `node --test` suites. `test/fixtures/` holds static inputs; tests
  create disposable inputs under the repo-local `/.scratch/` folder.
- `eslint.config.mjs`: lint configuration.
- `.github/workflows/`: CI (`ci.yml` with its `ci` required check, the
  review-thread check and rerun, the PR title lint, and Renovate).
- `docs/Renovate/Renovate.md`: dependency-update authentication and triggers.

## Build and test

```sh
pnpm install --frozen-lockfile
pnpm lint
pnpm test
node stratosphere.mjs validate
```

Use `pnpm`, not `npm`. Do not commit `package-lock.json`. Keep
`pnpm-lock.yaml` in sync with `package.json`.

## Review threads

Resolve a pull request review thread only after replying with the commit that fixes it, or the reason it was declined. Resolving silently does not count. The `review-threads` CI check fails while a thread is unresolved.

## Commit conventions

Use [Conventional Commits](https://www.conventionalcommits.org/en/v1.0.0/) for
every commit message and pull request title: `<type>[optional scope]: <description>`.
Types: `build`, `chore`, `ci`, `docs`, `feat`, `fix`, `perf`, `refactor`,
`revert`, `style`, `test`. Mark a breaking change with `!` after the type or
scope, or a `BREAKING CHANGE:` footer.

<!-- comment-policy:begin - managed by the comment-policy skill, edit it there -->

## Code comments

Default to writing no comment. A comment has to earn its place; most of the
time its absence is the correct outcome. Well-named identifiers and small
functions already carry the *what*, so a comment is only worth its maintenance
cost when it carries a *why* that the code genuinely cannot.

Write a comment only when the reason behind the code is non-obvious and a
competent reader could otherwise break it:

- A hidden external constraint, such as an API that rejects a correctly-cased
  header.
- A subtle ordering requirement or invariant that nothing in the signature
  implies.
- A deliberate workaround for a specific bug, platform quirk, or spec defect.
  Name the thing being worked around.
- Behaviour that would read as a mistake to someone who does not know the
  constraint.

Keep it to one line, two at the absolute most. Never a paragraph, never a
multi-line banner.

Do not write:

- Restatements of what the code already says (`// increment the counter`).
- Change narration or history (`// added for bug 123`, `// was previously
  Foo`). That belongs in the commit message and rots in the source.
- Section headers inside a function body (`// --- validation ---`). A function
  that needs signposting needs splitting.
- Restatements of a type annotation or signature.
- `TODO` or `FIXME` markers with no tracked issue and no owner. Fix it or file
  it.
- Commented-out code. Delete it; version control remembers.

Doc comments on public API surfaces (XML docs, JSDoc, docstrings) are a
separate concern, and this rule does not suppress them where the language or
project convention expects them. The same discipline applies to their bodies.

When editing existing code, redundant comments adjacent to the change are fair
game to delete. Do not turn that into a comment-stripping sweep of files the
change does not touch.

An explicit request for more comments overrides all of the above.

<!-- comment-policy:end -->
