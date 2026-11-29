# Dashboard breadcrumbs and Telegram Visit entry

Implemented on `main` (`1d3e2c5`), preserving the already-uncommitted Sales Force
workflow changes. No deployment, remote migration, demo refresh, commit or push
was performed. No database migration or new reporting operation is required.

## Breadcrumbs

`apps/web/src/app/components/breadcrumb-config.ts` centralizes dashboard route
labels and allowed roles. The existing header renders one reusable Breadcrumb
composition with its existing chevron-right separator, semantic current-page
style and responsive truncation. No IDs are displayed as labels.

- Dashboard: `/overview` (Admin/Supervisor), `/workspace` (Sales Force).
- Kunjungan: schedules, create, list and dynamic detail.
- Outlet: list and dynamic detail.
- Stok: create, directory list and dynamic detail.
- Manajemen Pengguna: user list.
- Manajemen Sales Force: master list.
- Manajemen Supervisor: assignments.
- Sales Force / Produk: their existing reference directories.

Parent items link only to routes authorized for the current role; visit detail
parents preserve validated history filters, and stock detail parents target
`/directory?kind=stock-reports`. Create routes are matched before details, so an
unauthorized create URL cannot masquerade as a detail breadcrumb. Existing route
URLs, backend permissions, mobile sidebar and light/dark tokens remain intact.

## Telegram workflow

New command: **`/buatlaporankunjungan`**.
Description: **Membuat laporan kunjungan outlet**.

It calls the same durable `start` action as `/salesvisit`; both remain registered.
`/konfirmasi` and `/batal` remain compatible. All other commands are preserved.

The existing report questions and shared parsers remain the source of truth:
Outlet business ID → retrieved name → week → Digipos → three Perdana SA values →
three VF Data values → three VF Voice values → CVM/Voice/Digital → Total Belanja →
review. Prompts show progress through 18 steps, including the automatic name and
review. Week/Ya/Tidak/review/cancel actions use inline keyboards. Text input,
zeroes and strict Indonesian integer Rupiah formats remain supported.

Review shows the complete report and WIB date. Persisted receipts include visit
date, outlet business ID/name, reporting period and purchase total. Missing legacy
values remain unavailable. The report uses the same validation, operation,
idempotency key and D1 records as Web; product Stock Reports are not mixed in.

### Durable callback safety

The shared wizard input adds optional paired `draftKey`/`revision`; the draft view
exposes the existing stored key/revision. No state table was added. Inline payloads
fit Telegram's 64-byte limit and are checked against the live authenticated user's
durable draft. Stale buttons cannot advance/cancel a newer step or report. Repeated
confirmation can recover only the same frozen/submitted report, preserving the
existing deterministic receipt and atomic operation guards. Text-only callers do
not need the new fields.

Private-chat sender verification, active Sales Force authorization, outlet catalog
rules and demo write refusal remain backend-enforced. Recoverable failures preserve
the draft. The updated shared report summary spells boolean values as Ya/Tidak.

## Telegram command menu after deployment

`/start` and `/help` call `setMyCommands` with a **private chat scope**, deriving the
menu from the same role/demo-aware help entries. There is no global list advertising
privileged write commands. Demo and non-Sales-Force users do not receive Visit
creation entries; a stale menu never grants backend permission. A menu API failure
is nonfatal and retried on the next `/help` or `/start`.

After deployment, each user should send:

```text
/help
```

`/start` is the equivalent synchronization procedure. Repeat after a role or demo
persona change. No BotFather `/setcommands`, webhook rotation or separate remote
menu-sync script is required. Build and deployment do not contact Telegram to
synchronize menus automatically.

Operator-only Development order, if deploying this change:

```sh
pnpm deploy:api:dev
pnpm deploy:bot:dev
pnpm deploy:web:dev
```

API precedes Bot because inline callbacks use additive RPC contract fields. Existing
text commands remain backward compatible. These commands were not executed.

## Verification

Node 24.16.0 / pnpm 10.30.1:

| Command                     | Result                                          |
| --------------------------- | ----------------------------------------------- |
| `pnpm typecheck`            | Passed                                          |
| `pnpm lint`                 | Passed, no warnings                             |
| `pnpm format:check`         | Passed                                          |
| `pnpm -r --if-present test` | Contracts 24, DB 19, Web 11, API/Bot 220 passed |
| `pnpm test:deployment`      | 206 passed under WSL/Linux                      |
| `pnpm build:web:dev`        | Passed, existing >500-kB chunk warning          |

The native Windows deployment run encountered the same 12 POSIX permission,
symlink and process-group test failures observed before this task. The unchanged
suite passed under Linux using matching native binaries. No deployment safeguards,
provenance verification or demo refresh exit semantics were changed.

Regression tests cover all dashboard labels/dynamic routes/roles and parent links,
navigation updates, wizard alias compatibility, menu registration/descriptions,
role/demo visibility, forbidden execution, text/inline input, zero/invalid values,
cancellation, stale/replayed buttons, durable receipt recovery and Telegram reports
read through authorized Web detail endpoints. Existing suites retain Web, stock,
Admin/Supervisor and demo regression coverage. No test dependencies were added.

Remaining manual checks: real Telegram client button/menu rendering, real-device
mobile breadcrumb truncation and live Development smoke testing. Integration tests
use disposable local D1 and intercepted Telegram traffic, not remote accounts.

## Files changed for this task

New:

```text
apps/web/src/app/components/breadcrumb-config.ts
apps/bot/src/registration/menu.ts
docs/breadcrumbs-telegram-visit-update.md
```

Updated (some already contained preserved changes from the preceding task):

```text
apps/web/src/app/components/dashboard-breadcrumbs.tsx
apps/web/src/app/components/app-sidebar.tsx
apps/web/tests/sales-workflow.test.mjs
apps/bot/src/commands.ts
apps/bot/src/planning/shared.ts
apps/bot/src/registration/commands.ts
apps/bot/src/registration/help.ts
apps/bot/src/visits/commands.ts
apps/api/src/visits/wizard.ts
apps/api/tests/bot-callback-webhook.test.mjs
apps/api/tests/bot-help.test.mjs
apps/api/tests/bot-planning.test.mjs
apps/api/tests/bot-visits.test.mjs
packages/contracts/src/visit-wizard.ts
packages/contracts/src/visit-report.ts
packages/contracts/tests/visit-report.test.mjs
apps/bot/README.md
docs/telegram-bot-reference.md
docs/sales-workspace.md
```
