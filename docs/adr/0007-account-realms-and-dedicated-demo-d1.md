# ADR-0007 — Isolate demo business data by account realm

- **Status:** Accepted for implementation; remote activation remains operator-gated
- **Date:** 2026-12-02

## Context

The active `sales-visit-dev` database contains production-critical real records
and legacy demo fixtures/testing records. Shared-table flags and fixture
provenance cannot remain the primary security boundary. The existing active API,
Bot and static Web Workers must serve both realms without duplicated business
schemas, services or deployments. The reserved future `sales-visit` DB is outside
this change.

This supersedes only ADR-0005's historical single-binding/deployment-name scope,
not its Cloudflare platform, API ownership, Service Binding or webhook decisions.
ADR-0002's shared authoritative Web/Bot reporting rule applies within each realm.
ADR-0006's static Web deployment remains unchanged.

## Decision

- Keep `sales-visit-api-dev`, `sales-visit-bot-dev` and `sales-visit-dev`.
- Route authenticated real accounts to DB / `sales-visit-dev` and demo accounts to
  DEMO_DB / `sales-visit-demo`. An unavailable demo DB never falls back to real.
- Use one Drizzle schema, migration history and business implementation. Keep
  request/RPC contexts immutable; never select DB via global state, client realm
  fields, Worker names, ID prefixes or APP_ENV alone.
- Validate opaque Web credentials in exactly one realm store. Telegram keeps the
  verified sender distinct from a selected demo persona. Minimal routing
  tombstones stay in real DB, with demo sessions/drafts/business data in DEMO_DB.
  No cross-database FK or atomic transaction is assumed.
- Preserve verified real first-Admin initialization and one-action OIDC login.
  Demo identity operations cannot create real Telegram identity associations or
  send notifications to unverified sandbox references.
- Retain real legacy filters and independent provenance until separately verified
  transfer/cleanup. Demo authorization uses normal role/assignment rules in the
  selected DB, not fixture provenance.
- Require exact target validation, owner-supplied demo UUID, backup/restore and
  maintenance-window evidence, canonical verification and explicit confirmations
  for remote maintenance. Transfer does not delete source records. Cleanup and
  audit-retaining reset are independent operations.

## Consequences

Shared Web/Bot services remain authoritative within each realm; product catalogs,
audits, receipts and business IDs can vary independently across DBs. Transition
failures require explicit recovery/re-login rather than a real-permission
fallback. Role/status checks remain live and transactional in the selected DB.
The price is coordinated dual migrations and a staged, operator-reviewed cutover.
There is no claim of cross-database atomicity or real-time push synchronization.

See the [operator runbook](../demo-database.md) and
[verification/progress checkpoint](../demo-database-refactor-progress.md). Remote
resources, migrations, transfers, cleanup and deployments are not performed by
this implementation.
