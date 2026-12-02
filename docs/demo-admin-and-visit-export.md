# Demo Admin management, navigation alignment and Visit Excel export

> Historical pre-separation milestone. The [dedicated database runbook](demo-database.md)
> supersedes the shared-DB ownership boundary and old restrictions below. Demo
> Admin now has all existing role-authorized business capabilities in DEMO_DB;
> real DB legacy filters/provenance remain only for compatibility and cleanup.

## Baseline and diagnosis

Implemented against local `main` / `origin/main` at `604aece`, preserving the
existing writable reporting, outlet assignment authorization, required indicators,
and removal of manual refresh controls. The upstream merge branch was older than
this main. No deployment, remote migration/seed/refresh/reset, commit or push was
performed.

The loaders for `/users` and `/master/sales-force` already called the correct
management endpoints. Two independent barriers caused the missing data:

1. Their middleware rejected `account.demo`, even when the effective role was Admin.
2. Their SQL authorization required a Telegram-backed real Admin and had no safe
   demo target boundary. Removing the middleware restriction alone would either
   still fail or expose unrelated development records.

The fix reuses the current sessions, business validation, operation tickets,
transactional audits, role lifecycle and restrictive foreign keys. It does not
replace those safeguards with frontend filtering or a second management database.

## Supported Demo Admin capabilities

With both demo flags enabled in an approved local/development environment:

- Load/search/page Sales Force management, including all eligible seeded masters.
- Create explicitly demo-owned SF masters, rename with expected-state protection,
  and delete only masters allowed by existing reference/foreign-key safeguards.
- Load/page/filter users and pending registrations; inspect current user details.
- Create active demo accounts or pending sandbox registration requests. Pending
  requests are created through **Tambah Akun Demo → Permintaan registrasi sandbox**;
  role and SF association are chosen during approval, not before approval.
- Approve/reject requests, activate/deactivate users, and manage roles with the
  existing Admin protection and immutable/exclusive SF association rules.
- Download an import template, preview and atomically import active sandbox users.
  Existing rows are never overwritten. Admin imports retain explicit confirmation.
- Export authorized Visit reports, also when writable demo mode is disabled.

With auth enabled but writes missing/false/invalid, management GET/list/detail
access remains available; mutation routes and new operation tickets are denied.
The Web hides mutation triggers and retains data filters/pagination. Supervisor
and SF roles remain forbidden from administrative endpoints.

**Not full Admin parity:** Demo Outlet management, schedule/supervisor-assignment
mutations and Telegram Admin identity-management commands remain unavailable.
The banner now explicitly identifies the implemented Web User/SF management scope
and the remaining Outlet/assignment limitation. Normal reporting commands and
Web/Telegram data synchronization remain unchanged.

## Ownership and session safety

Additive migration **`0019_demo_user_ownership.sql`** introduces:

```text
demo_user_ownership(user_id FK users, sandbox_identity UNIQUE NULLABLE, created_at)
demo_owned_user_ids(user_id) -- read-only ownership UNION view
management_user_scope(user_id, demo_mode)
management_sales_force_scope(sales_force_id, demo_mode)
```

User ownership is separate from `users` rows, so managed full-row fixture
fingerprints are not changed. Existing SF/Outlet/schedule `demo_only` metadata is
retained. New SF writes explicitly set `demo_only=1`; new sandbox users and imports
persist ownership in the same D1 batch as creation and audit.

Enrollment uses verified evidence, never an ID prefix: explicitly demo-marked SF
associations, exact baseline persona fingerprints, full typed matching fixture
receipts, or matching legacy demo-creation audit evidence, always excluding real
Telegram identities. Fresh seed/refresh baseline users are recognized by the same
exact baseline evidence or explicit SF ownership; lifecycle changes pin their user
ownership before changing the baseline row. Unverifiable legacy/collision records
fail closed for demo access and require operator review; no force-enrollment tool
or database reset is introduced.

The read-only UNION/DISTINCT views keep complete relationship predicates behind
non-flattenable query boundaries: direct inline guards exceeded D1's expression
depth of 100 in atomic import gates. They expose only IDs/mode, not extra data or
write capabilities. `admin-sandbox.ts` centralizes live session/role/environment guards and target
scopes. Demo guards require the demo-issued credential, current eligible owned
Admin, active/unrevoked/unexpired session, and exact environment/feature gates.
Every read and transactional mutation checks the appropriate target boundary.
Mixed real/demo user/SF or supervisor relationships are rejected/quarantined rather
than repaired implicitly. Normal Admin management lists/mutations retain the
non-demo boundary. The existing explicit **Tambah Akun Demo** maintenance operation
for real Admins remains development-only and creates sandbox-owned users; its SF
options explicitly request the demo namespace rather than real SF associations.

Related real-Admin supervisor assignment reads/selectors/mutations now also reject
cross-boundary SF/Supervisor relationships. This does not enable Demo assignment
management. Existing supervisor assignment history is neither deleted nor rebuilt.

### Identity-safe sandbox equivalents

- `telegram_id` in a **demo import** is a local sandbox identity key, stored in
  `demo_user_ownership.sandbox_identity`. It is never looked up against or written
  into `telegram_identities`, even when its value equals a real Telegram user's ID.
- Sandbox keys remain reserved after disable/rejection; duplicate imports fail.
- Pending registrations are internal sandbox requests without Telegram credentials.
- Sandbox linking means association with an owned, unclaimed demo SF master.
  Real Telegram linking/OIDC proofs/credentials are deliberately not reproduced.
- Real-account registration/import behavior remains on the existing real identity
  path, with non-demo SF validation. No demo actor can call that identity path.

Existing access/master audits commit with mutations. `demo_write_audit` additionally
records an opaque browser actor reference, effective Admin, operation, target,
non-bearer session reference, environment and time. Context is derived only from
this invocation's actual audit event IDs, not guessed success or old operation
ranges. Raw tokens, token hashes, secrets and Telegram credentials are not logged.
Outcome recovery remains available in read-only mode. A receipt for another
effective actor or credential realm returns an error, never a false proof of
non-commit after a persona switch; the browser retains its uncertain-operation
handle. Context logging relies on the actual authorized audit event, so expiry
after an already-authorized mutation cannot silently drop its audit context.
The original browser Demo Login is anonymous development persona selection, not
real-person authentication; its audit actor is consequently a browser-session
reference. Replay/deadline and uncertain-outcome recovery remain intact.

Production/unknown environments cannot enable demo access, even with accidentally
true feature flags. No new environment variable, D1 target or service binding is
introduced; existing fail-closed configuration and separate development D1 remain.
The development target validator accepts explicit `DEMO_WRITE_ENABLED=false` for
read-only deployments, still rejecting missing/invalid values and all unapproved
resource bindings. Checked-in writable defaults and production-disabled flags are
unchanged.

## Navigation and action layout

`navigation.ts` is the shared Sidebar/Breadcrumb metadata source, including role
visibility and active-item matching. Breadcrumb groups are text, not arbitrary
links. Detail pages add a genuine menu/list backlink, retaining Visit filters.
UUIDs never become titles. Responsive truncation and semantic theme colors remain.

| Routes                                                     | Breadcrumb group and menu                              |
| ---------------------------------------------------------- | ------------------------------------------------------ |
| `/workspace`                                               | Ruang kerja → Dashboard (SF)                           |
| `/overview`                                                | Monitoring → Dashboard (Admin/Supervisor)              |
| `/schedules`                                               | Monitoring → Jadwal Kunjungan                          |
| `/visits`                                                  | Monitoring → Daftar Kunjungan                          |
| `/directory?kind=stock-reports`                            | Monitoring → Daftar Laporan Stok                       |
| `/outlets`                                                 | Data/Referensi → Daftar Outlet                         |
| `/directory?kind=products`                                 | Data/Referensi → Daftar Produk                         |
| `/directory?kind=sales-force`                              | Data/Referensi → Daftar Sales Force (monitoring roles) |
| `/visits/new`, `/stock-reports/new`                        | Ruang kerja → corresponding creation menu              |
| `/users`, `/master/sales-force`, `/supervisor-assignments` | Administrasi → actual menu label                       |

Dynamic Visit/Outlet/Stock detail pages display group → list menu → detail title.
Schedules now appear in the Monitoring sidebar for all already-authorized roles.
Demo persona switching uses the effective account role and recomputes both menus
and breadcrumbs; no extra route is introduced.

Import Pengguna and Tambah Akun Demo now share a horizontal `flex flex-wrap
items-center gap-2` action row. Existing dialogs remain intact; button sizing and
inline icon conventions are shared, and wrapping occurs only when space requires.

Removed the directory's duplicate Sales Force/Produk/Laporan Stok/Outlet/Kelola SF
navigation strip, plus redundant User/assignment shortcuts on management pages.
Sidebar routes/deep links remain. Contextual creation, detail, edit/delete and
export actions remain, including **Buat Laporan Stok** on the SF Stock directory.

## Excel endpoint and workbook

```text
GET /visits/export.xlsx?<existing Visit filters>
Content-Type: application/vnd.openxmlformats-officedocument.spreadsheetml.sheet
Content-Disposition: attachment; filename="laporan-kunjungan-YYYY-MM.xlsx"
```

`visitQueryScope` is shared with the history endpoint: search, Outlet, SF, date,
date range, reporting week/month/year, submission channel and authorized Stock
Report presence. Pagination never limits export. `visitFilterQuery` is also shared
on Web, so the Export Excel button sends exactly the active non-pagination filters.

Admin exports its authorized boundary; Supervisor exports current assigned SF;
SF exports itself; demo roles export only demo records. Both SF and Outlet ownership
are checked. Read-only demo export is permitted. A serialized D1 batch reads count
and bounded 250-row pages from one authorization/data snapshot, with at most 2,001
rows retrieved. **More than 2,000 matches returns 413** with an Indonesian request
to narrow filters, not a truncated workbook. Empty results return 404 with an
appropriate message. The response is authenticated and `no-store`.

Sheet: **Laporan Kunjungan**, one row per Visit, these 24 columns in order:

1. ID Kunjungan
2. Tanggal Kunjungan
3. Minggu
4. Bulan
5. Tahun
6. ID Sales Force
7. Nama Sales Force
8. ID Outlet
9. Nama Outlet
10. Saldo Digipos
11. Perdana SA - Stok
12. Perdana SA - Selling
13. Perdana SA - Sellout
14. VF Data - Stok
15. VF Data - Selling
16. VF Data - Sellout
17. VF Voice - Stok
18. VF Voice - Selling
19. VF Voice - Sellout
20. Outlet Aktif - CVM
21. Outlet Aktif - Voice
22. Outlet Aktif - Digital
23. Total Belanja
24. Sumber Laporan

IDs and user-controlled strings are explicitly text cells, preserving leading zeros
and preventing formula execution without changing their contents. Currency/quantity
cells are numeric; Rp cells use Indonesian locale formatting. Visit dates are
numeric Excel date/time values shifted to WIB with an explicit WIB format. Flags
are Ya/Tidak only when known. Missing historical values stay blank; zero remains
numeric zero. Headers are bold, columns sized, row 1 frozen, and autofilter enabled.

No new dependency: existing `@e965/xlsx` and its bundled CFB ZIP utility generate
and style actual OOXML/XLSX. The small OOXML presentation extension is necessary
because CE does not serialize bold header styles/freeze panes itself. It is tested
against the generated ZIP parts and by reading the workbook, including in a local
Cloudflare Worker runtime. There is no CSV disguised as XLSX.

Web reuses the authenticated API helper for binary download, keeps the current
page/filters, shows loading/success/error/empty messages and blocks concurrent
requests. Object URLs are cleaned up. No manual refresh control was added.

## Changed files

- API: new `admin-sandbox.ts`, `visit-export.ts`; updated `admin-users.ts`,
  `sales-force-management.ts`, `identity.ts`, `user-import.ts`,
  `supervisor-assignments.ts`, `visit-reads.ts`, `index.ts`.
- Database/contracts: migration `0019_demo_user_ownership.sql`, DB `schema.ts`,
  contracts `identity.ts` (pending sandbox creation and optional sandbox identity).
- Web: new `app/components/navigation.ts`; Sidebar/Breadcrumb config/rendering,
  Demo banner, authenticated binary download helper, User/SF management pages and
  dialogs, directory page, Visit query helper and history export action.
- Tests: new `apps/api/tests/admin-sandbox-export.test.mjs`; updated existing
  `demo-auth.test.mjs`, `demo-writable.test.mjs`, Web `sales-workflow.test.mjs`.
  Corrected the calendar-dependent `sales-summary.test.mjs` expectation: on
  Mondays its future-Tuesday fixture is the latest Outlet report with unknown
  activity flags. Application summary/Outlet behavior is unchanged.
- Development target validator/test: accept explicit read-only mode without
  relaxing production/resource/invalid-flag checks. Bot login/status copy now
  points to supported Web User/SF management rather than claiming none exists.
- Documentation: this runbook and the related API/demo/database references.

## Verification and limits

Final local results (Node 24 / pnpm 10, Windows):

| Command / suite                                   | Result                                                                                                |
| ------------------------------------------------- | ----------------------------------------------------------------------------------------------------- |
| `pnpm typecheck`                                  | Pass (Wrangler Node-types advisory only)                                                              |
| `pnpm lint`                                       | Pass, zero warnings/errors                                                                            |
| `pnpm format:check`                               | Pass                                                                                                  |
| `pnpm -r --if-present test`                       | **299 pass, 0 fail**: API 238, Web 17, contracts 24, DB 20                                            |
| `pnpm build:web:dev`                              | Pass; existing large-chunk advisory remains                                                           |
| Hono CLI route inspection + unauthenticated batch | 4 pass, 0 fail; health 200, protected endpoints 401                                                   |
| `git diff --check`                                | Pass                                                                                                  |
| `pnpm test:deployment`                            | **195 pass, 12 fail** out of 207; same Windows-only failures reproduced on untouched baseline earlier |

Deployment failures remain in `scripts/ci.test.mjs:760`,
`demo-environment.test.mjs:93`, `source-safety.test.mjs:52`, and
`telegram-test-bot.test.mjs:181,296,326,337,480,804` (three signal cases), `876`.
These subprocess/symlink/signal portability failures have not been hidden or
weakened. Deployment approval still requires a clean supported-platform CI run.

Regression coverage includes seeded
and newly created demo data, pagination/search, CRUD/lifecycle/registration/import,
read-only/production/role gates, cross-boundary rejection, serialized session/role
revocation, additive ownership migration/provenance safety, sidebar/breadcrumb
labels and persona switching, horizontal actions, redundant navigation removal,
XLSX typing/formatting/formula safety/all-page filtering, scope, empty and size limits.

Existing fixture refresh/provenance/reconciliation code and receipts are unchanged.
Normal refresh must still report protected conflicts; do not bypass them to clear
interactive test changes. No reset mechanism is added. Existing report idempotency,
assignment authorization and mutation invalidation remain enabled.

Limits: unsupported Demo modules listed above remain denied; uncertain legacy
ownership requires operator review; exports are synchronous and capped at 2,000
matches. Live production CPU quotas and manual Excel/browser acceptance have not
been exercised by deploying anything. Large exports should be verified against
the operator's Worker CPU plan before rollout. Standard Excel numeric precision
also applies. Existing Windows-only deployment-suite failures must not be hidden
or bypassed; use Linux CI for deployment approval.

## Development deployment — instructions only

First review/approve the new migration and back up the existing development D1
using the established operator process. Do not reset or reseed an existing DB.
Keep current development flags true and production demo flags false.

```sh
node scripts/dev-sandbox-config.mjs
pnpm typecheck
pnpm lint
pnpm format:check
pnpm test:deployment
pnpm -r --if-present test
pnpm build:web:dev
# Only after successful review and CI verification:
pnpm db:migrate:dev
pnpm deploy:api:dev
pnpm deploy:bot:dev
pnpm deploy:web:dev
```

Apply **0019 before API deployment**. Missing ownership infrastructure fails
closed rather than falling back to global management access. Use the existing
local migration runner for local development; no remote command was executed in
implementation. No additional secrets or environment variables are needed.

Manual checklist: log in as Demo Admin; read seeded User/SF data; create/rename a
non-prefixed demo SF code; create and approve a pending demo user; import aliases
that overlap real Telegram IDs and confirm real identity rows are unchanged;
exercise disable/enable/role protection and FK-protected deletion; switch to a
read-only demo session and verify reads/export but no mutations; verify real Admin
lists exclude demo targets; check sidebar/breadcrumb groups and action alignment
in light/dark/mobile layouts; export filtered history across multiple pages and
open the workbook in Excel/LibreOffice; confirm text IDs, numeric zero, historical
blanks, bold/frozen/filterable headers, WIB and Rp formatting; verify no manual
refresh buttons and that successful mutations update lists automatically.
