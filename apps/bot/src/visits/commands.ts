import {
  visitQuestions,
  visitReportSummary,
  reportingCalendar,
  type BotIdentityService,
  type VisitWizardInput,
  type VisitWizardResult,
  type VisitDraftView,
  type TelegramScreen,
} from "@sales-visit/contracts";
import type { Bot, Context } from "grammy";

import { actor } from "../actor.ts";
import { reportHandledFailure } from "../diagnostics.ts";
import { refreshCommandMenu } from "../registration/menu.ts";
import { registerCommand } from "../registry.ts";
import { renderScreen } from "../screen.ts";
import { demoVisitSuccess } from "./messages.ts";
const sections = [
  "outlet",
  "reportingWeek",
  "digiposBalance",
  "perdanaSaStock",
  "vfDataStock",
  "vfVoiceStock",
  "isCvmActive",
  "totalPurchase",
  "stock",
];
const sectionLabels = [
  "Outlet (hapus isian terkait)",
  "Periode Minggu",
  "Saldo DigiPOS",
  "Perdana SA",
  "VF Data",
  "VF Voice",
  "CVM",
  "Total Belanja",
  "Laporan Stok",
];
const clean = (v: unknown, max = 90) => {
  const chars = Array.from(String(v ?? "—").replace(/[\p{Cc}\p{Cf}]/gu, " "));
  return chars.length > max
    ? chars.slice(0, max - 1).join("") + "…"
    : chars.join("");
};
const current = (d: VisitDraftView) =>
  visitQuestions.find(
    ([key]) =>
      key ===
      (d.payload.editQueue?.[0] ??
        visitQuestions.find(([k]) => d.payload[k] === undefined)?.[0])
  );
export function wizardProgress(d: VisitDraftView) {
  const steps: string[] =
    d.payload.workflow === "stock"
      ? ["outlet", "stockItems", "review"]
      : [
          "outlet",
          ...visitQuestions.map(([key]) => key),
          "stockChoice",
          ...(d.payload.stockMode === "include" ? ["stockItems"] : []),
          "review",
        ];
  const key = d.step === "notes" ? current(d)?.[0] : d.step;
  return {
    current: Math.max(1, steps.indexOf(key ?? "") + 1),
    total: steps.length,
  };
}
function data(d: VisitDraftView, choice: string) {
  const value = `${d.simulation || d.demo ? "dv" : "vw"}:${d.draftKey}:${d.revision}:${choice}`;
  if (new TextEncoder().encode(value).length > 64)
    throw Error("callback bound");
  return value;
}
function keyboard(d: VisitDraftView): TelegramScreen["buttons"] {
  const p = d.payload,
    rows: TelegramScreen["buttons"] = [],
    button = (label: string, choice: string) => ({
      label,
      data: data(d, choice),
    });
  if (["submitted", "cancelled", "expired"].includes(d.step)) return [];
  if (d.step === "submitting" && !p.cancelPrompt)
    return [
      [button("Periksa Hasil", "c")],
      [button("Batalkan jika belum tersimpan", "a")],
    ];
  if (p.cancelPrompt)
    return [[button("Ya, Hapus Draf", "x")], [button("Tidak, Lanjutkan", "u")]];
  if (p.resetPrompt)
    return [
      [button("Ya, Ganti Outlet dan Hapus Isian", "t")],
      [button("Batal, Pertahankan Draf", "u")],
    ];
  if (p.editMenu) {
    sections.forEach((key, i) => {
      if (p.workflow !== "stock" || key === "outlet" || key === "stock")
        rows.push([button(sectionLabels[i]!, `e${i}`)]);
    });
    rows.push([button("Kembali ke Konfirmasi", "u")]);
    return rows;
  }
  if (d.step === "review")
    return [
      [
        button(
          d.simulation ? "Konfirmasi Simulasi" : "Konfirmasi dan Simpan",
          "c"
        ),
      ],
      [button("Edit Data", "em")],
      [button("Batalkan", "a")],
    ];
  if (d.step === "stockChoice")
    rows.push([button("Ya, Sertakan Stok", "y"), button("Lewati", "n")]);
  if (d.step === "stockItems") {
    if (!p.selectedProductId) {
      (p.stockCatalog ?? []).forEach((product, i) =>
        rows.push([button(clean(product.name, 60), `p${i}`)])
      );
      if (p.stockCatalogNext) rows.push([button("Produk Berikutnya", "pn")]);
      rows.push([button("Cari Produk", "ps")]);
      const offset = p.stockSelectedOffset ?? 0;
      (p.stockItems ?? [])
        .slice(offset, offset + 10)
        .forEach((item, i) =>
          rows.push([
            button(
              `Ubah ${clean(p.stockNames?.[item.productId] ?? "Produk", 40)}`,
              `v${i + offset}`
            ),
            button("Hapus", `r${i + offset}`),
          ])
        );
      if (offset > 0) rows.push([button("Pilihan Sebelumnya", "sp")]);
      if (offset + 10 < (p.stockItems?.length ?? 0))
        rows.push([button("Pilihan Berikutnya", "sn")]);
      if (p.stockItems?.length) rows.push([button("Selesai", "d")]);
    }
  } else if (d.step === "notes") {
    const q = current(d);
    if (q?.[2] === "week")
      rows.push([1, 2, 3, 4].map((n) => button("Minggu " + n, String(n))));
    else if (q?.[2] === "boolean")
      rows.push([button("Ya", "y"), button("Tidak", "n")]);
  }
  if (d.step !== "outlet") rows.push([button("Kembali", "b")]);
  rows.push([button("Batalkan", "a")]);
  return rows;
}
export async function renderWizard(
  ctx: Context,
  result: VisitWizardResult,
  api: BotIdentityService
) {
  if (!result.ok) {
    if (result.code === "unavailable")
      throw new Error("Visit service unavailable");
    await refreshCommandMenu(ctx, api);
    await ctx.reply(
      result.code === "demo_expired"
        ? "Sesi Demo berakhir atau berubah. Periksa /demo_status; pilih akun kembali atau /demo_logout."
        : result.code === "forbidden"
          ? "Akses ditolak. Hanya Sales Force aktif yang terkait akun dapat melaporkan. Periksa /me."
          : "Layanan belum tersedia atau parameter tidak valid. Draf tetap tersimpan; periksa /draft."
    );
    return;
  }
  const { draft: d, notice } = result.data;
  if (!d) {
    await ctx.reply(
      "Tidak ada draf aktif. Gunakan /kunjungan atau /laporanstok."
    );
    return;
  }
  const p = d.payload,
    progress = wizardProgress(d),
    stock = p.workflow === "stock",
    blocks: string[] = [];
  if (d.demo)
    blocks.push("🧪 Demo Development — tersimpan hanya di database Demo.");
  if (d.simulation)
    blocks.push(
      "🧪 Demo simulasi — tidak menyimpan kunjungan atau laporan stok operasional."
    );
  if (notice)
    blocks.push(
      (
        {
          existing_draft:
            "Draf aktif ditemukan; isian lama tidak ditimpa. Lanjutkan atau Batalkan draf sebelum membuat laporan lain.",
          outlet_missing:
            "Outlet tidak ditemukan, ambigu, atau tidak dapat diakses. Masukkan ID Outlet lain.",
          product_inactive:
            "Produk nonaktif dikeluarkan dari stok. Jawaban lain dan jumlah produk aktif dipertahankan. Pilih pengganti lalu Selesai.",
          invalid_input:
            "Jawaban tidak valid. Isian sebelumnya tetap tersimpan. Coba lagi.",
          link_changed:
            "Asosiasi Sales Force berubah. Batalkan draf lalu mulai kembali.",
          busy: "Pengiriman masih diproses. Periksa /konfirmasi.",
          stale:
            "Pesan/tombol lama tidak diterapkan. Lanjutkan dari langkah terbaru.",
        } as Record<string, string>
      )[notice] ?? "Draf diperbarui."
    );
  const when = p.visitedAt
      ? new Date(p.visitedAt).toLocaleString("id-ID", {
          timeZone: "Asia/Jakarta",
        })
      : "—",
    names = (p.stockItems ?? []).map(
      (i) => `${clean(p.stockNames?.[i.productId] ?? "Produk")}: ${i.quantity}`
    ),
    base = `ID Outlet: ${clean(p.outletBusinessId)}\nNama Outlet: ${clean(p.outletName)}\nTanggal: ${when} WIB`;
  if (d.step === "submitted") {
    blocks.push(
      `${d.simulation ? (stock ? "Simulasi laporan stok selesai; tidak ada data operasional disimpan." : demoVisitSuccess) : stock ? "Laporan stok mandiri berhasil disimpan." : "Kunjungan berhasil disimpan."}\n${base}${d.simulation ? "" : stock ? "\nID Laporan Stok: " + p.stockReportId : "\nID Kunjungan: " + d.visitId}${p.stockMode === "include" && names.length ? "\nLaporan Stok\n" + names.join("\n") : ""}`
    );
    if (!stock)
      blocks.push(
        visitReportSummary({
          ...p,
          ...(p.visitedAt ? reportingCalendar(p.visitedAt) : {}),
        })
      );
  } else if (d.step === "cancelled" || d.step === "expired")
    blocks.push(
      "Tidak ada draf aktif. Draf dibatalkan/kedaluwarsa; tidak membuat laporan operasional. /kunjungan atau /laporanstok untuk mulai."
    );
  else if (d.step === "submitting" && !p.cancelPrompt)
    blocks.push(
      "Pengiriman sedang diproses. /konfirmasi memeriksa hasil yang sama dengan aman. Jangan membuat laporan baru sampai hasil dipastikan."
    );
  else {
    blocks.push(
      `${stock ? "LAPORAN STOK MANDIRI" : "KUNJUNGAN SALES"}\nDraf aktif · Langkah ${progress.current}/${progress.total}${p.editQueue?.length ? " · Mengedit" : ""}\nBerlaku sampai: ${new Date(d.expiresAt).toLocaleString("id-ID", { timeZone: "Asia/Jakarta" })} WIB`
    );
    if (p.cancelPrompt)
      blocks.push(
        "Hapus draf yang belum dikirim? Isian akan hilang. Pilih Ya hanya bila yakin."
      );
    else if (p.resetPrompt)
      blocks.push(
        "Mengganti outlet menghapus seluruh isian kunjungan dan pilihan stok yang terkait outlet lama. Lanjutkan?"
      );
    else if (p.editMenu)
      blocks.push(
        "Pilih bagian yang ingin diedit. Bagian lain tetap dipertahankan."
      );
    else if (d.step === "outlet")
      blocks.push(
        "Masukkan ID Outlet bisnis (bukan UUID). Nama diambil otomatis. Anda juga dapat memilih jadwal atau mencari outlet."
      );
    else if (d.step === "stockChoice")
      blocks.push(`${base}\nApakah ingin menyertakan laporan stok?`);
    else if (d.step === "stockItems") {
      const selected = p.selectedProductId;
      blocks.push(
        `${base}\n${selected ? `Masukkan jumlah bulat nol atau lebih untuk ${clean(p.stockNames?.[selected] ?? p.stockCatalog?.find((r) => r.id === selected)?.name ?? "produk terpilih")}.` : "Pilih produk aktif dengan tombol, lalu masukkan jumlah. Cari Produk mencakup seluruh katalog; produk/angka lain tetap tersimpan saat berpindah halaman."}${!selected && !p.stockCatalog?.length ? "\nTidak ada produk aktif yang cocok. Cari kata lain atau batalkan draf." : ""}\nTerpilih: ${p.stockItems?.length ?? 0} produk\n${names.slice(p.stockSelectedOffset ?? 0, (p.stockSelectedOffset ?? 0) + 10).join("\n") || "Belum ada jumlah stok."}`
      );
    } else if (d.step === "review")
      blocks.push(
        `KONFIRMASI ${d.simulation ? "SIMULASI " : ""}${stock ? "LAPORAN STOK MANDIRI" : "KUNJUNGAN"}\n${base}\n${stock ? "Tidak membuat kunjungan." : visitReportSummary({ ...p, ...reportingCalendar(p.visitedAt!) })}\n${p.stockMode === "include" ? "Laporan Stok\n" + names.join("\n") : "Laporan stok: dilewati"}\nPeriksa data. Edit Data tidak mengirim laporan. Konfirmasi menyimpan sekali; klik ulang tidak menggandakan.`
      );
    else {
      const q = current(d);
      blocks.push(
        `${base}\n${q?.[1] ?? "Periksa data"}\n${q?.[2] === "currency" ? "Rupiah bulat, contoh Rp 1.000.000. Nol diperbolehkan." : q?.[2] === "week" ? "Pilih periode laporan: 1. Minggu ke-1 · 2. Minggu ke-2 · 3. Minggu ke-3 · 4. Minggu ke-4. Ini bukan kalender minggu berjalan." : q?.[2] === "boolean" ? "Pilih Ya/Tidak (teks Y/N juga diterima)." : "Masukkan bilangan bulat nol atau lebih."}`
      );
    }
  }
  const buttons = keyboard(d);
  if (
    ["submitted", "cancelled", "expired"].includes(d.step) &&
    notice !== "stale"
  ) {
    const navigation = await api.telegram(actor(ctx), {
      action: "open",
      view: "navigation",
      messageId:
        ctx.message?.message_id ?? ctx.callbackQuery?.message?.message_id,
    });
    if (navigation.ok && navigation.screen)
      buttons.push(...navigation.screen.buttons);
  }
  if (
    d.step === "outlet" &&
    notice !== "stale" &&
    !p.cancelPrompt &&
    !p.resetPrompt
  ) {
    const menu = await api.telegram(actor(ctx), {
      action: "open",
      view: "wizardMenu",
      messageId:
        ctx.message?.message_id ?? ctx.callbackQuery?.message?.message_id,
      params: {
        draftKey: d.draftKey,
        revision: String(d.revision),
        workflow: stock ? "stock" : "visit",
      },
    });
    if (menu.ok && menu.screen) buttons.push(...menu.screen.buttons);
  }
  await renderScreen(ctx, { text: blocks.join("\n\n"), buttons });
}
export function visitCommands(bot: Bot, api: BotIdentityService) {
  const call = async (
    ctx: Context,
    input: Omit<VisitWizardInput, "messageId">
  ) => {
    const messageId =
      ctx.message?.message_id ?? ctx.callbackQuery?.message?.message_id;
    if (!messageId) return;
    if (ctx.message?.text?.startsWith("/")) {
      const closed = await api.telegram(actor(ctx), {
        action: "close",
        messageId,
      });
      if (!closed.ok) {
        await ctx.reply(closed.error);
        return;
      }
    }
    await renderWizard(
      ctx,
      await api.visitWizard(actor(ctx), { ...input, messageId }),
      api
    );
  };
  registerCommand(bot, "kunjungan", (ctx) =>
    call(ctx, {
      action: "start",
      ...(ctx.match.trim() ? { value: ctx.match.trim() } : {}),
    })
  );
  registerCommand(bot, "laporanstok", (ctx) =>
    call(ctx, {
      action: "start",
      workflow: "stock",
      ...(ctx.match.trim() ? { value: ctx.match.trim() } : {}),
    })
  );
  registerCommand(bot, "draft", (ctx) => call(ctx, { action: "peek" }));
  registerCommand(bot, "kembali", (ctx) => call(ctx, { action: "back" }));
  registerCommand(bot, "konfirmasi", (ctx) => call(ctx, { action: "confirm" }));
  registerCommand(bot, "batal", (ctx) => call(ctx, { action: "cancelPrompt" }));
  const catalog = async (ctx: Context, value: string) => {
    const state = await api.visitWizard(actor(ctx), {
      action: "peek",
      messageId: ctx.message!.message_id,
    });
    if (!state.ok) return renderWizard(ctx, state, api);
    if (state.data.draft?.step !== "stockItems")
      return ctx.reply(
        "Pencarian produk tersedia ketika memilih stok pada draf. Gunakan /draft."
      );
    return call(ctx, { action: "answer", value });
  };
  registerCommand(bot, "cariproduk", (ctx) =>
    catalog(ctx, "/cariproduk " + ctx.match.trim())
  );
  registerCommand(bot, "produklanjut", (ctx) => catalog(ctx, "/produklanjut"));
  bot.callbackQuery(/^(vw|dv):/, async (ctx) => {
    await ctx
      .answerCallbackQuery()
      .catch((e) => reportHandledFailure(ctx, e, "telegram_response"));
    const m = /^(vw|dv):([0-9a-f-]{36}):(\d{1,16}):([a-z0-9]{1,4})$/.exec(
      ctx.callbackQuery.data
    );
    if (!m) return ctx.reply("Tombol tidak valid. Buka /draft kembali.");
    const [, scope, draftKey, revision, choice] = m;
    const binding = {
      draftKey,
      revision: Number(revision),
      callback: true,
      demo: scope === "dv",
    };
    if (choice === "ps") {
      const result = await api.telegram(actor(ctx), {
        action: "open",
        view: "search",
        messageId: ctx.callbackQuery.message!.message_id,
        params: {
          for: "products",
          realm: scope === "dv" ? "demo" : "real",
          draftKey: draftKey!,
          revision: revision!,
        },
      });
      if (!result.ok) return ctx.reply(result.error);
      if (result.screen) await renderScreen(ctx, result.screen);
      return;
    }
    const actions: Record<string, Omit<VisitWizardInput, "messageId">> = {
      c: { action: "confirm" },
      x: { action: "cancel" },
      a: { action: "cancelPrompt" },
      b: { action: "back" },
      t: { action: "resetOutlet" },
      u: { action: "edit", value: "resume" },
      em: { action: "edit", value: "menu" },
      pn: { action: "answer", value: "/produklanjut" },
      d: { action: "answer", value: "selesai" },
      y: { action: "answer", value: "y" },
      n: { action: "answer", value: "n" },
    };
    let input = actions[choice!];
    if (/^[1-4]$/.test(choice!)) input = { action: "answer", value: choice };
    if (/^e[0-8]$/.test(choice!))
      input = { action: "edit", value: sections[Number(choice![1])] };
    if (/^[pvr]\d{1,2}$/.test(choice!))
      input = {
        action:
          choice![0] === "p"
            ? "pickProduct"
            : choice![0] === "v"
              ? "pickSelected"
              : "removeProduct",
        value: choice!.slice(1),
      };
    if (choice === "sp" || choice === "sn") {
      const s = await api.visitWizard(actor(ctx), {
        action: "peek",
        messageId: ctx.callbackQuery.message!.message_id,
      });
      if (!s.ok) return renderWizard(ctx, s, api);
      input = {
        action: "selectedPage",
        value: String(
          Math.max(
            0,
            Math.min(
              90,
              (s.data.draft?.payload.stockSelectedOffset ?? 0) +
                (choice === "sp" ? -10 : 10)
            )
          )
        ),
      };
    }
    if (!input) return ctx.reply("Tombol tidak dikenali. Gunakan /draft.");
    await call(ctx, { ...input, ...binding });
  });
  bot.on("message:text", async (ctx, next) => {
    const text = ctx.message.text.trim();
    if (text.startsWith("/")) return next();
    const state = await api.visitWizard(actor(ctx), {
      action: "peek",
      messageId: ctx.message.message_id,
    });
    if (!state.ok) {
      if (state.code === "demo_expired") return renderWizard(ctx, state, api);
      return next();
    }
    const d = state.data.draft;
    if (!d || ["submitted", "cancelled"].includes(d.step)) return next();
    if (d.step === "expired")
      return call(ctx, { action: "answer", value: text });
    if (d.payload.cancelPrompt || d.payload.resetPrompt || d.payload.editMenu) {
      await ctx.reply(
        "Gunakan tombol konfirmasi atau Batal untuk melanjutkan. Teks ini tidak menghapus isian."
      );
      return;
    }
    if (d.step === "review") {
      if (/^(y|ya)$/i.test(text)) return call(ctx, { action: "confirm" });
      if (/^(n|tidak)$/i.test(text))
        return call(ctx, { action: "cancelPrompt" });
      return ctx.reply(
        "Ketik Y atau gunakan Konfirmasi untuk menyimpan. Edit Data memperbaiki isian; Batalkan meminta persetujuan penghapusan."
      );
    }
    await call(ctx, { action: "answer", value: text });
  });
}
