# Sales Force workflow delivery

## Scope and behavior

Implemented on clean `main`, initially at `1d3e2c5`. Existing reporting operations,
contracts, D1 schema, authentication, live ownership checks, catalog policy and
read-only demo restrictions were reused. Admin/Supervisor monitoring, management,
Telegram submission and independent Stock Reports remain intact.

- `/workspace`: real scoped daily counts, progress bar, monthly visit count and
  distinct outlet count, reported purchase sum, separate CVM/Voice/Digital counts,
  today's schedules, recent visits/stock reports and four quick actions.
- Sales Force login always lands at `/workspace`. Role-filtered navigation,
  breadcrumbs and the existing mobile sidebar remain in use.
- `/schedules`: today/weekday/all filters, server-side ID/name search, bounded
  cursor pagination, business IDs and date-specific completion/detail actions.
  Each recurring row applies to the current Jakarta Monday–Sunday week.
- `/visits/new`: dedicated Visit form, searchable authorized catalog, preselection,
  reporting week, explicit WIB date/time, all report fields, Rupiah formatting,
  explicit Ya/Tidak answers and Indonesian field errors. No product Stock Report
  fields. Session attribution cannot be supplied in the request body.
- Confirmed submission invalidates router loaders and redirects to the saved
  detail with a success message and return-to-list action. Pending submissions are
  disabled. Ambiguous failures retain/freeze the payload and reuse its UUID;
  validation/reference failures preserve values and permit correction.
- `/visits`: server-side business-ID/name search, inclusive date ranges, reporting
  period filters, pagination, reset, newest-first order and mobile report cards.
- `/visits/:id`: separated report sections, consistent currency, channel and
  identities. Legacy missing values remain unavailable, not fabricated zeroes.
- Demo sessions read existing D1 fixtures and can validate a form without POST.
  The API independently refuses demo writes. No refresh/provenance safeguards or
  exit semantics were changed.

Outlet authorization intentionally follows the existing catalog policy: a real,
active, uniquely associated Sales Force may report an unscheduled catalog outlet.
Schedules are not an exclusive outlet ownership model. The existing outlet
list's `assigned=own` relevance filtering is preserved; no new assignment-only
reporting rule is introduced. Own report/history scoping remains server-enforced.

## API / contracts / database

No endpoints or report schemas were duplicated. No database migrations are needed.
Existing migrations through `0016` remain prerequisites for an initialized database.

- `GET /schedules`: optional `q` searches business ID/name before cursor pagination.
  Shared `WebSchedulePage.items` add `applicableDate` (`YYYY-MM-DD`, WIB) and
  `completedVisitId` (latest authorized visit on that date, or null).
  Existing `completedToday` remains compatible. Prior-week visits cannot complete
  a current recurring row.
- `GET /visits`: optional `dateFrom` and `dateTo` are inclusive Jakarta business
  dates. Invalid calendar dates and reversed ranges return 400. Existing exact
  `date`, reporting period, scope, paging and channel filters are unchanged.
  Text search now includes outlet business IDs without numeric conversion.
- `POST /visits`, `OperationalSummary` and Telegram report contracts are unchanged.

## Changed files

Modified:

```text
apps/api/src/schedules.ts
apps/api/src/visit-reads.ts
apps/api/src/web-schedules.ts
apps/api/tests/demo-data-sync.test.mjs
apps/api/tests/sales-summary.test.mjs
apps/web/src/app/components/app-sidebar.tsx
apps/web/src/app/components/dashboard-breadcrumbs.tsx
apps/web/src/features/auth/components/login-form.tsx
apps/web/src/features/auth/pages/workspace-page.tsx
apps/web/src/features/visits/lib/filter-visits.ts
apps/web/src/features/visits/lib/visit-reads.ts
apps/web/src/features/visits/pages/new-visit-page.tsx
apps/web/src/features/visits/pages/schedules-page.tsx
apps/web/src/features/visits/pages/visit-detail-page.tsx
apps/web/src/features/visits/pages/visits-page.tsx
apps/web/src/lib/formatters.ts
apps/web/src/router.tsx
packages/contracts/src/summary.ts
docs/sales-workspace.md
```

New:

```text
apps/web/tests/sales-workflow.test.mjs
docs/sales-force-workflow-delivery.md
```

## Verification

Node 24.16.0, pnpm 10.30.1:

| Check                       | Result                                         |
| --------------------------- | ---------------------------------------------- |
| `pnpm typecheck`            | Passed                                         |
| `pnpm lint`                 | Passed, no introduced warnings                 |
| `pnpm format:check`         | Passed                                         |
| `pnpm -r --if-present test` | Contracts 23, DB 19, Web 9, API/Bot 218 passed |
| `pnpm test:deployment`      | 206 passed under WSL/Linux                     |
| `pnpm build:web:dev`        | Passed; existing >500 kB chunk warning         |
| Hono CLI routes             | Existing endpoints inspected                   |

Native Windows deployment tests initially failed on POSIX permission, symlink and
process-group assumptions (12 failures). The unchanged full deployment suite was
then run successfully with Linux Node/pnpm and matching Linux native binaries.
No deployment safety code was modified to suppress failures. The initial checkout
had incompatible Linux dependency shims for native Windows; a frozen-lockfile
native install restored local typecheck/build/test commands without lockfile edits.

New regressions exercise real disposable D1 persistence, shared validation,
zero/invalid values, role and ownership isolation, duplicate/replayed/conflicting
submissions, date range paging, legacy reports, demo fixture reads/write refusal,
Jakarta boundaries, recurring schedule dates, and Admin/Supervisor protection.
Web tests extend the existing Node/esbuild/happy-dom setup without new dependencies.
They exercise form input, failed and pending submissions, stable retry payload/key,
redirect/invalidation, schedule links, progress, history reset/paging and legacy
rendering. Dropdown primitives and router/network boundaries are mocked there;
this is not a claim of real-browser end-to-end automation.

Remaining acceptance checks: real-device keyboard/currency caret behavior,
light/dark visual review, and Development Telegram/OIDC smoke tests. No remote
identity, database, webhook or deployment operation was performed.

## Exact local commands

From the repository root with Node 24.x and pnpm 10.30.1:

```sh
pnpm install --frozen-lockfile
# Copy only if these local files do not already exist:
cp -n apps/api/.dev.vars.example apps/api/.dev.vars
cp -n apps/web/.env.example apps/web/.env
pnpm db:migrate:local
pnpm db:seed:demo:local
# Optional: preview current-date fixture reconciliation; no writes:
pnpm db:refresh:demo:local
# Explicit local-only apply after reviewing the preview:
pnpm db:refresh:demo:local --apply
```

API local variables: `APP_ENV="local"`, `DEMO_AUTH_ENABLED="true"`,
`WEB_ORIGINS="http://localhost:5173"`. Web: `VITE_API_URL=http://localhost:8787`.
The example files already supply these. Demo login needs no Bot or Telegram OIDC.
Actual submission requires an approved uniquely associated real Telegram account;
demo accounts deliberately cannot persist reports.

Separate terminals:

```sh
pnpm dev:api
pnpm dev:web
```

Open `http://localhost:5173/login`, select a Sales Force demo account, and follow
Dashboard → Jadwal → Buat Laporan (read-only preview), or open existing reports
from Dashboard/Jadwal → Detail → Daftar Kunjungan.

Checks:

```sh
pnpm typecheck
pnpm lint
pnpm format:check
pnpm -r --if-present test
pnpm test:deployment
pnpm build:web:dev
```

Use Linux/WSL for the POSIX-dependent deployment suite with platform-native
node_modules; do not reuse Windows/Linux dependency installations interchangeably.

## Recommended Development deployment (operator only)

After review and environment verification, deploy only the API and Web changes:

```sh
pnpm --filter @sales-visit/api exec wrangler whoami
pnpm deploy:api:dev
pnpm deploy:web:dev
```

No new migration, remote demo refresh, Bot deployment or webhook rotation is
required by this change. If an older Development database lacks existing
migrations, review its migration list and use the existing approved migration
runbook separately. Do not automatically run refresh or migrations during deploy.
Nothing was deployed, committed or pushed as part of this implementation.
