# Renovate

## Authentication

Renovate needs a token that is **not** `GITHUB_TOKEN`: only another identity
lets Renovate-triggered changes start the workflow runs that automerge waits
on. Pick the path that matches who owns the repo.

### Org GitHub App (org-owned repos, the end state)

A self-hosted org GitHub App gives scoped permissions, a one-hour token and a
bot identity, and does not depend on one person's account. The workflow mints
the token with `actions/create-github-app-token` and passes it to
`renovatebot/github-action` as `token:`.

| Name | Kind | Value |
| --- | --- | --- |
| `RENOVATE_APP_CLIENT_ID` | Actions **variable** | The App's client ID. Not sensitive. |
| `RENOVATE_APP_PRIVATE_KEY` | Actions **secret** | The App's generated private key (the whole `.pem`). |

App permissions
([Renovate's list](https://docs.renovatebot.com/modules/platform/github/#running-as-a-github-app)):

- Repository: Administration read; Checks, Commit statuses, Contents, Issues,
  Merge queues, Pull requests and Workflows read and write; Dependabot alerts
  and Metadata read.
- Organization: Members read.

The workflow's `permissions:` stay minimal (`contents: read`,
`packages: read`) because the App token does the pushing.

**Private feed stays on `GITHUB_TOKEN`.** The `RENOVATE_HOST_RULES` password
is `secrets.GITHUB_TOKEN` (`packages: read`), not the App token: Renovate's
auto-provisioned GitHub Packages credentials do not work reliably with App
tokens.

**Companion `up-to-date` workflow.** If the repo has one
(`paritytech/up-to-date-action`), give it the same App token step and
`token:` input. Left on the old PAT it breaks as soon as the PAT is revoked.

**Owner-only steps** (no audit or agent can do these):

1. Create the App in the org and install it with access to the repo.
2. Store the client ID as the `RENOVATE_APP_CLIENT_ID` variable and the
   private key as the `RENOVATE_APP_PRIVATE_KEY` secret.
3. Confirm App-authored PRs still automerge under the branch ruleset. A
   ruleset bypass list or "extra approval for unattributed changes" may treat
   the App differently from the PAT user.
4. When migrating from a PAT, delete `RENOVATE_TOKEN` and revoke the PAT.

#### Migrating from a PAT

Open Renovate PRs were authored by the PAT's user, and the App has a different
identity. Set `"ignorePrAuthor": true` in `renovate-config.json` so the first
App run adopts those PRs instead of opening duplicates (the adoption is
verified; the duplicate behaviour without the setting is the expected, untested
alternative). Once every old PR has merged or closed, the setting can stay; it
is harmless.

## Workflow triggers

The self-hosted workflow runs on a daily cron, on `workflow_dispatch`, and on
pushes to the default branch that touch certain paths. Get the path filter
wrong and Renovate silently stops reacting to the things that matter.

- **Watch both config files.** `renovate-config.json` is the runner config
  passed to the action via `configurationFile:`; `renovate.json` holds the
  `packageRules`. A filter listing only the runner config means editing a
  package rule never triggers a run, so the change sits dormant until the next
  cron.
- **Watch the shared dependency manifests.** When a dependency PR merges, every
  other open dependency PR is suddenly one commit behind the default branch,
  and PRs that touch the same manifest become conflicted. Triggering Renovate
  on a push to those manifests lets it rebase the rest immediately instead of
  leaving them stuck until the next cron. In a .NET repo with Central Package
  Management that means `Directory.Packages.props` (note the real path — e.g.
  `src/Back-end/Directory.Packages.props`) and `**/dotnet-tools.json`.
- **Add a concurrency group, do not cancel.** The merge trigger makes
  overlapping runs likely, and Renovate mutates branches. Use
  `group: renovate` with `cancel-in-progress: false`: an in-progress run may
  predate the merge that triggered the new one, so cancelling it could discard
  the rebase you wanted.

```yaml
concurrency:
  group: renovate
  cancel-in-progress: false
```

Before adding manifest paths, sanity-check the extra load: replay recent
default-branch history against the proposed filter and compare the resulting
run count to the measured run duration. On a busy monorepo this worked out to
roughly 2-3 extra runs a day at 1.4-5.1 minutes each.

There is no feedback loop to worry about as long as manifest changes reach the
default branch only through merged PRs, because the Renovate run itself writes
only to `renovate/*` branches.

### Keeping PRs mergeable

A companion `up-to-date` workflow (`paritytech/up-to-date-action`, triggered on
pushes to the default branch) updates open PR branches so they do not fall
behind. It complements the Renovate trigger rather than replacing it: Renovate
rebases its own branches when it next runs, and the up-to-date action keeps
every PR current. Pin that action to a commit SHA rather than `@main`, since it
runs privileged on the default branch with the same token as Renovate (see
[Authentication](#authentication)).

### Automerging

For automerge to actually merge PRs, GitHub's auto-merge feature must be
enabled on the repository, and any protected branch must allow it.

- <https://docs.renovatebot.com/key-concepts/automerge/>
- <https://docs.github.com/en/repositories/configuring-branches-and-merges-in-your-repository/configuring-pull-request-merges/managing-auto-merge-for-pull-requests-in-your-repository#managing-auto-merge>
