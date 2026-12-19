import {
  telegramOperationSchema,
  definition,
  isAdministrator,
  summaryText,
  visitQuestions,
  type BotActor,
  type BotIdentityService,
  type Account,
  type TelegramView,
  type TelegramScreenResult,
} from "@sales-visit/contracts";

import { botBusiness } from "./bot-business.ts";
import type { RealmEnvironment } from "./database-context.ts";
import { demoWriteEnabled } from "./demo-auth.ts";
import type { BootstrapEnvironment } from "./identity.ts";
import { TelegramDemo, type TelegramDemoContext } from "./telegram-demo.ts";
import {
  telegramBatch,
  telegramMonitoring,
  datedClock,
} from "./telegram-monitoring.ts";
import { visitOutletAssignment } from "./visit-outlet-scope.ts";
type Env = ApiBindings & RealmEnvironment & BootstrapEnvironment;
type Params = Record<string, string>;
class BusinessReadError extends Error {}
const label = (v: unknown, max = 256) => {
  const chars = Array.from(String(v ?? "—").replace(/[\p{Cc}\p{Cf}]/gu, " "));
  return chars.slice(0, max).join("") + (chars.length > max ? "…" : "");
};
// The same opaque-token syntax accepted by existing Telegram planning readers.
const token = (v: unknown) => {
  const s = String(v ?? "");
  return /^[A-Za-z0-9_.:-]+$/.test(s) && !s.startsWith("~")
    ? s
    : "~" +
        btoa(String.fromCharCode(...new TextEncoder().encode(s)))
          .replaceAll("+", "-")
          .replaceAll("/", "_")
          .replace(/=+$/, "");
};
const time = (v: unknown) => {
  const d = new Date(String(v));
  return Number.isFinite(d.getTime())
    ? d.toLocaleString("id-ID", { timeZone: "Asia/Jakarta" }) + " WIB"
    : "—";
};
function website(env: Env, path = "/overview") {
  for (const raw of (env.WEB_ORIGINS ?? "").split(",")) {
    try {
      const u = new URL(raw.trim());
      if (
        u.protocol === "https:" ||
        (env.APP_ENV === "local" &&
          u.protocol === "http:" &&
          ["localhost", "127.0.0.1"].includes(u.hostname))
      )
        return new URL(path, u.origin).href;
    } catch {
      /* Ignore invalid configured origins, never accept user origins. */
    }
  }
  return null;
}
const reportText = (r: Record<string, unknown>) =>
  visitQuestions
    .map(
      ([key, title, kind]) =>
        `${title}: ${r[key] == null ? "Belum dilaporkan" : kind === "boolean" ? (r[key] ? "Ya" : "Tidak") : kind === "currency" ? "Rp" + Number(r[key]).toLocaleString("id-ID") : r[key]}`
    )
    .join("\n");
const commands: Partial<Record<TelegramView, string>> = {
  outlets: "outlet",
  products: "produk",
  members: "salesforce",
  visits: "riwayat",
  stocks: "riwayatstok",
  supervisors: "supervisor",
  schedules: "jadwal",
  target: "target",
  outstanding: "belumvisit",
  team: "tim",
  pending: "pending",
};
export async function telegramOperations(
  env: Env,
  actor: BotActor,
  input: unknown,
  api: BotIdentityService
): Promise<TelegramScreenResult> {
  const parsed = telegramOperationSchema.safeParse(input);
  if (!parsed.success)
    return { ok: false, error: "Parameter tidak valid. Periksa /help." };
  if (parsed.data.action === "callback")
    return {
      ok: false,
      error:
        "Tombol ini sudah tidak berlaku. Gunakan /start, /help atau /draft.",
    };
  if (parsed.data.action === "text" || parsed.data.action === "close")
    return { ok: true, unhandled: true };
  try {
    const router = new TelegramDemo(env),
      selected = await router.resolve(actor);
    if (selected === "expired")
      return {
        ok: false,
        error:
          "Sesi demo berakhir atau tidak tersedia. Gunakan /demo_login ID_AKUN atau /demo_logout. Tidak dialihkan ke data Real.",
      };
    const profile = await api.me(actor);
    if (!profile.ok)
      return { ok: false, error: "Akun tidak tersedia. Periksa /me." };
    const account = profile.data;
    if (parsed.data.command === "website" && !parsed.data.params?.path)
      return {
        ok: true,
        screen: {
          text: `Website\n${website(env) ?? "Alamat belum dikonfigurasi. Hubungi operator."}\n\n/start\n/help`,
        },
      };
    if (account?.status !== "active" || !account.role)
      return {
        ok: true,
        screen: {
          text: account
            ? `Akses ditolak. Status akun: ${account.status === "disabled" ? "dinonaktifkan" : account.status === "pending" ? "menunggu persetujuan" : "ditolak"}. Periksa /me atau hubungi Admin.\n/help`
            : `${parsed.data.command ? "Akses ditolak. " : ""}Selamat datang di Sales Visit.\n/register - Daftar akun\n/me - Status akun\n/help - Panduan`,
        },
      };
    if (account.role === "sales_force" && !account.salesForceId)
      return {
        ok: false,
        error: "Akun Sales Force belum tertaut. Hubungi Admin; periksa /me.",
      };
    if (
      (selected === "real" && account.realm === "demo") ||
      (selected !== "real" && account.id !== selected.account.id)
    )
      return { ok: false, error: "Akun berubah. Buka /start kembali." };
    const d = parsed.data.command ? definition(parsed.data.command) : undefined;
    if (
      parsed.data.command &&
      (!d || (d.roles && !d.roles.includes(account.role)))
    )
      return { ok: false, error: "Akses ditolak sesuai peran akun saat ini." };
    return await new Operations(env, actor, account, selected, api).handle(
      parsed.data
    );
  } catch (error) {
    return {
      ok: false,
      error:
        error instanceof BusinessReadError
          ? error.message
          : "Permintaan tidak dapat diproses. Periksa format dan sesi lewat /help atau /start. Tidak dicoba ulang otomatis.",
    };
  }
}
class Operations {
  private db: D1Database;
  private pin: string;
  private values: (string | number | null)[];
  private context: string;
  constructor(
    private env: Env,
    private actor: BotActor,
    private account: Account,
    private selected: "real" | TelegramDemoContext,
    private api: BotIdentityService
  ) {
    this.db = selected === "real" ? env.DB : selected.database;
    this.context = JSON.stringify([
      selected === "real" ? "real" : selected.generation,
      account.id,
      account.role,
      account.salesForceId,
      selected === "real" ? true : demoWriteEnabled(env),
    ]);
    this.pin =
      `(SELECT userId FROM actor)=? AND (SELECT role FROM actor)=? AND coalesce((SELECT salesForceId FROM actor),'')=? AND ` +
      (selected === "real"
        ? `NOT EXISTS(SELECT 1 FROM telegram_demo_sessions WHERE telegram_user_id=?) AND NOT EXISTS(SELECT 1 FROM telegram_realm_routes WHERE telegram_user_id=?)`
        : `EXISTS(SELECT 1 FROM telegram_demo_sessions WHERE telegram_user_id=? AND session_key=? AND user_id=? AND expires_at>unixepoch('subsec')*1000)`);
    this.values = [
      account.id,
      account.role,
      account.salesForceId ?? "",
      actor.telegramUserId,
      ...(selected === "real"
        ? [actor.telegramUserId]
        : [selected.generation, account.id]),
    ];
  }
  private batch(queries: Parameters<typeof telegramBatch>[4]) {
    return telegramBatch(
      this.db,
      this.actor,
      this.pin,
      this.values,
      queries,
      this.selected !== "real"
    );
  }
  private async data(path: string) {
    const r = await botBusiness(
      this.env,
      this.actor,
      {
        path,
        expectedContext:
          this.selected === "real"
            ? `real:${this.account.id}`
            : `demo:${this.selected.generation}`,
      },
      this.selected === "real" ? undefined : this.selected
    );
    if (!r.ok) throw new BusinessReadError(r.error);
    return r.data as Record<string, any>;
  }
  private async screen(
    text: string,
    next?: { view: TelegramView; params: Params }
  ): Promise<TelegramScreenResult> {
    if (text.length > 100000) throw Error("bounds");
    if (next?.params.offset && Number(next.params.offset) > 100000) {
      text +=
        "\nBatas halaman tercapai. Persempit kata kunci atau filter, lalu jalankan pencarian lagi.";
      next = undefined;
    }
    if (next) {
      const id = crypto.randomUUID();
      const state = JSON.stringify(next);
      if (state.length > 12000) throw Error("bounds");
      const rows = await this.batch((guard) => [
        {
          sql: `,live AS(SELECT 1 WHERE ${guard}) INSERT INTO telegram_interactions(id,actor_telegram_id,context_key,kind,state,expires_at) SELECT ?,?,?,'command-page',?,CAST(unixepoch('subsec')*1000 AS INTEGER)+600000 WHERE EXISTS(SELECT 1 FROM live) RETURNING id`,
          values: [id, this.actor.telegramUserId, this.context, state],
        },
        {
          sql: `,live AS(SELECT 1 WHERE ${guard}) DELETE FROM telegram_interactions WHERE id IN(SELECT id FROM telegram_interactions WHERE expires_at<unixepoch('subsec')*1000 LIMIT 50) AND EXISTS(SELECT 1 FROM live)`,
        },
      ]);
      if (!rows[0]?.results.length) throw Error("scope");
      text += `\n\nHalaman berikutnya (berlaku 10 menit):\n/lanjut ${id}`;
    }
    return { ok: true, screen: { text: text + "\n\n/start\n/help" } };
  }
  private async entry(businessId: unknown, id: unknown) {
    if (this.account.role !== "sales_force" || !businessId) return "";
    const rows = await this.batch((guard) => [
      {
        sql: `,live AS(SELECT 1 WHERE ${guard}) SELECT id FROM outlets WHERE business_id=? COLLATE NOCASE AND ${visitOutletAssignment("(SELECT salesForceId FROM actor)", "outlets.id", this.selected !== "real")} AND EXISTS(SELECT 1 FROM live) LIMIT 2`,
        values: [String(businessId)],
      },
    ]);
    const items = rows[0]?.results ?? [];
    return items.length === 1 && items[0]?.id === id
      ? `\n/kunjungan ${token(businessId)}`
      : "";
  }
  async handle(
    input: ReturnType<typeof telegramOperationSchema.parse>
  ): Promise<TelegramScreenResult> {
    let view = input.view ?? "home",
      p = input.params ?? {};
    if (input.action === "continue") {
      const rows = await this.batch((guard) => [
        {
          sql: `,live AS(SELECT 1 WHERE ${guard}) UPDATE telegram_interactions SET consumed_at=CAST(unixepoch('subsec')*1000 AS INTEGER) WHERE id=? AND actor_telegram_id=? AND context_key=? AND kind='command-page' AND consumed_at IS NULL AND expires_at>unixepoch('subsec')*1000 AND EXISTS(SELECT 1 FROM live) RETURNING state`,
          values: [input.token ?? "", this.actor.telegramUserId, this.context],
        },
      ]);
      const row = rows[0]?.results[0];
      if (!row)
        return {
          ok: false,
          error:
            "Halaman kedaluwarsa, sudah dipakai atau bukan milik akun ini. Jalankan pencarian lagi; /help.",
        };
      const state = JSON.parse(String(row.state));
      view = state.view;
      p = state.params;
    }
    if (
      ["search", "filters", "wizardMenu", "approval", "navigation"].includes(
        view
      )
    )
      return {
        ok: false,
        error:
          "Navigasi lama tidak berlaku. Gunakan command pada /help. Draf tetap tersimpan; /draft.",
      };
    if (view === "web") {
      const path = p.path ?? "/overview";
      if (
        ![
          "/overview",
          "/users",
          "/outlets",
          "/schedules",
          "/master/sales-force",
          "/supervisor-assignments",
        ].includes(path) ||
        (path !== "/overview" && !isAdministrator(this.account.role))
      )
        return {
          ok: false,
          error: "Akses ditolak. Administrasi hanya untuk Owner/Admin.",
        };
      return this.screen(
        `Pengelolaan dilakukan melalui aplikasi Web.\n${website(this.env, path) ?? "Alamat belum dikonfigurasi. Hubungi operator."}${this.selected !== "real" ? "\nPersona Bot tidak mengganti sesi browser. Pilih akun demo secara terpisah di Web." : ""}`
      );
    }
    if (view === "home" || view === "summary") {
      const monitor = await telegramMonitoring(
        this.db,
        this.actor,
        this.pin,
        this.values,
        {},
        this.selected !== "real"
      );
      const sf = this.account.role === "sales_force",
        target = Number(monitor.target),
        done = Number(monitor.completed);
      let text = `Sales Visit Management System\n\nSelamat datang, ${label([this.account.firstName, this.account.lastName].filter(Boolean).join(" ") || this.account.username || "Pengguna")}!\nPeran: ${this.account.role === "sales_force" ? "Sales Force" : this.account.role}\nStatus: Aktif\n${this.selected === "real" ? "Akun Real" : demoWriteEnabled(this.env) ? "Demo: data tersimpan terpisah" : "Demo: simulasi, tidak menyimpan laporan"}\n\nAktivitas ${monitor.date} WIB\nTarget Kunjungan: ${target}\nSudah Dikunjungi: ${done}\nBelum Dikunjungi: ${target - done}\nProgres: ${(target ? (done / target) * 100 : 0).toLocaleString("id-ID", { maximumFractionDigits: 1 })}%\nJumlah kunjungan: ${monitor.visits}\nDi luar target: ${monitor.unscheduled}\nAnggota: ${monitor.members}\nAnggota berakun aktif: ${monitor.activeMembers}`;
      const summary = await this.data("/dashboard/summary");
      text +=
        view === "summary"
          ? "\n\n" + summaryText(summary as never)
          : `\nTotal Belanja bulan ini: ${summary.month.totalPurchase === null ? "Belum tersedia" : "Rp" + Number(summary.month.totalPurchase).toLocaleString("id-ID")}`;
      if (sf) {
        const r = await this.api.visitWizard(this.actor, {
          action: "peek",
          messageId: input.messageId,
        });
        if (
          r.ok &&
          r.data.draft &&
          !["submitted", "cancelled", "expired"].includes(r.data.draft.step)
        ) {
          const d = r.data.draft,
            field = visitQuestions.find(([k]) => d.payload[k] === undefined);
          text += `\n\nLaporan belum selesai\nOutlet: ${label(d.payload.outletName)}\nTahap: ${d.payload.workflow === "stock" ? "Draf stok terpisah lama; hanya dapat dibatalkan atau dipulihkan jika sudah tersimpan" : (field?.[1] ?? d.step)}\n/draft`;
        }
      }
      text +=
        "\n\nCommand utama\n/ringkasan\n/target\n/belumvisit\n/riwayat\n/riwayatstok\n/website";
      if (sf) text += "\n/kunjungan\n/jadwal\n/draft";
      else text += "\n/salesforce KODE_SF\n/jadwalsales KODE_SF";
      if (this.account.role === "supervisor") text += "\n/tim";
      if (isAdministrator(this.account.role)) text += "\n/supervisor\n/pending";
      return this.screen(text);
    }
    if (["schedules", "target", "outstanding", "team"].includes(view)) {
      if (view === "team" && this.account.role !== "supervisor")
        return { ok: false, error: "Tim hanya untuk Supervisor aktif." };
      if (
        this.account.role === "sales_force" &&
        p.salesForceId &&
        p.salesForceId !== this.account.salesForceId
      )
        return { ok: false, error: "Gunakan jadwal pribadi." };
      if (
        view === "schedules" &&
        this.account.role !== "sales_force" &&
        !p.salesForceId
      )
        return this.screen(
          "Format: /jadwalsales KODE_SF [hari]\nCari kode dengan /salesforce NAMA."
        );
      const monitor = await telegramMonitoring(
        this.db,
        this.actor,
        this.pin,
        this.values,
        {
          ...p,
          pending: view === "outstanding" ? "true" : (p.pending ?? "false"),
        },
        this.selected !== "real",
        view === "team"
      );
      const rows = monitor.items as Record<string, any>[];
      let text = `${view === "team" ? "Tim Sales Force" : "Jadwal kunjungan"}\n${p.all === "true" ? monitor.dateFrom + " sampai " + monitor.dateTo : monitor.date} WIB\nTarget: ${monitor.target}\nSelesai: ${monitor.completed}\nBelum Dikunjungi: ${Number(monitor.target) - Number(monitor.completed)}\nKunjungan: ${monitor.visits}\nDi luar target: ${monitor.unscheduled}\n\nRencana berulang saat ini, bukan arsip jadwal historis.\n`;
      for (const [i, r] of rows.entries()) {
        if (view === "team")
          text += `\n${i + 1}. ${label(r.name)}\nKode SF: ${label(r.id)}\nTarget: ${r.target} · Selesai: ${r.completed}\n/jadwalsales ${token(r.id)}\n/riwayat salesForceId=${token(r.id)}\n`;
        else {
          text += `\n${i + 1}. ${label(r.outletName)}\nID Outlet: ${label(r.businessId)}\nNo. RS: ${label(r.noRs)}\nSales Force: ${label(r.salesForceName)}\nStatus: ${r.visitId ? "Sudah Dikunjungi" : "Belum Dikunjungi"}\n`;
          if (r.visitId) text += `/detailkunjungan ${token(r.visitId)}\n`;
          else text += (await this.entry(r.businessId, r.outletId)) + "\n";
        }
      }
      if (!rows.length)
        text += "\nTidak ada jadwal/target/anggota sesuai akses dan filter.";
      text +=
        "\nKunjungan baru memakai waktu pencatatan, bukan tanggal jadwal.\n/jadwal besok\n/belumvisit";
      const next =
        monitor.next === null
          ? undefined
          : {
              view,
              params: {
                ...p,
                date: String(monitor.date),
                offset: String(monitor.next),
              },
            };
      return this.screen(text, next);
    }
    if (view === "pending") {
      if (!isAdministrator(this.account.role))
        return { ok: false, error: "Akses ditolak." };
      const page = await this.data(
        "/admin/users?" +
          new URLSearchParams({
            status: "pending",
            limit: "5",
            ...(p.after ? { after: p.after } : {}),
          })
      );
      let text = "Pendaftaran menunggu persetujuan\n";
      for (const [i, r] of page.items.entries()) {
        const id = this.selected === "real" ? r.telegramUserId : r.id;
        text += `\n${i + 1}. ${label(r.displayName ?? r.firstName)}\nID: ${label(id)}\nStatus: Pending\n/user ${token(id)}\n`;
        if (this.selected === "real" || demoWriteEnabled(this.env))
          text += `/approve ${token(id)} sales_force KODE_SF\n/reject ${token(id)}\n`;
      }
      text +=
        "\nPilih peran dan verifikasi identitas sebelum menyetujui. Tidak ada promosi otomatis.";
      if (!page.items.length) text += "\nTidak ada pendaftaran.";
      return this.screen(
        text,
        page.next ? { view, params: { after: page.next } } : undefined
      );
    }
    if (view === "member") {
      view = "members";
      p = { q: p.salesForceId ?? "" };
    }
    return this.list(view, p);
  }
  private async list(
    view: TelegramView,
    p: Params
  ): Promise<TelegramScreenResult> {
    if (view === "visit" || view === "stock" || view === "outlet") {
      const row = await this.data(
        (view === "visit"
          ? "/visits/"
          : view === "stock"
            ? "/stock-reports/"
            : "/outlets/") +
          encodeURIComponent(p.id ?? "") +
          (view === "visit" ? "?include=references&stockPage=first" : "")
      );
      let text =
        view === "outlet"
          ? `${label(row.name)}\nID Outlet: ${label(row.businessId)}\nNo. RS: ${label(row.noRs)}`
          : view === "visit"
            ? `Detail kunjungan\nID Kunjungan: ${label(row.id)}\nOutlet: ${label(row.outlet?.name)}\nID Outlet: ${label(row.outlet?.businessId)}\nSales Force: ${label(row.member?.name)}\nWaktu: ${time(row.visitedAt)}\nKanal: ${label(row.submissionChannel)}\nCatatan: ${label(row.notes, 1000)}\nTindak lanjut: ${label(row.followUp, 1000)}\n${reportText(row)}`
            : `Detail laporan stok\nID Laporan Stok: ${label(row.id)}\nOutlet: ${label(row.outlet?.name)}\nPelapor: ${label(row.reporter?.name ?? row.reporterSalesForceId)}\nWaktu: ${time(row.reportedAt)}\n${row.visitId ? "ID Kunjungan: " + label(row.visitId) + "\n/detailkunjungan " + token(row.visitId) : "Laporan mandiri lama (tanpa kunjungan)"}\n${(row.items ?? []).map((i: any) => `${label(i.product?.name)}\nID Produk: ${label(i.productId)}\nStok: ${i.quantity}`).join("\n\n")}`;
      if (view === "outlet") text += await this.entry(row.businessId, row.id);
      if (view === "visit") {
        for (const r of row.stockReports ?? [])
          text += `\n/detailstok ${token(r.id)}`;
        if (row.stockReportsNext)
          text += `\n/riwayatstok outletId=${token(row.outletId)} period=semua`;
      }
      return this.screen(text);
    }
    const command = commands[view];
    if (!command)
      return { ok: false, error: "Command tidak tersedia. Periksa /help." };
    if (view === "members" && p.supervisorUserId) {
      if (
        Object.keys(p).some(
          (key) => !["supervisorUserId", "q", "after"].includes(key)
        )
      )
        return {
          ok: false,
          error:
            "Filter tidak tersedia. Gunakan command lanjutan dari hasil /supervisor.",
        };
      if (!isAdministrator(this.account.role))
        return { ok: false, error: "Akses ditolak." };
      const page = await this.data(
        "/supervisor-assignments?" +
          new URLSearchParams({
            group: p.supervisorUserId,
            q: p.q ?? "",
            after: p.after ?? "",
            limit: "10",
          })
      );
      const text =
        "Anggota Supervisor\n" +
        page.items
          .map(
            (r: any) =>
              `${label(r.salesForceName)}\nKode SF: ${label(r.salesForceId)}\n/jadwalsales ${token(r.salesForceId)}`
          )
          .join("\n\n");
      return this.screen(
        text,
        page.next ? { view, params: { ...p, after: page.next } } : undefined
      );
    }
    if (["outlets", "products", "members"].includes(view) && !p.q)
      return this.screen(
        `Format: /${command} ID_ATAU_NAMA\nContoh: /${command} ${view === "products" ? "Internet" : view === "outlets" ? "ASDA" : "SF001"}\nPencarian tidak mengambil jawaban berikutnya dari draf.`
      );
    const offset = Number(p.offset ?? 0);
    if (!Number.isSafeInteger(offset) || offset < 0 || offset > 100000)
      return {
        ok: false,
        error: "Halaman di luar batas. Persempit pencarian.",
      };
    const query = new URLSearchParams({
      view: "page",
      limit: "10",
      offset: String(offset),
    });
    const allowed = [
      "q",
      "salesForceId",
      "outletId",
      "channel",
      "date",
      "dateFrom",
      "dateTo",
      ...(view === "visits"
        ? ["stock", "reportingWeek", "reportingMonth", "reportingYear"]
        : []),
    ];
    const supported =
      view === "supervisors"
        ? ["after", "telegramId"]
        : [
            "offset",
            ...allowed,
            ...(["visits", "stocks"].includes(view) ? ["period"] : []),
          ];
    if (Object.keys(p).some((key) => !supported.includes(key)))
      return {
        ok: false,
        error: `Filter tidak tersedia untuk command ini. Periksa /help ${command}.`,
      };
    for (const key of allowed) if (p[key]) query.set(key, p[key]!);
    if (view === "outlets") query.set("fields", "business");
    if (["visits", "stocks"].includes(view)) {
      if (p.outletId) {
        const exact = await this.data(
          "/outlets?" +
            new URLSearchParams({
              view: "page",
              businessId: p.outletId,
              limit: "2",
            })
        );
        if (exact.total > 1)
          return {
            ok: false,
            error:
              "ID bisnis Outlet ambigu. Hubungi Admin; jangan menebak Outlet.",
          };
        if (exact.total === 1) query.set("outletId", exact.items[0].id);
      }
      const now = datedClock();
      if (
        !query.has("date") &&
        !query.has("dateFrom") &&
        !query.has("dateTo")
      ) {
        const period = p.period ?? "hariini";
        if (period === "hariini") query.set("date", now.today);
        else if (period === "mingguini" || period === "bulanini") {
          query.set(
            "dateFrom",
            period === "bulanini"
              ? now.today.slice(0, 7) + "-01"
              : new Date(now.start - (now.weekday - 1) * 86400000 + 7 * 3600000)
                  .toISOString()
                  .slice(0, 10)
          );
          query.set("dateTo", now.today);
        } else if (period !== "semua")
          return {
            ok: false,
            error: "Periode tidak valid. Periksa /help riwayat.",
          };
      }
    }
    const path = (
      {
        outlets: "/outlets",
        products: "/products",
        members: "/sales-force",
        visits: "/visits",
        stocks: "/stock-reports",
        supervisors: "/supervisors",
      } as Partial<Record<TelegramView, string>>
    )[view];
    if (!path) return { ok: false, error: "Akses tidak tersedia." };
    if (view === "supervisors" && !isAdministrator(this.account.role))
      return { ok: false, error: "Akses ditolak." };
    let page: Record<string, any> | undefined;
    if ((view === "outlets" || view === "members") && p.q) {
      const exact = await this.data(
        path +
          "?" +
          new URLSearchParams({
            view: "page",
            limit: "10",
            offset: String(offset),
            ...(view === "outlets"
              ? { fields: "business", businessId: p.q }
              : { id: p.q }),
          })
      );
      if (exact.total > 0) page = exact;
    }
    page ??= await this.data(
      path +
        "?" +
        (view === "supervisors"
          ? new URLSearchParams({
              limit: "10",
              ...(p.telegramId ? { telegramId: p.telegramId } : {}),
              ...(p.after ? { after: p.after } : {}),
            })
          : query)
    );
    const rows = page.items as Record<string, any>[];
    let text = `${({ outlets: "Pencarian Outlet", products: "Produk aktif", members: "Sales Force", visits: "Riwayat kunjungan", stocks: "Riwayat laporan stok", supervisors: "Supervisor" } as Record<string, string>)[view]}\n${page.total === undefined ? "" : "Total sesuai akses: " + page.total}\n${p.q ? "Kata kunci: " + label(p.q) : ""}`;
    const ambiguous =
      view === "outlets" &&
      rows.filter(
        (r) => String(r.businessId ?? "").toLowerCase() === p.q?.toLowerCase()
      ).length > 1;
    if (ambiguous)
      text +=
        "\nID bisnis ambigu. Hubungi Admin; tidak ada Outlet yang dipilih otomatis.";
    for (const [i, r] of rows.entries()) {
      text += `\n\n${i + 1}. ${label(r.name ?? r.outlet?.name ?? "Laporan")}`;
      if (view === "outlets") {
        text += `\nID Outlet: ${label(r.businessId)}\nNo. RS: ${label(r.noRs)}`;
        if (!ambiguous) text += await this.entry(r.businessId, r.id);
      } else if (view === "products") text += `\nID Produk: ${label(r.id)}`;
      else if (view === "members")
        text += `\nKode SF: ${label(r.id)}\n/jadwalsales ${token(r.id)}\n/riwayat salesForceId=${token(r.id)}`;
      else if (view === "supervisors")
        text += `\nID: ${label(r.id)}\n${label(r.telegramUserId)}\n/salesforce supervisorUserId=${token(r.id)}`;
      else if (view === "visits")
        text += `\nID Kunjungan: ${label(r.id)}\nWaktu: ${time(r.visitedAt)}\n/detailkunjungan ${token(r.id)}`;
      else
        text += `\nID Laporan Stok: ${label(r.id)}\nPelapor: ${label(r.reporter?.name ?? r.reporterSalesForceId)}\nTotal Produk: ${r.items?.length ?? 0}\nWaktu: ${time(r.reportedAt)}\n${r.visitId ? "ID Kunjungan: " + label(r.visitId) + "\n/detailkunjungan " + token(r.visitId) : "Laporan mandiri lama (tanpa kunjungan)"}\n/detailstok ${token(r.id)}`;
    }
    if (!rows.length) text += "\nTidak ada hasil sesuai akses dan filter.";
    const resolved = { ...p };
    for (const key of ["date", "dateFrom", "dateTo"])
      if (query.has(key)) resolved[key] = query.get(key)!;
    const next = page.next
      ? { view, params: { ...resolved, after: page.next } }
      : page.total !== undefined && offset + rows.length < page.total
        ? { view, params: { ...resolved, offset: String(offset + 10) } }
        : undefined;
    return this.screen(text, next);
  }
}
