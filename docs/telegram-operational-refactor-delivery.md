# Telegram operational refactor delivery

## Scope and baseline

Work started from local `main` at `0bde588`. Existing Sales Force/Outlet/Product administration, historical attribution, Owner recovery policy, Web forms, dedicated Real/Demo bindings and authentication settings were preserved. No commit, remote migration/query, deployment, seed/reset, secret change or webhook change was performed.

This is an implemented Bot/API/contract/schema extension, not a plan. The [current command reference](telegram-bot-reference.md) is the usage authority; earlier delivery reports describe their historical releases.

## Delivered

1. **One typed command registry**: canonical Indonesian names, compatible aliases, descriptions, audience, Demo/write/context flags and Web deprecation destinations. Help and per-chat menus no longer parse each other's text or duplicate role lists.
2. **Operational dashboards/navigation**: live role-scoped metrics; personal SF, current Supervisor team, realm-wide Owner/Admin; search/discovery; bounded result pages; single-use durable actor/context-bound navigation; keyboard-size bounds; edit-message preference and safe delivery fallback.
3. **Safe administration retirement**: all retired commands and import captions stop before legacy writes/downloads. Web Outlet, Schedules, Sales Force, Supervisor assignment and User management are existing replacements. Registration/approval remain explicit and protected. Legacy private planning APIs remain compatible and separately tested.
4. **Persisted completion**: SF/outlet/Jakarta-day matching, Web and Telegram channels, daily/week views, completed/pending and outside-target Visits. A plan, another member's Visit, an unsent draft or a simulation is never completion.
5. **Durable reporting UX**: draft status/resume, derived progress, Back, review-section editing, explicit outlet reset/cancellation, named active-product selection, quantity editing/removal, selected-item/catalog pagination, preserved answers, inactive-product recovery and committed-outcome recovery.
6. **Independent stock reporting**: `/laporanstok` uses the shared atomic/idempotent Stock Report operation with Telegram attribution, no linked/fabricated Visit. Existing optional Visit-plus-stock and all historical reads remain intact.
7. **`readOnly` and Demo correctness**: common camel-case capability signal, readonly simulation labels, denied persistence/approval, sticky simulation drafts, recoverable committed Demo receipts across capability changes, no Real fallback, role/link/session/capability invalidation and separate D1 fixtures.

## Architecture and important files

- Contracts: `packages/contracts/src/telegram-commands.ts`, `telegram-operations.ts`, `visit-wizard.ts`, `summary.ts`, `identity.ts`, `telegram-diagnostics.ts` and exports.
- Bot: registry adapter, `operational.ts`, `screen.ts`; registration/help/menu/failure handlers; thin business/outlet/schedule adapters; existing Demo entrypoints; reporting renderer/callback handlers and private-chat middleware.
- API: `telegram-operations.ts`, `telegram-monitoring.ts`, Bot service/entrypoint; guarded shared report operations; Real/Demo durable wizard stores; inactive-product recovery; existing authorized catalog/history readers.
- Database: additive `0025_telegram_operations.sql`, matching Drizzle schema/snapshot/journal.
- Maintenance/release safety: Demo reset includes ephemeral interactions; recovery schema review advances to 0025 and retains a byte-exact schema guard below the existing D1 SQL bound. Release tests cover new API/shared-contract/migration paths.
- Tests: central-registry/help/adapter/private-chat/transport/native webhook tests, native dual-D1 operational scenarios, contract bounds/capability tests and populated migration/fixture tests. Retired-chat mutation tests now assert no writes; retained RPC/Web policy, audit, concurrency, reference and rollback coverage remains active.

### Durable interaction state

`telegram_interactions` stores opaque IDs, verified actor Telegram ID, effective-context key, kind, bounded JSON navigation/search state, expiry, consumption and creation time. It stores no authentication credentials. Navigation expires after 10 minutes. New screens supersede old screens; cleanup is bounded. Callback data contains only an opaque interaction ID/index, or an owned draft key/revision/action, within 64 UTF-8 bytes.

Context includes realm/persona generation, effective account, role, SF association and Demo write capability. Reads and state changes run under live SQL guards. Role/status/SF changes atomically invalidate navigation and advance draft revisions without deleting financial answers. Demo login installs its existing fail-closed route and invalidates paused Real keyboards in the same control-DB batch. No cross-D1 transaction is claimed.

Fresh actor-bound navigation binds the current draft revision before starting a report. This permits actions from an edited older Telegram message without discarding the plaintext message watermark or accepting an old draft revision.

### Reporting and truth

Real/Demo draft payloads distinguish Visit and independent stock workflows. Persisting stock reuses `createStockReport`; it is not implemented by making an empty Visit. Both reporting paths check live sender/account/session/realm/SF eligibility at the decisive batch boundary, current outlet eligibility, active products and the frozen submission key. Receipt finalization is recoverable separately from the atomic business commit. Cancellation cannot erase an already committed report.

Simulation mode is pinned in new Demo drafts and enforced at persistence. Enabling writes does not promote an unfinished/completed simulation. Disabling writes after a known business commit does not hide its real report ID or falsely assert that it was an unsaved simulation.

Summary `readOnly` is **not role authority**. It means operational Demo persistence is disabled; safely labelled simulations may remain available to eligible SF. Owner/Admin/Supervisor do not receive SF entry controls. Production cannot enable Demo by permissive/truthy flag values.

Historical Visits/reports/items keep original attribution. Inactive product history remains readable. Current Supervisor planning visibility does not broaden the visit-based Outlet Directory or reporter-scoped histories. Weekly/date views apply the current recurring plan, not an invented historical planning snapshot.

### Additive HTTP read behavior

Existing default readers remain available. Added opt-ins reuse their original authorization:

- Outlet page `businessId` exact match and `fields=business` for No. RS; ordinary lightweight projections remain unchanged.
- SF page exact `id` query, avoiding dot/slash normalization and preserving long stored identifiers.
- Stock page search, Jakarta date/range and channel filters; totals and rows share the same predicate.
- Supervisor selector optional bounded `limit`, preserving its previous default.

The new `telegram` operation is a private Service Binding method, not a public HTTP `/telegram` endpoint.

## Verified Web replacements

The current router/components and existing Web/API tests retain:

| Retired Bot capability                        | Web destination / implementation                                           |
| --------------------------------------------- | -------------------------------------------------------------------------- |
| Outlet create/edit/delete                     | `/outlets`, existing CAS/reference-safe dialogs                            |
| Recurring schedule administration             | `/schedules`, bulk/preview/edit/delete and live delegated scope            |
| SF master create/rename/delete                | `/master/sales-force`, existing tickets/outcomes/reference checks          |
| Supervisor association                        | `/supervisor-assignments`, existing current-team and protected-role policy |
| User role/status, import/template, Demo users | `/users`, existing action/import/Demo dialogs                              |

URLs use configured Web origins and carry no session token. A Bot persona switch never logs a browser into that persona; the Bot explicitly warns users to select the proper Web realm. No Web source page, role grant or binding was removed.

## Migration and fixture consistency

0025 creates one ephemeral navigation table/indexes and permission/recovery invalidation triggers. It does not rewrite existing users, products, outlets, schedules, Visits, stock or audits. Existing draft financial payloads survive; later permission changes only invalidate callback revisions. Schema/snapshot/journal and a seeded 0024 → 0025 upgrade are tested, including FKs and invalid JSON rejection.

Seed SQL is unchanged and no reseeding is required. Dedicated Demo fixture generation, reconciliation, transfer/reset protections and isolated local Wrangler fixture tests remain part of deployment/tooling verification. Do not reset either database to introduce this release.

## Verification receipts

Evidence is local/disposable: native D1, real Worker/RPC/webhook routing and a fictional outbound Telegram transport. No live Telegram-client, production-D1 or physical-device acceptance is claimed.

| Check                         | Final result                                                                                 |
| ----------------------------- | -------------------------------------------------------------------------------------------- |
| `pnpm typecheck`              | Passed across the workspace                                                                  |
| `pnpm check`                  | Passed; formatting clean, five existing lint warnings                                        |
| `pnpm -r --if-present test`   | **502 passed**, zero failures/skips: contracts 39, Web 88, DB 31, API 344                    |
| `pnpm test:deployment`        | **235 passed**, zero failures/skips                                                          |
| `pnpm build:web`              | Passed; existing >500 kB chunk warning                                                       |
| API/Bot esbuild bundles       | Both passed; local ESM builds, not deployments                                               |
| `drizzle-kit check`           | Passed                                                                                       |
| Hono CLI routes/request batch | Passed; 10 requests checked public authentication boundaries and no public `/telegram` route |
| `git diff --check`            | Passed; Git reports local LF/CRLF conversion notices                                         |

Total automated tests: **737 passed**, plus the Hono request checks. Workspace evidence: `/home/rtrivaldo/.cache/sales-refactor/telegram-refactor--r.log`; deployment evidence: `telegram-refactor-test:deployment.log` in the same directory. An earlier workspace invocation exceeded the tool's external 240-second execution cap; the complete rerun finished successfully without changing test timeouts. API/Bot bundles are unminified local compilation checks; the API bundle also produces esbuild's size advisory.

Known environment/baseline observations:

- Windows Application Control blocks launching the pinned pnpm shim in this session. Verification uses Node 24.16.0 / pnpm 10.30.1 in a disposable WSL mirror, excluding secrets, dependencies, dist and local Wrangler state from source synchronization.
- Earlier full regression runs exposed old assertions for intentionally retired chat CRUD, primary aliases, step counts and cancellation behavior. These were replaced with stronger new-behavior assertions and retained backend policy tests, not skipped or relaxed authorization checks.
- The new navigation table initially exceeded the recovery expression's review bound. Shorter collision-checked dictionary tokens retain exact reconstructed schema JSON and the unchanged SQL-size limit; native recovery and semantic-tampering tests verify it.
- Injected D1/Telegram/receipt failures intentionally emit sanitized diagnostics in tests; they are not unexplained production failures.
- Existing lint and Vite bundle warnings are reported with final receipts; thresholds/assertions/timeouts were not raised to hide failures.

## Operator rollout (separate authorization required)

Review/commit the work using the normal release process first. Do not deploy a Bot requiring `telegram` against an older API; source-compatibility release guards remain in effect.

Apply all pending forward migrations to **both** current databases, then release **API first, Bot second**. Baseline 0024 is required and is not edited. This release does not require a Web redeploy, new secret, webhook rotation or seed/reset.

Local operator commands, if updating an existing local environment:

```sh
pnpm db:migrate:local
pnpm db:migrate:demo:local
# Then start API before Bot using the existing local configuration.
pnpm dev:api
# Separate terminal:
pnpm dev:bot
```

Separately authorized **Development**, not production, rollout:

```sh
pnpm db:migrate:dev
pnpm db:migrate:demo:dev
pnpm deploy:api:dev
# Verify API health and compatible source/schema before proceeding.
pnpm deploy:bot:dev
```

Confirm the reviewed targets before running:

- Real `DB` / `sales-visit-dev`: `66aadb98-21f9-413e-8646-7347555b2268`.
- Demo `DEMO_DB` / `sales-visit-demo`: `d313490f-a701-4a14-bf4a-397d1ab00de5`.
- Reserved `sales-visit` is not a target.

Back up/review according to the existing deployment runbook. The guarded migration commands apply pending migrations; do not hand-edit old migrations, substitute a database ID, enable Owner recovery, alter secrets or run reset/cleanup commands as part of this rollout.

## Manual acceptance after an authorized rollout

1. Unregistered/pending/disabled: verify only general discovery, no operational data or SF instructions.
2. Each role: `/start`, `/help`, `/me`; check canonical per-chat menu, aliases, unauthorized direct commands and Web destination roles.
3. SF: select a scheduled outlet, complete/review/edit/back/cancel/resume; include/skip stock, search beyond the first catalog page, edit zero quantities and retry confirmation. Check exactly one shared Web-visible result.
4. Independent stock: use a valid same-realm outlet, submit quantities and confirm Stock Report/items without a Visit or Visit-completion increment.
5. Supervisor: current team, zero-target member, completed/pending filters; verify another team's data and never-visited directory history remain inaccessible. Reassign in Web and refresh the same Bot session.
6. Demo: select each role, check readonly simulation versus writable persistence, expiry/logout/role changes and old callbacks. Verify Real counts/history do not change.
7. Refresh menus with `/start` after release. Old messages may need replacement; this is deliberate revocation, not authorization fallback.
