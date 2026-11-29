import {
  botActorSchema,
  planningIdSchema,
  type BotActor,
  type BotDemoResult,
  type DemoAccount,
  type Account,
} from "@sales-visit/contracts";

import {
  demoEnabled,
  demoWriteEnabled,
  demoEligibility,
  demoAccountQuery,
  type DemoEnvironment,
} from "./demo-auth.ts";
import type { DemoVisitSession } from "./visits/demo-store.ts";

type DemoEnv = DemoEnvironment & { DB: D1Database };
export const demoActorCte = `WITH actor AS (
  SELECT u.id AS userId, u.role, u.sales_force_id AS salesForceId FROM users u
  JOIN telegram_demo_sessions session ON session.user_id = u.id
  WHERE session.telegram_user_id = ? AND session.expires_at > unixepoch('subsec') * 1000
    AND ${demoEligibility}
)`;

export class TelegramDemo {
  private env: DemoEnv;
  constructor(env: DemoEnv) {
    this.env = env;
  }
  private valid(actor: BotActor) {
    return demoEnabled(this.env) && botActorSchema.safeParse(actor).success;
  }
  // A live credential takes precedence even when its account becomes ineligible:
  // fail closed, never silently execute a command as the real Admin underneath.
  async active(actor: BotActor) {
    if (!botActorSchema.safeParse(actor).success) return false;
    return !!(await this.env.DB.prepare(`SELECT 1 FROM telegram_demo_sessions
      WHERE telegram_user_id = ?`)
      .bind(actor.telegramUserId)
      .first());
  }
  async accounts(actor: BotActor) {
    if (!this.valid(actor)) return { ok: false } as const;
    const rows =
      await this.env.DB.prepare(`${demoAccountQuery} WHERE ${demoEligibility}
      ORDER BY u.role, u.display_name, u.id`).all<DemoAccount>();
    return { ok: true, items: rows.results } as const;
  }
  async login(actor: BotActor, accountId: unknown): Promise<BotDemoResult> {
    if (!this.valid(actor)) return { ok: false, code: "disabled" };
    const parsed = planningIdSchema.safeParse(accountId);
    if (!parsed.success) return { ok: false, code: "invalid" };
    const now = Date.now();
    // No target Telegram ID, role or owner is accepted from command input.
    // Eligibility is checked IN the atomic upsert, including account switches.
    // A failed lookup leaves any current session unchanged and discloses nothing
    // about real, disabled, missing or otherwise ineligible accounts.
    const generation = crypto.randomUUID();
    const [issued] = await this.env.DB.batch([
      this.env.DB.prepare(`INSERT INTO telegram_demo_sessions
        (telegram_user_id, user_id, created_at, expires_at, session_key)
        SELECT ?, u.id, ?, ?, ? FROM users u WHERE u.id = ? AND ${demoEligibility}
        ON CONFLICT (telegram_user_id) DO UPDATE SET user_id = excluded.user_id,
          created_at = excluded.created_at, expires_at = excluded.expires_at,
          session_key = excluded.session_key RETURNING user_id`).bind(
        actor.telegramUserId,
        now,
        now + 3600000,
        generation,
        parsed.data
      ),
      // Same-persona re-login also creates a new generation. Invalid logins do
      // not revoke the current draft; a successful switch clears it atomically.
      this.env.DB.prepare(`DELETE FROM telegram_demo_visit_drafts WHERE user_id = ?
        AND EXISTS(SELECT 1 FROM telegram_demo_sessions WHERE telegram_user_id = ? AND session_key = ?)`).bind(
        actor.telegramUserId,
        actor.telegramUserId,
        generation
      ),
    ]);
    if (!issued?.results.length) return { ok: false, code: "unavailable" };
    return this.status(actor);
  }
  async visitSession(
    actor: BotActor
  ): Promise<DemoVisitSession | "real" | "forbidden" | "expired"> {
    if (!botActorSchema.safeParse(actor).success) return "forbidden";
    const credential = await this.env.DB.prepare(
      "SELECT session_key FROM telegram_demo_sessions WHERE telegram_user_id=?"
    )
      .bind(actor.telegramUserId)
      .first<{ session_key: string }>();
    if (!credential) return "real";
    if (!this.valid(actor)) return "expired";
    // Retain an expired-session tombstone for wizard routing until explicit
    // logout/login; a late demo answer must not reach an underlying real draft.
    const status = await this.status(actor);
    if (!status.ok || !status.data || !credential.session_key) {
      await this.env.DB.prepare(`DELETE FROM telegram_demo_visit_drafts WHERE user_id=? AND session_key=?
        AND NOT EXISTS(SELECT 1 FROM telegram_demo_sessions WHERE telegram_user_id=? AND session_key=? AND expires_at>?)`)
        .bind(
          actor.telegramUserId,
          credential.session_key,
          actor.telegramUserId,
          credential.session_key,
          Date.now()
        )
        .run();
      return "expired";
    }
    if (status.data.account.role !== "sales_force") return "forbidden";
    return {
      key: credential.session_key,
      userId: status.data.account.id,
      salesForceId: status.data.account.salesForceId!,
      expiresAt: status.data.expiresAt,
    };
  }
  async status(actor: BotActor): Promise<BotDemoResult> {
    if (!this.valid(actor)) return { ok: false, code: "disabled" };
    const row = await this.env.DB.prepare(
      `SELECT account.*, session.expires_at AS expiresAt
      FROM (${demoAccountQuery} WHERE ${demoEligibility}) account
      JOIN telegram_demo_sessions session ON session.user_id = account.id
      WHERE session.telegram_user_id = ? AND session.expires_at > ?`
    )
      .bind(actor.telegramUserId, Date.now())
      .first<DemoAccount & { expiresAt: number }>();
    if (!row)
      return (await this.active(actor))
        ? { ok: false, code: "expired" }
        : { ok: true, data: null };
    const { expiresAt, ...account } = row;
    return {
      ok: true,
      data: {
        account,
        expiresAt,
        ...(demoWriteEnabled(this.env) ? { writable: true } : {}),
      },
    };
  }
  async logout(actor: BotActor): Promise<BotDemoResult> {
    if (!botActorSchema.safeParse(actor).success)
      return { ok: false, code: "invalid" };
    await this.env.DB.prepare(
      "DELETE FROM telegram_demo_sessions WHERE telegram_user_id = ?"
    )
      .bind(actor.telegramUserId)
      .run();
    return { ok: true, data: null };
  }
  async me(actor: BotActor) {
    // No synthetic telegram_identities row: this projection displays the sender
    // separately from the selected internal demo account.
    const row = await this.env.DB.prepare(`${demoActorCte}
      SELECT u.id, ? AS telegramUserId, u.status, u.role, u.sales_force_id AS salesForceId,
        NULL AS username, trim(u.display_name) AS firstName, NULL AS lastName,
        u.created_at AS createdAt FROM users u JOIN actor ON actor.userId = u.id`)
      .bind(actor.telegramUserId, actor.telegramUserId)
      .first<Account>();
    return { ok: true, data: row } as const;
  }
}
