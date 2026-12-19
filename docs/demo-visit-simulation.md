# Sales Force Demo Visit simulation

Current command grammar: [Telegram reference](telegram-bot-reference.md). Current routing/gates: [Telegram Demo Mode](telegram-demo-mode.md) and [dedicated database runbook](demo-database.md). This replaces the earlier keyboard-based simulation instructions; the original milestone remains in Git history.

## What simulation means

An eligible Demo SF with authentication enabled but operational writes disabled can complete the same text-only Visit draft, validation, editing, optional stock and review flow. Confirmation saves only its private simulated workflow receipt. It creates no operational Visit, Stock Report, items, report IDs, audit entries or completion evidence.

Private D1 draft/session persistence is intentional: a Worker restart does not lose answers. “Simulation” does not mean all conversation state is process-local. Simulated reports do not appear in operational Web history or increase target completion.

With both approved gates enabled, an eligible Demo SF instead uses the shared atomic business operation in Demo DB and receives actual persisted IDs. A simulation started earlier remains a simulation after enabling writes. A report that already committed while writable remains persisted and recoverable after disabling writes.

## Commands and validation

Use `/demo`, `/demo_login ID_AKUN`, `/start` and `/help`. An SF can start/resume `/kunjungan [ID_OUTLET]`, answer the shared reporting questions and use `/draft`, `/kembali`, `/edit` and `/review`. The legacy Visit aliases remain. Owner/Admin/Supervisor do not receive SF authority, even with an SF link.

The Outlet must be an actual same-realm record currently assigned to that SF on any weekday. Product IDs/names come from the active Demo catalog. Financial fields, reporting week 1–4, explicit flags, zero quantities, Rupiah parsing and Jakarta boundaries reuse the shared validation; no values are fabricated to complete review.

After Total Belanja, stock is optional within the Visit. `/cariproduk`, `/tambahstok`, `/editstok`, `/hapusstok`, `/lihatstok`, `/selesai` and `/lewati` operate in that stock context. Bulk changes are all-or-nothing; a maximum of 100 unique active products applies. `/produklanjut` aliases `/selesai`, not pagination. `/laporanstok` is retired and creates nothing.

Skipping existing stock, resetting Outlet or cancelling requires the current explicit draft/revision confirmation. `/edit lanjut` preserves the draft when dismissing a prompt. A historical callback cannot act as confirmation: the Bot only acknowledges it with retirement guidance.

The simulation receipt states that no operational report was saved, shows the actual selected Outlet/time/answered values and stock inclusion, and offers normal next commands. It does not invent a successful Visit/Stock Report ID. Duplicate confirmation returns the same simulated result without an operational write.

## Safety boundaries

- One API-owned state machine serves both modes. `DemoVisitStore` handles session-isolated draft access and either simulation or authorized shared persistence; simulation branches do not call operational creation.
- A random generation rotates on login/switch, including the same persona. Replacement clears only the old session's Demo draft. Invalid selection does not destroy it.
- Each read/transition pins verified sender, selected eligible account, role, unique SF link, generation and expiry in SQL. Two senders selecting one persona do not share drafts.
- Ordinary answers retain the draft/revision/question/context observed initially. A later peek must not retarget the answer to another persona or Real draft. Current permissions/assignments are checked again at persistence.
- Expired/ineligible/disabled Demo remains fail-closed until explicit re-login/logout. It never silently restores Real writes. Real drafts remain separate; permission/session changes invalidate stale interaction revisions without discarding Real answers.
- General continuations are actor/context-bound, one-use and expiring. Product continuations carry their own query/cursor/draft pin. No implicit search prompt consumes a financial answer.
- The Bot generates no keyboards or message edits. All legacy callbacks, including Demo controls, are acknowledged without RPC, actor changes or state mutations.
- Uncertain transport/storage results do not trigger automatic business resubmission or a new key. Keep the frozen draft and explicitly `/konfirmasi` to recover/check the same logical result. Committed reports cannot be erased by cancellation.
- Historical independent stock stays readable. An unfinished independent draft cannot create a new report or fake Visit; a matching committed old report can recover its truthful receipt even when writes are now disabled.

Production/unknown environments and missing/invalid feature flags fail closed. Source configuration/target checks are not live binding attestation. No API permission is granted by a visible command or frontend flag.

## Verification and rollout

The existing migrations through 0025 support the new commands/payloads; no new migration, backfill, fixture reset or reseed is required. Do not replay the original simulation migration instructions against an active database. A separately authorized controlled release verifies both existing D1 baselines and compatible API then Bot.

Native D1/Webhook tests cover simulation with optional stock, zero operational writes, switching/generation/expiry, sticky simulation capability, writable receipt recovery after disabling writes, old independent-draft retirement and legacy callbacks. Shared tests protect Web persistence, audit/idempotency and realm isolation. See the [delivery report](telegram-operational-refactor-delivery.md) for exact final receipts and the unperformed live Telegram/device acceptance matrix.
