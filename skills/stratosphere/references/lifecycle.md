# Intent lifecycle

Intent changes are small, reviewed edits that keep every published ID. The CLI validates; a human ratifies.

## IDs

`<NAMESPACE>-<number>`, at least three digits. Never renumber, reuse or delete an ID. `next-id --prefix STR` suggests the next one from the whole validated tree, history included; it reserves nothing, so rerun it just before writing.

## Edit loop

1. `node stratosphere.mjs --root <repo> show <ID>` for the entries you will touch.
2. `node stratosphere.mjs --root <repo> next-id --prefix <NS>`.
3. Copy `intent.yaml` to a scratch file and edit the copy (keep comments, quote `sha256` digests).
4. `node stratosphere.mjs --root <repo> update --from <copy>` previews: added, modified and removed IDs and warnings, and changes nothing.
5. Apply with the same command plus `--write`. It rechecks the file, replaces it through a temp file and is a no-op for identical bytes.
6. `node stratosphere.mjs --root <repo> validate`.

`update` rejects a candidate that drops an ID (IV070), moves an ID to another kind (IV071), changes the layer or the parent pin (IV072), or fails any validation rule. Feature files (`intent/features/<slug>.yaml`) and the parent pin are edited directly, then validated.

## Which change?

| Change | How |
|---|---|
| Add | New ID, `status: active`, or `proposed` when the owner has not agreed yet |
| Reword, same meaning | Edit in place (wording only) |
| Meaning or strength changes | New entry with `supersedes: <OLD>`; set the old entry to `status: superseded` |
| No longer wanted | `status: retired` with `status_reason`; keep the entry |
| Recorded ruling | Add a `decision` citing the entries it rested on, with `revisit_if` |
| Evidence | Add an `observation`; cite it from decisions via `evidence` |
| Exception | Add an `exception` with `status: proposed`; see below |
| Check a statement | Add a `criterion` (`validates`), optionally `check: {kind: forbid_literal, literal: ...}` |

Statements and tenets can `refines` a parent. A MAY must not refine a MUST or MUST NOT, directly or through a chain. Use MUST only for harm or interoperability, and give the stakes in `rationale`.

## Exceptions

An exception names one active statement or tenet (`exception_to`), a selector (`applies_to`), a `condition`, what it `allows`, a `rationale` and `revisit_if`, and optionally `expires_on` (UTC date, exclusive). Always create it as `proposed`: a proposed exception grants nothing. Only the owner moves it to `accepted`, and an accepted exception to a MUST must live in the document that owns the target. Even then you verify the condition per proposal. Expired exceptions and exceptions on inactive targets fail validation (IV061, IV062).

## After the change

Run `validate`. Say which IDs were added, superseded or retired, and what the owner must ratify. Do not mark your own proposals `accepted`.
