# Telegram Bot Demo Mode

Demo uses the same [text-command workflow](telegram-bot-reference.md), reporting services and live permissions as Web, with a dedicated `DEMO_DB`. See the [database/session runbook](demo-database.md) for current bindings and [ADR-0009](adr/0009-command-only-telegram-and-visit-owned-stock.md) for Visit-owned stock creation.

## Local setup

Use Node 24 and pinned pnpm 10.30.1. Keep existing private configuration and local data. For a fresh local setup only, follow the [root guide](../README.md#local-development), migrate both local bindings and optionally prepare synthetic fixtures. Do not reset/reseed an existing dataset to enable the Bot. No remote operation, deployment or webhook change is required for local Demo selection.

Set the existing API flags privately:

```dotenv
APP_ENV="local"
DEMO_AUTH_ENABLED="true"
DEMO_WRITE_ENABLED="true"
```

Start API then Bot with `pnpm dev:api` and `pnpm dev:bot`; the existing `IDENTITY` service binding must connect locally. Use only a separately configured dedicated test bot. The API controls capabilities; there is no independent Bot write flag. Exact approved local/staging values are required. Production, missing/invalid environments and invalid flags fail closed.

## Select an account with text commands

1. Send `/demo` in your own private chat. It lists live eligible Owner, Admin, Supervisor and SF accounts from the shared Demo dataset, without buttons.
2. Copy `/demo_login ID_AKUN` from that list. Special IDs use the existing reversible `~` token format. No hardcoded account namespace or prior picker token grants access.
3. Use `/me`, `/demo_status`, `/start` and `/help` to inspect effective role, session expiry and permitted commands. Your Telegram ID remains the verified sender, not a Demo identity.
4. SF can use `/jadwal`, `/kunjungan`, `/edit`, `/review` and the contextual stock commands. Optional stock is saved only with the confirmed Visit. `/laporanstok` starts nothing.
5. `/demo_login ID_AKUN` switches accounts and rotates the one-hour session generation, including reselecting the same account. An invalid selection leaves the current session unchanged.
6. `/demo_logout` explicitly ends Demo and restores the original Real account/role. Expiry never silently restores Real authority; re-login or explicitly log out.

Account selection in the Bot does not change the Web browser session. Select Demo independently before following a Web management URL. No global BotFather menu update, token rotation or new webhook is needed. `/start`, `/help` and successful Demo login/switch/logout synchronize the private-chat command menu.

## Persistence versus simulation

| Effective account/capability                 | Reporting behavior                                                                                           |
| -------------------------------------------- | ------------------------------------------------------------------------------------------------------------ |
| Eligible Demo SF, writes enabled             | Shared atomic Visit plus optional linked Stock Report/items/audit in Demo DB only; actual IDs.               |
| Eligible Demo SF, writes disabled            | Same durable private draft/validation flow, clearly labelled simulation; no operational rows, IDs or audits. |
| Owner/Admin/Supervisor                       | Existing role-appropriate monitoring/administration, not SF reporting authority.                             |
| Expired/switched/ineligible/disabled session | Fail closed; no write or Real fallback.                                                                      |

`readOnly` describes operational persistence capability, not permission to act as another role. Administrative writes still require normal role, target ownership/protection and exact Demo write gates. Public Bot master-data/lifecycle mutations remain retired to normal Web destinations. Protected explicit approval retains its existing rules; Demo decisions never notify a numeric sandbox reference as a Real Telegram user.

A simulation draft remains a simulation even if writes are later enabled. A completed simulation is never promoted. A writable Demo report that committed before writes were disabled can recover its actual persisted receipt; it must not be relabelled an unsaved simulation. For uncertain results, retain the same draft/key and explicitly `/konfirmasi`; the Bot never automatically retries the business operation.

Every new Stock Report requires its correct authorized parent Visit, Outlet, SF, realm and channel. New creation allows at most one report per Visit. Shared Web/API services enforce this too, not merely the Bot. Historical independent reports and historical multiple reports remain readable and unchanged. An old independent draft cannot create a report or fake Visit; only an already-committed matching legacy receipt may be recovered.

## Isolation and freshness

- The verified Telegram sender is the authenticated actor. Current Demo credentials select the effective account, never synthesize a Real identity or alter another sender's session.
- `bot-service.ts` routes through the existing dedicated-D1 boundary. Demo credentials/drafts/business data stay in Demo DB. Real DB retains only authorized routing/control metadata and tombstones. Do not bind both realms to one database.
- Every use rechecks eligibility, status, role, unique SF link and session generation/expiry. Writes additionally check active products, marked same-realm parents and the current recurring Outlet assignment. Real and Demo cannot borrow each other's operational parents.
- Real pending drafts survive Demo selection. Realm/session changes invalidate their interaction revision rather than overwriting answers. Late Demo text/commands cannot mutate the resumed Real draft.
- Ordinary answers pin the originally observed draft/question/revision/context; a second peek cannot retarget them to a newer account or question. Destructive confirmations also pin their explicit draft token.
- General `/lanjut` tokens are actor/context-bound, one-use and ten-minute-lived. Current team assignments are rechecked. Product pagination carries query/cursor and draft pin explicitly; neither search consumes an implicit next message.
- All historical callbacks, including demo, `vw:`, `dv:` and `ti:`, are acknowledged locally and never reach RPC or alter either realm. Keep callback updates allowed for retirement acknowledgements; do not change the existing webhook.
- Business reads use shared API services and short-lived internal credentials, removed after use and never returned to Telegram. Audits distinguish actual actor from effective persona. No secrets or raw payloads belong in diagnostics.

There is no cross-database transaction guarantee for already-committed in-flight work. A later switch does not rewrite a legitimate earlier commit. SQL guards fence new work at its selected-realm persistence boundary.

## Current data and bindings

Use the existing independently bound Real `sales-visit-dev` and Demo `sales-visit-demo` targets described in [the database runbook](demo-database.md). The reserved `sales-visit` database is not a rollout target. Preserve Worker names, URLs, Service Binding, origins, Telegram credentials and existing verified identities.

Both Web and Bot read the same selected-realm catalog, schedules and reports. Missing/unclassified/unauthorized records produce bounded empty/not-found results, never fabricated IDs or a Real fallback. New Demo accounts may legitimately have zero schedules; explicitly provision authorized Demo assignments through existing management, not a seed/reset shortcut.

The existing migration history through 0025 supports this command-only change. No new migration, schema rewrite, account reset or fixture refresh is required. Separately authorized release is compatible API then Bot; source-input compatibility checks, not health alone, establish RPC support. Historical shared-database/keyboard instructions are superseded by this document.

## Offline checks and operator acceptance

```sh
pnpm --filter @sales-visit/api test
pnpm --filter @sales-visit/contracts test
pnpm typecheck
pnpm check
pnpm test:deployment
```

Automated tests use disposable migrated D1 and mocked Telegram transport. Before separately authorized rollout, manually check the [delivery acceptance matrix](telegram-operational-refactor-delivery.md): writable/read-only SF, assigned Supervisor, Owner/Admin, switching, expiry, old callbacks, duplicate/uncertain confirmation, Web visibility and unchanged Real data. These documents do not claim live Telegram/device acceptance or authorize a deployment, remote migration, refresh or reset.
