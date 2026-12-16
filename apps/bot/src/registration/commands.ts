import {
  approvalSchema,
  rejectionSchema,
  roleChangeSchema,
  planningIdSchema,
  type Account,
  type BotIdentityService,
  type IdentityResult,
  type UserPage,
} from "@sales-visit/contracts";
import { Bot, type Context } from "grammy";

import { actor } from "../actor.ts";
import { label, replyBlocks } from "../planning/shared.ts";
import { helpSections } from "./help.ts";
import { commandMenu, syncCommandMenu } from "./menu.ts";

const sandboxRoleSchema = approvalSchema.safeExtend({
  telegramUserId: planningIdSchema,
});
const sandboxTargetSchema = rejectionSchema.safeExtend({
  telegramUserId: planningIdSchema,
});
const approvalUsage =
  "Format: /approve TELEGRAM_ID admin|supervisor\natau /approve TELEGRAM_ID sales SALES_FORCE_ID\nVerifikasi identitas Sales Force sebelum menyetujui akun.";
const errors = {
  invalid: "Format perintah tidak sesuai. Ketik /help untuk bantuan.",
  forbidden: "Akses ditolak. Perintah ini hanya untuk Admin aktif.",
  not_found: "Pengguna tidak ditemukan.",
  not_pending:
    "Akun tidak sedang menunggu persetujuan. Keputusan sebelumnya tetap berlaku, termasuk untuk akun nonaktif.",
  sales_force_unavailable:
    "Sales Force tidak ditemukan atau sudah tertaut ke akun lain. Hubungi Admin untuk memeriksanya.",
  invalid_transition:
    "Perubahan tidak berlaku untuk status akun ini. Pakai /setrole atau /disable untuk akun aktif, dan /enable untuk akun nonaktif. Setujui dulu akun yang masih menunggu. Akun yang ditolak tidak bisa diaktifkan.",
  protected_admin:
    "Bot tidak bisa menurunkan peran atau menonaktifkan Admin aktif. Hubungi operator untuk prosedur pemulihan.",
  last_admin:
    "Perubahan ditolak karena harus ada setidaknya satu Admin aktif. Hubungi operator untuk menjalankan prosedur pemulihan yang ditinjau terpisah.",
  association_locked:
    "Perintah ini tidak bisa mengganti tautan Sales Force yang sudah ada. Periksa tautan dan koordinasikan perubahan dengan operator.",
};
function statusMessage(account: Account | null): string {
  if (!account) return "Anda belum terdaftar. Ketik /register untuk mendaftar.";
  switch (account.status) {
    case "active":
      return `Akun Anda aktif. Peran: ${account.role}.`;
    case "pending":
      return "Pendaftaran menunggu persetujuan Admin. Ketik /me untuk cek status.";
    case "rejected":
      return "Pendaftaran Anda ditolak. Hubungi Admin. Pendaftaran ulang belum tersedia.";
    case "disabled":
      return "Akun Anda nonaktif. Hubungi Admin.";
  }
}
async function result<T>(
  ctx: Context,
  response: IdentityResult<T>
): Promise<T | undefined> {
  if (response.ok) return response.data;
  await ctx.reply(errors[response.code]);
  return undefined;
}
function profile(account: Account): string {
  return [
    "━━━━━━━━━━━━━━━━━━━━",
    "Profil pengguna",
    "━━━━━━━━━━━━━━━━━━━━",
    account.realm === "demo"
      ? `ID akun demo: ${account.id}\nID sandbox / aktor: ${account.telegramUserId}`
      : `ID Telegram: ${account.telegramUserId}`,
    `Nama pengguna: ${label(account.username ?? "-")}`,
    `Nama: ${label([account.firstName, account.lastName].filter(Boolean).join(" ")) || "-"}`,
    `Peran: ${account.role ?? "-"}`,
    `Status: ${account.status}`,
    `Kode Sales Force: ${label(account.salesForceId ?? "-")}`,
    `Terdaftar: ${new Date(account.createdAt).toLocaleString("id-ID", { timeZone: "Asia/Jakarta" })} WIB`,
  ].join("\n");
}
export function registerCommands(bot: Bot, api: BotIdentityService) {
  async function validMutation(ctx: Context, input: unknown, role: boolean) {
    const selected = await api.demoStatus(actor(ctx));
    const sandbox = selected.ok && selected.data !== null;
    return (
      role
        ? sandbox
          ? sandboxRoleSchema
          : roleChangeSchema
        : sandbox
          ? sandboxTargetSchema
          : rejectionSchema
    ).safeParse(input).success;
  }
  bot.command("register", async (ctx) => {
    const account = await result(ctx, await api.register(actor(ctx)));
    if (account) await ctx.reply(statusMessage(account));
  });
  bot.command("start", async (ctx) => {
    const response = await api.me(actor(ctx));
    if (!response.ok) {
      await result(ctx, response);
      return;
    }
    const demo = await api.demoStatus(actor(ctx));
    await syncCommandMenu(ctx, response.data, demo);
    const canCreateVisit = commandMenu(response.data, demo).some(
      (entry) => entry.command === "buatlaporankunjungan"
    );
    await ctx.reply(
      [
        "Selamat datang di Sales Visit Bot.",
        "",
        ...(!response.data ? ["Ketik /register untuk mendaftar."] : []),
        "Ketik /me untuk melihat profil.",
        "Ketik /help untuk melihat perintah.",
        ...(canCreateVisit
          ? [
              demo.ok && demo.data && !demo.data.writable
                ? "Coba simulasi dengan /buatlaporankunjungan atau /salesvisit. Data operasional tidak berubah."
                : "Buat laporan kunjungan dengan /buatlaporankunjungan atau /salesvisit.",
            ]
          : []),
        "",
        statusMessage(response.data),
        "Gunakan bot di chat pribadi.",
      ].join("\n")
    );
  });
  bot.command("help", async (ctx) => {
    const response = await api.me(actor(ctx));
    if (!response.ok) {
      await result(ctx, response);
      return;
    }
    // me() resolves demo before real authentication; status supplies the live
    // feature gate and selected role without modifying the session.
    const demo = await api.demoStatus(actor(ctx));
    await syncCommandMenu(ctx, response.data, demo);
    await replyBlocks(ctx, helpSections(response.data, demo));
  });
  bot.command("me", async (ctx) => {
    const response = await api.me(actor(ctx));
    if (!response.ok) {
      await result(ctx, response);
      return;
    }
    await ctx.reply(
      response.data ? profile(response.data) : statusMessage(null)
    );
  });
  bot.command("pending", async (ctx) => {
    const args = ctx.match.trim().split(/\s+/).filter(Boolean);
    if (args.length > 1) {
      await ctx.reply("Format: /pending [KURSOR]");
      return;
    }
    const page = await result(ctx, await api.pending(actor(ctx), args[0]));
    if (!page) return;
    if (!page.accounts.length) {
      await ctx.reply("Tidak ada pendaftaran yang menunggu persetujuan.");
      return;
    }
    await replyBlocks(ctx, [
      "Pendaftaran yang menunggu persetujuan",
      ...page.accounts.map(profile),
      ...(page.next ? [`Berikutnya: /pending ${page.next}`] : []),
    ]);
  });
  bot.command("user", async (ctx) => {
    const telegramId = ctx.match.trim();
    const selected = await api.demoStatus(actor(ctx));
    if (
      selected.ok && selected.data
        ? !planningIdSchema.safeParse(telegramId).success
        : !/^[1-9][0-9]{0,19}$/.test(telegramId)
    ) {
      await ctx.reply(
        "Format: /user ID_TELEGRAM\nDi mode demo, pakai ID sandbox."
      );
      return;
    }
    const response = await api.business(actor(ctx), {
      path: `/admin/users?limit=1&telegramId=${encodeURIComponent(telegramId)}`,
    });
    if (!response.ok) {
      await ctx.reply(response.error);
      return;
    }
    const page = response.data as UserPage;
    await replyBlocks(ctx, [
      page.items.length ? "Detail pengguna" : "Pengguna tidak ditemukan.",
      ...page.items.map((account) =>
        [
          `Nama: ${label(account.displayName ?? [account.firstName, account.lastName].filter(Boolean).join(" ")) || "-"}`,
          account.realm === "demo"
            ? `ID Sandbox: ${account.sandboxIdentity ?? account.id}`
            : `ID Telegram: ${account.telegramUserId}`,
          `Peran: ${account.role ?? "-"}`,
          `Status: ${account.status}`,
          `Kode Sales Force: ${label(account.salesForceId ?? "-")}`,
        ].join("\n")
      ),
    ]);
  });
  bot.command("setrole", async (ctx) => {
    const args = ctx.match.trim().split(/\s+/);
    const input = {
      telegramUserId: args[0],
      role: args[1],
      ...(args[2] ? { salesForceId: args[2] } : {}),
    };
    if (args.length > 3 || !(await validMutation(ctx, input, true))) {
      await ctx.reply(
        "Format: /setrole TELEGRAM_ID admin|supervisor\natau /setrole TELEGRAM_ID sales SALES_FORCE_ID\nAnda juga bisa memakai sales_force. Verifikasi kode Sales Force. Tautan yang sudah ada tidak bisa diganti."
      );
      return;
    }
    const account = await result(ctx, await api.setRole(actor(ctx), input));
    if (account)
      await ctx.reply(
        `Peran pengguna ${account.telegramUserId}: ${account.role}. Tautan Sales Force: ${label(account.salesForceId ?? "-")}.`
      );
  });
  for (const command of ["disable", "enable"] as const) {
    bot.command(command, async (ctx) => {
      const args = ctx.match.trim().split(/\s+/);
      const input = { telegramUserId: args[0] };
      if (args.length !== 1 || !(await validMutation(ctx, input, false))) {
        await ctx.reply(`Format: /${command} TELEGRAM_ID`);
        return;
      }
      const account = await result(ctx, await api[command](actor(ctx), input));
      if (account)
        await ctx.reply(
          `Akun ${account.telegramUserId} ${account.status === "disabled" ? "dinonaktifkan" : "aktif kembali"}. Peran dan tautan Sales Force tidak berubah. Mengulang perintah tidak menambah catatan audit.`
        );
    });
  }
  bot.command("approve", async (ctx) => {
    const args = ctx.match.trim().split(/\s+/);
    const input = {
      telegramUserId: args[0],
      role: args[1],
      ...(args[2] ? { salesForceId: args[2] } : {}),
    };
    if (args.length > 3 || !(await validMutation(ctx, input, true))) {
      await ctx.reply(approvalUsage);
      return;
    }
    const account = await result(ctx, await api.approve(actor(ctx), input));
    if (!account) return;
    await ctx.reply(
      `Pengguna ${account.telegramUserId} disetujui dengan peran ${account.role}.`
    );
    await notify(
      ctx,
      account,
      `Pendaftaran Anda disetujui.\nPeran: ${account.role}\nKetik /me untuk profil.`
    );
  });
  bot.command("reject", async (ctx) => {
    const args = ctx.match.trim().split(/\s+/);
    const input = { telegramUserId: args[0] };
    if (args.length !== 1 || !(await validMutation(ctx, input, false))) {
      await ctx.reply("Format: /reject TELEGRAM_ID");
      return;
    }
    const account = await result(ctx, await api.reject(actor(ctx), input));
    if (!account) return;
    await ctx.reply("Pendaftaran ditolak.");
    await notify(ctx, account, "Admin menolak pendaftaran Anda.");
  });
}
async function notify(ctx: Context, account: Account, text: string) {
  // Sandbox references can look numeric but are NOT verified Telegram targets.
  // Trust the mutation result's immutable realm, not a later persona lookup.
  if (account.realm === "demo") return;
  try {
    await ctx.api.sendMessage(account.telegramUserId, text);
  } catch {
    await ctx.reply(
      "Keputusan tersimpan, tetapi notifikasi tidak terkirim. Pengguna bisa memeriksa status lewat /me."
    );
  }
}
