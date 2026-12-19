import {
  visitQuestions,
  visitReportSummary,
  reportingCalendar,
  type BotIdentityService,
  type VisitWizardInput,
  type VisitWizardResult,
  type VisitDraftView,
} from "@sales-visit/contracts";
import type { Bot, Context } from "grammy";

import { actor } from "../actor.ts";
import { reportHandledFailure } from "../diagnostics.ts";
import { decodeToken, displayId } from "../planning/shared.ts";
import { refreshCommandMenu } from "../registration/menu.ts";
import { registerCommand } from "../registry.ts";
import { renderScreen } from "../screen.ts";
const clean = (v: unknown) => String(v ?? "—").replace(/[\p{Cc}\p{Cf}]/gu, " ");
const fields: Record<string, string> = {
  periode: "reportingWeek",
  digipos: "digiposBalance",
  belanja: "totalPurchase",
  cvm: "isCvmActive",
  voice: "isVoiceActive",
  digital: "isDigitalActive",
  "perdana.stok": "perdanaSaStock",
  "perdana.selling": "perdanaSaSelling",
  "perdana.sellout": "perdanaSaSellout",
  "vfdata.stok": "vfDataStock",
  "vfdata.selling": "vfDataSelling",
  "vfdata.sellout": "vfDataSellout",
  "vfvoice.stok": "vfVoiceStock",
  "vfvoice.selling": "vfVoiceSelling",
  "vfvoice.sellout": "vfVoiceSellout",
};
const sections: Record<string, string> = {
  ...fields,
  outlet: "outlet",
  perdana: "perdanaSaStock",
  vfdata: "vfDataStock",
  vfvoice: "vfVoiceStock",
  stok: "stock",
  lanjut: "resume",
};
const editGuide =
  "/edit outlet\n/edit periode\n/edit digipos\n/edit perdana\n/edit vfdata\n/edit vfvoice\n/edit cvm\n/edit voice\n/edit digital\n/edit belanja\n/edit stok\n\nContoh perubahan langsung:\n/edit periode 3\n/edit belanja 750000\n/edit perdana.stok 20";
const stockGuide =
  "/cariproduk NAMA\n/tambahstok ID_PRODUK JUMLAH\n/editstok ID_PRODUK JUMLAH\n/hapusstok ID_PRODUK\n/lihatstok\n/selesai\n/lewati\n/kembali\n/batal";
export function wizardProgress(d: VisitDraftView) {
  const steps = [
    "outlet",
    ...visitQuestions.map(([key]) => key),
    "stockChoice",
    ...(d.payload.stockMode === "include" ? ["stockItems"] : []),
    "review",
  ];
  const key =
    d.step === "notes"
      ? (d.payload.editQueue?.[0] ??
        visitQuestions.find(([k]) => d.payload[k] === undefined)?.[0])
      : d.step;
  return {
    current: Math.max(1, steps.indexOf(key ?? "") + 1),
    total: steps.length,
  };
}
export async function renderWizard(
  ctx: Context,
  result: VisitWizardResult,
  api: BotIdentityService,
  review = false
) {
  if (!result.ok) {
    await refreshCommandMenu(ctx, api);
    return renderScreen(ctx, {
      text:
        result.code === "demo_expired"
          ? "Sesi demo berakhir atau berubah.\n/demo_status\n/demo_login ID_AKUN\n/demo_logout"
          : result.code === "forbidden"
            ? "Akses ditolak. Hanya Sales Force aktif yang tertaut bisa melaporkan.\n/me"
            : result.code === "unavailable"
              ? "Hasil permintaan belum pasti. Draf tidak dihapus. Bot tidak mencoba ulang otomatis.\n/konfirmasi - Periksa hasil pengiriman\n/draft - Lanjutkan isian"
              : "Perintah tidak sesuai. Isian draf tetap tersimpan.\n/draft\n/help",
    });
  }
  const d = result.data.draft;
  if (!d)
    return renderScreen(ctx, {
      text: "Tidak ada draf aktif.\n/kunjungan [ID_OUTLET]\n/jadwal\n/help",
    });
  const p = d.payload,
    pin = `${d.draftKey}:${d.revision}`,
    progress = wizardProgress(d);
  const lines: string[] = [];
  if (d.simulation)
    lines.push("Simulasi demo: tidak menyimpan laporan operasional.");
  else if (d.demo)
    lines.push("Demo: perubahan hanya tersimpan di database demo.");
  if (result.data.notice)
    lines.push(
      {
        stale:
          "Pesan lama tidak diterapkan. Gunakan command dari respons terbaru.",
        existing_draft:
          "Draf aktif ditemukan. Isian tidak ditimpa. Batalkan secara eksplisit sebelum membuat laporan lain.",
        invalid_input:
          "Isian atau tahap tidak sesuai. Jawaban sebelumnya tetap tersimpan. Periksa petunjuk di bawah.",
        duplicate_product:
          "Produk sudah dipilih atau berulang. Gunakan /editstok untuk mengubah jumlah.",
        product_inactive:
          "Produk nonaktif dikeluarkan. Pilihan aktif dan jawaban lain tetap tersimpan; pilih pengganti.",
        outlet_missing:
          "Outlet tidak ditemukan, ambigu atau tidak ditugaskan kepada kamu. Periksa ID bisnis Outlet.",
        link_changed:
          "Tautan Sales Force berubah. Hubungi Admin atau batalkan draf yang belum tersimpan.",
        busy: "Laporan sedang diproses atau sudah selesai. Periksa /konfirmasi.",
        retired_stock:
          "Alur stok terpisah telah dihentikan. Tidak ada laporan baru yang dibuat lewat draf ini.",
      }[result.data.notice]
    );
  const base = `Outlet: ${clean(p.outletName)}\nID Outlet: ${clean(p.outletBusinessId)}\nTanggal: ${p.visitedAt ? new Date(p.visitedAt).toLocaleString("id-ID", { timeZone: "Asia/Jakarta" }) : "—"} WIB`;
  const items = (p.stockItems ?? []).map(
    (i, n) =>
      `${n + 1}. ${clean(p.stockNames?.[i.productId] ?? "Produk")}\nID: ${clean(i.productId)}\nStok: ${i.quantity}`
  );
  if (d.step === "submitted") {
    lines.push(
      d.simulation
        ? "Simulasi selesai. Tidak ada laporan operasional disimpan."
        : "Laporan berhasil disimpan.",
      base
    );
    if (d.visitId)
      lines.push(
        `ID Kunjungan: ${d.visitId}\n/detailkunjungan ${displayId(d.visitId)}`
      );
    if (p.stockReportId)
      lines.push(
        `ID Laporan Stok: ${p.stockReportId}\n/detailstok ${displayId(p.stockReportId)}`
      );
    if (p.workflow !== "stock")
      lines.push(
        visitReportSummary({
          ...p,
          ...(p.visitedAt ? reportingCalendar(p.visitedAt) : {}),
        })
      );
    if (p.workflow !== "stock")
      lines.push(
        `Laporan stok: ${p.stockMode === "include" ? `${d.simulation ? "Simulasi" : "Disertakan"}; ${items.length} produk` : "Tidak disertakan"}`
      );
    lines.push("/jadwal\n/riwayat\n/kunjungan");
  } else if (["cancelled", "expired"].includes(d.step))
    lines.push(
      "Draf dibatalkan atau kedaluwarsa. Tidak ada laporan baru yang dibuat.\n/kunjungan\n/jadwal"
    );
  else if (p.cancelPrompt)
    lines.push(
      "Konfirmasi pembatalan",
      base,
      "Seluruh isian yang belum disimpan, termasuk stok, akan dibatalkan. Laporan yang sudah tersimpan tidak dihapus.",
      `/batal KONFIRMASI ${pin}\n/edit lanjut - Pertahankan draf`
    );
  else if (d.step === "submitting")
    lines.push(
      "Hasil pengiriman sedang diperiksa. Jangan membuat laporan baru sebelum hasil dipastikan.",
      `/konfirmasi ${pin}\n/batal`
    );
  else if (p.workflow === "stock")
    lines.push(
      base,
      "Draf stok terpisah lama tidak bisa dikirim atau diubah menjadi kunjungan. Batalkan draf secara eksplisit sebelum membuat kunjungan. Jika hasil sebelumnya belum pasti, /konfirmasi hanya memulihkan laporan yang sudah tersimpan.\n/batal\n/konfirmasi\n/riwayatstok"
    );
  else if (p.editMenu)
    lines.push("Edit draf", editGuide, "/edit lanjut - Lanjutkan isian");
  else if (p.resetPrompt)
    lines.push(
      "Ganti Outlet",
      "Isian kunjungan dan pilihan stok dari Outlet lama akan dihapus. Setelah konfirmasi, masukkan ID Outlet baru dari penugasanmu.",
      `/edit outlet KONFIRMASI ${pin}\n/edit lanjut - Pertahankan draf`
    );
  else if (p.skipPrompt)
    lines.push(
      "Lewati laporan stok",
      `${items.length} produk tidak akan disertakan dalam kunjungan. Pilihan disimpan hanya sebagai isian draf, bukan laporan operasional.`,
      `/lewati KONFIRMASI ${pin}\n/edit lanjut - Pertahankan stok`
    );
  else if (review || d.step === "review") {
    lines.push(
      "Konfirmasi laporan kunjungan",
      base,
      visitReportSummary({
        ...p,
        ...(p.visitedAt ? reportingCalendar(p.visitedAt) : {}),
      })
    );
    const missing: string[] = visitQuestions
      .filter(([k]) => p[k] === undefined)
      .map(([, title]) => title);
    if (!p.outletId) missing.unshift("Outlet");
    if (!p.stockMode) missing.push("Keputusan laporan stok opsional");
    if (p.stockMode === "include" && !p.stockReport?.items.length)
      missing.push("Selesaikan bagian stok dengan /selesai");
    lines.push(
      "Laporan stok",
      p.stockMode === "include"
        ? items.join("\n\n") ||
            "Belum ada produk. Tambahkan produk atau /lewati."
        : "Tidak disertakan."
    );
    lines.push(
      missing.length
        ? "Belum lengkap:\n" + missing.join("\n") + "\n/draft - Lanjutkan isian"
        : `Laporan belum disimpan.\n/konfirmasi ${pin}`
    );
    lines.push("/edit\n/batal");
  } else {
    lines.push(
      "Laporan kunjungan",
      base,
      `Langkah: ${progress.current}/${progress.total}\nBerlaku sampai: ${new Date(d.expiresAt).toLocaleString("id-ID", { timeZone: "Asia/Jakarta" })} WIB`
    );
    if (d.step === "outlet")
      lines.push(
        "Masukkan ID bisnis Outlet yang ditugaskan kepada Anda.\nContoh: 4300014332\n/jadwal\n/outlet NAMA\n/batal"
      );
    else if (d.step === "stockChoice")
      lines.push(
        "Laporan stok produk (opsional)",
        "Y - Tambahkan stok\nN - Lewati stok\n/kembali\n/batal"
      );
    else if (d.step === "stockItems") {
      lines.push(
        "Stok dalam draf",
        items.join("\n\n") || "Belum ada produk.",
        `Total produk: ${items.length}`
      );
      if (p.stockCatalogQuery) {
        lines.push(
          `Pencarian produk: ${clean(p.stockCatalogQuery)}`,
          ...(p.stockCatalog ?? []).map(
            (r) =>
              `${clean(r.name)}\nID Produk: ${clean(r.id)}\n/tambahstok ${displayId(r.id)} JUMLAH`
          )
        );
        if (p.stockCatalogNext)
          lines.push(
            `/cariproduk ${displayId(p.stockCatalogQuery)} after=${displayId(p.stockCatalogNext)} draf=${pin}`
          );
      }
      lines.push(stockGuide);
    } else {
      const q = visitQuestions.find(
        ([k]) =>
          k ===
          (p.editQueue?.[0] ??
            visitQuestions.find(([key]) => p[key] === undefined)?.[0])
      );
      lines.push(
        q?.[1] ?? "Periksa isian",
        q?.[2] === "currency"
          ? "Masukkan rupiah tanpa pecahan. Contoh: Rp1.000.000. Boleh isi 0."
          : q?.[2] === "week"
            ? "Masukkan periode laporan: 1, 2, 3 atau 4. Ini bukan kalender minggu berjalan."
            : q?.[2] === "boolean"
              ? "Masukkan Y, N, Ya atau Tidak."
              : "Masukkan bilangan bulat mulai dari 0. Contoh: 10.",
        "/kembali\n/review\n/batal"
      );
    }
  }
  await renderScreen(ctx, { text: lines.join("\n\n") });
}
function binding(value: string) {
  const m = /^([0-9a-f-]{36}):(\d{1,16})$/.exec(value);
  if (!m || !Number.isSafeInteger(Number(m[2]))) throw Error("pin");
  return { draftKey: m[1]!, revision: Number(m[2]) };
}
async function wizardRequest(
  ctx: Context,
  api: BotIdentityService,
  input: VisitWizardInput
): Promise<VisitWizardResult> {
  try {
    return await api.visitWizard(actor(ctx), input);
  } catch (error) {
    reportHandledFailure(ctx, error, "service_binding");
    return { ok: false, code: "unavailable" };
  }
}
export function visitCommands(bot: Bot, api: BotIdentityService) {
  const call = async (
    ctx: Context,
    input: Omit<VisitWizardInput, "messageId">,
    review = false,
    observed?: VisitWizardResult
  ) => {
    const messageId = ctx.message?.message_id;
    if (!messageId) return;
    const peek =
      observed ??
      (await wizardRequest(ctx, api, { action: "peek", messageId }));
    if (!peek.ok) return renderWizard(ctx, peek, api);
    const d = peek.data.draft;
    // Do not turn an old bare confirmation into a key pin for a newer frozen draft.
    const result =
      input.action === "peek"
        ? peek
        : await wizardRequest(ctx, api, {
            ...(d
              ? {
                  ...(input.action === "confirm"
                    ? {}
                    : { draftKey: d.draftKey, revision: d.revision }),
                  demo: !!(d.demo || d.simulation),
                }
              : {}),
            ...input,
            ...(peek.data.context
              ? { expectedContext: peek.data.context }
              : {}),
            messageId,
          });
    await renderWizard(ctx, result, api, review);
  };
  registerCommand(bot, "kunjungan", (ctx) => {
    try {
      return call(ctx, {
        action: "start",
        ...(ctx.match.trim() ? { value: decodeToken(ctx.match.trim()) } : {}),
      });
    } catch {
      return ctx.reply(
        "Format: /kunjungan [ID_OUTLET]. Salin ID dari /jadwal atau /outlet."
      );
    }
  });
  registerCommand(bot, "draft", (ctx) =>
    ctx.match.trim()
      ? ctx.reply("Format: /draft")
      : call(ctx, { action: "peek" })
  );
  registerCommand(bot, "kembali", (ctx) =>
    ctx.match.trim()
      ? ctx.reply("Format: /kembali")
      : call(ctx, { action: "back" })
  );
  registerCommand(bot, "review", (ctx) =>
    ctx.match.trim()
      ? ctx.reply("Format: /review")
      : call(ctx, { action: "review" }, true)
  );
  registerCommand(bot, "konfirmasi", (ctx) => {
    try {
      return call(ctx, {
        action: "confirm",
        ...(ctx.match.trim() ? binding(ctx.match.trim()) : {}),
      });
    } catch {
      return ctx.reply("Gunakan /konfirmasi atau salin command dari /review.");
    }
  });
  registerCommand(bot, "batal", (ctx) => {
    if (!ctx.match.trim()) return call(ctx, { action: "cancelPrompt" });
    try {
      const m = /^KONFIRMASI (.+)$/.exec(ctx.match.trim());
      if (!m) throw Error("confirm");
      return call(ctx, { action: "cancel", ...binding(m[1]!) });
    } catch {
      return ctx.reply(
        "Salin /batal KONFIRMASI TOKEN dari permintaan pembatalan terbaru.\n/draft"
      );
    }
  });
  registerCommand(bot, "edit", async (ctx) => {
    const m = /^(\S+)(?:\s+([\s\S]+))?$/.exec(ctx.match.trim());
    if (!m) {
      const r = await wizardRequest(ctx, api, {
        action: "peek",
        messageId: ctx.message!.message_id,
      });
      if (
        !r.ok ||
        !r.data.draft ||
        r.data.draft.payload.workflow === "stock" ||
        ["submitted", "submitting", "expired", "cancelled"].includes(
          r.data.draft.step
        )
      )
        return renderWizard(ctx, r, api);
      return renderScreen(ctx, { text: "Edit draf\n\n" + editGuide });
    }
    const key = m[1]!.toLowerCase(),
      value = m[2];
    if (!Object.hasOwn(sections, key))
      return ctx.reply(
        "Bagian tidak dikenal. Gunakan /edit untuk daftar bagian."
      );
    if (key === "outlet" && value) {
      try {
        const pin = /^KONFIRMASI (.+)$/.exec(value);
        if (!pin) throw Error("confirm");
        return call(ctx, { action: "resetOutlet", ...binding(pin[1]!) });
      } catch {
        return ctx.reply(
          "Gunakan /edit outlet, lalu salin command konfirmasi terbaru."
        );
      }
    }
    if (value) {
      if (!Object.hasOwn(fields, key))
        return ctx.reply(
          "Gunakan /edit BAGIAN untuk mengedit bagian ini satu per satu."
        );
      return call(ctx, {
        action: "setField",
        value: fields[key] + " " + value,
      });
    }
    return call(ctx, { action: "edit", value: sections[key] });
  });
  registerCommand(bot, "cariproduk", (ctx) => {
    try {
      const parts = ctx.match.trim().split(/\s+/),
        words: string[] = [];
      let after: string | undefined,
        pin = {};
      for (const part of parts) {
        if (part.startsWith("after=")) {
          if (after !== undefined) throw Error("duplicate cursor");
          after = decodeToken(part.slice(6));
        } else if (part.startsWith("draf=")) {
          if (Object.keys(pin).length) throw Error("duplicate pin");
          pin = binding(part.slice(5));
        } else words.push(decodeToken(part));
      }
      if (!words.join(" ").trim() || (after && !Object.keys(pin).length))
        throw Error("q");
      return call(ctx, {
        action: "stockSearch",
        value: words.join(" "),
        ...(after ? { after } : {}),
        ...pin,
      });
    } catch {
      return ctx.reply(
        "Format: /cariproduk NAMA. Salin command halaman berikutnya tanpa mengubah token draf."
      );
    }
  });
  for (const [name, action] of [
    ["tambahstok", "stockAdd"],
    ["editstok", "stockEdit"],
  ] as const)
    registerCommand(bot, name, (ctx) => {
      try {
        const rows = ctx.match.trim().split(/\r?\n/);
        if (!rows.length || rows.length > 100) throw Error("rows");
        const items = rows.map((line) => {
          const m = /^(\S+)\s+([0-9]+)$/.exec(line.trim());
          if (!m) throw Error("row");
          const quantity = Number(m[2]);
          if (!Number.isSafeInteger(quantity)) throw Error("quantity");
          return { productId: decodeToken(m[1]!), quantity };
        });
        return call(ctx, { action, items });
      } catch {
        return ctx.reply(
          `Format: /${name} ID_PRODUK JUMLAH. Jumlah harus bilangan bulat mulai dari 0. Bulk: satu pasangan per baris.\n/draft`
        );
      }
    });
  registerCommand(bot, "hapusstok", (ctx) => {
    try {
      return call(ctx, {
        action: "stockRemove",
        value: decodeToken(ctx.match.trim()),
      });
    } catch {
      return ctx.reply("Format: /hapusstok ID_PRODUK");
    }
  });
  registerCommand(bot, "lihatstok", (ctx) =>
    ctx.match.trim()
      ? ctx.reply("Format: /lihatstok")
      : call(ctx, { action: "stockList" })
  );
  registerCommand(bot, "selesai", (ctx) =>
    ctx.match.trim()
      ? ctx.reply("Format: /selesai")
      : call(ctx, { action: "stockFinish" })
  );
  registerCommand(bot, "lewati", (ctx) => {
    if (!ctx.match.trim()) return call(ctx, { action: "stockSkip" });
    try {
      const m = /^KONFIRMASI (.+)$/.exec(ctx.match.trim());
      if (!m) throw Error("confirm");
      return call(ctx, {
        action: "stockSkip",
        confirmed: true,
        ...binding(m[1]!),
      });
    } catch {
      return ctx.reply(
        "Salin /lewati KONFIRMASI TOKEN dari draf terbaru.\n/draft"
      );
    }
  });
  bot.on("message:text", async (ctx, next) => {
    const text = ctx.message.text.trim();
    if (!text || text.startsWith("/")) return next();
    const r = await wizardRequest(ctx, api, {
      action: "peek",
      messageId: ctx.message.message_id,
    });
    if (!r.ok) return renderWizard(ctx, r, api);
    const d = r.data.draft;
    if (!d || ["submitted", "cancelled", "expired"].includes(d.step))
      return next();
    const field = (
      [
        "outlet",
        "time",
        "notes",
        "followUp",
        "stockChoice",
        "stockItems",
      ] as const
    ).find((step) => step === d.step);
    await call(ctx, { action: "answer", field, value: text }, false, r);
  });
}
