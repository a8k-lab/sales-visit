# Visit outlet authorization and Web form cleanup

## Review baseline

Implemented on local `main` at `bd1b1dc`, matching fetched `origin/main` (which includes
writable demo reporting). The fetched upstream `main` is behind this commit; the existing demo changes were
preserved rather than replaced with upstream's older simulation-only tree.
No deployments, remote database operations, migrations, demo refresh/reset,
commits or pushes were performed.

## Outlet selection and authorization

The existing directory `assigned=own` filter includes historical Visits and Stock
Reports. It is intentionally **not** used as Visit creation authority, and unrelated
directory pagination/access behavior is unchanged.

New authenticated endpoint:

```text
GET /visits/outlet-options
GET /visits/outlet-options?after=<last internal Outlet ID>
```

- Resolves the live effective SF account from the normal Web session, including
  the selected demo persona; it accepts no caller-supplied SF identity.
- Returns `{ items: [{ id, businessId, name }], next }`, up to 100 options per page.
- Keyset pagination uses opaque string IDs, ordered by SQLite BINARY ID order.
  Leading zeros are never parsed as numbers. All authorized pages are loaded by
  the Web selector, including assignments beyond 20 or 100 outlets.
- A current `visit_schedules` relationship on **any weekday** authorizes an outlet.
  `EXISTS` produces one option even with multiple weekdays or shared assignments.
- SF, Outlet and schedule `demo_only` markers must all match the effective account's
  real/demo boundary. Another SF's exclusive outlets, history-only outlets and
  globally unrelated outlets are excluded.
- Admin/Supervisor callers receive 403; unauthenticated/disabled sessions receive 401. Unsupported/duplicate query parameters or invalid cursors are rejected.

`apps/api/src/visit-outlet-scope.ts` is the shared trusted-SQL predicate used by the
options endpoint, real/demo Telegram business-code lookup, and `createVisit`.
Web and Telegram final submission pin the current assignment **inside every Visit,
attached Stock Report/item and demo audit INSERT**. Preflight validation alone is
not trusted. Removed assignments return 404 without creating operational rows;
retries also revalidate scope. Deterministic IDs, conflicting-payload detection,
session/draft guards, and normal role rules remain in place.

Read-only demo simulation also checks current assignment during lookup and final
receipt creation. Independent Stock Report authorization and global directory
behavior are not expanded or redesigned by this change.

## Web behavior

`/visits/new` now has only the Outlet dropdown; its standalone search input,
search state/debounce/query/error logic and unrestricted detail prefetch are gone.
Each option reads `ID Outlet — Nama Outlet` (business ID where available, otherwise
internal ID). A schedule's `outlet` preselection is accepted only if present in
these authorized options; it is never appended as a fallback.

Loading, empty, request-error/retry and revoked-selection messages are Indonesian.
Submission is disabled without an authorized selection and guarded again in the
submit handler. A submission-time 404 automatically reloads authorized options,
retaining other answers. Uncertain network outcomes keep their frozen payload and
idempotency key. Successful Visit invalidation/navigation remains unchanged;
Stock Report creation now also invalidates router data after confirmed persistence.

### Required indicators

Shared `FieldLabel` accepts `required`; it renders an exported `RequiredIndicator`
using `text-destructive` for the asterisk, keeping label text `text-foreground`.
The asterisk shape is visible independently of color and hidden from assistive
technology; native `required` or `aria-required` conveys the requirement on the
associated control. No validation contracts were relaxed.

`EntrySelect` supports explicit `required` and `disabled`. Reporting selects remain
required; the schedule display filter explicitly opts out. Visit numeric/Rupiah,
calendar, stock quantity, and genuinely required Admin editor/import fields use
this pattern. The visit date label is `Tanggal Kunjungan *`, with separate
`Tanggal dan waktu dalam WIB.` helper text. Optional linked Visit ID, search/filter
fields, and a legacy Outlet's nullable No. RS remain optional.

### Removed manual refresh controls

Removed `OperationalRefresh` and its icon/state/handler, plus usage on:

1. Dashboard Sales Force (`/workspace`).
2. Overview (`/overview`).
3. Visit history (`/visits`).
4. Visit detail (`/visits/$visitId`).
5. Schedules (`/schedules`).
6. Outlet directory (`/outlets`).
7. Outlet detail (`/outlets/$outletId`).
8. Directory tabs: Sales Force, Products and Stock Reports (`/directory`).
9. Stock Report detail (`/stock-reports/$reportId`).
10. Sales Force management (`/master/sales-force`).

Supervisor assignments' equivalent always-visible `Muat ulang` control is now an
error-only `Coba lagi` recovery action. Empty toolbar wrappers were removed where
appropriate. No refresh button existed on User Management. Existing mutation
invalidation, loader navigation, browser reload, error retries, assignment revision
reloads, and operation-receipt recovery are retained. Failure messages no longer
instruct users to click a removed `Perbarui data` button.

## Modified files

- API: new `apps/api/src/visit-outlet-scope.ts`, `visit-outlet-options.ts`;
  updated `index.ts`, `visit-reads.ts`, `operations.ts`,
  `visits/wizard.ts`, `visits/demo-store.ts`.
- Contracts: `packages/contracts/src/visit.ts`, `index.ts` (option/page types).
- Web shared: `apps/web/src/components/ui/field.tsx`,
  `components/operational-state.tsx`, `features/visits/components/entry-select.tsx`.
- Visit Web: new `features/visits/lib/visit-outlet-options.ts`;
  `features/visits/pages/new-visit-page.tsx`, `schedules-page.tsx`,
  `visits-page.tsx`, `visit-detail-page.tsx`.
- Other Web pages: `features/auth/pages/workspace-page.tsx`,
  `features/overview/pages/overview-page.tsx`, `features/directory/pages/directory-page.tsx`,
  `features/outlets/pages/outlets-page.tsx`, `outlet-detail-page.tsx`,
  `features/stock-reports/pages/stock-detail-page.tsx`, `stock-entry-page.tsx`,
  `features/sales-force-management/page.tsx`,
  `features/supervisor-assignments/pages/assignments-page.tsx`.
- Editor/field consistency: Outlet and SF `editor.tsx`/`mutation.tsx`;
  user `action-dialog.tsx`, `demo-dialog.tsx`, `import-dialog.tsx`;
  `features/stock-reports/components/stock-report-fields.tsx`.
- Tests: new `apps/api/tests/visit-outlet-scope.test.mjs`;
  updated `api.test.mjs`, `bot-visits.test.mjs`, `demo-visit-simulation.test.mjs`,
  `demo-writable.test.mjs` to give positive reporting fixtures explicit schedules;
  expanded existing `apps/web/tests/sales-workflow.test.mjs` without new dependencies.
- Documentation: this report, `docs/api-reference.md`, `docs/demo-writable-reporting.md`,
  `docs/demo-visit-simulation.md`, `docs/live-dashboard.md`, and `apps/api/README.md`.

## Regression verification

New cases exercise real/demo scope equivalence, 125 outlets across all weekdays,
keyset pagination, duplicate/shared assignments, string IDs with leading zeros,
other-SF/history-only/global/mixed-boundary exclusions, stale retries, revoked
assignments between preflight and transactional INSERT, no partial Stock Report or
audit writes, Telegram lookup/confirmation/recovery, read-only simulation, Web
preselection, loading/empty/error/retry, asterisks/optional selects, removed refresh
controls and preserved mutation/error invalidation.

- `pnpm typecheck`: passed.
- `pnpm lint`: passed.
- `pnpm format:check`: passed.
- `pnpm build:web:dev`: passed (existing large-bundle warning).
- `pnpm -r --if-present test`: **293 passed**: API 234, Web 15, contracts 24, DB 20.
- `pnpm test:deployment`: **195 passed, 12 failed**, the same pre-existing Windows
  path/Unix permission/signal/symlink/source-preparation failures documented in
  the writable-reporting baseline. No introduced test failures remain. Run the
  deployment suite on Linux CI before deployment; do not bypass failing guards.
- No live browser/Telegram acceptance session was performed; tests use existing
  happy-dom and disposable local Miniflare D1/Worker integration harnesses.

## Deployment and manual checklist

**No new database migration or seed/refresh/reset is required.** This uses existing
schedule relationships and indexes. Preserve the previously required writable-demo
schema; no new schema is added here.

Review changes, run the validation commands above, then have the operator deploy
API **before** Bot and Web:

```sh
node scripts/dev-sandbox-config.mjs
pnpm deploy:api:dev
pnpm deploy:bot:dev
pnpm deploy:web:dev
```

These are instructions only; they were not executed. Keep existing environment
flags, database separation and secrets unchanged. Production uses the established
reviewed release pipeline, not development configuration.

Manual acceptance:

- [ ] Log in as SF with >20 assigned outlets on multiple weekdays; verify all are
      selectable once, in stable order, using exact IDs.
- [ ] Open `/visits/new` from an assigned schedule; verify preselection and no search input.
- [ ] Supply another SF's outlet in the URL; verify no appended option and no submission.
- [ ] Remove an assignment while a Web/Telegram draft is open; confirmation must
      fail without creating a Visit, Stock Report/items or demo audit entry.
- [ ] Create an authorized Visit on either channel, repeat confirmation/retry, and
      verify one persisted record and cross-channel visibility.
- [ ] Repeat as demo SF and an authorized demo Supervisor monitor; verify isolation.
- [ ] Verify required stars and optional fields in light/dark themes and by keyboard.
- [ ] Verify no manual refresh buttons on the pages listed above; mutations update
      lists automatically and failed loads still offer `Coba lagi`.
