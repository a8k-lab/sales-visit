import {
  visitQuestions,
  visitReportSummary,
  reportingCalendar,
  formatRupiah,
  type BotIdentityService,
  type VisitWizardInput,
  type VisitWizardResult,
  type VisitDraftView,
} from "@sales-visit/contracts";
import { InlineKeyboard, type Bot, type Context } from "grammy";

import { actor as actorFromContext } from "../actor.ts";
import { replyBlocks } from "../planning/shared.ts";
import { demoVisitNotice, demoVisitSuccess } from "./messages.ts";

function buttonData(draft: VisitDraftView, choice: string) {
  return `${draft.simulation || draft.demo ? "dv" : "vw"}:${draft.draftKey}:${draft.revision}:${choice}`;
}
function keyboard(draft: VisitDraftView) {
  const buttons = new InlineKeyboard();
  if (draft.step === "review")
    return buttons
      .text(
        draft.simulation ? "Konfirmasi simulasi" : "Simpan laporan",
        buttonData(draft, "c")
      )
      .text("Batal", buttonData(draft, "x"));
  if (["submitted", "cancelled", "expired", "submitting"].includes(draft.step))
    return undefined;
  const question = visitQuestions.find(
    ([key]) => draft.payload[key] === undefined
  );
  if (draft.step !== "outlet" && question?.[2] === "week") {
    for (const week of [1, 2, 3, 4])
      buttons.text(`Minggu ${week}`, buttonData(draft, String(week)));
    buttons.row();
  } else if (draft.step !== "outlet" && question?.[2] === "boolean") {
    buttons
      .text("Ya", buttonData(draft, "y"))
      .text("Tidak", buttonData(draft, "n"))
      .row();
  }
  return buttons.text("Batal", buttonData(draft, "x"));
}
async function render(
  ctx: Context,
  result: VisitWizardResult,
  starting = false
) {
  if (!result.ok) {
    if (result.code === "unavailable")
      throw new Error("Visit service unavailable");
    await ctx.reply(
      result.code === "demo_expired"
        ? "Sesi simulasi berakhir atau berubah. Gunakan /demo_login account_id untuk mulai lagi atau /demo_logout untuk kembali ke akun Telegram."
        : result.code === "forbidden"
          ? "Akses ditolak. Hanya Sales Force aktif yang bisa membuat laporan. Ketik /me untuk memeriksa akun."
          : "Perintah tidak sesuai. Ketik /help untuk bantuan."
    );
    return;
  }
  const { draft, notice } = result.data;
  const blocks: string[] = [];
  if (draft?.demo)
    blocks.push(
      "🧪 Mode demo. Data hanya tersimpan di lingkungan demo Development."
    );
  if (draft?.simulation && draft.step !== "submitted")
    blocks.push(
      starting
        ? demoVisitNotice
        : "🧪 Simulasi. Data operasional tidak berubah."
    );
  if (notice)
    blocks.push(
      notice === "outlet_missing"
        ? "Outlet tidak ditemukan atau tidak bisa diakses. Masukkan ID Outlet lain."
        : notice === "invalid_input"
          ? "Jawaban tidak valid. Periksa formatnya lalu coba lagi. Jawaban sebelumnya tetap tersimpan."
          : notice === "link_changed"
            ? "Tautan Sales Force berubah. Ketik /batal lalu /buatlaporankunjungan."
            : notice === "busy"
              ? "Laporan masih diproses. Ketik /konfirmasi untuk memeriksa hasilnya."
              : "Pesan atau tombol lama tidak berlaku. Ikuti langkah terbaru di bawah."
    );
  if (!draft)
    blocks.push("Mulai laporan dengan /buatlaporankunjungan atau /salesvisit.");
  else if (draft.step === "submitted") {
    const p = draft.payload;
    const date = p.visitedAt
      ? new Intl.DateTimeFormat("id-ID", {
          timeZone: "Asia/Jakarta",
          dateStyle: "long",
          timeStyle: "short",
        }).format(new Date(p.visitedAt))
      : "—";
    const calendar = p.visitedAt ? reportingCalendar(p.visitedAt) : null;
    if (draft.simulation) {
      blocks.push(demoVisitSuccess);
      blocks.push(
        `ID Outlet: ${p.outletBusinessId ?? p.outletId}\nNama Outlet: ${p.outletName}\nTanggal: ${date} WIB\n${visitReportSummary({ ...p, ...(p.visitedAt ? reportingCalendar(p.visitedAt) : {}) })}`
      );
    } else
      blocks.push(
        `Laporan kunjungan tersimpan. ID: ${draft.visitId}\nTanggal: ${date} WIB\nID Outlet: ${p.outletBusinessId ?? p.outletId ?? "—"}\nNama Outlet: ${p.outletName ?? "—"}\nPeriode: ${p.reportingWeek === undefined ? "—" : `Minggu ${p.reportingWeek}`} · ${calendar ? `${calendar.reportingMonth}/${calendar.reportingYear}` : "—"}\nTotal Belanja: ${p.totalPurchase === undefined ? "—" : formatRupiah(p.totalPurchase)}`
      );
  } else if (draft.step === "cancelled" || draft.step === "expired")
    blocks.push(
      "Draf dibatalkan atau kedaluwarsa. Mulai lagi dengan /buatlaporankunjungan atau /salesvisit."
    );
  else if (draft.step === "submitting")
    blocks.push(
      "Laporan masih diproses. Ketik /konfirmasi untuk memeriksa hasilnya."
    );
  else if (draft.step === "outlet")
    blocks.push(
      "Langkah 1/18 — Masukkan ID Outlet.\nBot akan menampilkan nama Outlet. Ketik /batal untuk membatalkan."
    );
  else if (draft.step === "review") {
    const date = new Intl.DateTimeFormat("id-ID", {
      timeZone: "Asia/Jakarta",
      dateStyle: "long",
      timeStyle: "short",
    }).format(new Date(draft.payload.visitedAt!));
    blocks.push(
      `Langkah 18/18 — 📋 ${draft.simulation ? "Konfirmasi simulasi" : "Konfirmasi laporan kunjungan"}\n\nID Outlet: ${draft.payload.outletBusinessId ?? draft.payload.outletId}\nNama Outlet: ${draft.payload.outletName}\nTanggal: ${date} WIB\n${visitReportSummary({ ...draft.payload, ...reportingCalendar(draft.payload.visitedAt!) })}\n\nPeriksa data laporan.\nKetik Y untuk ${draft.simulation ? "mengonfirmasi simulasi" : "menyimpan"} atau N untuk membatalkan, atau gunakan tombol.`
    );
  } else {
    const index = visitQuestions.findIndex(
      ([key]) => draft.payload[key] === undefined
    );
    const question = visitQuestions[index];
    if (question) {
      if (question[0] === "reportingWeek")
        blocks.push(
          `Langkah 2/18 — Outlet ditemukan.\n\nID Outlet: ${draft.payload.outletBusinessId ?? draft.payload.outletId}\nNama Outlet: ${draft.payload.outletName}`
        );
      blocks.push(
        `Langkah ${index + 3}/18 — ${
          question[2] === "week"
            ? "Pilih minggu pelaporan. Ketik angka 1 sampai 4 atau gunakan tombol.\n\n1. Minggu ke-1\n2. Minggu ke-2\n3. Minggu ke-3\n4. Minggu ke-4"
            : `${question[1]}:\n${question[2] === "boolean" ? "Pilih Ya atau Tidak, atau ketik Y atau N." : question[2] === "currency" ? "Masukkan rupiah tanpa pecahan, misalnya Rp1.000.000. Boleh isi 0." : "Masukkan bilangan bulat mulai dari 0."}`
        }`
      );
    }
  }
  await replyBlocks(
    ctx,
    blocks,
    draft ? { reply_markup: keyboard(draft) } : undefined
  );
}
export function visitCommands(bot: Bot, api: BotIdentityService) {
  const call = async (
    ctx: Context,
    input: Omit<VisitWizardInput, "messageId">
  ) => {
    const actor = actorFromContext(ctx);
    const messageId =
      ctx.message?.message_id ?? ctx.callbackQuery?.message?.message_id;
    if (!actor || !messageId) return;
    await render(
      ctx,
      await api.visitWizard(actor, { ...input, messageId }),
      input.action === "start"
    );
  };
  // Both public commands enter the exact same durable wizard and operation.
  bot.command("buatlaporankunjungan", (ctx) => call(ctx, { action: "start" }));
  bot.command("salesvisit", (ctx) => call(ctx, { action: "start" }));
  bot.command("konfirmasi", (ctx) => call(ctx, { action: "confirm" }));
  bot.command("batal", (ctx) => call(ctx, { action: "cancel" }));
  bot.callbackQuery(/^(vw|dv):/, async (ctx) => {
    await ctx.answerCallbackQuery().catch(() => {});
    const match = /^(vw|dv):([0-9a-f-]{36}):([0-9]{1,16}):([1-4yncx])$/.exec(
      ctx.callbackQuery.data
    );
    if (!match) {
      await ctx.reply(
        "Tombol ini tidak berlaku. Ketik /buatlaporankunjungan untuk melanjutkan draf."
      );
      return;
    }
    const [, scope, draftKey, revision, choice] = match;
    try {
      await call(ctx, {
        ...(scope === "dv" ? { demo: true as const } : {}),
        draftKey,
        revision: Number(revision),
        action:
          choice === "c" ? "confirm" : choice === "x" ? "cancel" : "answer",
        ...(choice === "c" || choice === "x" ? {} : { value: choice }),
      });
    } catch {
      await ctx.reply(
        "Layanan tidak tersedia. Draf tetap tersimpan. Ketik /buatlaporankunjungan untuk melanjutkan atau /konfirmasi untuk memeriksa hasil."
      );
    }
  });
  bot.on("message:text", async (ctx, next) => {
    const text = ctx.message.text.trim();
    if (text.startsWith("/")) return next();
    const actor = actorFromContext(ctx);
    if (!actor) return next();
    const state = await api.visitWizard(actor, {
      action: "peek",
      messageId: ctx.message.message_id,
    });
    if (!state.ok && state.code === "demo_expired") return render(ctx, state);
    if (
      !state.ok ||
      !state.data.draft ||
      ["submitted", "cancelled", "expired"].includes(state.data.draft.step)
    )
      return next();
    if (state.data.draft.step === "review") {
      if (/^(y|ya)$/i.test(text)) return call(ctx, { action: "confirm" });
      if (/^(n|tidak)$/i.test(text)) return call(ctx, { action: "cancel" });
      await ctx.reply(
        state.data.draft.simulation
          ? "Ketik Y untuk mengonfirmasi simulasi atau N untuk membatalkan, atau gunakan tombol."
          : "Ketik Y untuk menyimpan atau N untuk membatalkan, atau gunakan tombol."
      );
      return;
    }
    await call(ctx, { action: "answer", value: text });
  });
}
