# Writable demo reporting — implementation status and runbook

> Historical partial milestone. The [dedicated demo database implementation](demo-database.md)
> supersedes the limitations and shared-DB deployment instructions below. Existing
> reporting validation, idempotency and audit semantics are reused in DEMO_DB;
> normal role-authorized Demo Admin business operations are now supported.
> Current Telegram commands and stock policy are in the [command reference](telegram-bot-reference.md).
> Stock is optional within Visits; new independent creation is retired. The older
> partial-milestone procedures below are historical, not current release instructions.

## Status: partial delivery, not full sandbox parity

This document retains the original reporting delivery findings/results. Subsequent
work adds scoped Web Demo Admin User/SF management, sandbox registration/import
and XLSX export through migration 0019. See the [current management/export runbook](demo-admin-and-visit-export.md).
This is still **not** full Admin parity: Demo Outlet/schedule/assignment mutations
and Telegram Admin identity commands remain unavailable.

Reviewed local `main` at `661e180`; upstream `main` at `1bd66af` has an identical
source tree (the latter adds a merge commit). Nothing was deployed, remotely
migrated/seeded/refreshed/reset, committed or pushed.

## Findings and root causes

- Web mutation handlers and `webWriteGuard` required a real Telegram identity.
  Demo personas intentionally have none. Enabling a button could not fix this.
- `botService` rejected operational demo mutations; `DemoVisitStore.confirm`
  only finalized an ephemeral simulation receipt. The shared wizard was already
  suitable for reuse, including validation, revision/message watermarks and UUIDs.
- Help, command menus, `/start`, login/status and Visit rendering independently
  described demo submission as simulation-only.
- `sessionAccount` previously accepted unlinked demo credentials without checking
  environment gates at use time. Previously issued credentials therefore needed
  additional protection when flags/environments changed.
- Web Admin's SQL guard previously accepted demo Admin credentials with no target
  ownership predicate. Several existing tests explicitly exercised this unrestricted
  path. It is now closed. Real Admin regressions use a real authenticated Admin;
  subsequent scoped User/SF management now uses explicit ownership (migration 0019).
- Expired Telegram demo sessions previously fell back to the real account for
  non-wizard operations. They now remain fail-closed tombstones until explicit
  logout or a new login.
- Operational ownership already has explicit `sales_force.demo_only`,
  `outlets.demo_only`, `visit_schedules.demo_only` flags. Fixture receipts are
  full-row reconciliation evidence, not authorization credentials.

## Configuration and safety

| Environment                                    | APP_ENV      | DEMO_AUTH_ENABLED | DEMO_WRITE_ENABLED |
| ---------------------------------------------- | ------------ | ----------------- | ------------------ |
| Local                                          | `local`      | `true`            | `true`             |
| Dedicated development Worker                   | `staging`    | `true`            | `true`             |
| Separate legacy custom-domain staging template | `staging`    | `true`            | `false`            |
| Production                                     | `production` | `false`           | `false`            |

Exact strings only. Missing/invalid values fail closed. Production/unknown
`APP_ENV` cannot authenticate demo accounts or enable writes even with both flags
set to `true`. The Bot has no independent flag: API authorization is authoritative.
Read-only authentication, reporting/management reads, Excel export and Telegram
simulation remain available with auth enabled and writes disabled. The development
target validator now accepts explicit `false` for read-only operation; missing or
invalid flag values remain rejected.

`node scripts/dev-sandbox-config.mjs` validates the dedicated API/Bot/Web Worker
names, exact development D1 UUID, migration path, absence of alternate environments,
and Bot `IDENTITY -> sales-visit-api-dev / BotIdentity`. It rejects the production
D1 UUID and unexpected service/database bindings. The API/Bot development deploy
and development migration commands run this check first. Production's existing
strict release validator now also requires `DEMO_WRITE_ENABLED=false`.

These are deployment/configuration checks, not runtime attestation of an arbitrary
D1 binding. Do not bypass them with direct Wrangler commands or manually bind a
development Worker to production. No secret/credential belongs in these flags.

## Implemented capabilities

- Demo SF: Web Visit and Stock Report POSTs use the normal contracts, reference
  validation, repositories, deterministic IDs and transactional/idempotent writes.
- Demo SF: Telegram `/buatlaporankunjungan`, `/salesvisit`, `/konfirmasi`, `/batal`
  use the same `createVisit` operation in writable environments. `/jadwal`,
  `/riwayatvisit`, `/detailvisit`, `/stockreport`, `/detailstok` continue to use
  the same D1 data as Web. Telegram does not currently implement independent
  Stock Report entry; Web entry is available.
- Demo Supervisor: existing assigned-SF monitoring scopes show these persisted
  reports; unassigned supervisors cannot enumerate their details.
- Demo Admin: operational reads show the shared demo dataset. Scoped Web User/SF
  management, pending sandbox registrations and isolated imports are now supported.
  Outlet/schedule/assignment mutations and Telegram Admin identity commands remain
  denied. Supervisor/SF administrative permissions are not expanded.
- Menus/help/start use backend `writable` information to label SF reporting
  normally; login, switch, logout, `/start` and `/help` continue menu synchronization.
- Web entry permission is calculated by the backend, not a frontend flag. The
  existing forms now submit real demo data when authorized. The layout shows a
  persistent indicator and discloses both the supported and restricted Admin modules.
  Route content remounts on persona ID changes, discarding old in-memory forms.

## Identity, isolation and audit

Telegram's authenticated actor stays the verified sender. Effective ownership is
resolved exclusively from the current demo credential, account and SF link; no
synthetic `telegram_identities` record is created. Every Visit INSERT pins the
Telegram demo session generation, expiry, persona, SF, draft key and frozen draft
state in SQL. Web INSERTs pin the live session, active eligible account and SF.
Both boundaries check that Outlet and SF are explicitly demo-owned and that a current
schedule assigns the Outlet to that SF on any weekday. See [Visit outlet authorization](visit-outlet-authorization.md).
Linked Stock
Reports must belong to the same SF and Outlet. Requests cannot supply attribution.

Migration `0018_demo_reporting_audit.sql` is additive:

- `demo_write_audit` persists actual actor reference, effective account/role,
  operation, actual target ID, non-bearer session identifier, environment/time.
- `telegram_demo_visit_drafts.visit_id` holds the real receipt with a restrictive
  Visit foreign key; deleting a credential still cascades its private draft only.
- `web_sessions.demo_mode` records credential provenance. Existing unlinked
  sessions are classified once during migration. A demo-issued credential cannot
  become a real credential if an identity is subsequently linked.

Interactive demo-created reports are distinguishable from managed fixtures by
these audit entries and inherit the explicitly marked operational parents. No ID
prefix is an ownership check. Real-account operational report reads now exclude
`demo_only=1` SF owners. Migration 0019 subsequently adds user ownership and isolated
identity metadata plus scoped User/SF administrative guards. Other Admin master
modules are still restricted. Products remain the existing shared read-only catalog.

The browser demo login is anonymous development persona selection, not real-person
authentication. Its audit actor is an opaque browser-session reference derived
separately from the stored token hash; raw session credentials are never logged.
Telegram audit actors are `telegram:<verified sender id>`. Demo Web account switching
revokes the previous demo Bearer credential supplied by that browser atomically
with issuing the replacement. Normal Telegram login behavior is preserved.

Session switches rotate generation/clear drafts. Demo callbacks retain their demo
namespace even after logout. Stale draft keys/revisions cannot mutate a different
persona. An expired credential never restores underlying real mutation authority
implicitly. Explicit `/demo_logout` can clear a tombstone even with demo flags off.
Duplicate confirmation replays the persisted receipt; cancellation cannot erase a
Visit committed before receipt finalization. A completed simulation is never
promoted into a real submission just because writes are subsequently enabled.

## Refresh/provenance compatibility and remaining work

`scripts/demo-refresh.mjs`, `demo-fixtures.mjs`, guarded execution/preflight and
provenance receipts are unchanged. Audit records are not fabricated fixture
receipts. Interactive writes do not update `demo_fixture_state`. Existing protected
conflict detection and reconciliation remain enabled; operational dependencies may
still cause a refresh to stop for operator review. No automatic repair/reset runs.

**Unfinished requirements:**

1. Writable Demo Outlet, schedule and supervisor-assignment management, beyond the
   now implemented Web User/SF ownership-scoped modules.
2. Telegram Admin identity-management commands remain denied. Web sandbox requests,
   approvals and import aliases are implemented without creating real Telegram links.
3. Full Admin parity and full scenarios A/B (including the remaining master modules).
4. Provenance tombstones for intentionally deleted baseline fixtures. SF deletion
   remains reference/foreign-key guarded; normal refresh must not be treated as an
   authorized reset or recovery of intentionally deleted fixtures.
5. A separately guarded reset mechanism, if needed. **No reset command is added.**
6. Full regression coverage for all those unfinished workflows and a complete
   repository-wide audit; the audit here focused on authentication, operational
   reporting, management guard boundaries, configuration and fixture mechanisms.
7. Browser UI/manual Telegram verification and runtime binding attestation beyond
   checked-in target validation. Do not describe this partial implementation as a
   production-ready full writable sandbox.

## Local verification and manual checklist

Node 24 / pnpm 10. Only create private files on initial setup; do not overwrite
existing credentials or remove `.wrangler/state`:

```sh
pnpm install --frozen-lockfile
# First setup only: copy apps/api/.dev.vars.example to apps/api/.dev.vars
# Set APP_ENV="local", DEMO_AUTH_ENABLED="true", DEMO_WRITE_ENABLED="true".
pnpm db:migrate:local
pnpm db:seed:demo:local
pnpm dev:api
# Separate terminal, Web configured with the local API URL:
pnpm dev:web
# Optional dedicated local Bot, with existing private test-bot credentials:
pnpm dev:bot
```

Use the same API local D1 binding for both interfaces. Never add `--remote` to local
commands. See `docs/telegram-demo-mode.md` for test-bot transport setup.

- [ ] Log into Web as `demo-sf-01`; create a Visit with optional linked stock. New independent stock is rejected.
- [ ] Confirm real IDs in report detail/history and updated monthly/today metrics.
- [ ] Use one Telegram sender: `/demo_login demo-sf-01`, `/help`, `/jadwal`.
- [ ] Complete `/buatlaporankunjungan` with an assigned demo Outlet's business code from `/jadwal`;
      confirm twice and verify only one operational Visit and one audit receipt.
- [ ] `/demo_login demo-supervisor-01`; inspect that Visit and Stock Report.
- [ ] Log into Web as the same Supervisor; confirm authorized reports are identical.
- [ ] Switch to `demo-supervisor-02`; verify SF-01 report detail is denied.
- [ ] Switch to Demo Admin; reports and owned User/SF management are available;
      other Admin mutation modules remain denied.
- [ ] Retry historical callbacks after switching/logout: retirement text only, no RPC or write to either persona.
- [ ] `/demo_logout` restores original Telegram account/role/menu.
- [ ] Disable writes and restart API: Web submission denied; new Telegram drafts
      simulate without operational writes. Completed real receipts remain real.
- [ ] Expire/revoke a demo session: writes denied, no real-account fallback.
- [ ] Production/missing/invalid config: demo login and old demo credentials denied.
- [ ] Verify non-demo Outlet/Visit relationships are rejected without new rows.
- [ ] Run normal refresh **dry-run** only and inspect protected conflicts. Do not
      authorize apply/reset merely to clear a conflict from interactive testing.

## Modified files

- API auth/authorization: `apps/api/src/demo-auth.ts`, `web-auth.ts`, `identity.ts`,
  `read-scope.ts`, `admin-users.ts`, `outlet-management.ts`,
  `sales-force-management.ts`, `supervisor-assignments.ts`, `user-import.ts`.
- API reporting/RPC: `apps/api/src/index.ts`, `operations.ts`, `summary.ts`,
  `bot-service.ts`, `bot-business.ts`, `telegram-demo.ts`,
  `visits/demo-store.ts`, `visits/wizard.ts`.
- Bot: `apps/bot/src/demo/commands.ts`, `registration/commands.ts`,
  `registration/help.ts`, `visits/commands.ts`. Existing `registration/menu.ts`
  remains the shared menu/help synchronization source; no separate command registry.
- Web: `apps/web/src/features/auth/session.ts`,
  `apps/web/src/app/layouts/dashboard-layout.tsx`. Existing entry forms/router
  already consume `/visits/entry-permission`; no frontend-only write bypass.
- Contracts: `packages/contracts/src/identity.ts`, `visit-wizard.ts`.
- Database: `packages/db/src/schema.ts`,
  `packages/db/migrations/0018_demo_reporting_audit.sql`.
- Configuration: API `wrangler.jsonc`, `wrangler.dev.jsonc`,
  `wrangler.staging.jsonc`, `.dev.vars.example`; root `package.json`.
- Tooling: `scripts/dev-sandbox-config.mjs`, `dev-sandbox-config.test.mjs`,
  `ci/targets.mjs`, `demo-environment.mjs`, `web-auth-config.test.mjs`.
- Tests: `apps/api/tests/demo-writable.test.mjs` plus updated
  `demo-auth.test.mjs`, `telegram-demo.test.mjs`, `demo-data-sync.test.mjs`,
  `sales-summary.test.mjs`, `business-demo.test.mjs`, `bot-demo.test.mjs`,
  `bot-callback-webhook.test.mjs`. Old expectations of unrestricted demo Admin
  access/implicit expired-session fallback are replaced with fail-closed behavior;
  real Admin management regression coverage is retained.
- Documentation: this report, `docs/demo-environment.md`,
  `docs/demo-visit-simulation.md`, `docs/telegram-demo-mode.md`, and API/Bot/DB READMEs.

## Automated verification results (original reporting delivery)

- `pnpm typecheck`: passed.
- `pnpm lint`: passed.
- `pnpm format:check`: passed.
- `pnpm build:web:dev`: passed; existing large-bundle warning remains.
- `pnpm -r --if-present test`: passed: API **230**, Web existing source tests **11**,
  contracts **24**, database **20** (285 total).
- New writable tests use disposable local Miniflare D1 databases and cover exact
  gates, persisted Web Visit/Stock Report writes, audit attribution, duplicate
  confirmation, Telegram wizard persistence, cross-role/platform detail visibility,
  assigned/unassigned Supervisor scope, forbidden non-demo Outlet relationships,
  role denial, production rejection, write-disabled fallback, Web switch revocation,
  linking rejection, Telegram switching/logout/expiry and disabled personas.
- Existing read-only simulation tests, real-account operation tests and guarded
  fixture/provenance tests remain enabled, not skipped.
- Hono CLI batch: health 200; unauthenticated Visit read/write 401 (3/3).
- Configuration-focused tests: 6/6 passed.
- `pnpm test:deployment`: **195 passed, 12 failed** on this Windows host. The same
  12 failures were reproduced from an untouched `HEAD` archive in a temporary
  directory: Windows path separators, unsupported Unix permission/signal assumptions,
  symlink privilege (`EPERM`), and isolated source preparation. No new deployment
  failures remain. These out-of-scope platform failures were not hidden/skipped.
  Run this suite on the supported Linux CI host before deployment.
- No manual browser or live Telegram acceptance test was performed. Full Admin
  parity, identity-safe sandbox workflows and full scenarios A/B are not tested
  because they are not implemented.

## Development deployment (operator only; not executed)

This deploys **partial writable reporting**, not full Admin sandbox parity. First
review the unfinished requirements above and the test report. Back up the existing
development database using the established operator procedure. Do not seed over
an existing environment, delete records, or modify production resources.

```sh
node scripts/dev-sandbox-config.mjs
pnpm typecheck
pnpm lint
pnpm format:check
pnpm test:deployment
pnpm --filter @sales-visit/api test
pnpm build:web:dev
# Only after review and explicit operator authorization:
pnpm db:migrate:dev
pnpm deploy:api:dev
pnpm deploy:bot:dev
pnpm deploy:web:dev
```

Deploy schema before API/Bot. Re-login demo Telegram sessions after deployment.
Keep production demo flags false. Configure existing dedicated Bot secrets via
approved secret tooling, never source files or command-line literals. No refresh
or reset is part of deployment. Do not deploy if deployment verification has
unexplained failures.
