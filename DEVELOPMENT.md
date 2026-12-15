# Development

How to set up, run and contribute to stratosphere. Work to be done is tracked
in this repository's GitHub issues, not in this file.

## Prerequisites

- Node.js 24 or newer (`engines.node` in `package.json`).
- pnpm 12.28.0, the version pinned by the `packageManager` field. Enable it
  with `corepack enable pnpm`, or install it globally, so the pinned version is
  the one that runs.
- Git, for the `evaluate --kind diff` and git-range tests, which create
  disposable repositories.

## Setup

```sh
pnpm install --frozen-lockfile
```

`--frozen-lockfile` fails when `pnpm-lock.yaml` does not match `package.json`.
Never regenerate the lockfile as a side effect of a CI-like run.

## Build and test

There is no build step: the CLI is plain ES modules run directly by Node.

```sh
pnpm lint                       # ESLint over the repository
pnpm test                       # node --test over test/
node stratosphere.mjs validate  # validate intent.yaml against the schemas
```

Run a single test file with `node --test test/model.test.mjs`, or filter by
name with `node --test --test-name-pattern "<name>" test/cli.test.mjs`.

## Adding a test fixture

Put static inputs under `test/fixtures/`. Put inputs that a test must create
(an updated intent file, a pinned parent, a Git range) in a directory from
`mkdtemp` under the repo-local `/.scratch/` folder, and remove it in the test's
`after` hook. Git tests pass author and committer identity through the
environment, so they run without a global Git configuration.

## Platforms

CI runs the build job on Ubuntu and Windows. Keep paths portable: use
`node:path` and forward-slash POSIX-style paths in fixtures and output, and
avoid shell-specific syntax in scripts that must run on both.

## Workflow lint

`actionlint` lints `.github/workflows/`. CI runs the pinned version (1.7.12) in
the `workflow-lint` job. Run the same version locally before pushing a workflow
change.
