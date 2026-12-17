import assert from "node:assert/strict";
import { test } from "node:test";
import { fileURLToPath } from "node:url";

import { visitQuestions } from "@sales-visit/contracts";
import { build } from "esbuild";

import { dualD1 } from "./helpers/dual-d1.mjs";
const bundle = await build({
  entryPoints: [
    fileURLToPath(new URL("../src/bot-service.ts", import.meta.url)),
  ],
  bundle: true,
  write: false,
  format: "esm",
  platform: "node",
  target: "es2022",
});
const { botService } = await import(
  "data:text/javascript;base64," +
    Buffer.from(bundle.outputFiles[0].text).toString("base64")
);
import { renderWizard } from "../../bot/src/visits/commands.ts";
import { businessClock } from "../src/summary.ts";
const clock = businessClock(),
  actor = (id) => ({ telegramUserId: String(id) });
const countRows = async (db, table) =>
  (await db.prepare("SELECT count(*) n FROM " + table).first()).n;
function findButton(result, title) {
  assert.equal(result.ok, true, JSON.stringify(result));
  const found = result.screen.buttons
    .flat()
    .find((entry) => entry.label === title);
  assert.ok(found, title);
  assert.ok(Buffer.byteLength(found.data ?? "") <= 64);
  return found.data;
}
async function setup(t) {
  const f = await dualD1(t);
  f.env.WEB_ORIGINS = "https://web.example.test";
  for (const [db, demo] of [
    [f.real, false],
    [f.demo, true],
  ]) {
    await db
      .prepare(
        `INSERT INTO sales_force(id,name,demo_only) VALUES('a','Anggota A',?),('b','Anggota B',?),('zero','Tanpa Jadwal',?)`
      )
      .bind(+demo, +demo, +demo)
      .run();
    await db
      .prepare(
        `INSERT INTO outlets(id,name,business_id,no_rs,demo_only) VALUES('one','Outlet Satu','001','RS-1',?),('two','Outlet Dua','002','RS-2',?),('free','Tanpa Jadwal','003','RS-3',?)`
      )
      .bind(+demo, +demo, +demo)
      .run();
    await db
      .prepare(
        "INSERT INTO products(id,name) VALUES('p','Perdana'),('v','Voucher')"
      )
      .run();
    for (const [id, role, sf] of [
      ["1", "owner", null],
      ["2", "admin", null],
      ["3", "supervisor", null],
      ["4", "sales_force", "a"],
      ["5", "sales_force", "b"],
      ["6", "sales_force", "zero"],
    ]) {
      await db
        .prepare(
          "INSERT INTO users(id,status,role,sales_force_id,display_name) VALUES(?,'active',?,?,?)"
        )
        .bind("u" + id, role, sf, "Pengguna " + id)
        .run();
      if (!demo)
        await db
          .prepare(
            "INSERT INTO telegram_identities(user_id,telegram_user_id,first_name) VALUES(?,?,?)"
          )
          .bind("u" + id, id, "Nama " + id)
          .run();
    }
    await db.exec(
      "INSERT INTO sales_force_supervisors(sales_force_id,supervisor_user_id) VALUES('a','u3'),('zero','u3')"
    );
    await db
      .prepare(
        "INSERT INTO visit_schedules(id,sales_force_id,outlet_id,weekday,demo_only) VALUES('sa','a','one',?,?),('sb','b','one',?,?)"
      )
      .bind(clock.weekday, +demo, clock.weekday, +demo)
      .run();
  }
  let seq = 100;
  const api = () => botService(f.env);
  const op = (id, view, params = {}) =>
    api().telegram(actor(id), {
      action: "open",
      view,
      params,
      messageId: ++seq,
    });
  const wizard = (id, action, params = {}) =>
    api().visitWizard(actor(id), { action, ...params, messageId: ++seq });
  const click = (id, data) => {
    const [, token, index] = data.split(":");
    return api().telegram(actor(id), {
      action: "callback",
      token,
      index: Number(index),
      messageId: ++seq,
    });
  };
  return { ...f, api, op, wizard, click, count: countRows, button: findButton };
}
test("durable navigation, exact actor/context, bounded pages and Web deprecation", async (t) => {
  const f = await setup(t),
    { op, click, button, real, env, count } = f;
  const home = await op(4, "home");
  assert.match(home.screen.text, /Sales Force/);
  assert.match(home.screen.text, /Target outlet–SF: 1/);
  assert.ok(
    home.screen.buttons.flat().some((b) => b.label === "Buat Kunjungan")
  );
  assert.ok(
    !home.screen.buttons.flat().some((b) => b.label === "Registrasi Pending")
  );
  const target = button(home, "Target");
  assert.equal((await click(5, target)).ok, false);
  const shown = await click(4, target);
  assert.match(shown.screen.text, /Outlet Satu/);
  assert.match(shown.screen.text, /No. RS: RS-1/);
  assert.equal((await click(4, target)).ok, false);
  const menu = await op(4, "home"),
    expired = button(menu, "Target");
  await real.exec("UPDATE telegram_interactions SET expires_at=0");
  assert.equal((await click(4, expired)).ok, false);
  const before = await count(real, "outlets"),
    retired = await op(2, "web", { path: "/outlets" });
  assert.equal(retired.ok, true);
  assert.equal(
    retired.screen.buttons[0][0].url,
    "https://web.example.test/outlets"
  );
  assert.equal(await count(real, "outlets"), before);
  assert.equal((await op(4, "web", { path: "/users" })).ok, false);
  const active = await op(2, "home"),
    old = button(active, "Registrasi Pending");
  await real.exec(
    "UPDATE users SET role='supervisor' WHERE id='u2'; UPDATE users SET role='admin' WHERE id='u2'"
  );
  assert.equal(
    (await click(2, old)).ok,
    false,
    "same-second role round-trip cannot revive old controls"
  );
  for (let i = 0; i < 23; i++)
    await real
      .prepare("INSERT INTO products(id,name) VALUES(?,?)")
      .bind("extra" + String(i).padStart(2, "0"), "Nama Produk " + i)
      .run();
  const page = await op(4, "products", { q: "Nama", offset: "0" }),
    next = button(page, "Halaman Berikutnya");
  assert.equal(page.screen.buttons.flat().filter((b) => b.data).length, 3);
  const second = await click(4, next);
  assert.match(second.screen.text, /Total sesuai akses: 23/);
  assert.match(second.screen.text, /Nama Produk 10/);
  const search = await op(4, "search", { for: "products" });
  assert.equal(search.ok, true);
  const found = await f
    .api()
    .telegram(actor(4), { action: "text", messageId: 999, text: "Voucher" });
  assert.match(found.screen.text, /Voucher/);
  assert.equal(
    (
      await f.api().telegram(actor(4), {
        action: "text",
        messageId: 1000,
        text: "not search",
      })
    ).unhandled,
    true
  );
  await real.exec("UPDATE telegram_interactions SET expires_at=0");
  assert.equal(env.DB, real);
});
test("completion matches persisted member/outlet/Jakarta day, both channels, no schedule implies no target", async (t) => {
  const f = await setup(t),
    { real, op, wizard } = f;
  for (const [id, sf, outlet, at, channel] of [
    ["other", "b", "one", clock.start + 1, "web"],
    ["yesterday", "a", "one", clock.start - 1, "telegram"],
    ["extra", "a", "two", clock.start + 2, "telegram"],
  ])
    await real
      .prepare(
        "INSERT INTO visits(id,sales_force_id,outlet_id,visited_at,submission_channel) VALUES(?,?,?,?,?)"
      )
      .bind(id, sf, outlet, at, channel)
      .run();
  const own = await op(4, "target");
  assert.match(own.screen.text, /Selesai: 0 · Belum: 1/);
  assert.match(own.screen.text, /luar target hari ini: 1/);
  const zero = await op(6, "target");
  assert.match(zero.screen.text, /Target outlet–SF–hari: 0/);
  let d = await wizard(4, "start", { outletId: "one" });
  assert.equal(d.data.draft.step, "notes");
  for (const [key, , kind] of visitQuestions)
    d = await wizard(4, "answer", {
      value: kind === "boolean" ? "n" : key === "reportingWeek" ? "2" : "0",
    });
  d = await wizard(4, "answer", { value: "n" });
  assert.equal(d.data.draft.step, "review");
  assert.equal(
    (await op(4, "outstanding")).screen.text.includes("Outlet Satu"),
    true
  );
  d = await wizard(4, "confirm");
  assert.equal(d.data.draft.step, "submitted");
  assert.match((await op(4, "target")).screen.text, /Selesai: 1 · Belum: 0/);
  assert.ok(!(await op(4, "outstanding")).screen.text.includes("Outlet Satu"));
  const team = await op(3, "team");
  assert.match(team.screen.text, /Anggota A/);
  assert.match(team.screen.text, /Tanpa Jadwal/);
  assert.ok(!team.screen.text.includes("Anggota B"));
  assert.equal((await op(4, "team")).ok, false);
  await real.exec(
    "DELETE FROM sales_force_supervisors WHERE sales_force_id='a'"
  );
  assert.ok(!(await op(3, "team")).screen.text.includes("Anggota A"));
  const weekly = await op(4, "schedules", { all: "true" });
  assert.match(weekly.screen.text, /sampai/);
  assert.match(weekly.screen.text, /Selesai: 1/);
});
test("independent Stock Report: durable picker, zero quantity, edit/back/cancel, CAS, idempotency and no fake Visit", async (t) => {
  const f = await setup(t),
    { wizard, real, count } = f;
  let r = await wizard(4, "start", { workflow: "stock", outletId: "free" });
  assert.equal(r.ok, true);
  assert.equal(r.data.draft.step, "stockItems");
  assert.equal(await count(real, "visits"), 0);
  const key = r.data.draft.draftKey;
  let d = r.data.draft;
  r = await wizard(4, "pickProduct", {
    value: "0",
    draftKey: d.draftKey,
    revision: d.revision,
    callback: true,
  });
  assert.ok(r.data.draft.payload.selectedProductId);
  assert.equal(
    (
      await wizard(4, "pickProduct", {
        value: "1",
        draftKey: d.draftKey,
        revision: d.revision,
        callback: true,
      })
    ).data.notice,
    "stale"
  );
  r = await wizard(4, "answer", { value: "0" });
  assert.equal(r.data.draft.payload.stockItems[0].quantity, 0);
  assert.equal(r.data.draft.payload.stockNames.p, "Perdana");
  r = await wizard(4, "answer", { value: "/cariproduk Voucher" });
  assert.equal(r.data.draft.payload.stockItems.length, 1);
  r = await wizard(4, "pickProduct", { value: "0" });
  r = await wizard(4, "answer", { value: "12" });
  assert.equal(r.data.draft.payload.stockItems.length, 2);
  r = await wizard(4, "pickSelected", { value: "0" });
  r = await wizard(4, "answer", { value: "7" });
  assert.equal(
    r.data.draft.payload.stockItems.find((i) => i.productId === "p").quantity,
    7
  );
  const before = r.data.draft.payload;
  r = await wizard(4, "cancelPrompt");
  assert.equal(r.data.draft.payload.cancelPrompt, true);
  assert.deepEqual(r.data.draft.payload.stockItems, before.stockItems);
  r = await wizard(4, "edit", { value: "resume" });
  r = await wizard(4, "answer", { value: "selesai" });
  assert.equal(r.data.draft.step, "review");
  const frozen = r.data.draft;
  r = await wizard(4, "start", { workflow: "visit", outletId: "one" });
  assert.equal(r.data.notice, "existing_draft");
  assert.equal(r.data.draft.draftKey, key);
  assert.equal(r.data.draft.payload.outletId, "free");
  const results = await Promise.all([
    wizard(4, "confirm", {
      draftKey: key,
      revision: frozen.revision,
      callback: true,
    }),
    wizard(4, "confirm", {
      draftKey: key,
      revision: frozen.revision,
      callback: true,
    }),
  ]);
  assert.ok(results.every((x) => x.ok));
  assert.equal(await count(real, "stock_reports"), 1);
  assert.equal(await count(real, "visits"), 0);
  const report = await real.prepare("SELECT * FROM stock_reports").first();
  assert.equal(report.visit_id, null);
  assert.equal(report.submission_channel, "telegram");
  assert.equal(report.reporter_sales_force_id, "a");
  assert.equal(await count(real, "stock_report_items"), 2);
  const confirmed = await wizard(4, "confirm");
  assert.equal(confirmed.data.draft.payload.stockReportId, report.id);
  assert.equal(await count(real, "stock_reports"), 1);
  const history = await f.api().business(actor(4), {
    path: "/stock-reports?view=page&channel=telegram&date=" + clock.today,
  });
  assert.equal(history.ok, true);
  assert.equal(history.data.total, 1);
  assert.equal(
    (await f.api().business(actor(5), { path: "/stock-reports?view=page" }))
      .data.total,
    0
  );
});
test("section editing preserves unrelated answers; changing outlet requires reset intent; stale/expired callbacks do not mutate", async (t) => {
  const { wizard, real, count } = await setup(t);
  let r = await wizard(4, "start", { outletId: "one" });
  for (const [key, , kind] of visitQuestions)
    r = await wizard(4, "answer", {
      value: kind === "boolean" ? "n" : key === "reportingWeek" ? "1" : "3",
    });
  r = await wizard(4, "answer", { value: "n" });
  const original = r.data.draft.payload;
  r = await wizard(4, "edit", { value: "digiposBalance" });
  assert.equal(r.data.draft.step, "notes");
  r = await wizard(4, "answer", { value: "Rp 1.000.000" });
  assert.equal(r.data.draft.step, "review");
  assert.equal(r.data.draft.payload.digiposBalance, 1000000);
  assert.equal(r.data.draft.payload.perdanaSaStock, original.perdanaSaStock);
  r = await wizard(4, "edit", { value: "perdanaSaStock" });
  for (const value of ["4", "5", "6"]) r = await wizard(4, "answer", { value });
  assert.equal(r.data.draft.step, "review");
  assert.equal(r.data.draft.payload.perdanaSaSellout, 6);
  assert.equal(r.data.draft.payload.vfDataStock, 3);
  r = await wizard(4, "edit", { value: "outlet" });
  assert.equal(r.data.draft.payload.resetPrompt, true);
  assert.equal(r.data.draft.payload.digiposBalance, 1000000);
  r = await wizard(4, "resetOutlet");
  assert.equal(r.data.draft.step, "outlet");
  assert.equal(r.data.draft.payload.digiposBalance, undefined);
  assert.equal(await count(real, "visits"), 0);
  await real.exec(
    "UPDATE telegram_visit_drafts SET expires_at=0 WHERE user_id='u4'"
  );
  assert.equal((await wizard(4, "peek")).data.draft.step, "expired");
  assert.equal(
    (await wizard(4, "answer", { value: "001" })).data.draft.step,
    "expired"
  );
});
test("Demo writable/simulation realm isolation and generation pinning for menus, drafts and independent stock", async (t) => {
  const f = await setup(t),
    { api, op, click, button, wizard, real, demo, count, env } = f;
  const menu = await op(4, "home"),
    oldReal = button(menu, "Target");
  const login = await api().demoLogin(actor(4), "u4");
  assert.equal(login.ok, true);
  assert.equal((await click(4, oldReal)).ok, false);
  let r = await wizard(4, "start", { workflow: "stock", outletId: "free" });
  assert.equal(r.data.draft.demo, true);
  r = await wizard(4, "pickProduct", { value: "0" });
  r = await wizard(4, "answer", { value: "2" });
  r = await wizard(4, "answer", { value: "selesai" });
  r = await wizard(4, "confirm");
  assert.equal(r.data.draft.step, "submitted");
  assert.equal(await count(demo, "stock_reports"), 1);
  assert.equal(await count(real, "stock_reports"), 0);
  assert.equal(await count(demo, "visits"), 0);
  assert.equal(await count(real, "visits"), 0);
  assert.ok((await count(demo, "demo_write_audit")) > 0);
  const current = await op(4, "home"),
    oldDemo = button(current, "Target");
  await api().demoLogout(actor(4));
  assert.equal((await click(4, oldDemo)).ok, false);
  assert.equal((await click(4, oldReal)).ok, false);
  env.DEMO_WRITE_ENABLED = "false";
  await api().demoLogin(actor(4), "u4");
  r = await wizard(4, "start", { workflow: "stock", outletId: "free" });
  assert.equal(r.data.draft.simulation, true);
  r = await wizard(4, "pickProduct", { value: "0" });
  r = await wizard(4, "answer", { value: "0" });
  r = await wizard(4, "answer", { value: "selesai" });
  r = await wizard(4, "confirm");
  assert.equal(r.data.draft.step, "submitted");
  assert.equal(r.data.draft.simulation, true);
  assert.equal(r.data.draft.payload.stockReportId, undefined);
  assert.equal(await count(demo, "stock_reports"), 1);
  assert.equal(await count(real, "stock_reports"), 0);
});
test("readOnly metadata is capability-specific, sticky simulations cannot promote, and committed receipts recover after capability changes", async (t) => {
  const { api, op, button, click, wizard, env, demo, real, count } =
    await setup(t);
  assert.equal(
    (await api().business(actor(4), { path: "/dashboard/summary" })).data
      .readOnly,
    false
  );
  env.DEMO_WRITE_ENABLED = "false";
  await api().demoLogin(actor(4), "u4");
  const summary = await api().business(actor(4), {
    path: "/dashboard/summary",
  });
  assert.equal(summary.ok, true);
  assert.equal(summary.data.readOnly, true);
  let r = await wizard(4, "start", { workflow: "stock", outletId: "free" });
  assert.equal(r.data.draft.payload.simulationOnly, true);
  r = await wizard(4, "pickProduct", { value: "0" });
  r = await wizard(4, "answer", { value: "1" });
  r = await wizard(4, "answer", { value: "selesai" });
  const old = button(await op(4, "home"), "Target");
  env.DEMO_WRITE_ENABLED = "true";
  assert.equal((await click(4, old)).ok, false);
  assert.equal(
    (await api().business(actor(4), { path: "/dashboard/summary" })).data
      .readOnly,
    false
  );
  r = await wizard(4, "confirm");
  assert.equal(r.data.draft.simulation, true);
  assert.equal(await count(demo, "stock_reports"), 0);
  r = await wizard(4, "start", { workflow: "stock", outletId: "free" });
  assert.equal(r.data.draft.payload.simulationOnly, false);
  r = await wizard(4, "pickProduct", { value: "0" });
  r = await wizard(4, "answer", { value: "2" });
  r = await wizard(4, "answer", { value: "selesai" });
  await demo.exec(
    "CREATE TRIGGER fail_stock_finalize BEFORE UPDATE ON telegram_demo_visit_drafts WHEN NEW.step='submitted' BEGIN SELECT RAISE(ABORT,'synthetic finalization'); END"
  );
  assert.equal((await wizard(4, "confirm")).code, "unavailable");
  assert.equal(await count(demo, "stock_reports"), 1);
  await demo.exec("DROP TRIGGER fail_stock_finalize");
  env.DEMO_WRITE_ENABLED = "false";
  r = await wizard(4, "confirm");
  assert.equal(r.data.draft.step, "submitted");
  assert.equal(r.data.draft.demo, true);
  assert.ok(r.data.draft.payload.stockReportId);
  assert.equal(await count(demo, "stock_reports"), 1);
  assert.equal(await count(real, "stock_reports"), 0);
  assert.equal(await count(demo, "visits"), 0);
  const denied = await api().business(actor(4), {
    path: "/stock-reports",
    method: "POST",
    body: {
      outletId: "free",
      reportedAt: new Date().toISOString(),
      items: [{ productId: "p", quantity: 1 }],
    },
  });
  assert.equal(denied.ok, false);
  await api().demoLogin(actor(2), "u2");
  assert.equal(
    (await op(2, "approval", { target: "99", role: "admin" })).ok,
    false
  );
});
test("stock persistence rechecks account revocation at the actual native D1 batch, not only the wizard preflight", async (t) => {
  const { wizard, env, real, count } = await setup(t);
  let r = await wizard(4, "start", { workflow: "stock", outletId: "free" });
  r = await wizard(4, "pickProduct", { value: "0" });
  r = await wizard(4, "answer", { value: "3" });
  r = await wizard(4, "answer", { value: "selesai" });
  let revoked = false;
  const wrap = (stmt, sql) => ({
    sql,
    stmt,
    bind: (...args) => wrap(stmt.bind(...args), sql),
    first: (...a) => stmt.first(...a),
    all: (...a) => stmt.all(...a),
    raw: (...a) => stmt.raw(...a),
    run: (...a) => stmt.run(...a),
  });
  env.DB = {
    prepare: (sql) => wrap(real.prepare(sql), sql),
    batch: async (statements) => {
      if (
        !revoked &&
        statements.some((s) =>
          /insert\s+into\s+"?stock_reports/i.test(s.sql ?? "")
        )
      ) {
        revoked = true;
        await real.exec("UPDATE users SET status='disabled' WHERE id='u4'");
      }
      return real.batch(statements.map((s) => s.stmt ?? s));
    },
  };
  r = await wizard(4, "confirm");
  assert.equal(revoked, true);
  assert.equal(r.ok, false);
  assert.equal(await count(real, "stock_reports"), 0);
  assert.equal(await count(real, "stock_report_items"), 0);
  assert.equal(await count(real, "visits"), 0);
});
test("full product catalog paging, selection retention and inactive recovery never create fake Visits", async (t) => {
  const { wizard, real, count } = await setup(t);
  for (let i = 0; i < 130; i++)
    await real
      .prepare("INSERT INTO products(id,name) VALUES(?,?)")
      .bind("z" + String(i).padStart(3, "0"), "Produk " + i)
      .run();
  let r = await wizard(4, "start", { workflow: "stock", outletId: "free" });
  r = await wizard(4, "pickProduct", { value: "0" });
  r = await wizard(4, "answer", { value: "0" });
  const seen = new Set(r.data.draft.payload.stockCatalog.map((p) => p.id));
  while (r.data.draft.payload.stockCatalogNext) {
    r = await wizard(4, "answer", { value: "/produklanjut" });
    for (const p of r.data.draft.payload.stockCatalog) seen.add(p.id);
    assert.deepEqual(r.data.draft.payload.stockItems, [
      { productId: "p", quantity: 0 },
    ]);
  }
  assert.equal(seen.size, 132);
  assert.ok(seen.has("z129"));
  r = await wizard(4, "answer", { value: "/cariproduk Voucher" });
  r = await wizard(4, "pickProduct", { value: "0" });
  r = await wizard(4, "answer", { value: "9" });
  r = await wizard(4, "answer", { value: "selesai" });
  await real.exec("UPDATE products SET active=0 WHERE id='p'");
  r = await wizard(4, "confirm");
  assert.equal(r.data.notice, "product_inactive");
  assert.equal(r.data.draft.step, "stockItems");
  assert.deepEqual(r.data.draft.payload.stockItems, [
    { productId: "v", quantity: 9 },
  ]);
  assert.equal(r.data.draft.payload.stockNames.p, undefined);
  r = await wizard(4, "answer", { value: "selesai" });
  r = await wizard(4, "confirm");
  assert.equal(r.data.draft.step, "submitted");
  assert.equal(await count(real, "stock_reports"), 1);
  assert.equal(await count(real, "visits"), 0);
});
test("actor-bound approval requires explicit role and SF choice, preserves audit/Owner protection and never replays a decision", async (t) => {
  const { op, button, click, real, count } = await setup(t);
  await real.exec(
    "INSERT INTO sales_force(id,name) VALUES('unclaimed','Calon SF'); INSERT INTO users(id,status) VALUES('pending','pending'),('protected-pending','pending'); INSERT INTO telegram_identities(user_id,telegram_user_id,first_name) VALUES('pending','99','Calon'),('protected-pending','98','Calon Owner')"
  );
  let r = await op(1, "approval", { target: "99" });
  r = await click(1, button(r, "Sales Force"));
  const chosen = r.screen.buttons
    .flat()
    .find((b) => b.label.endsWith("Calon SF"));
  assert.ok(chosen);
  r = await click(1, chosen.data);
  assert.match(r.screen.text, /sales_force/);
  assert.match(r.screen.text, /unclaimed/);
  const confirm = button(r, "Konfirmasi Persetujuan");
  r = await click(1, confirm);
  assert.match(r.screen.text, /berhasil disimpan/);
  assert.equal(r.notification.telegramUserId, "99");
  assert.equal(
    (await real.prepare("SELECT status FROM users WHERE id='pending'").first())
      .status,
    "active"
  );
  assert.equal(
    (
      await real
        .prepare("SELECT sales_force_id FROM users WHERE id='pending'")
        .first()
    ).sales_force_id,
    "unclaimed"
  );
  const audits = await count(real, "access_audit");
  assert.equal((await click(1, confirm)).ok, false);
  assert.equal(await count(real, "access_audit"), audits);
  r = await op(2, "approval", { target: "98", role: "owner" });
  assert.equal(r.ok, false);
  assert.match(r.error, /Owner dilindungi/);
  assert.equal(
    (
      await real
        .prepare("SELECT status FROM users WHERE id='protected-pending'")
        .first()
    ).status,
    "pending"
  );
  assert.equal(await count(real, "access_audit"), audits);
});
test("query-safe member details preserve opaque dot/long identifiers; an expired search can be explicitly dismissed without changing a draft", async (t) => {
  const { op, real, api, wizard } = await setup(t);
  for (const code of ["..", "a".repeat(1500)]) {
    await real
      .prepare("INSERT INTO sales_force(id,name) VALUES(?,?)")
      .bind(code, "Kode Lama")
      .run();
    const r = await op(1, "member", { salesForceId: code });
    assert.equal(r.ok, true);
    assert.match(r.screen.text, /Kode Lama/);
    assert.ok(
      r.screen.buttons
        .flat()
        .every((b) => !b.data || Buffer.byteLength(b.data) <= 64)
    );
  }
  let r = await wizard(4, "start", { workflow: "stock", outletId: "free" });
  const original = r.data.draft.payload;
  await op(4, "search", {
    for: "products",
    draftKey: r.data.draft.draftKey,
    revision: String(r.data.draft.revision),
  });
  await real.exec("UPDATE telegram_interactions SET expires_at=0");
  assert.equal(
    (
      await api().telegram(actor(4), {
        action: "text",
        messageId: 9000,
        text: "ignored",
      })
    ).ok,
    false
  );
  assert.equal(
    (await api().telegram(actor(4), { action: "close", messageId: 9001 })).ok,
    true
  );
  assert.equal(
    (
      await api().telegram(actor(4), {
        action: "text",
        messageId: 9002,
        text: "normal",
      })
    ).unhandled,
    true
  );
  assert.deepEqual((await wizard(4, "peek")).data.draft.payload, original);
});
test("fresh actor-bound navigation can start a new report from an edited old Telegram message without weakening draft CAS", async (t) => {
  const { api, op, button, wizard, real, count } = await setup(t);
  let r = await wizard(4, "start", { workflow: "stock", outletId: "free" });
  r = await wizard(4, "pickProduct", { value: "0" });
  r = await wizard(4, "answer", { value: "1" });
  r = await wizard(4, "answer", { value: "selesai" });
  r = await wizard(4, "confirm");
  const oldKey = r.data.draft.draftKey;
  const token = button(await op(4, "navigation"), "Buat Kunjungan Baru");
  const [, id, index] = token.split(":");
  const input = {
    action: "callback",
    token: id,
    index: Number(index),
    messageId: 1,
  };
  r = await api().telegram(actor(4), input);
  assert.equal(r.ok, true);
  assert.equal(r.wizard.ok, true);
  assert.equal(r.wizard.data.draft.step, "outlet");
  assert.notEqual(r.wizard.data.draft.draftKey, oldKey);
  assert.equal(await count(real, "stock_reports"), 1);
  assert.equal(await count(real, "visits"), 0);
  assert.equal((await api().telegram(actor(4), input)).ok, false);
});
test("Back follows stock/review sections and skipping cached selections never claims or persists attached stock", async (t) => {
  const { wizard, real, count } = await setup(t);
  let r = await wizard(4, "start", { outletId: "one" });
  for (const [key, , kind] of visitQuestions)
    r = await wizard(4, "answer", {
      value: kind === "boolean" ? "n" : key === "reportingWeek" ? "1" : "0",
    });
  r = await wizard(4, "answer", { value: "y" });
  r = await wizard(4, "pickProduct", { value: "0" });
  r = await wizard(4, "answer", { value: "2" });
  r = await wizard(4, "answer", { value: "selesai" });
  assert.equal(r.data.draft.step, "review");
  r = await wizard(4, "back");
  assert.equal(r.data.draft.step, "stockItems");
  r = await wizard(4, "back");
  assert.equal(r.data.draft.step, "stockChoice");
  r = await wizard(4, "back");
  assert.equal(r.data.draft.step, "notes");
  r = await wizard(4, "answer", { value: "4" });
  assert.equal(r.data.draft.step, "stockChoice");
  r = await wizard(4, "answer", { value: "n" });
  assert.equal(r.data.draft.payload.stockItems.length, 1);
  assert.equal(r.data.draft.payload.stockReport, undefined);
  r = await wizard(4, "confirm");
  assert.equal(r.data.draft.step, "submitted");
  assert.equal(await count(real, "visits"), 1);
  assert.equal(await count(real, "stock_reports"), 0);
  const messages = [];
  await renderWizard(
    {
      from: { id: 4 },
      message: { message_id: 9999 },
      reply: async (text) => messages.push(text),
    },
    r,
    {
      telegram: async () => ({
        ok: true,
        screen: { text: "Menu", buttons: [] },
      }),
    }
  );
  assert.doesNotMatch(messages.join("\n"), /Laporan Stok\nPerdana/);
  r = await wizard(4, "start", { workflow: "stock", outletId: "free" });
  r = await wizard(4, "pickProduct", { value: "0" });
  r = await wizard(4, "answer", { value: "1" });
  r = await wizard(4, "answer", { value: "selesai" });
  r = await wizard(4, "back");
  assert.equal(r.data.draft.step, "stockItems");
  assert.equal(r.data.draft.payload.stockItems[0].quantity, 1);
});
