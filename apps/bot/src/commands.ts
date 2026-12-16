import type { BotIdentityService } from "@sales-visit/contracts";
import { type Bot } from "grammy";

import { businessCommands } from "./business/commands.ts";
import { demoCommands } from "./demo/commands.ts";
import { outletCommands } from "./outlets/commands.ts";
import { registerCommands } from "./registration/commands.ts";
import { scheduleCommands } from "./schedules/commands.ts";
import { visitCommands } from "./visits/commands.ts";

export function installCommands(bot: Bot, api: BotIdentityService) {
  bot.use(async (ctx, next) => {
    if (
      !ctx.from ||
      ctx.from.is_bot ||
      !Number.isSafeInteger(ctx.from.id) ||
      ctx.from.id <= 0
    )
      return;
    if (
      ctx.callbackQuery &&
      (ctx.chat?.type !== "private" || ctx.chat.id !== ctx.from.id)
    ) {
      await ctx
        .answerCallbackQuery({
          text: "Gunakan tombol di chat pribadi Anda dengan bot.",
        })
        .catch(() => {});
      return;
    }
    if (!ctx.message && !ctx.callbackQuery?.message) return;
    if (ctx.chat?.type !== "private") {
      if (
        ctx.message?.entities?.some(
          (entity) => entity.type === "bot_command" && entity.offset === 0
        )
      ) {
        await ctx.reply(
          "Buka chat pribadi dengan bot untuk mendaftar atau mengelola akun."
        );
      }
      return;
    }
    await next();
  });
  demoCommands(bot, api);
  registerCommands(bot, api);
  visitCommands(bot, api);
  bot.on("callback_query", async (ctx) => {
    await ctx
      .answerCallbackQuery({
        text: "Tombol ini tidak tersedia. Ketik /help untuk melihat perintah yang bisa dipakai.",
      })
      .catch(() => {});
  });
  // Planning deliveries are acknowledged even if a reply fails: Telegram must
  // not redeliver a non-idempotent create after an ambiguous API/delivery error.
  bot.use(async (_ctx, next) => {
    try {
      await next();
    } catch {
      console.error("Planning command delivery failed");
    }
  });
  outletCommands(bot, api);
  scheduleCommands(bot, api);
  businessCommands(bot, api);
  bot.on("message:text", (ctx) =>
    ctx.reply(
      "Ketik /help untuk melihat perintah. Sales Force aktif bisa membuat laporan lewat /buatlaporankunjungan atau /salesvisit. Jawab dengan teks biasa. Ketik /batal untuk berhenti."
    )
  );
}
