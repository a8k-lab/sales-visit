import { botActorSchema, type BotActor } from "@sales-visit/contracts";

import type { RealmEnvironment } from "./database-context.ts";
import { demoWriteEnabled } from "./demo-auth.ts";
import { IdentityOperations, type BootstrapEnvironment } from "./identity.ts";
import { createApp } from "./index.ts";
import { TelegramDemo, type TelegramDemoContext } from "./telegram-demo.ts";
import { hashToken, issueSession, liveAccount } from "./web-auth.ts";

// Private RPC adapter, NOT an HTTP proxy. Only these business routes are callable.
// Credentials are generated and consumed entirely inside this Worker; never returned
// to Telegram or RPC callers. Web handlers remain the single source of business rules.
const reads = new Set([
  "/dashboard/overview",
  "/dashboard/summary",
  "/sales-force",
  "/outlets",
  "/products",
  "/schedules",
  "/visits",
  "/stock-reports",
  "/supervisors",
  "/supervisor-assignments",
  "/admin/sales-force",
  "/admin/users/operations/new",
  "/admin/sales-force/operations/new",
  "/admin/outlets/operations/new",
  "/admin/user-import/template",
  "/admin/users",
]);
const writes = new Set([
  "/admin/sales-force/create",
  "/admin/sales-force/rename",
  "/admin/sales-force/delete",
  "/supervisor-assignments",
  "/admin/user-import/preview",
  "/admin/user-import/commit",
  "/admin/users/demo",
  "/admin/users/approve",
  "/admin/users/reject",
  "/admin/users/role",
  "/admin/users/enable",
  "/admin/users/disable",
  "/admin/outlets/create",
  "/admin/outlets/update",
  "/admin/outlets/delete",
]);
export type BusinessResponse =
  | { ok: true; data: unknown }
  | { ok: false; error: string; code?: string };
export async function botBusiness(
  env: ApiBindings & RealmEnvironment & BootstrapEnvironment,
  actor: BotActor,
  input: unknown,
  expectedDemo?: TelegramDemoContext
): Promise<BusinessResponse> {
  if (
    !botActorSchema.safeParse(actor).success ||
    !input ||
    typeof input !== "object"
  )
    return { ok: false, error: "Parameter tidak valid." };
  const {
    path,
    method = "GET",
    body,
    expectedContext,
  } = input as {
    path?: unknown;
    method?: unknown;
    body?: unknown;
    expectedContext?: unknown;
  };
  if (
    typeof path !== "string" ||
    path.length > 400000 ||
    !["GET", "POST", "PUT"].includes(String(method))
  )
    return { ok: false, error: "Parameter tidak valid." };
  const url = new URL(path, "https://internal.invalid");
  if (
    url.origin !== "https://internal.invalid" ||
    !path.startsWith("/") ||
    url.hash
  )
    return { ok: false, error: "Parameter tidak valid." };
  const reading = method === "GET";
  if (reading && body !== undefined)
    return { ok: false, error: "Parameter tidak valid." };
  if (
    !(reading
      ? reads.has(url.pathname) ||
        /^\/(visits|outlets|sales-force|stock-reports)\/[^/]+$/.test(
          url.pathname
        ) ||
        /^\/admin\/(users|sales-force|outlets)\/operations\/web:[^/]+$/.test(
          url.pathname
        )
      : writes.has(url.pathname))
  )
    return { ok: false, error: "Operasi tidak tersedia." };
  const selected = await new TelegramDemo(env).resolve(actor);
  if (selected === "expired")
    return { ok: false, error: "Sesi demo tidak tersedia." };
  if (
    expectedDemo &&
    (selected === "real" ||
      selected.generation !== expectedDemo.generation ||
      selected.account.id !== expectedDemo.account.id)
  )
    return {
      ok: false,
      error:
        "Akun berganti. Jalankan lagi perintah dengan akun yang sedang aktif.",
    };
  const inDemo = selected !== "real";
  if (inDemo && !reading && !demoWriteEnabled(env))
    return { ok: false, error: "Mode demo hanya baca." };
  const database = inDemo ? selected.database : env.DB;
  const identity = !inDemo
    ? await new IdentityOperations(env.DB, env).me(actor)
    : null;
  const account = inDemo
    ? selected.account
    : identity?.ok && identity.data
      ? await liveAccount(database, identity.data.id)
      : null;
  if (!account)
    return { ok: false, error: "Akses ditolak. Periksa akun melalui /me." };
  const actorContext = inDemo
    ? `demo:${selected.generation}`
    : `real:${account.id}`;
  // Consistency fence only: never selects a database or grants permission.
  if (expectedContext !== undefined && expectedContext !== actorContext)
    return {
      ok: false,
      error:
        "Akun berganti. Jalankan lagi perintah dengan akun yang sedang aktif.",
    };
  const issued = await issueSession(
    database,
    account,
    inDemo,
    undefined,
    inDemo
      ? { actorId: actor.telegramUserId, generation: selected.generation }
      : { actorId: actor.telegramUserId, generation: "real" },
    30000
  );
  if (!issued) return { ok: false, error: "Sesi demo tidak tersedia." };
  const token = issued.token,
    hash = await hashToken(token);
  try {
    const response = await createApp().fetch(
      new Request(url, {
        method: String(method),
        headers: {
          Authorization: `Bearer ${token}`,
          ...(body !== undefined ? { "Content-Type": "application/json" } : {}),
        },
        ...(body !== undefined ? { body: JSON.stringify(body) } : {}),
      }),
      env
    );
    const data: unknown = await response.json();
    return response.ok
      ? {
          ok: true,
          data:
            reading &&
            url.pathname.endsWith("/operations/new") &&
            data &&
            typeof data === "object"
              ? { ...data, actorContext }
              : data,
        }
      : {
          ok: false,
          code:
            typeof data === "object" &&
            data &&
            "error" in data &&
            typeof data.error === "string" &&
            /^[a-z_]{1,40}$/.test(data.error)
              ? data.error
              : undefined,
          error:
            response.status === 403 || response.status === 401
              ? "Akses ditolak. Periksa peran dan penugasan akun Anda."
              : response.status === 404
                ? "Data tidak ditemukan."
                : "Permintaan tidak bisa diproses. Periksa format perintah dan data terbaru sebelum mencoba lagi. Permintaan lama mungkin sudah kedaluwarsa.",
        };
  } finally {
    await database
      .prepare("DELETE FROM web_sessions WHERE token_hash = ?")
      .bind(hash)
      .run();
  }
}
