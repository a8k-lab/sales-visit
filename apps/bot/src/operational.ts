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
export async function runOperation(
  ctx: Context,
  api: BotIdentityService,
  input: Record<string, unknown>
) {
  let r;
  try {
    r = await api.telegram(actor(ctx), {
      ...input,
      messageId: ctx.message?.message_id,
    });
  } catch (error) {
    reportHandledFailure(ctx, error, "middleware");
    await ctx.reply(
      "Hasil permintaan belum pasti. Bot tidak mengirim ulang otomatis. Buka /start dan periksa daftar terbaru sebelum mencoba lagi."
    );
    return;
  }
  if (!r.ok) {
    await refreshCommandMenu(ctx, api);
    await renderScreen(ctx, { text: r.error });
    return;
  }
  if (r.screen) await renderScreen(ctx, r.screen);
  return r;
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
  const p: Record<string, string> = {},
    tokens = args(match);
  if (command === "jadwalsales" && tokens[0] && !tokens[0].includes("="))
    p.salesForceId = decodeToken(tokens.shift()!);
  if (
    ["jadwal", "jadwalsales", "target", "belumvisit"].includes(command) &&
    tokens[0] &&
    !tokens[0].includes("=")
  ) {
    const day = tokens.shift()!.toLowerCase();
    if (day === "semua") p.all = "true";
    else if (/^\d{4}-\d{2}-\d{2}$/.test(day)) p.date = day;
    else {
      const d = new Date(Date.now() + 7 * 3600000);
      const weekday = indonesianWeekdays.findIndex(
        (v) => v.toLowerCase() === day
      );
      const delta =
        day === "hariini"
          ? 0
          : day === "besok"
            ? 1
            : day === "kemarin"
              ? -1
              : weekday >= 0
                ? weekday + 1 - (d.getUTCDay() || 7)
                : NaN;
      if (!Number.isFinite(delta)) throw Error("day");
      p.date = new Date(
        Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate() + delta)
      )
        .toISOString()
        .slice(0, 10);
    }
  }
  if (["detailkunjungan", "detailstok"].includes(command)) {
    if (tokens.length !== 1) throw Error("id");
    p.id = decodeToken(tokens.shift()!);
  } else if (
    command === "supervisor" &&
    tokens.length === 1 &&
    !tokens[0]!.includes("=")
  )
    p.telegramId = decodeToken(tokens.shift()!);
  if (
    ["riwayat", "riwayatstok"].includes(command) &&
    ["hariini", "mingguini", "bulanini", "semua"].includes(tokens[0] ?? "")
  )
    p.period = tokens.shift()!;
  const words: string[] = [];
  const allowed = [
    "q",
    "offset",
    "after",
    "outletId",
    "salesForceId",
    "supervisorUserId",
    "date",
    "dateFrom",
    "dateTo",
    "reportingWeek",
    "reportingMonth",
    "reportingYear",
    "channel",
    "stock",
    "period",
    "page",
  ];
  for (const t of tokens) {
    const i = t.indexOf("=");
    if (i < 1) {
      if (!["produk", "outlet", "salesforce"].includes(command))
        throw Error("args");
      words.push(decodeToken(t));
      continue;
    }
    const key = t.slice(0, i);
    if (!allowed.includes(key) || p[key] !== undefined) throw Error("filter");
    p[key] = decodeToken(t.slice(i + 1));
  }
  if (words.length) {
    if (p.q) throw Error("q");
    p.q = words.join(" ");
  }
  if (p.page !== undefined) {
    const page = Number(p.page);
    if (!/^[1-9]\d*$/.test(p.page) || page > 10001 || p.offset)
      throw Error("page");
    p.offset = String((page - 1) * 10);
    delete p.page;
  }
  if (p.period && (p.date || p.dateFrom || p.dateTo))
    throw Error("conflicting period");
  if (
    p.q &&
    (p.q.length > (["outlet", "salesforce"].includes(command) ? 256 : 200) ||
      /[\p{Cc}\p{Cf}]/u.test(p.q))
  )
    throw Error("q");
  if (
    ["ringkasan", "website", "tim"].includes(command) &&
    Object.keys(p).length
  )
    throw Error("args");
  return p;
}
export function operationalCommands(
  bot: Bot,
  api: BotIdentityService,
  names = Object.keys(views)
) {
  for (const [name, view] of Object.entries(views).filter(([n]) =>
    names.includes(n)
  ))
    registerCommand(bot, name, async (ctx) => {
      let params: Record<string, string>;
      try {
        params = operationParameters(name, ctx.match);
      } catch {
        return ctx.reply(
          `Parameter tidak valid. Gunakan /${name}${definition(name)?.usage ? " " + definition(name)!.usage : ""}.\n/help ${name}`
        );
      }
      await runOperation(ctx, api, {
        action: "open",
        command: name,
        view,
        params,
      });
    });
}
// Only explicit continuation commands use durable navigation state. Ordinary
// text is never intercepted as a pending search or callback selection.
export function interactionMiddleware(bot: Bot, api: BotIdentityService) {
  registerCommand(bot, "lanjut", async (ctx) => {
    if (!/^[0-9a-f-]{36}$/.test(ctx.match.trim()))
      return ctx.reply(
        "Format: /lanjut TOKEN. Salin command dari hasil pencarian terbaru."
      );
    await runOperation(ctx, api, {
      action: "continue",
      command: "lanjut",
      token: ctx.match.trim(),
    });
  });
}
export function deprecations(bot: Bot, api: BotIdentityService) {
  const entries = commandRegistry.filter(
    (d) => d.web || d.command === "laporanstok"
  );
  bot.use(async (ctx, next) => {
    const raw = ctx.message?.text ?? ctx.message?.caption;
    const m = raw ? /^\/([a-z0-9_]+)(?:@\w+)?(?:\s|$)/i.exec(raw) : null;
    const d = entries.find((e) => e.command === m?.[1]?.toLowerCase());
    if (!d) return next();
    if (d.command === "laporanstok") {
      await renderScreen(ctx, {
        text: "Laporan stok\n\nLaporan stok tidak lagi dapat dibuat terpisah. Stok merupakan bagian opsional dari laporan kunjungan.\n\n/kunjungan ID_OUTLET\n/riwayatstok\n/draft",
      });
      return;
    }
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
  await ctx.reply(
    "Pesan belum dikenali. Gunakan /draft untuk melanjutkan laporan, /start untuk dashboard, atau /help untuk panduan."
  );
}
