# Telegram operational command reference

Current policy: [ADR-0009](adr/0009-command-only-telegram-and-visit-owned-stock.md). Implementation, validation and operator acceptance: [delivery report](telegram-operational-refactor-delivery.md).

The Bot is a text-only operational interface to the shared API. It generates no inline keyboards, reply keyboards or URL buttons, and sends new responses rather than editing old messages. Ordinary Web URLs are text. Headings and copyable commands/identifiers use escaped HTML formatting; long output is split into bounded messages.

Only verified human senders in their own private chat reach operational handlers. Discovery is not authorization: the API checks the current account, realm, role, SF association and assignments. Owner is not interchangeable with Admin.

## Registry, roles and help

`packages/contracts/src/telegram-commands.ts` is the single metadata source for canonical names, aliases, descriptions, help, usage/examples, role visibility, contextual commands, write requirements and retirement. Alias handlers reuse the canonical implementation.

| Audience                    | Commands                                                                                                                    |
| --------------------------- | --------------------------------------------------------------------------------------------------------------------------- |
| General                     | `/start`, `/help`, `/me`, `/website`; `/register` where registration is available                                           |
| Active operational roles    | `/ringkasan`, `/outlet`, `/produk`, `/riwayat`, `/riwayatstok`, `/detailkunjungan`, `/detailstok`, `/target`, `/belumvisit` |
| SF with a valid association | `/jadwal`, `/kunjungan`, `/draft`, `/kembali`, `/edit`, `/review`, `/konfirmasi`, `/batal`                                  |
| Supervisor                  | `/tim`, `/salesforce`, `/jadwalsales` within the current team                                                               |
| Owner/Admin                 | `/salesforce`, `/jadwalsales`, `/supervisor`, `/pending`, `/approve`, `/reject`, `/user`                                    |
| Enabled Demo environment    | `/demo`, `/demo_login`, `/demo_status`, `/demo_logout`                                                                      |

Pending, rejected, disabled and unlinked SF accounts do not receive operational controls. Read-only Demo hides administrative write commands, but an eligible Demo SF can still simulate Visit entry.

`/help` is grouped by role and purpose. `/help kunjungan`, `/help edit`, `/help jadwal`, `/help riwayat` and `/help stok` explain the relevant syntax and restrictions. Help does not fabricate catalog results or grant permissions. Contextual stock commands and `/lanjut` are omitted from the primary Telegram menu.

| Canonical          | Callable aliases                                 |
| ------------------ | ------------------------------------------------ |
| `/ringkasan`       | `/summary`                                       |
| `/salesforce`      | `/detailsalesforce`                              |
| `/riwayat`         | `/riwayatvisit`                                  |
| `/riwayatstok`     | `/stockreport`                                   |
| `/detailkunjungan` | `/detailvisit`                                   |
| `/kunjungan`       | `/buatlaporankunjungan`, `/salesvisit`           |
| `/selesai`         | `/produklanjut`, only in the Visit stock section |

`/laporanstok` is deprecated and starts nothing. It explains that stock is optional inside `/kunjungan` and points to `/draft` for older drafts. It is not advertised in the primary menu.

## Start, discovery and pagination

`/start` shows the effective account/role, Real/Demo status, current Jakarta-day target/completion counts, report counts, draft guidance and permitted next commands. SF sees personal activity; Supervisor sees the assigned team; Owner/Admin see authorized realm totals. Read-only Demo is labelled as simulation, not persisted reporting.

```text
/outlet 4300014332
/outlet ASDA
/produk Internet
/produk q=Internet page=2
/salesforce SF001
/jadwal
/jadwal besok
/jadwal kemarin
/jadwal senin
/jadwal semua
/jadwalsales SF001 senin
/target date=2026-12-18
/belumvisit date=2026-12-18
```

Examples use illustrative IDs, not promised records. Use IDs actually returned by the selected realm. No-argument `/outlet` and `/produk` show usage/examples; they do not install a prompt that consumes the next draft answer. Query words remain explicit command parameters.

- General result pages contain at most ten rows. Copy the returned `/lanjut TOKEN` to continue with the same search, filter and scope.
- Tokens expire after ten minutes and are single-use, actor-bound and effective-context-bound. Worker restarts do not erase them. Wrong sender, realm/persona generation, role/link, capability, expiry or consumed tokens require a fresh search. Team membership is rechecked on each read.
- Explicit `page=N` uses a bounded offset. Invalid, duplicate, unknown or conflicting filters are rejected. Search/date/ID input is bounded; there is no process-local prompt state or unbounded catalog dump.
- Outlet business-ID lookup takes priority over fuzzy search. Leading zeros remain text. Missing business IDs display as unavailable. Ambiguous IDs are not selected automatically; ask an Admin to resolve the ambiguity.
- Special IDs use the existing reversible `~` base64url token syntax. Copy the supplied command exactly; never manually shorten or normalize its identifier.
- Product results come from active stored products, with actual product IDs and names. A product name/keyword is not a substitute for its ID in a stock mutation.

A recurring schedule is a plan, not attendance. Completion requires a committed Visit matching SF, Outlet and Jakarta day, from either channel. Multiple matching Visits complete one target. Drafts, simulations, stock reports, another SF or another day do not complete it. Members with zero targets remain visible. The current recurring plan is not a historical planning archive.

A new Visit selected from any schedule uses the current server reporting time, not the displayed schedule date. Supervisor schedule visibility does not expand the visit-based Outlet Directory or historical report scope.

## History and details

```text
/riwayat hariini
/riwayat mingguini
/riwayat bulanini
/riwayat semua
/riwayat dateFrom=2026-12-01 dateTo=2026-12-31 channel=telegram stock=with
/riwayat reportingWeek=2 reportingMonth=12 reportingYear=2026
/riwayatstok bulanini
/detailkunjungan ID_KUNJUNGAN
/detailstok ID_LAPORAN
```

Default history is today in Jakarta. `mingguini` and `bulanini` run from the calendar period's start through today. The manually reported Minggu ke-1–4 is a different field. Supported history filters include SF, Outlet, channel, dates/range, query and reporting period/stock inclusion where applicable. Backend filtering occurs before pagination. Invalid filters do not broaden the query.

Details use persisted records and shared read scopes. Missing legacy fields remain unavailable. Independent historical stock is labelled “Laporan mandiri lama (tanpa kunjungan)”; it remains readable without inventing a Visit. Existing historical multiple reports are retained.

## Visit entry and navigation

`/kunjungan [ID_OUTLET]` starts or resumes a durable Visit; it does not replace an active Visit or retired stock draft. Outlet entry uses an actual business ID from an authorized recurring assignment on any weekday. The backend rechecks association, realm, assignment and active products at submission.

The sequence is Outlet, reporting week, DigiPOS balance, Perdana SA, VF Data, VF Voice, outlet activity flags, Total Belanja, optional stock, then review. Numeric fields accept explicit zero, flags require Ya/Tidak, and reporting week is 1–4. Existing Rupiah parsing and Jakarta calendar rules remain shared. Only an explicit confirmation submits.

- `/draft`: show the current draft, values/step and expiry; do not start another report.
- `/kembali`: return to the previous editable question/section without wiping unrelated values.
- `/edit`: list available edits for an editable draft.
- `/edit periode`, `/edit digipos`, `/edit perdana`, `/edit vfdata`, `/edit vfvoice`, `/edit cvm`, `/edit voice`, `/edit digital`, `/edit belanja`, `/edit stok`: revisit the section, retaining unrelated answers.
- `/edit periode 3`, `/edit digipos 1000000`, `/edit belanja 750000`: change an already-answered single field with shared validation.
- `/review`: review a complete draft. Incomplete answers or unfinished included stock do not become defaults or silently disappear.
- `/konfirmasi`: submit/recover the current reviewed/frozen draft. The review also provides a draft-bound confirmation command.
- `/batal`: request cancellation; copy the returned `/batal KONFIRMASI UUID:REV` to delete only that unsent draft.

`/edit outlet` first explains that changing Outlet clears its dependent Visit answers and stock. Copy the supplied `/edit outlet KONFIRMASI UUID:REV`, then select the new authorized Outlet. `/edit lanjut` dismisses a pending edit/cancel/skip prompt without discarding data. A bare `KONFIRMASI`, an old revision or another draft's token is not consent.

Real editable drafts have a fixed 24-hour TTL; Demo drafts are bounded by their one-hour session. An explicit start can replace an expired/finished/cancelled draft with a fresh key, not an active one. Frozen ambiguous submissions retain their original key/payload for recovery. Unknown commands, searches and retired callbacks do not consume financial answers.

## Optional stock within the Visit

After Total Belanja the Bot asks whether to include stock. Choose Ya to enter the stock section, or Tidak to review without stock. No selection starts an independent Stock Report.

```text
/cariproduk Internet
/tambahstok ID_PRODUK 10
/editstok ID_PRODUK 15
/hapusstok ID_PRODUK
/lihatstok
/selesai
/lewati
```

Bulk addition or editing uses one ID/quantity pair per line:

```text
/tambahstok
ID_PRODUK_A 10
ID_PRODUK_B 0
ID_PRODUK_C 5
```

Use actual IDs from search; placeholders above are syntax examples. An entire batch is validated before changing the draft. Malformed/unknown/inactive products, negative/decimal/unsafe quantities, repeated IDs, adding an already-selected product, editing a missing product or exceeding 100 unique products rejects the batch without partial changes. Editing is explicit; `/tambahstok` never silently overwrites a quantity.

`/cariproduk` searches the full active catalog in keyset pages of 25, without a first-100 ceiling. Copy its returned `/cariproduk ... after=... draf=UUID:REV` for more results. It preserves selected items. `/produklanjut` is now `/selesai`, not a catalog-next command.

`/selesai` requires at least one valid item and returns to Visit review. `/lewati` with existing items explains the consequence and requires the supplied `/lewati KONFIRMASI UUID:REV`; skipping retains useful unsent selections but does not submit them. `/edit stok` from review returns to the stock section. No stock command independently writes a report.

Confirmation commits Visit plus its optional Stock Report/items in one atomic business batch. Every new report references the same authorized parent Visit, reporter, Outlet, realm and channel. New creation allows at most one report per Visit. There are no empty reports or fake Visits. Ineligible products detected at confirmation are removed from the draft while other answers/quantities remain available for correction.

Success displays only actual persisted Visit/Stock Report IDs, Outlet, time, submitted fields and whether stock was included. A transport error never causes an automatic business retry. For an uncertain result, keep the same draft/key and use `/konfirmasi` to check/recover; do not start a replacement report. Concurrent/repeated confirmations recover the same outcome. Cancellation cannot erase a committed report.

## Legacy callbacks and independent drafts

Historical `vw:`, `dv:`, `ti:`, demo picker, approval and unknown callbacks are acknowledged locally with text guidance. No callback data is dispatched to the API or changes a draft, persona, role, stock item or report. Historical messages are not edited merely to remove their controls.

An unfinished independent stock draft remains visible as retired. Inspect `/draft`, then explicitly cancel before starting a Visit. It cannot be converted into a fabricated Visit or newly persisted as independent stock. A frozen legacy draft may recover only its existing matching committed report, including a writable Demo receipt after writes are disabled. Historical records retain their IDs, items, timestamps, reporter, null Visit link and provenance.

## Demo and administration

Dedicated `DEMO_DB` is selected only through the verified sender's live Demo session. Expired, disabled, switched or invalid credentials never fall through to Real authority. Realm/persona changes also fence command continuations and draft actions. Bot persona selection does not change a browser session.

`readOnly` describes operational persistence capability, not role authority. Read-only Demo SF can simulate the same flow, with no operational Visit/Stock Report IDs, rows or audit writes. A simulation remains a simulation after enabling writes. A committed writable Demo receipt remains persisted after disabling writes. Owner/Admin/Supervisor never acquire SF controls merely because Demo is enabled.

Administrative chat mutations remain retired, including old confirmation suffixes and document captions. Authorized Owner/Admin receive an ordinary text Web destination; normal Web login/realm/role/audit rules still apply:

| Retired commands                                                                             | Web destination           |
| -------------------------------------------------------------------------------------------- | ------------------------- |
| `/tambahoutlet`, `/editoutlet`, `/hapusoutlet`                                               | `/outlets`                |
| `/tambahjadwal`                                                                              | `/schedules`              |
| `/tambahsalesforce`, `/editsalesforce`, `/hapussalesforce`                                   | `/master/sales-force`     |
| `/assignsupervisor`, `/unassignsupervisor`, `/penugasan`                                     | `/supervisor-assignments` |
| `/setrole`, `/disable`, `/enable`, `/templatepengguna`, `/importpengguna`, `/tambahakundemo` | `/users`                  |

Registration and explicit protected approval remain. `/pending` lists pending applicants with `/user ID`, `/approve ID sales_force KODE_SF` and `/reject ID` syntax. Select another role explicitly only after out-of-band verification and within current Owner/Admin authority. No callback or inferred association approves an applicant. Notifications target verified Real Telegram identities, never numeric-looking Demo references. Retained private planning RPC methods keep their backend guards; public retirement is not an authorization bypass.

## Menu synchronization and release

`/start`, `/help`, registration and Demo login/switch/logout refresh the per-private-chat menu. Menu/network failure cannot authorize or retry a business write. No BotFather/global-menu change, webhook rotation or new secret is required. Callback updates remain accepted only for safe retirement acknowledgements.

This change adds no migration on the existing 0025 baseline and requires no account/fixture reset or Web UI rewrite. A separately authorized controlled release must verify both D1 baselines and deploy compatible API then Bot; see the [delivery report](telegram-operational-refactor-delivery.md). No push, deployment or remote database operation is implied.
