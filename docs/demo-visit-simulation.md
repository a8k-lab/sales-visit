# Sales Force demo Visit simulation (read-only fallback)

> Simulation behavior is preserved. Current [database/session routing](demo-database.md)
> stores demo credentials and drafts in DEMO_DB, with fail-closed real-DB routing
> tombstones. Historical shared-DB storage details below are superseded.

This document describes the `DEMO_WRITE_ENABLED` missing/false fallback and its
original implementation. With authorized `DEMO_WRITE_ENABLED=true`, demo SF reports
persist real Visits instead. See [current reporting architecture and limitations](demo-writable-reporting.md).

Implemented on clean `main` at `78e5892`. No deployment, remote migration, demo
refresh, commit or push was performed.

## Root cause

1. `helpSections()` hid all four Visit commands behind `!readOnly`. `/start`
   derived command availability from that same list, as did the Telegram menu.
2. `botService.visitWizard()` used the global demo `write()` rejection boundary,
   so removing the help condition alone could not enable the workflow.
3. The real wizard resolves Telegram-linked accounts, stores drafts against real
   Users and confirms via the guarded operational `createVisit()` operation.
   Demo personas intentionally have no Telegram identity and must not use that
   real storage/submission path.
4. Menus previously refreshed only on `/start` and `/help`, not demo login,
   account switching or logout.

The solution preserves global operational read-only restrictions and reuses the
existing wizard with an isolated persistence/confirmation adapter.

## Command availability and UX

| Effective account                       | Four Visit commands                  |
| --------------------------------------- | ------------------------------------ |
| Active real Sales Force                 | Existing persisted reporting         |
| Eligible Sales Force demo persona       | Complete session-scoped simulation   |
| Demo Admin / Supervisor                 | Hidden and execution forbidden       |
| Expired / ineligible simulation session | Re-login or explicit logout required |

Commands: `/buatlaporankunjungan`, `/salesvisit`, `/konfirmasi`, `/batal`.
Demo help/menu descriptions explicitly say simulation. `/start` explains that
nothing operational is changed. Successful demo login, switching, same-persona
re-login and logout refresh the private-chat-scoped command menu automatically;
`/help` and `/start` remain retry/synchronization actions. Menu API failure never
grants permission or changes a report draft. No BotFather update is necessary.

The start notice is:

> 🧪 Demo Mode
>
> Anda dapat mencoba seluruh proses pembuatan laporan kunjungan. Laporan yang dikonfirmasi hanya merupakan simulasi dan tidak akan mengubah data operasional.

The shared wizard handles demo outlet lookup/name retrieval, week selection,
all numeric/Rupiah fields, explicit Ya/Tidak flags, review, confirmation and
cancellation. Existing shared Zod contracts, question ordering, progress, inline
keyboards, calendar rules and formatting remain the source of truth. Only marked
`demo_only=1` outlets currently scheduled for that demo SF can be selected, across
all weekdays. Custom unlinked demo SF accounts require an explicitly demo-owned
SF master and matching demo schedules; no Telegram identity is created. See
[shared Visit outlet authorization](visit-outlet-authorization.md).

The final receipt contains the complete submitted report, date, outlet ID/name and
reporting period, prefixed by:

> ✅ Simulasi laporan kunjungan berhasil.
>
> Laporan ini merupakan simulasi dalam Demo Mode dan tidak disimpan sebagai data operasional.

There is **no operational Visit ID**. Simulated reports intentionally do not appear
as operational Web visits. Real Telegram submissions still persist normally and
remain visible in authorized Web history/detail pages. Web demo POSTs and unrelated
demo operational mutations remain forbidden.

## Isolation and integrity

- One existing `VisitWizard` state machine serves both modes. `DemoVisitStore`
  supplies only session-scoped draft CRUD, authorized demo outlet lookup and a
  simulated confirmation receipt. It never imports/calls operational write code.
- A random `session_key` rotates on every successful login/switch, including the
  same persona. Credential replacement and previous simulation-draft deletion
  occur in one D1 batch. Invalid selections leave the current session/draft intact.
- Simulation state is stored separately in `telegram_demo_visit_drafts`, keyed by
  the verified Telegram sender and bound to its current session generation. It is
  not keyed by the shared persona and never overwrites `telegram_visit_drafts`.
- Every simulation read/write pins the live credential generation, selected
  eligible unlinked account, SF association and unexpired session in SQL. Two
  Telegram senders selecting the same persona do not share drafts.
- Draft expiry is the associated session expiry, not the real wizard's 24-hour
  TTL. Logout cascades deletion; successful login/switch deletes the previous draft;
  the next expired wizard attempt removes its expired payload. Stored expired
  credentials remain a wizard-routing tombstone until explicit logout/re-login,
  so late text cannot fall through to a paused real report. Normal demo read/auth
  expiry behavior outside this wizard is unchanged.
- Demo keyboards use `dv:` plus the existing draft key/revision mechanism; real
  keyboards retain `vw:`. Demo callbacks retain their scope after logout, expiry or
  feature disable and cannot act on a real draft. Stale buttons cannot affect a
  different generation or sender. Duplicate confirmation returns the same simulated
  receipt without generating a new report or repeatedly changing state.
- Real-draft reads/mutations and the operational Telegram Visit INSERT independently
  reject existing demo credentials in their atomic guards, protecting against a
  demo login racing a previously-started real operation. Real drafts survive and
  can be resumed/recovered after explicit logout.
- No simulation path constructs a real `TrustedIdentity`, calls `createVisit`,
  fabricates a Visit ID, or inserts/updates visits, stock reports/items, schedules,
  outlet/SF fixtures, audit/provenance receipts or Telegram identities.
- Production/local-staging feature gating, session authentication, real ownership
  checks, global demo operational write rejection and refresh safeguards remain.

## Required additive migration

`packages/db/migrations/0017_demo_visit_simulation.sql` adds:

1. `telegram_demo_sessions.session_key`, default empty for existing credentials.
2. `telegram_demo_visit_drafts`, containing ephemeral validated draft state only,
   with an owning credential FK/delete cascade and state/integer/JSON constraints.

Durable isolated state and a non-reusable session generation are necessary to
survive Worker restarts and prevent old callbacks crossing login/account switches.
No operational tables are rebuilt, fixtures reset, or provenance records changed.
The hand-authored additive SQL follows the existing 0015/0016 migration pattern.
Existing demo credentials retain read access but need one explicit re-login to
obtain a generation for simulation. No new bindings or secrets are needed.

## Local verification

From the repository root, Node 24.x / pnpm 10.30.1:

```sh
pnpm install --frozen-lockfile
pnpm db:migrate:local
pnpm db:seed:demo:local # only if local demo fixtures are not initialized
pnpm dev:api
pnpm dev:bot           # separate terminal; local test-bot secrets required
```

Keep `APP_ENV=local` and `DEMO_AUTH_ENABLED=true` in the existing ignored local API
configuration. Follow the existing Bot README for safe test-bot webhook setup;
never reuse Production credentials. In the private test chat:

```text
/demo_login demo-sf-01
/help
/buatlaporankunjungan
```

Select an existing marked demo outlet and complete the wizard. Try `/batal`, both
entry aliases, account switches, duplicate confirmation and stale buttons. No demo
refresh is needed for this implementation.

## Test results

Node 24.16.0 / pnpm 10.30.1:

| Check                       | Result                                          |
| --------------------------- | ----------------------------------------------- |
| `pnpm typecheck`            | Passed                                          |
| `pnpm lint`                 | Passed                                          |
| `pnpm format:check`         | Passed                                          |
| `pnpm -r --if-present test` | Contracts 24, DB 20, Web 11, API/Bot 227 passed |
| `pnpm test:deployment`      | 206 passed under WSL/Linux                      |
| `pnpm build:web:dev`        | Passed; existing >500-kB chunk warning          |

Native Windows deployment tests retain the same 12 POSIX permission/symlink/
process-group failures observed before this task. The unchanged full suite passed
under Linux with matching native binaries. Deployment safety code and intentional
refresh/provenance exit semantics were not changed.

New regressions use real disposable D1, actual webhook/RPC boundaries, inline
buttons and intercepted Telegram responses. They compare snapshots of **every
non-simulation/session table**, including real drafts and fixture/provenance state,
through the complete simulation, invalid answers, repeated confirmation, switches,
logout and expiry. They also verify menu refresh/role denial, two senders sharing a
persona, custom eligible accounts, atomic real-operation rejection during Demo
Mode, and subsequent real persistence/readback through Web. Database tests verify
additive migration behavior, constraints and cascade cleanup. Existing refresh,
provenance, authorization, stock and real Visit suites continue passing.

Remaining manual check: live Development Telegram client rendering/menu propagation
and operator deployment smoke testing. No remote account or database was touched.

## Development rollout (operator only; not executed)

Review the target/account and pending migrations first, then explicitly run:

```sh
pnpm --filter @sales-visit/api exec wrangler d1 migrations list DB --remote --config wrangler.dev.jsonc
pnpm db:migrate:dev
pnpm deploy:api:dev
pnpm deploy:bot:dev
```

Apply 0017 **before** the new API/Bot. No Web deployment, remote seed/refresh,
webhook rotation or secret change is required by this fix. After deployment:
`/demo_login demo-sf-01` renews old credentials and refreshes the menu. `/help` or
`/start` retries menu synchronization if Telegram was temporarily unavailable.

## Files

New:

```text
apps/api/src/visits/demo-store.ts
apps/api/tests/demo-visit-simulation.test.mjs
apps/bot/src/visits/messages.ts
packages/db/migrations/0017_demo_visit_simulation.sql
docs/demo-visit-simulation.md
```

Modified:

```text
apps/api/src/bot-service.ts
apps/api/src/operations.ts
apps/api/src/telegram-demo.ts
apps/api/src/visits/wizard.ts
apps/api/tests/bot-callback-webhook.test.mjs
apps/api/tests/bot-help.test.mjs
apps/api/tests/demo-data-sync.test.mjs
apps/bot/src/demo/commands.ts
apps/bot/src/registration/commands.ts
apps/bot/src/registration/help.ts
apps/bot/src/registration/menu.ts
apps/bot/src/visits/commands.ts
apps/bot/README.md
packages/contracts/src/visit-wizard.ts
packages/db/src/schema.ts
packages/db/tests/telegram-demo.test.mjs
packages/db/README.md
docs/sales-workspace.md
docs/telegram-bot-reference.md
docs/telegram-demo-mode.md
```
