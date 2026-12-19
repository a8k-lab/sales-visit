import {
  approvalSchema,
  rejectionSchema,
  planningIdSchema,
  type BotIdentityService,
  type Account,
} from "@sales-visit/contracts";
import type { Bot, Context } from "grammy";

import { actor } from "../actor.ts";
import { reportHandledFailure } from "../diagnostics.ts";
import { runOperation } from "../operational.ts";
import { label, decodeToken } from "../planning/shared.ts";
import { registerCommand } from "../registry.ts";
import { renderScreen } from "../screen.ts";
import { identityFailureText } from "./failure.ts";
import { helpSections } from "./help.ts";
import { syncCommandMenu, refreshCommandMenu } from "./menu.ts";
const statuses = {
  pending: "Menunggu persetujuan",
  active: "Aktif",
  disabled: "Nonaktif",
  rejected: "Ditolak",
};
export function registerCommands(bot: Bot, api: BotIdentityService) {
  registerCommand(bot, "register", async (ctx) => {
    const r = await api.register(actor(ctx));
    await ctx.reply(
      r.ok
        ? `Status registrasi: ${statuses[r.data.status].toLowerCase()}.`
        : identityFailureText(r.code)
    );
    await refreshCommandMenu(ctx, api);
  });
  registerCommand(bot, "start", async (ctx) => {
    await refreshCommandMenu(ctx, api);
    await runOperation(ctx, api, { action: "open", view: "home" });
  });
  registerCommand(bot, "help", async (ctx) => {
    const [p, d] = await Promise.all([
      api.me(actor(ctx)),
      api.demoStatus(actor(ctx)),
    ]);
    await syncCommandMenu(
      ctx,
      p.ok ? p.data : null,
      p.ok
        ? d
        : {
            ok: false,
            code: p.code === "demo_unavailable" ? "unavailable" : "expired",
          }
    );
    if (!p.ok) return ctx.reply(identityFailureText(p.code));
    await renderScreen(ctx, {
      text: helpSections(p.ok ? p.data : null, d, ctx.match).join("\n\n"),
    });
  });
  registerCommand(bot, "me", async (ctx) => {
    const r = await api.me(actor(ctx));
    if (!r.ok) return ctx.reply(identityFailureText(r.code));
    if (!r.data) return ctx.reply("Kamu belum terdaftar. Gunakan /register.");
    const a = r.data;
    await ctx.reply(
      `PROFIL PENGGUNA\nTelegram ID: ${a.realm === "demo" ? "Akun Demo" : a.telegramUserId}\nNama: ${label([a.firstName, a.lastName].filter(Boolean).join(" "))}\nRole: ${a.role === "sales_force" ? "Sales Force" : a.role === "owner" ? "Owner" : (a.role ?? "Belum ditetapkan")}\nStatus: ${statuses[a.status]}\nSales Force ID: ${label(a.salesForceId ?? "Belum terkait")}\n${a.realm === "demo" ? "Demo Mode" : "Akun Telegram"}\nTerdaftar: ${new Date(a.createdAt).toLocaleString("id-ID", { timeZone: "Asia/Jakarta" })} WIB`
    );
  });
  registerCommand(bot, "pending", (ctx) =>
    runOperation(ctx, api, {
      action: "open",
      view: "pending",
      params: ctx.match.trim() ? { after: ctx.match.trim() } : {},
    })
  );
  registerCommand(bot, "user", async (ctx) => {
    let id: string;
    try {
      id = decodeToken(ctx.match.trim());
    } catch {
      return ctx.reply("Format: /user ID. Salin ID dari /pending.");
    }
    if (!id)
      return ctx.reply("Penggunaan: /user ID_TELEGRAM atau ID akun Demo.");
    const r = await api.business(actor(ctx), {
      path:
        "/admin/users?" + new URLSearchParams({ limit: "1", telegramId: id }),
    });
    if (!r.ok) return ctx.reply(r.error);
    const items = (r.data as { items: Record<string, unknown>[] }).items;
    await ctx.reply(
      items.length
        ? items
            .map(
              (a) =>
                `DETAIL PENGGUNA\nNama: ${label(String(a.displayName ?? a.firstName ?? "Pengguna"))}\nStatus: ${label(String(a.status))}\nRole: ${label(String(a.role))}\nSales Force: ${label(String(a.salesForceId ?? "—"))}`
            )
            .join("\n")
        : "Pengguna tidak ditemukan."
    );
  });
  for (const command of ["approve", "reject"] as const)
    registerCommand(bot, command, async (ctx) => {
      const tokens = ctx.match.trim().split(/\s+/),
        demo = await api.demoStatus(actor(ctx));
      const schema =
        command === "approve"
          ? approvalSchema.safeExtend({
              telegramUserId:
                demo.ok && demo.data
                  ? planningIdSchema
                  : approvalSchema.shape.telegramUserId,
            })
          : rejectionSchema.safeExtend({
              telegramUserId:
                demo.ok && demo.data
                  ? planningIdSchema
                  : rejectionSchema.shape.telegramUserId,
            });
      const input = {
        telegramUserId: (() => {
          try {
            return decodeToken(tokens[0] ?? "");
          } catch {
            return undefined;
          }
        })(),
        ...(command === "approve"
          ? {
              role: tokens[1],
              ...(tokens[2]
                ? {
                    salesForceId: (() => {
                      try {
                        return decodeToken(tokens[2]);
                      } catch {
                        return undefined;
                      }
                    })(),
                  }
                : {}),
            }
          : {}),
      };
      if (
        tokens.length > (command === "approve" ? 3 : 1) ||
        !schema.safeParse(input).success
      )
        return ctx.reply(
          command === "approve"
            ? "Format: /approve ID owner|admin|supervisor atau /approve ID sales KODE_SF. Verifikasi identitas/asosiasi sebelum menyetujui."
            : "Format: /reject ID"
        );
      const result = await api[command](actor(ctx), input);
      if (!result.ok)
        return ctx.reply(
          "Akses ditolak. Keputusan tidak diterapkan sesuai status, kewenangan Owner/Admin atau asosiasi Sales Force. Periksa /pending dan /user."
        );
      await ctx.reply(
        command === "approve"
          ? `Registrasi disetujui. Role: ${result.data.role}.`
          : "Registrasi ditolak."
      );
      await notify(
        ctx,
        result.data,
        command === "approve"
          ? "Registrasi disetujui. Periksa /me dan /start."
          : "Registrasi ditolak. Hubungi administrator."
      );
    });
}
async function notify(ctx: Context, account: Account, text: string) {
  if (account.realm === "demo") return;
  try {
    await ctx.api.sendMessage(account.telegramUserId, text);
  } catch (e) {
    reportHandledFailure(ctx, e, "telegram_response");
    await ctx.reply(
      "Keputusan tersimpan, tetapi notifikasi gagal. Pengguna dapat memeriksa /me."
    );
  }
}
