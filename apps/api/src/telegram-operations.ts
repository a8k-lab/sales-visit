import {
  telegramOperationSchema,
  definition,
  isAdministrator,
  summaryText,
  visitQuestions,
  type BotActor,
  type BotIdentityService,
  type Account,
  type TelegramAction,
  type TelegramView,
  type TelegramScreen,
  type TelegramScreenResult,
  type VisitWizardResult,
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
type Env = ApiBindings & RealmEnvironment & BootstrapEnvironment;
type Params = Record<string, string>;
class BusinessReadError extends Error {}
const label = (v: unknown, max = 100) => {
  const chars = Array.from(String(v ?? "—").replace(/[\p{Cc}\p{Cf}]/gu, " "));
  return chars.length > max
    ? chars.slice(0, max - 1).join("") + "…"
    : chars.join("");
};
const action = (
  name: string,
  view: TelegramAction["view"],
  params: Params = {}
): TelegramAction => ({ label: name, view, params });
const home = () => action("Menu Utama", "home");
const time = (v: unknown) => {
  const d = new Date(String(v));
  return Number.isFinite(d.getTime())
    ? d.toLocaleString("id-ID", { timeZone: "Asia/Jakarta" }) + " WIB"
    : "—";
};
const report = (r: Record<string, unknown>) =>
  visitQuestions
    .map(
      ([key, title, kind]) =>
        title +
        ": " +
        (r[key] == null
          ? "Belum dilaporkan"
          : kind === "boolean"
            ? r[key]
              ? "Ya"
              : "Tidak"
            : kind === "currency"
              ? "Rp " + Number(r[key]).toLocaleString("id-ID")
              : String(r[key]))
    )
    .join("\n");
const activeDraft = (result: VisitWizardResult) =>
  result.ok &&
  result.data.draft &&
  !["submitted", "cancelled", "expired"].includes(result.data.draft.step)
    ? result.data.draft
    : null;
export async function telegramOperations(
  env: Env,
  actor: BotActor,
  input: unknown,
  api: BotIdentityService
): Promise<TelegramScreenResult> {
  const parsed = telegramOperationSchema.safeParse(input);
  if (!parsed.success) return { ok: false, error: "Parameter tidak valid." };
  try {
    const demoRouter = new TelegramDemo(env),
      selected = await demoRouter.resolve(actor);
    if (selected === "expired")
      return {
        ok: false,
        error:
          (await demoRouter.failure(actor)) === "demo_unavailable"
            ? "Database demo belum tersedia. Tidak dialihkan ke akun Real. Gunakan /demo_logout atau coba lagi."
            : "Sesi Demo Mode telah berakhir atau berubah. Gunakan /demo_logout atau pilih akun Demo kembali.",
      };
    const profile = await api.me(actor);
    if (!profile.ok)
      return { ok: false, error: "Akun tidak tersedia. Periksa /me." };
    const account = profile.data;
    if (account?.status !== "active" || !account.role)
      return {
        ok: true,
        screen: {
          text: account
            ? `Akses ditolak. Status akun: ${account.status === "disabled" ? "dinonaktifkan" : account.status === "pending" ? "menunggu persetujuan" : "ditolak"}. Hubungi administrator bila perlu. Gunakan /help atau /me.`
            : `${parsed.data.command ? "Akses ditolak. " : ""}Selamat datang di Sales Visit. Daftar dengan /register, lalu tunggu persetujuan. Gunakan /help untuk panduan.`,
          buttons: [],
        },
      };
    if (account.role === "sales_force" && !account.salesForceId)
      return {
        ok: false,
        error:
          "Akun Sales Force belum terkait kode SF. Hubungi administrator; periksa /me.",
      };
    if (parsed.data.command) {
      const d = definition(parsed.data.command);
      if (!d || (d.roles && !d.roles.includes(account.role)))
        return { ok: false, error: "Akses ditolak sesuai role akun saat ini." };
    }
    if (
      (selected === "real" && account.realm === "demo") ||
      (selected !== "real" && account.id !== selected.account.id)
    )
      return { ok: false, error: "Akun berubah. Buka /start kembali." };
    return await new Operations(env, actor, account, selected, api).handle(
      parsed.data
    );
  } catch (error) {
    return {
      ok: false,
      error:
        error instanceof BusinessReadError
          ? error.message
          : "Layanan belum tersedia. Permintaan tidak diulang otomatis. Buka /start dan periksa status terbaru.",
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
  private async batch(queries: Parameters<typeof telegramBatch>[4]) {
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
    const result = await botBusiness(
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
    if (!result.ok) throw new BusinessReadError(result.error);
    return result.data as Record<string, any>;
  }
  private website(path = "/overview") {
    try {
      for (const raw of (this.env.WEB_ORIGINS ?? "").split(",")) {
        const u = new URL(raw);
        if (
          u.protocol === "https:" ||
          (this.env.APP_ENV === "local" &&
            u.protocol === "http:" &&
            ["localhost", "127.0.0.1"].includes(u.hostname))
        ) {
          return new URL(path, u.origin).href;
        }
      }
    } catch {
      /* refuse invalid configured origins */
    }
    return null;
  }
  private async screen(
    text: string,
    actions: TelegramAction[],
    kind = "navigation",
    state: Record<string, unknown> = {}
  ): Promise<TelegramScreenResult> {
    const id = crypto.randomUUID(),
      stored = JSON.stringify({ ...state, actions });
    if (stored.length > 30000 || text.length > 30000 || actions.length > 99)
      throw Error("bounds");
    const queries = await this.batch((guard) => [
      {
        sql: `,live AS(SELECT 1 WHERE ${guard}) DELETE FROM telegram_interactions WHERE actor_telegram_id=? AND EXISTS(SELECT 1 FROM live)`,
        values: [this.actor.telegramUserId],
      },
      {
        sql: `,live AS(SELECT 1 WHERE ${guard}) INSERT INTO telegram_interactions(id,actor_telegram_id,context_key,kind,state,expires_at) SELECT ?,?,?,?,?,CAST(unixepoch('subsec')*1000 AS INTEGER)+600000 WHERE EXISTS(SELECT 1 FROM live) RETURNING id`,
        values: [id, this.actor.telegramUserId, this.context, kind, stored],
      },
      {
        sql: `,live AS(SELECT 1 WHERE ${guard}) DELETE FROM telegram_interactions WHERE id IN(SELECT id FROM telegram_interactions WHERE expires_at<unixepoch('subsec')*1000-86400000 LIMIT 50) AND EXISTS(SELECT 1 FROM live)`,
      },
    ]);
    if (!queries[1]?.results.length) throw Error("scope");
    const buttons: TelegramScreen["buttons"] = actions.map((a, i) => [
      { label: label(a.label, 60), data: `ti:${id}:${i}` },
    ]);
    const web = this.website();
    if (web) buttons.push([{ label: "Website", url: web }]);
    return { ok: true, screen: { text, buttons } as TelegramScreen };
  }
  private async claim(token: string, index: number) {
    const rows = await this.batch((guard) => [
      {
        sql: `,live AS(SELECT 1 WHERE ${guard}) UPDATE telegram_interactions SET consumed_at=CAST(unixepoch('subsec')*1000 AS INTEGER) WHERE id=? AND actor_telegram_id=? AND context_key=? AND consumed_at IS NULL AND expires_at>unixepoch('subsec')*1000 AND EXISTS(SELECT 1 FROM live) RETURNING state`,
        values: [token, this.actor.telegramUserId, this.context],
      },
    ]);
    const row = rows[0]?.results[0];
    if (!row) throw Error("stale");
    const state = JSON.parse(String(row.state));
    const picked = state.actions?.[index] as TelegramAction | undefined;
    if (!picked) throw Error("bad callback");
    return picked;
  }
  async handle(
    input: ReturnType<typeof telegramOperationSchema.parse>
  ): Promise<TelegramScreenResult> {
    let view = input.view ?? "home",
      p = input.params ?? {};
    if (p.realm && p.realm !== (this.selected === "real" ? "real" : "demo"))
      return {
        ok: false,
        error: "Sesi Demo Mode berubah. Buka /draft atau /start kembali.",
      };
    if (input.action === "close") {
      await this.batch((guard) => [
        {
          sql: `,live AS(SELECT 1 WHERE ${guard}) DELETE FROM telegram_interactions WHERE actor_telegram_id=? AND context_key=? AND kind='prompt' AND EXISTS(SELECT 1 FROM live)`,
          values: [this.actor.telegramUserId, this.context],
        },
      ]);
      return { ok: true, unhandled: true };
    }
    if (input.action === "callback") {
      let picked: TelegramAction;
      try {
        picked = await this.claim(input.token ?? "", input.index ?? -1);
      } catch {
        return {
          ok: false,
          error:
            "Tombol lama, kedaluwarsa, atau bukan milik akun ini. Buka /start kembali.",
        };
      }
      if (picked.view === "wizard") {
        let freshBinding = {};
        if (!picked.params.draftKey) {
          const snapshot = await this.api.visitWizard(this.actor, {
            action: "peek",
            messageId: input.messageId,
          });
          if (!snapshot.ok) return { ok: true, wizard: snapshot };
          if (snapshot.data.draft)
            freshBinding = {
              draftKey: snapshot.data.draft.draftKey,
              revision: snapshot.data.draft.revision,
              callback: true,
              demo: this.selected !== "real",
            };
        }
        return {
          ok: true,
          wizard: await this.api.visitWizard(this.actor, {
            action: picked.params.draftKey
              ? picked.params.outletId
                ? "selectOutlet"
                : "answer"
              : (picked.params.action ?? "start"),
            messageId: input.messageId,
            ...freshBinding,
            expectedContext:
              this.selected === "real"
                ? `real:${this.account.id}`
                : `demo:${this.selected.generation}`,
            ...(picked.params.draftKey
              ? {
                  draftKey: picked.params.draftKey,
                  revision: Number(picked.params.revision),
                  callback: true,
                  ...(this.selected === "real" ? {} : { demo: true }),
                }
              : {}),
            ...(picked.params.outletId
              ? picked.params.draftKey
                ? { value: picked.params.outletId }
                : { outletId: picked.params.outletId }
              : picked.params.outlet
                ? { value: picked.params.outlet }
                : {}),
            ...(picked.params.workflow
              ? { workflow: picked.params.workflow }
              : {}),
          }),
        };
      }
      if (picked.view === "approveConfirm" || picked.view === "rejectConfirm") {
        if (
          !isAdministrator(this.account.role) ||
          (this.selected !== "real" && !demoWriteEnabled(this.env))
        )
          return { ok: false, error: "Persetujuan tidak diizinkan." };
        const target = await this.data(
          "/admin/users?" +
            new URLSearchParams({
              telegramId: picked.params.target!,
              limit: "2",
            })
        );
        if (target.items.length !== 1)
          return {
            ok: false,
            error: "Akun tidak ditemukan atau ambigu. Periksa /user.",
          };
        const ticket = await this.data("/admin/users/operations/new");
        const result = await botBusiness(
          this.env,
          this.actor,
          {
            path:
              "/admin/users/" +
              (picked.view === "rejectConfirm" ? "reject" : "approve"),
            method: "POST",
            expectedContext:
              this.selected === "real"
                ? `real:${this.account.id}`
                : `demo:${this.selected.generation}`,
            body: {
              operationId: ticket.operationId,
              userId: target.items[0].id,
              ...(picked.view === "approveConfirm"
                ? {
                    role: picked.params.role,
                    ...(picked.params.salesForceId
                      ? { salesForceId: picked.params.salesForceId }
                      : {}),
                  }
                : {}),
            },
          },
          this.selected === "real" ? undefined : this.selected
        );
        const response = await this.screen(
          result.ok
            ? "Keputusan berhasil disimpan."
            : "Keputusan tidak diterapkan. Periksa status, role dan asosiasi akun terbaru melalui /pending atau /user.",
          [action("Registrasi Pending", "pending"), home()]
        );
        const targetTelegram = (
          result.ok ? (result.data as { telegramUserId?: unknown }) : {}
        ).telegramUserId;
        return response.ok &&
          result.ok &&
          this.selected === "real" &&
          typeof targetTelegram === "string" &&
          /^[1-9][0-9]{0,19}$/.test(targetTelegram)
          ? {
              ...response,
              notification: {
                telegramUserId: targetTelegram,
                text:
                  picked.view === "approveConfirm"
                    ? "Registrasi disetujui. Periksa /me dan /start."
                    : "Registrasi ditolak. Hubungi administrator.",
              },
            }
          : response;
      }
      view = picked.view;
      p = picked.params;
    } else if (input.action === "text") {
      const records = await this.batch((guard) => [
        {
          sql: `,live AS(SELECT 1 WHERE ${guard}) SELECT * FROM telegram_interactions WHERE actor_telegram_id=? AND context_key=? AND kind='prompt' AND consumed_at IS NULL AND EXISTS(SELECT 1 FROM live) ORDER BY created_at DESC LIMIT 1`,
          values: [this.actor.telegramUserId, this.context],
        },
      ]);
      const row = records[0]?.results[0];
      if (!row) return { ok: true, unhandled: true };
      if (Number(row.expires_at) <= Date.now())
        return {
          ok: false,
          error:
            "Pencarian kedaluwarsa; teks tidak diterapkan pada draf. Buka /start atau /draft sebelum melanjutkan.",
        };
      const state = JSON.parse(String(row.state));
      try {
        await this.claim(String(row.id), 0);
      } catch {
        return {
          ok: false,
          error: "Pesan lama tidak diterapkan. Buka menu lagi.",
        };
      }
      p = { ...state.params, q: (input.text ?? "").trim(), offset: "0" };
      view = state.view;
      if (!p.q || p.q.length > 200)
        return {
          ok: false,
          error: "Masukkan pencarian 1–200 karakter. Buka pencarian kembali.",
        };
      if (view === "products" && p.draftKey) {
        return {
          ok: true,
          wizard: await this.api.visitWizard(this.actor, {
            action: "answer",
            messageId: input.messageId,
            value: "/cariproduk " + p.q,
            draftKey: p.draftKey,
            revision: Number(p.revision),
            ...(this.selected === "real" ? {} : { demo: true }),
          }),
        };
      }
    }
    if (view === "navigation")
      return this.screen("Navigasi", [
        ...(this.account.role === "sales_force"
          ? [
              action("Buat Kunjungan Baru", "wizard"),
              action("Laporan Stok Mandiri", "wizard", { workflow: "stock" }),
            ]
          : []),
        action("Riwayat Kunjungan", "visits"),
        action("Riwayat Stok", "stocks"),
        home(),
      ]);
    if (view === "wizardMenu") {
      const current = await this.api.visitWizard(this.actor, {
        action: "peek",
        messageId: input.messageId,
      });
      if (
        !current.ok ||
        !current.data.draft ||
        current.data.draft.draftKey !== p.draftKey ||
        current.data.draft.revision !== Number(p.revision) ||
        current.data.draft.step !== "outlet"
      )
        return { ok: false, error: "Draf berubah. Buka /draft." };
      return this.screen("Pilih outlet melalui jadwal atau pencarian.", [
        action("Pilih dari Jadwal", "schedules", p),
        action("Cari Outlet", "search", { ...p, for: "outlets" }),
        home(),
      ]);
    }
    if (view === "web") {
      const allowed = [
        "/overview",
        "/users",
        "/outlets",
        "/schedules",
        "/master/sales-force",
        "/supervisor-assignments",
      ];
      const path = p.path ?? "/overview";
      if (
        !allowed.includes(path) ||
        (path !== "/overview" && !isAdministrator(this.account.role))
      )
        return {
          ok: false,
          error: "Akses ditolak. Administrasi hanya untuk Owner/Admin.",
        };
      const url = this.website(path);
      const response = await this.screen(
        `Pengelolaan ${({ "/users": "Pengguna", "/outlets": "Outlet", "/schedules": "Jadwal", "/master/sales-force": "Sales Force", "/supervisor-assignments": "Penugasan Supervisor" } as Record<string, string>)[path] ?? "operasional"} dilakukan melalui aplikasi Web, bukan perintah administrasi Bot. ` +
          (url
            ? "Masuk dengan autentikasi Web biasa."
            : "Alamat website belum dikonfigurasi. Hubungi operator.") +
          (this.selected !== "real"
            ? " Persona Bot tidak mengganti sesi browser. Pilih Demo Mode di Web untuk mengelola data Demo."
            : ""),
        [home()]
      );
      if (response.ok && response.screen && url)
        response.screen.buttons = [
          [{ label: "Buka Website", url }],
          ...response.screen.buttons.filter(
            (row) => !row.some((button) => button.url)
          ),
        ];
      return response;
    }
    if (view === "search") {
      const target = (p.for ?? "outlets") as TelegramView;
      if (
        ![
          "products",
          "outlets",
          "members",
          "visits",
          "stocks",
          "schedules",
          "team",
        ].includes(target)
      )
        throw Error("target");
      if (p.draftKey) {
        const current = await this.api.visitWizard(this.actor, {
          action: "peek",
          messageId: input.messageId,
        });
        if (
          !current.ok ||
          current.data.draft?.draftKey !== p.draftKey ||
          current.data.draft.revision !== Number(p.revision)
        )
          return { ok: false, error: "Draf berubah. Gunakan /draft kembali." };
      }
      return this.screen(
        "Ketik kata pencarian berikutnya (maksimal 200 karakter). Draf tidak dihapus; teks berikut digunakan hanya untuk pencarian ini. Menu Utama membatalkan pencarian.",
        [home()],
        "prompt",
        { view: target, params: p }
      );
    }
    if (view === "filters") {
      const target = p.for === "stocks" ? "stocks" : "visits";
      return this.screen(
        "Filter riwayat. Minggu kalender berbeda dari periode laporan Minggu ke-1–4. Pilihan berikut mempertahankan filter lain.",
        [
          ...["hariini", "mingguini", "bulanini", "semua"].map((period) =>
            action(period, target, { ...p, period, offset: "0" })
          ),
          ...[1, 2, 3, 4].map((week) =>
            action("Periode laporan Minggu ke-" + week, "visits", {
              ...p,
              reportingWeek: String(week),
              offset: "0",
            })
          ),
          action("Kanal Web", target, { ...p, channel: "web", offset: "0" }),
          action("Kanal Telegram", target, {
            ...p,
            channel: "telegram",
            offset: "0",
          }),
          action("Dengan stok", "visits", { ...p, stock: "with", offset: "0" }),
          action("Tanpa stok", "visits", {
            ...p,
            stock: "without",
            offset: "0",
          }),
          action("Tanggal/rentang/filter lain", "search", {
            ...p,
            for: target,
            structured: "true",
          }),
          home(),
        ]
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
      const sf = this.account.role === "sales_force";
      const draft = sf
        ? activeDraft(
            await this.api.visitWizard(this.actor, {
              action: "peek",
              messageId: input.messageId,
            })
          )
        : null;
      const target = Number(monitor.target),
        completed = Number(monitor.completed),
        percent = target ? (completed / target) * 100 : 0;
      let text = `Selamat datang, ${label(this.account.firstName ?? this.account.username ?? "Pengguna")}!\nRole: ${this.account.role === "sales_force" ? "Sales Force" : this.account.role === "supervisor" ? "Supervisor" : this.account.role === "owner" ? "Owner" : "Admin"} · Aktif\n${this.selected === "real" ? "Operasional Real" : demoWriteEnabled(this.env) ? "Demo Development — tersimpan terpisah" : "Demo simulasi / hanya-baca"}\n\nAKTIVITAS ${monitor.date} WIB\nTarget outlet–SF: ${target}\nSelesai: ${completed}\nBelum dikunjungi: ${target - completed}\nProgres: ${"█".repeat(Math.round(percent / 10))}${"░".repeat(10 - Math.round(percent / 10))} ${percent.toLocaleString("id-ID", { maximumFractionDigits: 1 })}%\nKunjungan: ${monitor.visits} · Di luar target hari ini: ${monitor.unscheduled}\nAnggota: ${monitor.members} · Anggota berakun aktif: ${monitor.activeMembers}`;
      if (view === "summary") {
        const data = await this.data("/dashboard/summary");
        text += "\n\n" + summaryText(data as never);
      }
      const buttons: TelegramAction[] = [
        ...(draft
          ? [action("Lanjutkan Draf", "wizard", { action: "peek" })]
          : []),
        ...(sf ? [action("Buat Kunjungan", "wizard")] : []),
        action("Ringkasan", "summary"),
        ...(this.account.role === "supervisor"
          ? [action("Tim Saya", "team")]
          : []),
        action(
          sf ? "Jadwal Saya" : "Pilih Jadwal Sales Force",
          sf ? "schedules" : "members",
          { purpose: "schedules" }
        ),
        action("Target", "target"),
        action("Belum Visit", "outstanding"),
        action("Cari Outlet", "search", { for: "outlets" }),
        action("Cari Produk", "search", { for: "products" }),
        action("Riwayat", "visits"),
        action("Laporan Stok", "stocks"),
        ...(sf
          ? [action("Laporan Stok Mandiri", "wizard", { workflow: "stock" })]
          : []),
        ...(isAdministrator(this.account.role)
          ? [
              action("Registrasi Pending", "pending"),
              action("Sales Force", "search", { for: "members" }),
              action("Supervisor", "supervisors"),
            ]
          : []),
        action("Website", "web"),
        home(),
      ];
      return this.screen(text, buttons);
    }
    if (["schedules", "target", "outstanding", "team"].includes(view)) {
      if (view === "team" && this.account.role !== "supervisor")
        return { ok: false, error: "Tim Saya hanya untuk Supervisor aktif." };
      const dated = datedClock(p.date),
        date = p.date ?? dated.today,
        monitor = await telegramMonitoring(
          this.db,
          this.actor,
          this.pin,
          this.values,
          {
            ...p,
            date,
            pending: view === "outstanding" ? "true" : (p.pending ?? "false"),
          },
          this.selected !== "real",
          view === "team"
        );
      const rows = monitor.items as Record<string, any>[],
        target = Number(monitor.target),
        done = Number(monitor.completed),
        buttons: TelegramAction[] = [];
      let text = `${view === "team" ? "TIM SAYA" : "JADWAL / TARGET KUNJUNGAN"}\n${p.all === "true" ? monitor.dateFrom + " sampai " + monitor.dateTo : date} WIB\nTarget outlet–SF–hari: ${target} · Selesai: ${done} · Belum: ${target - done}\nKunjungan di luar target hari ini: ${monitor.unscheduled}\nRencana berulang saat ini diterapkan pada tanggal terpilih; bukan arsip jadwal historis.\n`;
      rows.forEach((row, i) => {
        if (view === "team") {
          text += `\n${i + 1}. ${label(row.name)} · ${label(row.id)}\nTarget ${row.target} · Selesai ${row.completed}\n`;
          buttons.push(
            action(`${i + 1}. ${label(row.name, 45)}`, "member", {
              salesForceId: row.id,
            })
          );
        } else {
          text += `\n${i + 1}. ${label(row.outletName, 75)}\nID Outlet: ${label(row.businessId)} · No. RS: ${label(row.noRs)}\n${["Senin", "Selasa", "Rabu", "Kamis", "Jumat", "Sabtu", "Minggu"][row.weekday - 1]} · ${this.account.role === "sales_force" ? "" : label(row.salesForceName) + " · "}${row.visitId ? "Sudah dikunjungi" : "Belum dikunjungi"}\n`;
          buttons.push(
            action(`${i + 1}. Detail Outlet`, "outlet", { id: row.outletId })
          );
          if (row.visitId)
            buttons.push(
              action(`${i + 1}. Lihat Laporan`, "visit", { id: row.visitId })
            );
          if (this.account.role === "sales_force")
            buttons.push(
              action(`${i + 1}. Buat Kunjungan`, "wizard", {
                ...p,
                outletId: row.outletId,
                workflow: p.workflow ?? "visit",
              })
            );
        }
      });
      if (!rows.length)
        text += "\nTidak ada jadwal/target/anggota sesuai filter dan akses.";
      text +=
        "\nKunjungan baru selalu memakai waktu pencatatan saat ini, bukan tanggal jadwal yang sedang dilihat.";
      const previous = new Date(dated.start - 86400000 + 7 * 3600000)
          .toISOString()
          .slice(0, 10),
        next = new Date(dated.start + 86400000 + 7 * 3600000)
          .toISOString()
          .slice(0, 10);
      if (Number(p.offset ?? 0) > 0)
        buttons.push(
          action("Halaman Sebelumnya", view, {
            ...p,
            offset: String(Math.max(0, Number(p.offset) - 10)),
          })
        );
      if (monitor.next !== null)
        buttons.push(
          action("Halaman Berikutnya", view, {
            ...p,
            offset: String(monitor.next),
          })
        );
      buttons.push(
        action("Hari Sebelumnya", view, { ...p, date: previous, offset: "0" }),
        action("Hari Berikutnya", view, { ...p, date: next, offset: "0" })
      );
      for (let i = 1; i <= 7; i++)
        buttons.push(
          action(
            ["Senin", "Selasa", "Rabu", "Kamis", "Jumat", "Sabtu", "Minggu"][
              i - 1
            ]!,
            view,
            {
              ...p,
              date: new Date(
                dated.start + (i - dated.weekday) * 86400000 + 7 * 3600000
              )
                .toISOString()
                .slice(0, 10),
              offset: "0",
            }
          )
        );
      buttons.push(
        action("Minggu Kalender Ini", view, { ...p, all: "true", offset: "0" }),
        action("Harian", view, { ...p, all: "false", offset: "0" }),
        home()
      );
      return this.screen(text, buttons);
    }
    if (view === "member") {
      if (this.account.role === "sales_force")
        return { ok: false, error: "Gunakan jadwal pribadi." };
      const found = await this.data(
        "/sales-force?" +
          new URLSearchParams({
            view: "page",
            id: p.salesForceId ?? "",
            limit: "1",
          })
      );
      const row = found.items[0];
      if (!row)
        return {
          ok: false,
          error: "Sales Force tidak ditemukan dalam akses saat ini.",
        };
      return this.screen(`${label(row.name)}\nKode: ${label(row.id)}`, [
        action("Jadwal", "schedules", { salesForceId: String(row.id) }),
        action("Riwayat", "visits", { salesForceId: String(row.id) }),
        action("Belum Visit", "outstanding", { salesForceId: String(row.id) }),
        action("Kembali", "members", { q: p.q ?? "" }),
        home(),
      ]);
    }
    if (view === "members" && p.supervisorUserId) {
      if (!isAdministrator(this.account.role))
        return { ok: false, error: "Akses ditolak." };
      const page = await this.data(
        "/supervisor-assignments?" +
          new URLSearchParams({
            group: p.supervisorUserId,
            limit: "10",
            after: p.after ?? "",
            q: p.q ?? "",
          })
      );
      const rows = page.items as Record<string, string>[],
        buttons = rows.map((r) =>
          action(label(r.salesForceName, 55), "member", {
            salesForceId: r.salesForceId!,
          })
        );
      if (page.next)
        buttons.push(
          action("Halaman Berikutnya", "members", { ...p, after: page.next })
        );
      buttons.push(action("Supervisor", "supervisors"), home());
      return this.screen(
        "ANGGOTA SUPERVISOR\n" +
          (rows
            .map((r) => label(r.salesForceName) + " · " + label(r.salesForceId))
            .join("\n") || "Tidak ada anggota."),
        buttons
      );
    }
    if (view === "pending" || view === "approval") {
      if (!isAdministrator(this.account.role))
        return {
          ok: false,
          error: "Persetujuan hanya untuk Owner/Admin sesuai kewenangan.",
        };
      if (view === "approval") {
        if (p.role === "owner" && this.account.role !== "owner")
          return { ok: false, error: "Akses ditolak. Role Owner dilindungi." };
        if (this.selected !== "real" && !demoWriteEnabled(this.env))
          return {
            ok: false,
            error: "Demo Mode hanya-baca. Persetujuan tidak diizinkan.",
          };
        if (p.decision === "reject")
          return this.screen(
            "Konfirmasi penolakan registrasi akun terpilih. Keputusan tetap memeriksa status pending saat disimpan.",
            [
              action("Ya, Tolak", "rejectConfirm", { target: p.target! }),
              action("Batal", "pending"),
              home(),
            ]
          );
        if (
          (p.role && p.role !== "sales_force") ||
          (p.role === "sales_force" && p.salesForceId)
        )
          return this.screen(
            `Verifikasi akun ${label(p.target)}.\nRole: ${label(p.role)}\nSales Force: ${label(p.salesForceId)}\nPastikan identitas/asosiasi benar. Tidak ada peran yang disetujui otomatis.`,
            [
              action("Konfirmasi Persetujuan", "approveConfirm", p),
              action("Batal", "pending"),
              home(),
            ]
          );
        if (p.role === "sales_force")
          return this.openList("members", { ...p, purpose: "approval" });
        return this.screen(
          "Pilih role setelah verifikasi identitas. Sales Force wajib terkait kode SF yang benar.",
          [
            ...[
              "sales_force",
              "supervisor",
              "admin",
              ...(this.account.role === "owner" ? ["owner"] : []),
            ].map((role) =>
              action(
                role === "sales_force" ? "Sales Force" : role,
                "approval",
                { ...p, role }
              )
            ),
            action("Batal", "pending"),
            home(),
          ]
        );
      }
      const page = await this.data(
        "/admin/users?" +
          new URLSearchParams({
            status: "pending",
            limit: "5",
            ...(p.after ? { after: p.after } : {}),
          })
      );
      const buttons: TelegramAction[] = [],
        rows = page.items as any[];
      let text = "REGISTRASI PENDING\n";
      rows.forEach((r, i) => {
        const target = this.selected === "real" ? r.telegramUserId : r.id;
        text += `\n${i + 1}. ${label(r.displayName ?? r.firstName ?? "Pengguna")} · ${label(target)}\n`;
        if (this.selected === "real" || demoWriteEnabled(this.env))
          buttons.push(
            action(`${i + 1}. Pilih Role`, "approval", { target }),
            action(`${i + 1}. Tolak`, "approval", {
              target,
              decision: "reject",
            })
          );
      });
      if (!rows.length) text += "Tidak ada permintaan registrasi.";
      if (page.next)
        buttons.push(
          action("Halaman Berikutnya", "pending", { after: page.next })
        );
      buttons.push(home());
      return this.screen(text, buttons);
    }
    return this.openList(view, p);
  }
  private async openList(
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
      const text =
        view === "outlet"
          ? `${label(row.name)}\nID Outlet: ${label(row.businessId)}\nNo. RS: ${label(row.noRs)}`
          : view === "visit"
            ? `DETAIL KUNJUNGAN\nOutlet: ${label(row.outlet?.name)}\nID Outlet: ${label(row.outlet?.businessId)}\nSales Force: ${label(row.member?.name)}\nWaktu: ${time(row.visitedAt)}\nKanal: ${label(row.submissionChannel)}\nCatatan: ${label(row.notes ?? "—", 1000)}\nTindak lanjut: ${label(row.followUp ?? "—", 1000)}\n${report(row)}\nLaporan stok: ${row.stockReports?.length ?? 0}`
            : `DETAIL LAPORAN STOK\nOutlet: ${label(row.outlet?.name)}\n${(
                row.items ?? []
              )
                .slice(0, 100)
                .map(
                  (i: any) =>
                    `${label(i.product?.name ?? "Produk")}: ${i.quantity}`
                )
                .join("\n")}`;
      const buttons = [home()];
      if (view === "outlet" && this.account.role === "sales_force")
        buttons.unshift(
          action("Buat Kunjungan", "wizard", { outletId: row.id })
        );
      if (view === "visit")
        for (const r of (row.stockReports ?? []).slice(0, 10))
          buttons.unshift(action("Detail Laporan Stok", "stock", { id: r.id }));
      return this.screen(text, buttons);
    }
    if (["outlets", "products", "members"].includes(view) && !p.q && !p.purpose)
      return this.screen(
        "Masukkan pencarian melalui tombol berikut. Daftar tidak dibuka tanpa batas.",
        [action("Cari", "search", { for: view }), home()]
      );
    const query = new URLSearchParams({
        view: "page",
        limit: "10",
        offset: p.offset ?? "0",
      }),
      allowed =
        view === "visits"
          ? [
              "q",
              "salesForceId",
              "outletId",
              "channel",
              "stock",
              "date",
              "dateFrom",
              "dateTo",
              "reportingWeek",
              "reportingMonth",
              "reportingYear",
            ]
          : view === "stocks"
            ? [
                "q",
                "salesForceId",
                "outletId",
                "date",
                "dateFrom",
                "dateTo",
                "channel",
              ]
            : ["q"];
    if (view === "outlets") query.set("fields", "business");
    for (const key of allowed) if (p[key]) query.set(key, p[key]!);
    if (p.structured === "true" && p.q) {
      query.delete("q");
      for (const token of p.q.split(/\s+/)) {
        const split = token.indexOf("=");
        if (split < 1 || !allowed.includes(token.slice(0, split)))
          return {
            ok: false,
            error: "Gunakan filter=NILAI: " + allowed.join(", "),
          };
        query.set(token.slice(0, split), token.slice(split + 1));
      }
    }
    if (["visits", "stocks"].includes(view)) {
      const now = datedClock(),
        period = p.period ?? "hariini";
      if (
        !query.has("date") &&
        !query.has("dateFrom") &&
        !query.has("dateTo")
      ) {
        if (period === "hariini") query.set("date", now.today);
        else if (period === "mingguini") {
          query.set(
            "dateFrom",
            new Date(now.start - (now.weekday - 1) * 86400000 + 7 * 3600000)
              .toISOString()
              .slice(0, 10)
          );
          query.set("dateTo", now.today);
        } else if (period === "bulanini") {
          query.set("dateFrom", now.today.slice(0, 7) + "-01");
          query.set("dateTo", now.today);
        }
      }
    }
    const path = {
      outlets: "/outlets",
      products: "/products",
      members: "/sales-force",
      visits: "/visits",
      stocks: "/stock-reports",
      supervisors: "/supervisors",
    }[view as "outlets"];
    if (!path) return { ok: false, error: "Menu tidak tersedia." };
    let page: Awaited<ReturnType<typeof this.data>> | undefined;
    if (view === "members" && p.q) {
      const exact = await this.data(
        "/sales-force?" +
          new URLSearchParams({
            view: "page",
            id: p.q,
            limit: "10",
            offset: p.offset ?? "0",
          })
      );
      if (exact.total > 0) page = exact;
    }
    if (view === "outlets" && p.q && p.q.length <= 256) {
      const exact = await this.data(
        "/outlets?" +
          new URLSearchParams({
            view: "page",
            fields: "business",
            businessId: p.q,
            limit: "10",
            offset: p.offset ?? "0",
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
    const rows = page.items as any[],
      buttons: TelegramAction[] = [];
    let text = `${({ outlets: "OUTLET", products: "PRODUK AKTIF", members: "SALES FORCE", visits: "RIWAYAT KUNJUNGAN", stocks: "RIWAYAT STOK", supervisors: "SUPERVISOR" } as Record<string, string>)[view]}\n${page.total !== undefined ? "Total sesuai akses: " + page.total : ""}\n${["visits", "stocks"].includes(view) ? "Periode: " + (query.get("date") ?? (query.get("dateFrom") || query.get("dateTo") ? [query.get("dateFrom") ?? "awal", query.get("dateTo") ?? "akhir"].join(" sampai ") : "Semua tanggal")) + " WIB\nKanal: " + (query.get("channel") ?? "Semua") + "\n" : ""}`;
    let display = rows;
    if (view === "outlets" && p.q) {
      const exact = rows.filter((r) => r.businessId === p.q);
      if (exact.length) display = exact;
      if (exact.length > 1)
        text += "ID bisnis ambigu; pilih outlet yang benar.\n";
    }
    display.slice(0, 10).forEach((r, i) => {
      text += `\n${i + 1}. ${label(r.name ?? r.outlet?.name ?? "Laporan", 80)}${r.businessId ? " · ID Outlet: " + label(r.businessId) : ""}${view === "outlets" ? " · No. RS: " + label(r.noRs) : ""}${r.visitedAt ? " · " + label(r.visitedAt) : ""}${r.reportedAt ? " · " + label(r.reportedAt) : ""}\n`;
      if (view === "supervisors")
        buttons.push(
          action(`${i + 1}. Anggota`, "members", { supervisorUserId: r.id })
        );
      else if (view === "members")
        buttons.push(
          action(
            `${i + 1}. ${label(r.name, 42)}`,
            p.purpose === "approval"
              ? "approval"
              : p.purpose === "schedules"
                ? "schedules"
                : "member",
            p.purpose === "approval"
              ? { target: p.target!, role: "sales_force", salesForceId: r.id }
              : { salesForceId: r.id }
          )
        );
      else if (view === "outlets") {
        if (p.draftKey)
          buttons.push(
            action(`${i + 1}. Pilih Outlet`, "wizard", {
              ...p,
              outletId: r.id,
              workflow: p.workflow ?? "visit",
            })
          );
        else
          buttons.push(
            action(`${i + 1}. Detail Outlet`, "outlet", { id: r.id })
          );
      } else if (view === "visits" || view === "stocks")
        buttons.push(
          action(
            `${i + 1}. Lihat Detail`,
            view === "visits" ? "visit" : "stock",
            { id: r.id }
          )
        );
    });
    if (!rows.length)
      text += "Tidak ada hasil. Data tidak ditemukan atau di luar akses.";
    if (Number(p.offset ?? 0) > 0)
      buttons.push(
        action("Halaman Sebelumnya", view, {
          ...p,
          offset: String(Math.max(0, Number(p.offset) - 10)),
        })
      );
    if (
      page.total !== undefined &&
      Number(p.offset ?? 0) + rows.length < page.total
    )
      buttons.push(
        action("Halaman Berikutnya", view, {
          ...p,
          offset: String(Number(p.offset ?? 0) + 10),
        })
      );
    if (view === "supervisors" && page.next)
      buttons.push(
        action("Halaman Berikutnya", view, { ...p, after: page.next })
      );
    if (["visits", "stocks"].includes(view))
      buttons.push(action("Filter Riwayat", "filters", { ...p, for: view }));
    else if (view !== "supervisors")
      buttons.push(action("Cari", "search", { ...p, for: view }));
    buttons.push(home());
    return this.screen(text, buttons);
  }
}
