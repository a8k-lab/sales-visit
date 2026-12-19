# Text-only Telegram and Visit-owned stock delivery

## Result and scope

Implemented from clean `main` at `6a8efe3af01b916ac686703b99b09db6d21a60ab`. The Bot now uses text commands and new text responses, without keyboards or message edits. Stock is optional inside a Visit. Every new Stock Report requires its authorized parent Visit, and a Visit with an existing report cannot receive another.

Current usage: [command reference](telegram-bot-reference.md). Decision/compatibility: [ADR-0009](adr/0009-command-only-telegram-and-visit-owned-stock.md). This replaces the earlier keyboard/independent-stock delivery report; its historical implementation and receipts remain in Git history.

No push, deployment, remote query/migration, production-data change, seed/reset, binding/credential/secret/webhook change or new commit was performed. Existing Web forms/navigation, Owner protections, dedicated realms and historical data remain. There is no new migration, dependency or lockfile change on the existing 0025 baseline.

## Inspection and implementation decisions

| Area           | Finding and resolution                                                                                                                                                                                                                                                                                    |
| -------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Registry       | Kept the centralized typed registry, alias adapter and role-aware menu/help pipeline. Added usage/examples/restrictions, `/edit`, `/review`, contextual stock commands and explicit retirement metadata.                                                                                                  |
| UI             | Replaced screen/button builders and implicit search prompts with command text. Shared renderer escapes untrusted text, formats headings/IDs/commands and splits output into independently balanced chunks of at most 3,900 characters. No inline/reply/URL keyboards or message edits are generated.      |
| Pagination     | Reused the existing interaction table for bounded, ten-minute, single-use actor/effective-context-bound command continuations. Old navigation/search records are inert. Reads recheck current authority/team membership; unsupported filters do not silently broaden a search.                            |
| Visit draft    | Preserved D1 durability, UUID/revision/message watermarks, TTL, role/association/assignment guards, edit/back/review and uncertainty recovery. New answer handling pins the initially observed question/draft/context instead of peeking again and retargeting a newer state.                             |
| Stock creation | Inspection found independent creation in the shared service and Real/Demo Telegram paths. Tightened the shared write contract and decisive D1 insert, not merely command visibility. Both combined Visit writes and retained authenticated linked-stock writes enforce the new parent/cardinality policy. |
| History        | ADR-0003/0008 permitted independent and multiple reports. ADR-0009 supersedes only new-creation policy. Nullable read/storage relationships and existing independent/multiple reports remain unchanged. No fake Visits, backfill, deletion or destructive uniqueness migration.                           |
| Demo           | Retained dedicated routing and exact gates. Simulations stay non-operational after capabilities change; committed writable receipts remain truthful/recoverable when writes are disabled.                                                                                                                 |
| Administration | Existing Web-only retirement remains. Registration/protected explicit approval and independently guarded private planning RPC compatibility remain; no new chat administration CRUD.                                                                                                                      |

## Delivered behavior

### Commands and discovery

- Registry-driven canonical Indonesian commands, required legacy aliases, grouped role help, detailed command/stock help and private-chat menu synchronization.
- SF/assigned-Supervisor/Owner/Admin dashboards use authorized persisted data, with Real/Demo status, Jakarta-day targets/completion, report/draft guidance and permitted next actions.
- Explicit `/outlet`, `/produk` and `/salesforce` search, actual stored IDs/names, leading-zero preservation, exact business-ID precedence, clear ambiguity/empty/error handling and bounded pages. No search consumes the next financial answer.
- `/jadwal` supports today, tomorrow, yesterday, weekday, all-week and explicit date. Monitoring, outstanding targets, team reads and Web/Telegram completion semantics remain shared. Plans/drafts/simulations/stock never become attendance.
- Histories/details retain current role/realm/reporter/parent scopes and truthful legacy missing values. Historical independent stock is labelled as such.
- `/produklanjut` now aliases contextual `/selesai`. `/laporanstok` is deprecated, absent from primary menus, and cannot start or replace a draft.

### Visit, editing and optional stock

- `/kunjungan [ID_OUTLET]`, `/draft`, `/kembali`, `/edit`, `/review`, `/konfirmasi` and confirmed `/batal` operate on the existing durable Visit state machine.
- Financial/activity questions reuse shared validation and Jakarta reporting context. Direct/section edits preserve unrelated answers. Review cannot invent missing required fields or silently omit unfinished included stock.
- Outlet reset, cancellation and skipping selected stock require the latest draft-key/revision token. `/edit lanjut` preserves values while dismissing a pending prompt. Stale confirmations cannot target another draft.
- Contextual `/cariproduk`, `/tambahstok`, `/editstok`, `/hapusstok`, `/lihatstok`, `/selesai` and `/lewati` support the Visit stock section. Full active-catalog search uses 25-row keyset pages, not a first-100 catalog ceiling.
- Bulk add/edit validates every row before one transition: existing active IDs, safe nonnegative integer quantities including zero, uniqueness, existing edit targets and a 100-product report cap. An invalid batch changes nothing; add never silently overwrites.
- Included stock commits with the Visit only after confirmation. Skipping with selections requires consent and does not claim they were submitted. Inactive-product recovery retains other quantities and Visit answers for correction.
- Success displays actual persisted Visit/Stock Report IDs and submitted data. Simulation displays no operational IDs. No API/storage transport failure causes an automatic business retry or a replacement UUID.

### Shared persistence invariants

`createStockReportSchema.visitId` is required for new writes; historical `StockReport` reads remain optional-link compatible. `POST /stock-reports` remains authenticated but requires a matching parent Outlet/SF/channel in the selected realm, and returns a conflict if that Visit already has a report. Observation timestamps remain independently valid; an artificial equality-to-Visit-time requirement was not introduced.

The shared report insert uses `INSERT ... SELECT` with live authority/parent checks and `NOT EXISTS` for another report on the Visit. D1 serializes competing batches, including different idempotency keys. Item/audit inserts require the actual parent report; post-write graph verification aborts incomplete business graphs. There is no unguarded application report-insert fallback.

Visit/report/items/audit commit atomically. Draft finalization remains separately recoverable. Repeated/concurrent confirmation uses the same key/payload and recovers the same saved outcome; committed records cannot be cancelled away. A bare old confirmation does not acquire a fresh pin from an adapter peek and recover a different newer frozen draft.

Real/Demo actor/session, role/status, unique SF link, current recurring Outlet assignment and active products are rechecked at the decisive persistence boundary. Reporter/channel attribution stays server-owned. No new administrative or cross-realm permission is granted.

### Legacy state and protocol

All callbacks, including old `vw:`, `dv:`, `ti:`, approval/demo and unknown controls, are acknowledged locally with retirement guidance. They never dispatch to the API, consume command tokens or mutate any draft/persona/report. Existing historical messages are not edited just to remove their controls.

An unfinished independent stock draft is inspectable and explicitly cancellable, never newly persisted or silently converted to a Visit. A frozen legacy draft can recover only its already-committed matching report. Native tests cover this in Real and read-only Demo, without extra stock, fake Visits or changed attribution.

Kept legacy JSON fields and wire markers only where needed to read/reject old state. Removed unused `TelegramAction`, button/notification/wizard screen fields and obsolete picker mutation implementations after checking repository consumers. The private `telegram` RPC remains private; public HTTP `/telegram` still returns 404. API/Bot are a coordinated protocol release, not a promise that an older Bot works throughout the transition.

## Important files and consumers

| Group               | Paths                                                                                                                                                                                                                                                                                                    |
| ------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Shared contracts    | `packages/contracts/src/{telegram-commands,telegram-operations,visit-wizard,write,summary}.ts`; corresponding contract tests.                                                                                                                                                                            |
| Bot                 | `apps/bot/src/{commands,operational,screen}.ts`, `visits/commands.ts`, `registration/{commands,help}.ts`, `planning/shared.ts`. Existing registry/menu, business/outlet/schedule/Demo adapters remain consumers.                                                                                         |
| API                 | `apps/api/src/{bot-service,telegram-operations,operations}.ts`, `visits/{wizard,demo-store}.ts`. Existing monitoring, catalog/history, identity, assignment and inactive-product services remain authoritative.                                                                                          |
| Focused regressions | `apps/api/tests/{telegram-operations,bot-text,bot-visits,bot-transport,bot-planning,bot-help,bot-callback-webhook,demo-visit-simulation,operational-management}.test.mjs`; reusable helpers under `tests/helpers/telegram-*.mjs`. Other updated API/contract assertions test behavior, not mutable copy. |
| Documentation       | Root/API/Bot READMEs, `CONTEXT.md`, command/wizard/Demo/API references, Owner/database/deployment notes, historical-milestone notices and ADR-0009 with supersession notices in ADR-0003/0008.                                                                                                           |

No Web source/tests/framework were added or rewritten. Existing combined Web submission still uses the same shared Visit operation. The legacy independent-entry summary capability is no longer advertised; linked stock belongs to Visit reporting. New HTTP parent/cardinality validation is the intentional write-contract change. Existing DB schema, migrations, snapshots, journal, seeds, recovery manifests/policy, deployment bindings, package manifests and lockfile are unchanged.

## Final validation receipts

All evidence is local/disposable: Node 24.16.0, pnpm 10.30.1, native migrated D1, real Worker/RPC/webhook boundaries and synthetic outbound Telegram transport. Windows Application Control blocks the pinned shim, so checks ran in the existing WSL mirror with secrets, `.git`, dependencies, dist and Wrangler state excluded from source synchronization.

| Check                                           | Result                                                                                     |
| ----------------------------------------------- | ------------------------------------------------------------------------------------------ |
| `pnpm typecheck`                                | Passed across workspaces; Worker types regenerated in the disposable mirror.               |
| `pnpm check`                                    | Passed; formatting clean, five unchanged baseline lint warnings.                           |
| `pnpm -r --if-present test`                     | 499 passed: contracts 39, Web 85, DB 29, API 346; zero failures/skips.                     |
| `pnpm test:deployment`                          | 234 passed; zero failures/skips.                                                           |
| `pnpm build:web`                                | Passed; existing large-chunk advisory remains.                                             |
| Local API/Bot ESM esbuild bundles               | Passed; API 2.3 MB and Bot 984.5 kB unminified. These are compilation checks, not uploads. |
| `pnpm --filter @sales-visit/db db:check`        | Passed.                                                                                    |
| Hono CLI routes + authentication batch          | Passed, 10/10 requests including unauthenticated writes and public `/telegram` 404.        |
| `git diff --check` and protected-file inventory | Passed; no schema/migration/configuration/dependency changes.                              |

Total: 733 automated tests passed, plus ten Hono request checks. No tests were skipped, no authorization/isolation assertions disabled and no timeouts increased. Keyboard/copy-oriented expectations were replaced with command/state/business-outcome assertions. One old catalog-next test now uses explicit keyset search and verifies `/produklanjut` finishes stock; its inactive-product and no-partial-write assertions remain.

Key additional regression evidence: malformed/duplicate bulk input leaves the draft unchanged; native mid-transaction product revocation rolls back the complete graph; live permission revocation prevents Visit/stock/items/audit; two keys cannot append reports to one Visit; role-aware stock help excludes monitors; old bare confirmation cannot recover a newer frozen key; answer handling retains its first draft/context; uncertain RPC failure calls the business operation once and exposes no raw exception.

Receipts on the verification host: `E:/tmp/textbot-{workspace-final,deployment-final,typecheck-final,check-final,build-web,build-api,build-bot,db-check,hono-routes,hono-batch}.log`. Reproduce code checks with the repository commands above. Bot esbuild is invoked through the API workspace's existing esbuild binary; no dependency was added. Sanitized injected-fault diagnostics are expected test evidence. Existing Wrangler Node-types/update advisories, size advisories and Windows LF/CRLF notices remain; thresholds were not relaxed to hide failures.

## Separately authorized rollout and rollback

1. Review the source and normal commit/release process. Do not push/deploy automatically.
2. Verify the existing Real `DB` and dedicated `DEMO_DB` baselines through 0025, correct binding targets and reviewed backups. This change has no pending migration of its own. Never reset/reseed or alter the reserved database to enable it.
3. Use a controlled window for compatible API then Bot. The existing source-input release guard must prove matching API/shared inputs; health alone is insufficient. An older Bot is not guaranteed full operation during the protocol transition.
4. No Web UI redeploy, new secret, BotFather/global command change or webhook rotation is required. Keep callback updates enabled for safe retirement acknowledgements.
5. Refresh `/start` or `/help`, then execute the manual checks below with consenting test users and approved synthetic data.
6. If rollback is needed, freeze affected writers and review data/protocol compatibility. Do not blindly restore a binary that permits independent/second stock creation or callback mutations. Preserve committed records and recovery keys; do not reverse old migrations or delete history.

No live Telegram, production, physical-device or Safari acceptance was performed. The following remains an operator checklist, not completed evidence.

## Manual acceptance matrix

| Scenario                                  | Expected outcome                                                                                                                                                   |
| ----------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| Unregistered/pending/disabled/unlinked SF | General guidance only; no operational data or reporting/approval authority.                                                                                        |
| Every active role                         | `/start`, grouped/detailed help and private menu match current role/realm; aliases share canonical behavior. No keyboards/message edits.                           |
| Search and continuation                   | Actual IDs/names, leading zeros and ambiguity preserved; no next-answer capture; old/consumed/expired/wrong-actor/context tokens cannot continue.                  |
| Dates/targets/team                        | Today/tomorrow/yesterday/weekday/all-week/range remain Jakarta-based; only committed matching Visits complete targets; reassignment takes effect on refresh.       |
| Visit without stock                       | Review/edit/back/cancel/resume work; one Visit, zero Stock Reports; same result visible in Web.                                                                    |
| Visit with stock                          | Zero, bulk, duplicate/invalid/inactive products, edit/remove, full-catalog pages and explicit skip behave safely; one Visit and one linked report/items.           |
| Reset/cancel/stale commands               | Only latest explicit consent discards dependent unsent values; old callbacks/pins/answers cannot target a newer draft or persona.                                  |
| Duplicate/uncertain confirmation          | Same original key/outcome; no automatic resubmission, duplicate records/audits or fabricated receipt IDs.                                                          |
| Legacy independent history/drafts         | Historical records remain readable/unchanged; deprecated creation does nothing; unfinished drafts can cancel; committed receipts recover without fake Visits.      |
| Demo writable/read-only/switch/expiry     | Correct dedicated data, sticky simulations, truthful committed receipts, no Real fallback or changed Real counts/history.                                          |
| Protected approval and Web links          | Explicit verified role/SF decisions, Owner protections and real-recipient notifications remain; retired CRUD only links authorized users to normal Web management. |
