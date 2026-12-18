import type { BotDemoResult, BotIdentityService } from "@sales-visit/contracts";
import type { Bot } from "grammy";

import { actor } from "../actor.ts";
import { reportHandledFailure } from "../diagnostics.ts";
import {
  args,
  decodeToken,
  displayId,
  label,
  replyBlocks,
} from "../planning/shared.ts";
import { refreshCommandMenu } from "../registration/menu.ts";
import { registerCommand } from "../registry.ts";

const roles = [
  ["owner", "Owner"],
  ["admin", "Admin"],
  ["supervisor", "Supervisor"],
  ["sales_force", "Sales Force"],
] as const;
const roleName = (role: string) =>
  roles.find(([key]) => key === role)?.[1] ?? role;
function status(result: BotDemoResult) {
  if (!result.ok) {
    if (result.code === "disabled") return "Mode demo tidak tersedia.";
    if (result.code === "invalid")
      return "ID akun tidak valid. Salin ID atau token dari /demo. Format: /demo_login account_id.";
    if (result.code === "expired")
      return "Akun demo ini tidak lagi tersedia. Pilih akun dengan /demo_login account_id atau keluar dengan /demo_logout.";
    return "Akun demo ini tidak bisa digunakan. Ketik /demo untuk melihat akun yang tersedia.";
  }
  if (!result.data)
    return "Mode demo tidak aktif. Bot memakai akun Telegram Anda. Ketik /demo untuk melihat akun demo.";
  const { account, expiresAt } = result.data;
  return `Akun: ${label(account.name)}\nPeran: ${roleName(account.role)}\nID: ${displayId(account.id)}\nSisa sesi: ${Math.max(0, Math.ceil((expiresAt - Date.now()) / 60000))} menit.\n${result.data.writable ? "Perubahan hanya tersimpan di database demo terpisah. Gunakan /help untuk perintah sesuai peran." : "Data operasional hanya bisa dilihat. Sales Force bisa mencoba simulasi laporan kunjungan dan stok."}\n\nGanti akun: /demo_login account_id\nKeluar: /demo_logout`;
}
export function demoCommands(bot: Bot, api: BotIdentityService) {
  registerCommand(bot, "demo", async (ctx) => {
    try {
      const result = await api.demoAccounts(actor(ctx));
      if (!result.ok) {
        await ctx.reply("Mode demo tidak tersedia.");
        return;
      }
      const blocks = [
        "Akun demo\nSalin ID atau token persis seperti yang tertera, lalu gunakan /demo_login account_id.\nSesi berlaku 60 menit. Setelah masuk, ketik /demo_status untuk memeriksa apakah laporan bisa disimpan.",
      ];
      if (!result.items.length)
        blocks.push("Belum ada akun demo yang bisa digunakan.");
      for (const [role, title] of roles) {
        let block = `${title}:`;
        for (const account of result.items.filter(
          (item) => item.role === role
        )) {
          const line = `\n${displayId(account.id)} — ${label(account.name)}`;
          if (block.length + line.length > 3500) {
            blocks.push(block);
            block = `${title} (lanjutan):`;
          }
          block += line;
        }
        if (block !== `${title}:`) blocks.push(block);
      }
      await replyBlocks(ctx, blocks);
    } catch (error) {
      reportHandledFailure(ctx, error, "service_binding");
      await ctx.reply("Daftar akun demo tidak bisa dimuat. Coba /demo lagi.");
    }
  });
  registerCommand(bot, "demo_login", async (ctx) => {
    let accountId: string;
    try {
      const input = args(ctx.match);
      if (input.length !== 1) throw new Error("args");
      accountId = decodeToken(input[0]!);
    } catch {
      await ctx.reply(
        "Format: /demo_login account_id\nSalin satu ID atau token dari /demo. Jangan tambahkan peran atau ID Telegram."
      );
      return;
    }
    let result: BotDemoResult;
    try {
      result = await api.demoLogin(actor(ctx), accountId);
    } catch (error) {
      reportHandledFailure(ctx, error, "service_binding");
      await ctx.reply(
        "Mode demo belum bisa dimuat. Ketik /demo_status sebelum mencoba lagi."
      );
      return;
    }
    if (!result.ok || !result.data) {
      await ctx.reply(status(result));
      return;
    }
    await refreshCommandMenu(ctx, api);
    await ctx.reply(
      `Mode demo aktif.\n\nAkun: ${label(result.data.account.name)}\nPeran: ${roleName(result.data.account.role)}\nSesi: 60 menit.\n${result.data.writable ? "Perubahan hanya tersimpan di database demo terpisah. Gunakan /help untuk perintah sesuai peran." : `Data operasional hanya bisa dilihat. ${result.data.account.role === "sales_force" ? "Anda bisa mencoba simulasi laporan kunjungan dan stok." : "Simulasi laporan hanya untuk Sales Force."}`}\n\nGunakan /help untuk perintah yang tersedia.\n/demo_status untuk memeriksa sesi.\n/demo_logout untuk keluar.`
    );
  });
  registerCommand(bot, "demo_status", async (ctx) => {
    await ctx.reply(status(await api.demoStatus(actor(ctx))));
  });
  registerCommand(bot, "demo_logout", async (ctx) => {
    const result = await api.demoLogout(actor(ctx));
    await refreshCommandMenu(ctx, api);
    await ctx.reply(status(result));
  });
}
