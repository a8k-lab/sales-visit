# Telegram operational command reference

Current implementation: [delivery, security, verification and rollout](telegram-operational-refactor-delivery.md).

The Bot is an operational interface to the shared API, not a separate reporting database or a master-data administration interface. Only verified human senders in their own private chat reach these handlers. Command discovery does not grant authorization: the API rechecks the current account, realm, role and relevant assignments.

## Commands

The single registry is `packages/contracts/src/telegram-commands.ts`. Help, per-chat command menus, alias registration and operational command-role checks use this metadata.

| Audience                             | Canonical commands                                                                                                                      |
| ------------------------------------ | --------------------------------------------------------------------------------------------------------------------------------------- |
| Unregistered                         | `/start`, `/help`, `/register`, `/me`                                                                                                   |
| All active operational roles         | `/ringkasan`, `/outlet`, `/produk`, `/riwayat`, `/riwayatstok`, `/detailkunjungan`, `/detailstok`, `/target`, `/belumvisit`, `/website` |
| Sales Force with a valid association | `/jadwal`, `/kunjungan`, `/laporanstok`, `/draft`, `/kembali`, `/konfirmasi`, `/batal`                                                  |
| Supervisor                           | `/tim`, `/salesforce`, `/jadwalsales`                                                                                                   |
| Owner/Admin                          | `/salesforce`, `/jadwalsales`, `/supervisor`, `/pending`, `/approve`, `/reject`, `/user`                                                |
| Enabled Demo environment             | `/demo`, `/demo_login`, `/demo_status`, `/demo_logout`                                                                                  |

Pending, disabled and rejected accounts do not receive operational menus. Owner-only protection still applies to Owner targets; Admin is not Owner. Contextual `/cariproduk` and `/produklanjut` remain available inside stock selection but are not advertised as general-purpose catalog commands.

### Legacy aliases

These reach the same handler, not a duplicate implementation:

| Canonical          | Accepted aliases                       |
| ------------------ | -------------------------------------- |
| `/ringkasan`       | `/summary`                             |
| `/salesforce`      | `/detailsalesforce`                    |
| `/riwayat`         | `/riwayatvisit`                        |
| `/riwayatstok`     | `/stockreport`                         |
| `/detailkunjungan` | `/detailvisit`                         |
| `/kunjungan`       | `/buatlaporankunjungan`, `/salesvisit` |

Aliases remain callable but do not crowd the primary command menu.

## Discovery, search and pagination

- `/start` opens a role-appropriate dashboard using persisted, authorized records. SF sees personal targets; Supervisor sees the current team; Owner/Admin see realm-wide operational totals.
- `/outlet`, `/produk` and `/salesforce` without a search open discovery/search rather than an unbounded catalog dump. `/jadwalsales` without a code offers authorized members.
- Result pages contain at most 10 rows. Buttons preserve search/filter/page state and keep opaque keys out of the displayed control syntax.
- Search prompts consume the next non-command text once. They expire after 10 minutes. Expired search text is not silently interpreted as a financial or stock answer. `/draft` or another explicit navigation command provides a recovery path.
- Menus prefer editing the existing Bot message. A non-editable message falls back to a new message. Long report details are split within Telegram's text limit.
- Inline callback data is at most 64 UTF-8 bytes. Navigation uses opaque, single-use, actor/effective-context-bound server state, not raw credentials or exposed continuation commands.
- Old, expired, consumed, wrong-actor or wrong-context buttons fail safely. A fresh navigation action remains usable even if the edited Telegram message has a lower message ID than a previous draft answer.

Examples:

```text
/outlet 001
/outlet Nama Outlet
/produk Voucher
/salesforce SF001
/jadwal
/jadwal senin
/jadwal semua
/jadwalsales SF001 selasa
/riwayat hariini
/riwayat mingguini
/riwayat bulanini
/riwayat semua
/riwayat dateFrom=2026-12-01 dateTo=2026-12-31 channel=telegram stock=with
/riwayat reportingWeek=2 reportingMonth=12 reportingYear=2026
/riwayatstok date=2026-12-01 channel=telegram
```

Advanced retained filters include member/outlet IDs, channel, date/range, search, reporting period and optional stock inclusion where applicable. Use interactive selectors for ordinary operation. Invalid/duplicate filters are rejected; dates use Jakarta business boundaries. Calendar weeks and the manually reported **Minggu ke-1–4** are different concepts.

Exact outlet business-ID lookup takes priority over fuzzy results. Duplicate business IDs require choosing a specific accessible record, not guessing or replacing its immutable key. Missing business metadata displays as unavailable rather than an invented code. SF member-detail reads use exact query values, preserving slash/dot/long legacy keys without URL path normalization.

## Schedules, targets and Supervisor scope

A recurring schedule is a plan, never completion evidence. A target is one SF–Outlet–Jakarta-day pair. Completion requires a committed Visit by that same SF at that outlet within that applicable day, regardless of Web/Telegram channel. Multiple matching Visits complete one target; another member's Visit or another date does not.

Daily and calendar-week views expose completed/pending status, outstanding targets, actual Visits outside that day's targets, and appropriate report/entry buttons. Members without targets remain visible in team/global counts. The current recurring plan is applied to the chosen date; it is not a historical archive of past planning changes.

A new Visit selected from a past/future schedule still uses the current server reporting time. No button fabricates or backdates a Visit.

Supervisor planning visibility does **not** expand the visit-based Outlet Directory or historical report scope. A scheduled-but-never-visited outlet can appear as a target while its directory/history endpoint remains unavailable to that Supervisor. Reassignment/unassignment affects the next read with the same session.

## Visit and stock drafts

`/kunjungan [ID_OUTLET]` starts or resumes the existing durable Visit workflow. It never silently replaces another active Visit or stock draft. `/draft` shows the current type/step and actual expiry; Real drafts have a 24-hour TTL, while Demo drafts are additionally bounded by their one-hour session.

- Outlet names come from the selected database. SF Visit entry still requires an existing authorized recurring assignment on any weekday, revalidated on submission.
- Week/boolean choices, Back, Edit Data and cancellation use draft-key/revision-bound callbacks. Plain text remains supported.
- Progress is derived from the actual sections: Visit without optional stock has 18 steps, with stock 19; independent stock has 3. There is no phantom fixed step.
- Review supports editing the reporting period, DigiPOS balance, Perdana SA, VF Data, VF Voice, activity flags, Total Belanja and optional stock without clearing unrelated answers.
- Changing outlet explicitly confirms removal of dependent answers/items. Cancellation explicitly confirms deletion of the unsent draft. Old cancellation keyboards do not bypass the new confirmation.
- Product buttons select an active product before asking for an integer quantity, including zero. Selected quantities survive search/pagination. Items can be changed/removed; selected-item pages contain 10 rows.
- Product catalog pages contain 25 active products, with full-catalog keyset search/pagination; there is no hidden first-100 catalog ceiling. A report remains bounded to 100 unique products.
- Back/review/skip retains useful unsent selections but never claims that skipped quantities were submitted.
- Inactive products are rechecked at persistence time. Recovery removes only ineligible choices and retains other quantities and Visit answers.
- `/konfirmasi` and repeated confirmation recover the same deterministic submission. Unknown outcomes do not invent a success or duplicate reports. A committed report cannot be erased by a competing cancellation.

`/laporanstok [ID_OUTLET]` is an **independent Stock Report**, not a Visit shortcut. It uses the shared stock operation, server-owned reporter/channel, persisted draft and stable idempotency key. It creates Stock Report/items atomically with `visitId` absent, and never inserts a fake Visit or increases Visit completion. A valid same-realm outlet need not be a recurring Visit target for an independent stock report. Existing linked Visit-plus-stock reporting remains supported by `/kunjungan`.

## Demo and `readOnly`

- Dedicated `DEMO_DB` is selected only through the verified actor's live Demo session. Missing/expired/disabled Demo never falls through to Real authorization or data.
- `OperationalSummary.readOnly` and registry `effective(...).readOnly` describe whether Demo **operational persistence** is disabled. They are not permission grants and do not replace role checks.
- Demo writes require the existing exact environment gates. Read-only Demo SF may run clearly labelled simulations, but simulations create no Visits, Stock Reports, report IDs or operational audits. Owner/Admin/Supervisor do not acquire SF reporting controls.
- A draft started as a simulation remains a simulation even if Demo writes are enabled later. A committed writable Demo report remains recoverable if writes are disabled before finalization; it is not falsely relabelled an unsaved simulation.
- Demo write actions such as approval are hidden/denied when read-only. Realm, persona generation, role/link and write-capability changes invalidate old navigation.
- Bot persona changes do not change browser sessions. Verify/select Demo Mode separately before following a Web administration link.

## Administration moved to Web

The following public Bot mutations no longer dispatch a write, even with a legacy `KONFIRMASI` suffix or document caption. Authorized Owner/Admin receive a Web destination; unauthorized accounts receive no administrative navigation.

| Retired commands                                                                             | Existing Web replacement  |
| -------------------------------------------------------------------------------------------- | ------------------------- |
| `/tambahoutlet`, `/editoutlet`, `/hapusoutlet`                                               | `/outlets`                |
| `/tambahjadwal`                                                                              | `/schedules`              |
| `/tambahsalesforce`, `/editsalesforce`, `/hapussalesforce`                                   | `/master/sales-force`     |
| `/assignsupervisor`, `/unassignsupervisor`, `/penugasan`                                     | `/supervisor-assignments` |
| `/setrole`, `/disable`, `/enable`, `/templatepengguna`, `/importpengguna`, `/tambahakundemo` | `/users`                  |

Web destinations use the configured allowed origin, no authentication token in the URL, normal Web login, current role/realm gates, reference checks and mutation receipts/audits. Existing private planning RPC methods are retained for compatibility; retiring chat handlers does not weaken those backend policies.

Registration/approval stay available. `/pending` provides explicit role selection and, for SF, explicit association plus confirmation. No applicant is auto-promoted to Admin, Owner or an arbitrary SF. `/approve ID role [KODE_SF]` and `/reject ID` remain supported. Decisions check live protected-role/status/association rules and use existing audit authority. Notifications go only to verified Real Telegram identities, never numeric-looking Demo references.

## Telegram command menu synchronization

`/start`, `/help`, registration and Demo login/switch/logout refresh the per-private-chat menu. Denials refresh discovery as needed. A Telegram menu/network failure is nonfatal and cannot authorize a request. No BotFather global command update, webhook rotation or new secret is needed.

## Verification and release

See the [delivery report](telegram-operational-refactor-delivery.md) for exact checks, known warnings, local-only evidence, migration order and manual acceptance. Apply **0025 to both databases before API → Bot**, on top of the existing 0024 baseline. Existing accounts/fixtures need no reseed or reset.
