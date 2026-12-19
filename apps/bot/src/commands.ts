import type { BotIdentityService } from "@sales-visit/contracts";
import { type Bot } from "grammy";

import { businessCommands } from "./business/commands.ts";
import { demoCommands } from "./demo/commands.ts";
import { reportHandledFailure } from "./diagnostics.ts";
import {
  deprecations,
  interactionMiddleware,
  operationalFallback,
} from "./operational.ts";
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
        .catch((error) =>
          reportHandledFailure(ctx, error, "telegram_response")
        );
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
    if (ctx.chat.id !== ctx.from.id) {
      await ctx.reply("Akses ditolak. Gunakan chat pribadi Anda dengan bot.");
      return;
    }
    await next();
  });
  bot.on("callback_query", async (ctx) => {
    await ctx
      .answerCallbackQuery({
        text: "Tombol ini sudah tidak berlaku. Gunakan /start atau /draft.",
      })
      .catch((error) => reportHandledFailure(ctx, error, "telegram_response"));
    // Never dispatch legacy callback data to the API or a draft transition.
    await ctx.reply(
      "Tombol ini sudah tidak berlaku.\n\nGunakan /start untuk dashboard atau /help untuk command terbaru.\nJika laporan belum selesai, gunakan /draft."
    );
  });
  deprecations(bot, api);
  demoCommands(bot, api);
  registerCommands(bot, api);
  interactionMiddleware(bot, api);
  visitCommands(bot, api);
  // Retired mutations are intercepted above; these modules now dispatch reads.
  // Preserve acknowledged/logged planning delivery failures rather than looping
  // an undeliverable response. Reporting retains its recoverable write boundary.
  bot.use(async (ctx, next) => {
    try {
      await next();
    } catch (error) {
      reportHandledFailure(ctx, error, "middleware");
    }
  });
  outletCommands(bot, api);
  scheduleCommands(bot, api);
  businessCommands(bot, api);
  bot.on("message:text", (ctx) => operationalFallback(ctx, api));
}
