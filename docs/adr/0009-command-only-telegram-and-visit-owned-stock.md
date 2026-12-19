# ADR-0009 — Command-only Telegram and Visit-owned stock creation

- Status: Accepted for the requested workflow; activation remains operator-controlled.
- Supersedes: the new-creation/cardinality policy in ADR-0003 and ADR-0008, not their separate concepts, historical data, Owner controls or realm isolation.

## Context

Telegram needs explicit text commands instead of keyboard-driven navigation. Stock is an optional part of Visit reporting, not a second operational entry flow. Existing independent reports, older linked reports and ambiguous submission receipts must remain truthful and recoverable. This request changes the creation policy; it does not establish new partner-validated inventory or sales definitions.

## Decision

- Keep Visit, Stock Report and Stock Report Item as separate records. A Visit may have no stock. Every new Stock Report requires an existing authorized Visit, with the same Outlet, reporting SF and submission channel in the same realm. Observation and Visit timestamps remain independently valid; no equality rule is invented.
- New creation permits at most one Stock Report per Visit. Both combined Visit creation and the retained authenticated `POST /stock-reports` operation enforce this inside the serialized D1 batch. The latter requires `visitId` and cannot append a second report.
- Confirming a Telegram Visit commits its optional report/items together. Missing items, invalid products, authority changes or an incomplete graph cannot leave partial operational records. The server owns reporter/channel attribution and deterministic submission IDs.
- Preserve historical independent reports and historical multiplicity. Keep nullable read/storage relationships; do not backfill Visits, delete reports, add a destructive NOT NULL/unique migration, or count stock as a Visit. Maintenance imports retain historical truth and do not authorize an independent application write flow.
- Retire `/laporanstok`. An unfinished independent draft can be inspected and explicitly cancelled, never submitted as a new report. A frozen legacy draft may recover only its already-committed matching report, including in read-only Demo. It cannot fabricate a Visit or a replacement report.
- Use the shared typed command registry for canonicals, aliases, help, role menus and retirement metadata. Contextual stock commands are not primary-menu commands. `/produklanjut` now aliases `/selesai`; it is not product pagination.
- New Bot output uses escaped, bounded text with limited HTML formatting, no inline/reply/URL keyboards and no message editing. Searches carry parameters in the command. Result continuations use expiring, single-use actor/effective-context-bound D1 tokens, not implicit next-message prompts.
- Old callbacks are acknowledged locally and never dispatched. Retain legacy draft fields/wire markers only to read or reject them safely. The existing interaction table stores command continuations; old navigation/search records are inert.
- Pin destructive confirmations to the draft key/revision shown in the latest response. Preserve ordinary-answer message watermarks. A bare confirmation must not acquire a fresh key pin from a peek and thereby recover a different newer frozen draft.
- Retain Real/Demo routing, live role/association/assignment guards, strict write gates, audit attribution and receipt idempotency. A simulation remains a simulation after enabling writes. A committed writable Demo receipt remains real after disabling writes.

## Consequences and compatibility

No migration, dependency, binding, credential, fixture reset or Web UI change is needed on the existing 0025 baseline. Historical read contracts remain optional-link compatible. New write contracts intentionally reject absent/mismatched parents and duplicate reports. Web combined reporting keeps its existing operation and form.

API and Bot form a coordinated protocol release. The existing source-input release guard must prove the deployed API matches the release; liveness is insufficient. Obtain separate operator authorization, verify both D1s already have the baseline, and release API then Bot in a controlled window. An old Bot is not promised full operation during the protocol transition. Do not redeploy an older permissive writer as an unattended rollback.

See the [command reference](../telegram-bot-reference.md) and [delivery/validation/acceptance report](../telegram-operational-refactor-delivery.md).
