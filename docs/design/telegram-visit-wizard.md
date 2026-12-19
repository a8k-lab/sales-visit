# Authenticated text-command Telegram Visit workflow

Current command grammar and examples: [Telegram command reference](../telegram-bot-reference.md). Current creation policy: [ADR-0009](../adr/0009-command-only-telegram-and-visit-owned-stock.md). This replaces the earlier five-step keyboard/minimal-wizard instructions; historical details remain in Git history.

## Trusted boundary

```text
verified private human message
  -> grammY command adapter: from.id + message.message_id
  -> IDENTITY Service Binding / BotIdentity.visitWizard
  -> API resolves live actor, effective account, realm, role and SF
  -> guarded durable draft transition
  -> createVisit: Visit + optional Stock Report/items atomically
  -> recoverable durable receipt
  -> escaped, bounded new text response
```

The Bot has no D1 binding and cannot supply trusted reporter/channel attribution. There is no public HTTP wizard route, spoofable identity header or development authorization bypass. The API's WorkerEntrypoint remains a private service-binding capability. Public Web writes require their own live SF Bearer session and UUID idempotency key.

## Flow and storage

Only an active SF with its unique current association can report. An existing recurring schedule assigning the Outlet to that SF on any weekday is required; each business batch rechecks it. Owner/Admin/Supervisor authority does not confer SF reporting authority.

`/kunjungan [BUSINESS_ID]` starts or resumes a draft. The current server time is captured when the Outlet is selected. Selecting a past/future schedule does not backdate reporting. The questions come from shared `visitQuestions`: reporting week, DigiPOS, the three Perdana SA/VF Data/VF Voice quantities, three explicit activity flags and Total Belanja. Stock is optional after those answers. Review precedes confirmation.

```text
outlet -> financial/activity questions -> stockChoice -> [stockItems] -> review
             <---- /kembali or /edit ---->                    |
                                                      submitting -> submitted
editable -> cancelled (explicit draft/revision confirmation)
editable -> expired
```

Existing SQL state names, including `notes`, are retained for schema/old-draft compatibility; question position derives from the validated payload, not process memory. Legacy fields remain readable. Invalid answers never advance. Ordinary text answers only the current question; unrelated commands, explicit searches and retired callbacks do not become answers.

Real drafts use `telegram_visit_drafts`, keyed by registered User; Demo drafts use `telegram_demo_visit_drafts`, bound to verified sender and live session generation. A draft stores the generated UUID, pinned SF, payload, step, revision, private-chat message watermark and expiry. Drafts/receipts are private, not joined into operational history. A different active draft is never silently replaced.

Real editable TTL is 24 hours from creation, not sliding activity. Demo validity is bounded by its one-hour session. TTL is workflow validity, not a promised data-erasure deadline. Frozen uncertain submissions retain their key/payload. Starting explicitly after a completed/cancelled/expired workflow generates a new logical key; no background task creates reports.

## Editing and destructive actions

`/draft`, `/kembali`, `/edit`, `/review` and `/konfirmasi` provide navigation without keyboards. Section editing preserves other values. Direct answered-field editing uses the same shared numeric/boolean/period validation. Incomplete fields are not invented to make review pass.

Changing Outlet first explains removal of all dependent answers and stock. `/edit outlet KONFIRMASI UUID:REV` confirms that reset; the next Outlet is resolved under current assignment rules. `/batal KONFIRMASI UUID:REV` discards only the specified unsent draft. `/lewati KONFIRMASI UUID:REV` confirms omission of selected stock. `/edit lanjut` dismisses pending prompts without deleting values.

CAS compares owner, key, revision, current authority and a newer message watermark. A loser returns current progress instead of applying its answer to a new question. A bare old confirmation does not gain a new key pin from an adapter peek. Explicit receipt tokens may recover their own frozen key, never a different draft. Cancellation checks that no deterministic committed Visit/report exists.

## Stock section

Contextual commands are `/cariproduk`, `/tambahstok`, `/editstok`, `/hapusstok`, `/lihatstok`, `/selesai` and `/lewati`. They operate only in an editable Visit stock context; no command independently submits stock. `/produklanjut` aliases `/selesai`, not catalog pagination.

Search uses the full active catalog in 25-item keyset pages. Returned text includes the exact query/cursor and draft pin for the next `/cariproduk` command. Selected items survive search. Stock contains at most 100 unique products. Zero is valid. Bulk add/edit validates every row before one draft transition; invalid products/quantities, duplicates, missing edit targets or limits reject the batch without partial changes or silent add-overwrites.

Finish requires items. Skipping with existing selections requires explicit confirmation and does not claim those quantities were submitted. Review displays the included stock. Inactive-product recovery removes only ineligible choices, retaining other Visit answers and quantities for explicit correction.

## Atomic persistence and receipts

API constructs trusted SF/channel context. Confirmation conditionally freezes `review -> submitting`, then calls shared `createVisit` with the same UUID, event time and normalized payload. Current actor/session, realm, role, association, assignment, products and frozen key/state are checked at persistence, not merely in chat or preflight.

Visit, optional Stock Report, items and Demo audit commit in one D1 business batch. Every new report requires the correct parent, Outlet, reporter, channel and realm, and the serialized insert rejects a second report. A post-write graph check aborts incomplete submissions. Missing/invalid products cannot leave an orphan/partial Visit-stock graph.

The business batch and draft finalization are separate recoverable writes; neither is transactional with Telegram delivery. The actual persisted Stock Report ID is recovered from storage, not guessed. Retries compare the same logical payload and recover the same result. Unknown results never trigger automatic business resubmission or a new UUID.

| Situation                                   | Recovery                                                                           |
| ------------------------------------------- | ---------------------------------------------------------------------------------- |
| Duplicate/concurrent confirmation           | Same deterministic persisted outcome; no duplicate report/items/audit.             |
| Commit succeeded, reply/finalization failed | Keep the frozen key and explicitly `/konfirmasi` to recover the receipt.           |
| No commit after an uncertain error          | A fresh explicit confirmation retries the same frozen logical operation.           |
| Cancellation races with submission          | Whichever guarded operation commits first wins; no committed report is deleted.    |
| Product deactivated                         | Preserve other answers; remove only invalid choices and require correction/review. |
| Role/SF/assignment/session revoked          | Fail closed; no new attribution, impersonation or Real fallback.                   |

Exactly-once replies, ordered Telegram delivery and notification redelivery are not promised. Web and Telegram histories read the same committed data and existing scopes.

## Historical stock and callback retirement

`/laporanstok` and RPC independent starts cannot create new drafts/reports. Historical independent stock remains valid, readable and labelled as such. No fake Visit/backfill, changed timestamp/reporter or deletion is permitted. Historical multiple linked reports remain readable; the new one-per-Visit rule applies to new creation.

An unfinished independent draft is inspectable and explicitly cancellable. A frozen old draft may recover only its already-committed matching report, including in read-only Demo. No shared independent creation service is called. The old draft cannot silently become a Visit.

All callback updates, including old `vw:`, `dv:`, `ti:` and approval/demo controls, are acknowledged locally and never dispatched. Legacy payload fields/wire markers remain only for read/rejection compatibility. Old navigation/search state is inert; the existing interaction table now holds expiring actor/effective-context-bound command continuation tokens.

## Demo and rollout

The same state machine uses a dedicated Demo store. Simulations persist private workflow state, not operational Visits/reports/IDs/audits. A simulation cannot be promoted after enabling writes. A committed writable Demo result remains persisted/recoverable after disabling writes. Expired/switched/disabled credentials never fall through to Real authority.

No new migration is needed on the existing 0025 baseline; prior migration files, nullable historical relationships, snapshots and journals remain unchanged. A separately authorized controlled release verifies both baselines and deploys compatible API then Bot. Do not reset/reseed existing data or roll back to a permissive old writer without review. See the [delivery and acceptance report](../telegram-operational-refactor-delivery.md).
