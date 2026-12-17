import {
  indonesianWeekdays,
  type BotIdentityService,
  type TelegramView,
} from "@sales-visit/contracts";
import type { Bot, Context } from "grammy";

import { actor } from "./actor.ts";
import { reportHandledFailure } from "./diagnostics.ts";
import { decodeToken, args } from "./planning/shared.ts";
import { refreshCommandMenu } from "./registration/menu.ts";
import { registerCommand, definition, commandRegistry } from "./registry.ts";
import { renderScreen } from "./screen.ts";
import { renderWizard } from "./visits/commands.ts";
export async function runOperation(
  ctx: Context,
  api: BotIdentityService,
  input: Record<string, unknown>
) {
  let result;
  try {
    result = await api.telegram(actor(ctx), {
      ...input,
      messageId:
        ctx.message?.message_id ?? ctx.callbackQuery?.message?.message_id,
    });
  } catch (error) {
    reportHandledFailure(ctx, error, "middleware");
    await ctx.reply(
      "Hasil permintaan belum dapat dipastikan. Tidak diulang otomatis. Buka /start dan periksa status terbaru sebelum mencoba lagi."
    );
    return;
  }
  if (!result.ok) {
    await refreshCommandMenu(ctx, api);
    await ctx.reply(result.error);
    return;
  }
  if (result.wizard) await renderWizard(ctx, result.wizard, api);
  if (result.screen) await renderScreen(ctx, result.screen);
  if (result.notification) {
    try {
      await ctx.api.sendMessage(
        result.notification.telegramUserId,
        result.notification.text
      );
    } catch (error) {
      reportHandledFailure(ctx, error, "telegram_response");
      await ctx.reply(
        "Keputusan tersimpan, tetapi notifikasi pengguna gagal. Pengguna dapat memeriksa /me."
      );
    }
  }
  return result;
}
const views: Record<string, TelegramView> = {
  ringkasan: "summary",
  salesforce: "members",
  jadwal: "schedules",
  jadwalsales: "schedules",
  tim: "team",
  target: "target",
  belumvisit: "outstanding",
  outlet: "outlets",
  produk: "products",
  riwayat: "visits",
  riwayatstok: "stocks",
  detailkunjungan: "visit",
  detailstok: "stock",
  supervisor: "supervisors",
  website: "web",
};
export function operationParameters(command: string, match: string) {
  const params: Record<string, string> = {},
    tokens = args(match);
  if (command === "jadwal" || command === "jadwalsales") {
    if (command === "jadwalsales" && tokens[0] && !tokens[0].includes("="))
      params.salesForceId = decodeToken(tokens.shift()!);
    const day =
      tokens[0] && !tokens[0].includes("=")
        ? tokens.shift()!.toLowerCase()
        : undefined;
    if (day === "semua") params.all = "true";
    else if (day) {
      const weekday = indonesianWeekdays.findIndex(
        (v) => v.toLowerCase() === day
      );
      if (weekday < 0) throw Error("hari");
      const now = new Date(Date.now() + 7 * 3600000),
        today = now.getUTCDay() || 7;
      params.date = new Date(
        Date.UTC(
          now.getUTCFullYear(),
          now.getUTCMonth(),
          now.getUTCDate() + weekday + 1 - today
        )
      )
        .toISOString()
        .slice(0, 10);
    }
  }
  if (["detailkunjungan", "detailstok"].includes(command)) {
    if (tokens.length !== 1) throw Error("id");
    params.id = decodeToken(tokens.shift()!);
  } else if (
    command === "supervisor" &&
    tokens.length === 1 &&
    !tokens[0]!.includes("=")
  )
    params.telegramId = decodeToken(tokens.shift()!);
  else if (
    ["produk", "outlet", "salesforce"].includes(command) &&
    tokens.length &&
    !tokens.some((t) => t.includes("="))
  ) {
    params.q = tokens.map(decodeToken).join(" ");
    tokens.length = 0;
  } else if (
    ["riwayat", "riwayatstok"].includes(command) &&
    ["hariini", "mingguini", "bulanini", "semua"].includes(tokens[0] ?? "")
  )
    params.period = tokens.shift()!;
  const allowed = [
    "q",
    "offset",
    "after",
    "outletId",
    "salesForceId",
    "date",
    "dateFrom",
    "dateTo",
    "reportingWeek",
    "reportingMonth",
    "reportingYear",
    "channel",
    "stock",
  ];
  for (const token of tokens) {
    const i = token.indexOf("=");
    if (
      i < 1 ||
      !allowed.includes(token.slice(0, i)) ||
      params[token.slice(0, i)] !== undefined
    )
      throw Error("filter");
    params[token.slice(0, i)] = decodeToken(token.slice(i + 1));
  }
  return params;
}
export function operationalCommands(
  bot: Bot,
  api: BotIdentityService,
  names = Object.keys(views)
) {
  for (const [name, view] of Object.entries(views).filter(([entry]) =>
    names.includes(entry)
  ))
    registerCommand(bot, name, async (ctx) => {
      let params: Record<string, string>;
      try {
        params = operationParameters(name, ctx.match);
      } catch {
        return ctx.reply(
          `Parameter tidak valid. Gunakan /${name}${definition(name)?.usage ? " " + definition(name)!.usage : ""}.`
        );
      }
      await runOperation(ctx, api, {
        action: "open",
        command: name,
        view: name === "jadwalsales" && !params.salesForceId ? "members" : view,
        params:
          name === "jadwalsales" && !params.salesForceId
            ? { ...params, purpose: "schedules" }
            : params,
      });
    });
}
export function interactionMiddleware(bot: Bot, api: BotIdentityService) {
  bot.callbackQuery(/^ti:/, async (ctx) => {
    await ctx
      .answerCallbackQuery()
      .catch((e) => reportHandledFailure(ctx, e, "telegram_response"));
    const m = /^ti:([0-9a-f-]{36}):(\d{1,2})$/.exec(ctx.callbackQuery.data);
    if (!m) return ctx.reply("Tombol tidak valid. Buka /start kembali.");
    await runOperation(ctx, api, {
      action: "callback",
      token: m[1],
      index: Number(m[2]),
    });
  });
  bot.use(async (ctx, next) => {
    if (!ctx.message?.text || ctx.message.text.startsWith("/")) return next();
    const result = await runOperation(ctx, api, {
      action: "text",
      text: ctx.message.text,
    });
    if (result?.unhandled) return next();
  });
}
export function deprecations(bot: Bot, api: BotIdentityService) {
  const entries = commandRegistry.filter((d) => d.web);
  bot.use(async (ctx, next) => {
    const raw = ctx.message?.text ?? ctx.message?.caption;
    if (!raw) return next();
    const m = /^\/([a-z0-9_]+)(?:@\w+)?(?:\s|$)/i.exec(raw);
    const d = entries.find((e) => e.command === m?.[1]);
    if (!d) return next();
    await runOperation(ctx, api, {
      action: "open",
      command: d.command,
      view: "web",
      params: { path: d.web! },
    });
  });
}
export async function operationalFallback(
  ctx: Context,
  api: BotIdentityService
) {
  await refreshCommandMenu(ctx, api);
  const profile = await api.me(actor(ctx));
  await ctx.reply(
    profile.ok &&
      profile.data?.status === "active" &&
      profile.data.role === "sales_force"
      ? "Pesan belum dikenali. Gunakan /draft untuk draf, /start untuk menu, atau /help untuk panduan."
      : "Pesan belum dikenali. Gunakan /start untuk menu sesuai akun atau /help untuk panduan."
  );
}
