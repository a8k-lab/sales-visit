import {
  approvalSchema,
  botActorSchema,
  rejectionSchema,
  roleChangeSchema,
  telegramIdSchema,
  webOperationIdSchema,
  type Account,
  type BotActor,
  type IdentityResult,
} from "@sales-visit/contracts";

import {
  operationWriteGuard,
  operationWriteBindings,
} from "./admin-operation.ts";
import {
  managementGuard,
  managementUserScope,
  managementSfScope,
  sandboxAudit,
} from "./admin-sandbox.ts";
import { dedicatedDemoSql } from "./database-context.ts";
import type { DemoEnvironment } from "./demo-auth.ts";

export const accountQuery = `SELECT u.id, t.telegram_user_id AS telegramUserId, u.status, u.role,
  u.sales_force_id AS salesForceId, t.username, t.first_name AS firstName,
  t.last_name AS lastName, u.created_at AS createdAt
  FROM users u JOIN telegram_identities t ON t.user_id = u.id`;
// Web accounts may have no Telegram identity. Bot projections remain unchanged.
export const webAccountQuery = `SELECT u.id, u.display_name AS displayName,
  (SELECT sandbox_identity FROM demo_user_ownership WHERE user_id=u.id) AS sandboxIdentity,
  t.telegram_user_id AS telegramUserId, u.status, u.role,
  u.sales_force_id AS salesForceId, t.username, t.first_name AS firstName,
  t.last_name AS lastName, u.created_at AS createdAt
  FROM users u LEFT JOIN telegram_identities t ON t.user_id = u.id`;
const adminGuard = `EXISTS (SELECT 1 FROM users a JOIN telegram_identities ai ON ai.user_id = a.id
  WHERE ai.telegram_user_id = ? AND a.status = 'active' AND a.role = 'admin')`;
export const webAdminGuard = `EXISTS (SELECT 1 FROM web_sessions session JOIN users a ON a.id = session.user_id
  WHERE session.token_hash = ? AND session.revoked_at IS NULL
    AND session.expires_at > unixepoch('subsec') * 1000 AND a.status = 'active' AND a.role = 'admin'
    AND ((session.demo_mode=0 AND EXISTS(SELECT 1 FROM telegram_identities real_actor WHERE real_actor.user_id=a.id))
      OR (session.demo_mode=1 AND ${dedicatedDemoSql})))`;
type Authority =
  | BotActor
  | {
      sessionHash: string;
      operationId: string;
      sandbox?: { env: DemoEnvironment; demo: boolean };
    };
function authority(actor: Authority) {
  if ("sessionHash" in actor) {
    if (!/^[a-f0-9]{64}$/.test(actor.sessionHash)) return null;
    const demo = actor.sandbox?.demo ?? false;
    const guard = managementGuard(actor.sandbox?.env ?? {}, demo);
    const write = managementGuard(actor.sandbox?.env ?? {}, demo, true);
    return {
      decisionJoin: demo ? "LEFT JOIN" : "JOIN",
      userScope: managementUserScope("u", demo),
      sfScope: managementSfScope("sales_force", demo),
      key: actor.sessionHash,
      guard,
      writeGuard: `${write} AND ${operationWriteGuard}`,
      writeBindings: [
        actor.sessionHash,
        ...operationWriteBindings(actor.operationId),
      ],
      eventId: actor.operationId + ":" + crypto.randomUUID(),
      target: "u.id",
      join: "LEFT JOIN",
      query: webAccountQuery,
      actorId: "(SELECT user_id FROM web_sessions WHERE token_hash = ?)",
    };
  }
  if (!botActorSchema.safeParse(actor).success) return null;
  return {
    decisionJoin: "JOIN",
    userScope: managementUserScope("u", false),
    sfScope: managementSfScope("sales_force", false),
    key: actor.telegramUserId,
    guard: adminGuard,
    writeGuard: adminGuard,
    writeBindings: [actor.telegramUserId],
    eventId: crypto.randomUUID(),
    target: "t.telegram_user_id",
    join: "JOIN",
    query: accountQuery,
    actorId:
      "(SELECT user_id FROM telegram_identities WHERE telegram_user_id = ?)",
  };
}
const state = `json_object('status', u.status, 'role', u.role, 'salesForceId', u.sales_force_id)`;

// D1 batches are serialized transactions. No lifecycle decision relies on a stale
// preflight read: the audit INSERT checks actor, target and claim in the transaction.
// The following UPDATE is gated by this invocation's unique audit ID.
export type BootstrapEnvironment = { ID_TELEGRAM_ADMIN_PERTAMA?: string };
export class FirstAdminBootstrapError extends Error {}

export class IdentityOperations {
  private db: D1Database;
  private bootstrapEnv: BootstrapEnvironment;
  constructor(db: D1Database, bootstrapEnv: BootstrapEnvironment = {}) {
    this.db = db;
    this.bootstrapEnv = bootstrapEnv;
  }

  // INTERNAL trusted-auth adapter only. Call after OIDC proof + challenge
  // consumption, or from the capability-protected Bot RPC boundary. Never
  // expose this method as an HTTP/RPC operation accepting browser profile IDs.
  // This instance must hold the real DB, never a selected demo business DB.
  async bootstrapVerifiedTelegram(actor: BotActor): Promise<Account | null> {
    const configured = this.bootstrapEnv.ID_TELEGRAM_ADMIN_PERTAMA;
    if (!configured) return null;
    if (!telegramIdSchema.safeParse(configured).success)
      throw new FirstAdminBootstrapError(
        "Invalid ID_TELEGRAM_ADMIN_PERTAMA configuration"
      );
    const parsed = botActorSchema.safeParse(actor);
    if (!parsed.success || parsed.data.telegramUserId !== configured)
      return null;
    const input = parsed.data;
    const metadata = await this.db
      .prepare("SELECT realm FROM database_metadata WHERE singleton=1")
      .first<{ realm: string }>();
    if (metadata?.realm !== "real")
      throw new FirstAdminBootstrapError(
        "First Admin bootstrap requires the real authentication database"
      );
    const id = crypto.randomUUID();
    const eventId = crypto.randomUUID();
    // Legacy demo Admins are not real Admins. Retain independently classified
    // ownership evidence until the separate database transfer is complete.
    const noAdmin = `NOT EXISTS (SELECT 1 FROM users a WHERE a.role='admin'
      AND (EXISTS (SELECT 1 FROM telegram_identities t WHERE t.user_id=a.id)
        OR NOT EXISTS (SELECT 1 FROM demo_owned_user_ids d WHERE d.user_id=a.id)))`;
    await this.db.batch([
      this.db
        .prepare(`INSERT INTO users(id, status, role)
        SELECT ?, 'active', 'admin' WHERE ${noAdmin}
        AND NOT EXISTS (SELECT 1 FROM first_admin_bootstrap)
        AND NOT EXISTS (SELECT 1 FROM telegram_identities WHERE telegram_user_id=?)`)
        .bind(id, configured),
      this.db
        .prepare(`INSERT INTO telegram_identities
        (user_id, telegram_user_id, username, first_name, last_name)
        SELECT id, ?, ?, ?, ? FROM users WHERE id=?`)
        .bind(
          configured,
          input.username ?? null,
          input.firstName ?? null,
          input.lastName ?? null,
          id
        ),
      this.db
        .prepare(`INSERT INTO first_admin_bootstrap(singleton, user_id, telegram_user_id)
        SELECT 1, id, ? FROM users WHERE id=?`)
        .bind(configured, id),
      this.db
        .prepare(`INSERT INTO access_audit
        (id, actor_user_id, target_user_id, action, before_state, after_state)
        SELECT ?, id, id, 'register', 'null',
          json_object('status','active','role','admin','salesForceId',NULL,'bootstrap',1)
        FROM users WHERE id=?`)
        .bind(eventId, id),
    ]);
    const account = await this.account(configured);
    if (account?.status === "active" && account.role === "admin")
      return account;
    if (
      account ||
      (await this.db.prepare("SELECT 1 FROM first_admin_bootstrap").first())
    )
      throw new FirstAdminBootstrapError(
        "First Admin bootstrap conflict: inspect existing identity and initialization receipt; use audited operator recovery, not automatic promotion"
      );
    // An existing real Admin means initialization is closed. Normal login or
    // pending registration applies; never silently create another Admin.
    return null;
  }

  private account(telegramId: string) {
    return this.db
      .prepare(accountQuery + " WHERE t.telegram_user_id = ?")
      .bind(telegramId)
      .first<Account>();
  }

  async me(actor: BotActor): Promise<IdentityResult<Account | null>> {
    const parsed = botActorSchema.safeParse(actor);
    if (!parsed.success) return { ok: false, code: "invalid" };
    await this.bootstrapVerifiedTelegram(parsed.data);
    // Only fill unavailable metadata from the verified sender. Never alter account authority.
    await this.db
      .prepare(`UPDATE telegram_identities SET
      username = coalesce(username, ?), first_name = coalesce(first_name, ?), last_name = coalesce(last_name, ?),
      updated_at = unixepoch() * 1000
      WHERE telegram_user_id = ? AND ((username IS NULL AND ? IS NOT NULL)
        OR (first_name IS NULL AND ? IS NOT NULL) OR (last_name IS NULL AND ? IS NOT NULL))`)
      .bind(
        parsed.data.username ?? null,
        parsed.data.firstName ?? null,
        parsed.data.lastName ?? null,
        parsed.data.telegramUserId,
        parsed.data.username ?? null,
        parsed.data.firstName ?? null,
        parsed.data.lastName ?? null
      )
      .run();
    return { ok: true, data: await this.account(parsed.data.telegramUserId) };
  }

  async register(actor: BotActor): Promise<IdentityResult<Account>> {
    const parsed = botActorSchema.safeParse(actor);
    if (!parsed.success) return { ok: false, code: "invalid" };
    const input = parsed.data;
    const bootstrapped = await this.bootstrapVerifiedTelegram(input);
    if (bootstrapped) return { ok: true, data: bootstrapped };
    const id = crypto.randomUUID();
    const eventId = crypto.randomUUID();
    await this.db.batch([
      this.db
        .prepare(`INSERT INTO users (id)
        SELECT ? WHERE NOT EXISTS (SELECT 1 FROM telegram_identities WHERE telegram_user_id = ?)`)
        .bind(id, input.telegramUserId),
      this.db
        .prepare(`INSERT INTO telegram_identities (user_id, telegram_user_id, username, first_name, last_name)
        SELECT id, ?, ?, ?, ? FROM users WHERE id = ?`)
        .bind(
          input.telegramUserId,
          input.username ?? null,
          input.firstName ?? null,
          input.lastName ?? null,
          id
        ),
      this.db
        .prepare(
          "INSERT INTO access_audit (id, actor_user_id, target_user_id, action, before_state, after_state) SELECT ?, u.id, u.id, 'register', 'null', json_set(" +
            state +
            ", '$.telegramUserId', ?) FROM users u WHERE u.id = ?"
        )
        .bind(eventId, input.telegramUserId, id),
    ]);
    // Existing snapshots deliberately stay unchanged; profile changes never relink.
    return { ok: true, data: (await this.account(input.telegramUserId))! };
  }

  pending(actor: BotActor, after = "") {
    return this.listAccounts(actor, after, true);
  }

  users(actor: BotActor, after = "") {
    return this.listAccounts(actor, after, false);
  }

  private async listAccounts(
    actor: BotActor,
    after: string,
    pendingOnly: boolean
  ): Promise<IdentityResult<{ accounts: Account[]; next: string | null }>> {
    if (
      !botActorSchema.safeParse(actor).success ||
      typeof after !== "string" ||
      after.length > 256
    )
      return { ok: false, code: "invalid" };
    // Authorization and list share one D1 batch snapshot, including empty lists.
    const [permission, rows] = await this.db.batch([
      this.db
        .prepare("SELECT 1 AS allowed WHERE " + adminGuard)
        .bind(actor.telegramUserId),
      this.db
        .prepare(
          accountQuery +
            (pendingOnly ? " WHERE u.status = 'pending' AND " : " WHERE ") +
            "u.id > ? AND " +
            adminGuard +
            " ORDER BY u.id LIMIT 11"
        )
        .bind(after, actor.telegramUserId),
    ]);
    if (!permission || !rows) throw new Error("Incomplete D1 batch");
    if (!permission.results.length) return { ok: false, code: "forbidden" };
    // SAFETY: accountQuery selects precisely the Account aliases; D1 cannot infer SQL result shapes.
    const accounts = rows.results.slice(0, 10) as unknown as Account[];
    return {
      ok: true,
      data: {
        accounts,
        next: rows.results.length > 10 ? accounts.at(-1)!.id : null,
      },
    };
  }

  approve(actor: BotActor, input: unknown): Promise<IdentityResult<Account>> {
    if (!botActorSchema.safeParse(actor).success)
      return Promise.resolve({ ok: false, code: "invalid" });
    const parsed = approvalSchema.safeParse(input);
    if (!parsed.success) return Promise.resolve({ ok: false, code: "invalid" });
    return this.decide(
      actor,
      parsed.data.telegramUserId,
      "approve",
      parsed.data.role,
      parsed.data.salesForceId ?? null
    );
  }

  reject(actor: BotActor, input: unknown): Promise<IdentityResult<Account>> {
    if (!botActorSchema.safeParse(actor).success)
      return Promise.resolve({ ok: false, code: "invalid" });
    const parsed = rejectionSchema.safeParse(input);
    if (!parsed.success) return Promise.resolve({ ok: false, code: "invalid" });
    return this.decide(actor, parsed.data.telegramUserId, "reject", null, null);
  }

  setRole(actor: BotActor, input: unknown): Promise<IdentityResult<Account>> {
    if (!botActorSchema.safeParse(actor).success)
      return Promise.resolve({ ok: false, code: "invalid" });
    const parsed = roleChangeSchema.safeParse(input);
    if (!parsed.success) return Promise.resolve({ ok: false, code: "invalid" });
    return this.manage(
      actor,
      parsed.data.telegramUserId,
      "setrole",
      parsed.data.role,
      parsed.data.salesForceId ?? null
    );
  }

  disable(actor: BotActor, input: unknown): Promise<IdentityResult<Account>> {
    if (!botActorSchema.safeParse(actor).success)
      return Promise.resolve({ ok: false, code: "invalid" });
    const parsed = rejectionSchema.safeParse(input);
    if (!parsed.success) return Promise.resolve({ ok: false, code: "invalid" });
    return this.manage(actor, parsed.data.telegramUserId, "disable");
  }

  enable(actor: BotActor, input: unknown): Promise<IdentityResult<Account>> {
    if (!botActorSchema.safeParse(actor).success)
      return Promise.resolve({ ok: false, code: "invalid" });
    const parsed = rejectionSchema.safeParse(input);
    if (!parsed.success) return Promise.resolve({ ok: false, code: "invalid" });
    return this.manage(actor, parsed.data.telegramUserId, "enable");
  }

  // Internal Web adapter: not exposed on the BotIdentity RPC entrypoint. Targets
  // stay internal IDs all the way into SQL; the client never supplies an actor.
  webMutation(
    sessionHash: string,
    target: string,
    action: "approve" | "reject" | "setrole" | "disable" | "enable",
    role: Account["role"] = null,
    salesForceId: string | null,
    operationId: string,
    sandbox?: { env: DemoEnvironment; demo: boolean }
  ) {
    if (!webOperationIdSchema.safeParse(operationId).success)
      return Promise.resolve({ ok: false, code: "invalid" } as const);
    const actor = { sessionHash, operationId, sandbox };
    return action === "approve" || action === "reject"
      ? this.decide(actor, target, action, role, salesForceId)
      : this.manage(actor, target, action, role, salesForceId);
  }

  private async manage(
    actor: Authority,
    target: string,
    action: "setrole" | "disable" | "enable",
    role: Account["role"] = null,
    salesForceId: string | null = null
  ): Promise<IdentityResult<Account>> {
    const auth = authority(actor);
    if (!auth) return { ok: false, code: "invalid" };
    // All predicates execute in the serialized batch. Links survive non-SF roles
    // and disabling; changing an existing link requires a separate reviewed policy.
    const expectedStatus = action === "enable" ? "disabled" : "active";
    const reducesAdmin =
      action === "disable" || (action === "setrole" && role !== "admin");
    const eventId = auth.eventId;
    const [permission, audit, , , rows, admins] = await this.db.batch([
      this.db.prepare("SELECT 1 WHERE " + auth.guard).bind(auth.key),
      this.db
        .prepare(`WITH desired AS (SELECT ? AS action, ? AS role, ? AS sf),
        candidates AS (
          SELECT u.id, u.status, u.role, u.sales_force_id, d.action,
            CASE WHEN d.action = 'disable' THEN 'disabled' ELSE 'active' END AS next_status,
            CASE WHEN d.action = 'setrole' THEN d.role ELSE u.role END AS next_role,
            CASE WHEN d.action = 'setrole' AND d.role = 'sales_force' THEN d.sf ELSE u.sales_force_id END AS next_sf
          FROM users u ${auth.join} telegram_identities t ON t.user_id = u.id CROSS JOIN desired d
          WHERE ${auth.target} = ? AND ${auth.userScope}
            AND ${auth.writeGuard}
            AND u.status = ?
            AND (? = 0 OR u.role <> 'admin')
            AND (? = 0 OR u.role <> 'admin' OR
              (SELECT count(*) FROM users WHERE status = 'active' AND role = 'admin') > 1)
            AND (d.sf IS NULL OR (EXISTS (SELECT 1 FROM sales_force WHERE id = d.sf AND ${auth.sfScope})
              AND (u.sales_force_id IS NULL OR u.sales_force_id = d.sf)
              AND NOT EXISTS (SELECT 1 FROM users other WHERE other.sales_force_id = d.sf AND other.id <> u.id)))
        )
        INSERT INTO access_audit (id, actor_user_id, target_user_id, action, before_state, after_state)
        SELECT ?, ${auth.actorId}, id, action,
          json_object('status', status, 'role', role, 'salesForceId', sales_force_id),
          json_object('status', next_status, 'role', next_role, 'salesForceId', next_sf)
        FROM candidates WHERE status IS NOT next_status OR role IS NOT next_role OR sales_force_id IS NOT next_sf`)
        .bind(
          action,
          role,
          salesForceId,
          target,
          ...auth.writeBindings,
          expectedStatus,
          reducesAdmin ? 1 : 0,
          reducesAdmin ? 1 : 0,
          eventId,
          auth.key
        ),
      this.db
        .prepare(`INSERT INTO demo_user_ownership(user_id)
        SELECT target_user_id FROM access_audit WHERE id=? AND ${"sessionHash" in actor && actor.sandbox?.demo ? 1 : 0}=1
        ON CONFLICT(user_id) DO NOTHING`)
        .bind(eventId),
      this.db
        .prepare(`UPDATE users SET
        status = json_extract((SELECT after_state FROM access_audit WHERE id = ?), '$.status'),
        role = json_extract((SELECT after_state FROM access_audit WHERE id = ?), '$.role'),
        sales_force_id = json_extract((SELECT after_state FROM access_audit WHERE id = ?), '$.salesForceId'),
        updated_at = unixepoch() * 1000
        WHERE id = (SELECT target_user_id FROM access_audit WHERE id = ?)`)
        .bind(eventId, eventId, eventId, eventId),
      this.db
        .prepare(
          auth.query +
            ` WHERE ${auth.target} = ? AND ${auth.userScope} AND ` +
            auth.guard
        )
        .bind(target, auth.key),
      this.db.prepare(
        `SELECT count(*) AS n FROM users u WHERE status = 'active' AND role = 'admin' AND ${auth.userScope}`
      ),
      ...("sessionHash" in actor && actor.sandbox?.demo
        ? [
            await sandboxAudit(
              this.db,
              actor.sessionHash,
              [eventId],
              actor.sandbox.env,
              "access_audit"
            ),
          ]
        : []),
    ]);
    if (!permission || !audit || !rows) throw new Error("Incomplete D1 batch");
    if (!permission.results.length) return { ok: false, code: "forbidden" };
    // SAFETY: accountQuery selects exactly Account's aliases; D1 does not infer SQL shapes.
    const account = rows.results[0] as unknown as Account | undefined;
    if (!account) return { ok: false, code: "not_found" };
    if (audit.meta.changes) return { ok: true, data: account };
    // Idempotent repeats do not append a second audit event.
    const desiredStatus = action === "disable" ? "disabled" : "active";
    if (
      account.status === desiredStatus &&
      (action !== "setrole" ||
        (account.role === role &&
          (role !== "sales_force" || account.salesForceId === salesForceId)))
    )
      return { ok: true, data: account };
    if (
      account.status === "active" &&
      account.role === "admin" &&
      reducesAdmin
    ) {
      // Blanket Admin protection is stronger than the last-Admin invariant.
      return {
        ok: false,
        code:
          (admins?.results[0] as { n: number } | undefined)?.n === 1
            ? "last_admin"
            : "protected_admin",
      };
    }
    if (account.status !== expectedStatus)
      return { ok: false, code: "invalid_transition" };
    if (
      salesForceId &&
      account.salesForceId &&
      account.salesForceId !== salesForceId
    )
      return { ok: false, code: "association_locked" };
    return { ok: false, code: "sales_force_unavailable" };
  }

  private async decide(
    actor: Authority,
    target: string,
    action: "approve" | "reject",
    role: Account["role"],
    salesForceId: string | null
  ): Promise<IdentityResult<Account>> {
    const auth = authority(actor);
    if (
      !auth ||
      (!("sessionHash" in actor) && !telegramIdSchema.safeParse(target).success)
    )
      return { ok: false, code: "invalid" };
    const eventId = auth.eventId; // unique invocation, including for repeated operation IDs
    const status = action === "approve" ? "active" : "rejected";
    const [audit] = await this.db.batch([
      this.db
        .prepare(`INSERT INTO access_audit (id, actor_user_id, target_user_id, action, before_state, after_state)
        SELECT ?, ${auth.actorId}, u.id, ?,
          json_object('status', u.status, 'role', u.role, 'salesForceId', u.sales_force_id),
          json_object('status', ?, 'role', ?, 'salesForceId', ?)
        FROM users u ${auth.decisionJoin} telegram_identities t ON t.user_id = u.id
        WHERE ${auth.target} = ? AND ${auth.userScope} AND u.status = 'pending'
          AND u.role IS NULL AND u.sales_force_id IS NULL
          AND ${auth.writeGuard}
          AND (? IS NULL OR (EXISTS (SELECT 1 FROM sales_force WHERE id = ? AND ${auth.sfScope})
            AND NOT EXISTS (SELECT 1 FROM users WHERE sales_force_id = ?)))`)
        .bind(
          eventId,
          auth.key,
          action,
          status,
          role,
          salesForceId,
          target,
          ...auth.writeBindings,
          salesForceId,
          salesForceId,
          salesForceId
        ),
      this.db
        .prepare(`UPDATE users SET status = ?, role = ?, sales_force_id = ?, updated_at = unixepoch() * 1000
        WHERE id = (SELECT target_user_id FROM access_audit WHERE id = ?) AND status = 'pending'`)
        .bind(status, role, salesForceId, eventId),
      ...("sessionHash" in actor && actor.sandbox?.demo
        ? [
            this.db
              .prepare(
                `INSERT INTO demo_user_ownership(user_id) SELECT target_user_id FROM access_audit WHERE id=? ON CONFLICT(user_id) DO NOTHING`
              )
              .bind(eventId),
            await sandboxAudit(
              this.db,
              actor.sessionHash,
              [eventId],
              actor.sandbox.env,
              "access_audit"
            ),
          ]
        : []),
    ]);
    if (!audit) throw new Error("Incomplete D1 batch");
    // Recheck live authority before returning target data, including after writes.
    // The write and audit itself were authorized atomically above.
    // Safe explanations only after rechecking permission. No target disclosure to non-Admins.
    const permitted = await this.db
      .prepare("SELECT 1 AS allowed WHERE " + auth.guard)
      .bind(auth.key)
      .first();
    if (!permitted) return { ok: false, code: "forbidden" };
    const account = await this.db
      .prepare(
        auth.query +
          ` WHERE ${auth.target} = ? AND ${auth.userScope} AND ${auth.guard}`
      )
      .bind(target, auth.key)
      .first<Account>();
    if (!account) return { ok: false, code: "not_found" };
    if (audit.meta.changes) return { ok: true, data: account };
    if (account.status !== "pending" || account.role || account.salesForceId)
      return { ok: false, code: "not_pending" };
    return { ok: false, code: "sales_force_unavailable" };
  }
}
