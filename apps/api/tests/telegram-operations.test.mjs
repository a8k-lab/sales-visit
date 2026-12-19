import assert from "node:assert/strict";
import { test } from "node:test";

import { visitReport } from "../../../packages/contracts/tests/visit-fixture.mjs";
import {
  setup,
  actor,
  continuation,
  draftPin,
  services,
} from "./helpers/telegram-operations.mjs";

test("text navigation uses actor/realm-bound expiring continuations; retired callback/search actions cannot mutate", async (t) => {
  const f = await setup(t);
  for (let n = 0; n < 23; n++)
    await f.real
      .prepare("INSERT INTO products(id,name) VALUES(?,?)")
      .bind("extra" + String(n).padStart(2, "0"), "Nama Produk " + n)
      .run();
  assert.equal(
    (await f.op(4, "products", { q: "Nama", reportingWeek: "2" })).ok,
    false,
    "unsupported filters cannot silently broaden results"
  );
  assert.equal(
    (await f.op(4, "products", { q: "Nama", period: "semua" })).ok,
    false
  );
  const page = await f.op(4, "products", { q: "Nama" });
  assert.equal("buttons" in page.screen, false);
  const token = continuation(page);
  assert.equal((await f.next(5, token)).ok, false);
  assert.match((await f.next(4, token)).screen.text, /Nama Produk 10/);
  assert.equal((await f.next(4, token)).ok, false);
  const expired = continuation(await f.op(4, "products", { q: "Nama" }));
  await f.real.exec("UPDATE telegram_interactions SET expires_at=0");
  assert.equal((await f.next(4, expired)).ok, false);
  const old = continuation(await f.op(2, "products", { q: "Nama" }));
  await f.real.exec(
    "UPDATE users SET role='supervisor' WHERE id='u2'; UPDATE users SET role='admin' WHERE id='u2'"
  );
  assert.equal((await f.next(2, old)).ok, false);
  const before = await f.count(f.real, "telegram_interactions");
  assert.equal(
    (
      await f.api().telegram(actor(4), {
        action: "callback",
        token: crypto.randomUUID(),
        index: 0,
        messageId: 999,
      })
    ).ok,
    false
  );
  assert.equal(
    (
      await f.api().telegram(actor(4), {
        action: "text",
        text: "not a search",
        messageId: 1000,
      })
    ).unhandled,
    true
  );
  assert.equal(await f.count(f.real, "telegram_interactions"), before);
  assert.match(
    (await f.op(2, "web", { path: "/outlets" })).screen.text,
    /https:\/\/web.example.test\/outlets/
  );
  assert.equal((await f.op(4, "web", { path: "/users" })).ok, false);
  assert.match((await f.op(4, "outlets")).screen.text, /\/outlet/);
});

test("persisted Visit completion keeps member/Outlet/Jakarta-day semantics and assigned Supervisor scope", async (t) => {
  const f = await setup(t),
    c = f.clock;
  for (const [id, sf, outlet, at, channel] of [
    ["other", "b", "one", c.start + 1, "web"],
    ["yesterday", "a", "one", c.start - 1, "telegram"],
    ["extra", "a", "two", c.start + 2, "telegram"],
  ])
    await f.real
      .prepare(
        "INSERT INTO visits(id,sales_force_id,outlet_id,visited_at,submission_channel) VALUES(?,?,?,?,?)"
      )
      .bind(id, sf, outlet, at, channel)
      .run();
  assert.match(
    (await f.op(4, "target")).screen.text,
    /Selesai: 0\nBelum Dikunjungi: 1/
  );
  assert.match((await f.op(6, "target")).screen.text, /Target: 0/);
  await f.answerVisit(4, false);
  assert.match((await f.op(4, "outstanding")).screen.text, /Outlet Satu/);
  assert.equal((await f.wizard(4, "confirm")).data.draft.step, "submitted");
  assert.match((await f.op(4, "target")).screen.text, /Selesai: 1/);
  assert.doesNotMatch(
    (await f.op(4, "outstanding")).screen.text,
    /Outlet Satu/
  );
  const team = (await f.op(3, "team")).screen.text;
  assert.match(team, /Anggota A/);
  assert.match(team, /Tanpa Jadwal/);
  assert.doesNotMatch(team, /Anggota B/);
  assert.equal((await f.op(4, "team")).ok, false);
  await f.real.exec(
    "DELETE FROM sales_force_supervisors WHERE sales_force_id='a'"
  );
  assert.doesNotMatch((await f.op(3, "team")).screen.text, /Anggota A/);
  assert.match(
    (await f.op(4, "schedules", { all: "true" })).screen.text,
    /sampai/
  );
});

test("Visit stock commands validate bulk atomically, prevent duplicates, edit/remove, preserve zero and submit one linked report", async (t) => {
  const f = await setup(t);
  assert.equal(
    (
      await f.wizard(4, "stockAdd", {
        items: [{ productId: "p", quantity: 0 }],
      })
    ).data.draft,
    null
  );
  let r = await f.answerVisit(4, true);
  const key = r.data.draft.draftKey;
  for (const items of [
    [
      { productId: "p", quantity: 0 },
      { productId: "p", quantity: 1 },
    ],
    [
      { productId: "p", quantity: 1 },
      { productId: "missing", quantity: 2 },
    ],
    [{ productId: "p", quantity: -1 }],
  ]) {
    const before = await f.wizard(4, "peek");
    await f.wizard(4, "stockAdd", { items });
    assert.deepEqual((await f.wizard(4, "peek")).data.draft, before.data.draft);
  }
  r = await f.wizard(4, "stockAdd", {
    items: [
      { productId: "p", quantity: 0 },
      { productId: "v", quantity: 5 },
    ],
  });
  assert.equal(r.data.draft.payload.stockItems.length, 2);
  const before = r.data.draft;
  assert.equal(
    (
      await f.wizard(4, "stockAdd", {
        items: [{ productId: "p", quantity: 1 }],
      })
    ).data.notice,
    "duplicate_product"
  );
  assert.deepEqual((await f.wizard(4, "peek")).data.draft, before);
  r = await f.wizard(4, "stockEdit", {
    items: [{ productId: "v", quantity: 9 }],
  });
  assert.equal(
    r.data.draft.payload.stockItems.find((i) => i.productId === "v").quantity,
    9
  );
  assert.equal(
    (
      await f.wizard(4, "stockEdit", {
        items: [{ productId: "missing", quantity: 1 }],
      })
    ).data.notice,
    "invalid_input"
  );
  r = await f.wizard(4, "stockRemove", { value: "v" });
  assert.equal(r.data.draft.payload.stockItems.length, 1);
  assert.equal(await f.count(f.real, "stock_reports"), 0);
  r = await f.wizard(4, "stockFinish");
  assert.equal(r.data.draft.step, "review");
  const results = await Promise.all([
    f.wizard(4, "confirm", draftPin(r)),
    f.wizard(4, "confirm", draftPin(r)),
  ]);
  assert.ok(results.every((v) => v.ok));
  assert.equal(await f.count(f.real, "visits"), 1);
  assert.equal(await f.count(f.real, "stock_reports"), 1);
  assert.equal(await f.count(f.real, "stock_report_items"), 1);
  const stock = await f.real.prepare("SELECT * FROM stock_reports").first();
  const visit = await f.real.prepare("SELECT * FROM visits").first();
  assert.equal(stock.visit_id, visit.id);
  assert.equal(stock.outlet_id, visit.outlet_id);
  assert.equal(stock.reporter_sales_force_id, visit.sales_force_id);
  assert.equal(stock.submission_channel, visit.submission_channel);
  assert.equal(
    (await f.real.prepare("SELECT quantity FROM stock_report_items").first())
      .quantity,
    0
  );
  const recovered = await f.wizard(4, "confirm");
  assert.equal(recovered.data.draft.draftKey, key);
  assert.equal(recovered.data.draft.payload.stockReportId, stock.id);
  assert.equal(await f.count(f.real, "visits"), 1);
  const frozen = recovered.data.draft;
  assert.equal(
    (await f.wizard(4, "stockRemove", { value: "p" })).data.notice,
    "busy"
  );
  assert.deepEqual((await f.wizard(4, "peek")).data.draft, frozen);
});

test("back, review, direct/section edits, destructive confirmations and stale pins preserve unrelated draft answers", async (t) => {
  const f = await setup(t);
  let r = await f.answerVisit(4, true);
  r = await f.wizard(4, "stockAdd", {
    items: [{ productId: "p", quantity: 4 }],
  });
  const old = draftPin(r);
  r = await f.wizard(4, "stockSkip");
  assert.equal(r.data.draft.payload.skipPrompt, true);
  assert.equal(
    (await f.wizard(4, "stockSkip", { confirmed: true, ...old })).data.notice,
    "stale"
  );
  r = await f.wizard(4, "stockSkip", { confirmed: true, ...draftPin(r) });
  assert.equal(r.data.draft.step, "review");
  assert.equal(r.data.draft.payload.stockMode, "skip");
  assert.equal(r.data.draft.payload.stockReport, undefined);
  assert.equal(r.data.draft.payload.stockItems[0].quantity, 4);
  r = await f.wizard(4, "setField", { value: "totalPurchase 750000" });
  assert.equal(r.data.draft.payload.totalPurchase, 750000);
  assert.equal(r.data.draft.payload.digiposBalance, 0);
  r = await f.wizard(4, "edit", { value: "vfDataStock" });
  for (const value of ["1", "2", "3"])
    r = await f.wizard(4, "answer", { value });
  assert.equal(r.data.draft.step, "review");
  assert.equal(r.data.draft.payload.vfDataSellout, 3);
  r = await f.wizard(4, "back");
  assert.equal(r.data.draft.step, "stockChoice");
  r = await f.wizard(4, "answer", { value: "n" });
  assert.equal(r.data.draft.payload.skipPrompt, true);
  r = await f.wizard(4, "edit", { value: "resume" });
  r = await f.wizard(4, "stockSkip");
  r = await f.wizard(4, "stockSkip", { confirmed: true, ...draftPin(r) });
  r = await f.wizard(4, "edit", { value: "outlet" });
  const intact = r.data.draft.payload;
  assert.equal((await f.wizard(4, "resetOutlet")).data.notice, "invalid_input");
  assert.deepEqual((await f.wizard(4, "peek")).data.draft.payload, intact);
  r = await f.wizard(4, "resetOutlet", draftPin(r));
  assert.equal(r.data.draft.step, "outlet");
  assert.equal(r.data.draft.payload.stockItems, undefined);
  r = await f.wizard(4, "answer", { value: "003" });
  assert.equal(r.data.notice, "outlet_missing");
  r = await f.wizard(4, "cancelPrompt");
  const cancellation = draftPin(r);
  assert.equal((await f.wizard(4, "cancel")).data.notice, "invalid_input");
  assert.equal(
    (await f.wizard(4, "cancel", cancellation)).data.draft.step,
    "cancelled"
  );
  const fresh = await f.wizard(4, "start", { value: "001" });
  assert.notEqual(fresh.data.draft.draftKey, cancellation.draftKey);
  assert.equal(
    (await f.wizard(4, "cancel", cancellation)).data.notice,
    "stale"
  );
  assert.deepEqual((await f.wizard(4, "peek")).data.draft, fresh.data.draft);
});

test("independent creation is rejected at service/RPC boundaries; legacy rows and unfinished/committed drafts remain safe", async (t) => {
  const f = await setup(t);
  assert.equal(
    (await f.wizard(4, "start", { workflow: "stock", value: "003" })).ok,
    false
  );
  assert.equal(await f.count(f.real, "telegram_visit_drafts"), 0);
  await assert.rejects(
    services.createStockReport(
      services.createDb(f.real),
      { salesForceId: "a", submissionChannel: "web" },
      crypto.randomUUID(),
      {
        outletId: "free",
        reportedAt: new Date().toISOString(),
        items: [{ productId: "p", quantity: 1 }],
      }
    ),
    (e) => e.status === 400
  );
  assert.equal(
    (
      await f.api().business(actor(4), {
        path: "/stock-reports",
        method: "POST",
        body: {},
      })
    ).ok,
    false
  );
  let r = await f.wizard(4, "start", { value: "001" });
  const key = r.data.draft.draftKey;
  await f.real
    .prepare(
      "UPDATE telegram_visit_drafts SET payload=?,step='review' WHERE user_id='u4'"
    )
    .bind(
      JSON.stringify({
        workflow: "stock",
        outletId: "free",
        visitedAt: new Date().toISOString(),
        stockItems: [{ productId: "p", quantity: 1 }],
      })
    )
    .run();
  r = await f.wizard(4, "confirm");
  assert.equal(r.data.notice, "retired_stock");
  assert.equal(
    (await f.wizard(4, "start", { value: "001" })).data.draft.draftKey,
    key
  );
  assert.equal(await f.count(f.real, "stock_reports"), 0);
  const id = await services.submissionId(
    { salesForceId: "a", submissionChannel: "telegram" },
    key,
    "stock-report"
  );
  await f.real
    .prepare(
      "INSERT INTO stock_reports(id,outlet_id,reporter_sales_force_id,reported_at,submission_channel) VALUES(?,'free','a',?,'telegram')"
    )
    .bind(id, Date.now())
    .run();
  await f.real
    .prepare("INSERT INTO stock_report_items VALUES(?,'p',1)")
    .bind(id)
    .run();
  await f.real.exec(
    "UPDATE telegram_visit_drafts SET step='submitting' WHERE user_id='u4'"
  );
  r = await f.wizard(4, "confirm");
  assert.equal(r.data.draft.step, "submitted");
  assert.equal(r.data.draft.payload.stockReportId, id);
  assert.equal(await f.count(f.real, "visits"), 0);
  assert.match(
    (await f.op(4, "stock", { id })).screen.text,
    /Laporan mandiri lama/
  );
  assert.equal((await f.op(5, "stock", { id })).ok, false);
  await f.wizard(4, "cancel");
  assert.equal(await f.count(f.real, "stock_reports"), 1);

  assert.equal((await f.api().demoLogin(actor(4), "u4")).ok, true);
  const demoDraft = await f.wizard(4, "start", { value: "001" });
  const demoKey = demoDraft.data.draft.draftKey;
  await f.demo
    .prepare(
      "UPDATE telegram_demo_visit_drafts SET payload=?,step='review' WHERE user_id='4'"
    )
    .bind(
      JSON.stringify({
        workflow: "stock",
        outletId: "free",
        visitedAt: new Date().toISOString(),
        stockItems: [{ productId: "p", quantity: 1 }],
      })
    )
    .run();
  assert.equal((await f.wizard(4, "confirm")).data.notice, "retired_stock");
  assert.equal(await f.count(f.demo, "stock_reports"), 0);
  const demoId = await services.submissionId(
    { salesForceId: "a", submissionChannel: "telegram" },
    demoKey,
    "stock-report"
  );
  await f.demo
    .prepare(
      "INSERT INTO stock_reports(id,outlet_id,reporter_sales_force_id,reported_at,submission_channel) VALUES(?,'free','a',?,'telegram')"
    )
    .bind(demoId, Date.now())
    .run();
  await f.demo
    .prepare("INSERT INTO stock_report_items VALUES(?,'p',1)")
    .bind(demoId)
    .run();
  await f.demo.exec(
    "UPDATE telegram_demo_visit_drafts SET step='submitting' WHERE user_id='4'"
  );
  f.env.DEMO_WRITE_ENABLED = "false";
  const recovered = await f.wizard(4, "confirm");
  assert.equal(recovered.data.draft.step, "submitted");
  assert.equal(recovered.data.draft.payload.stockReportId, demoId);
  assert.equal(recovered.data.draft.simulation, undefined);
  assert.equal(await f.count(f.demo, "stock_reports"), 1);
  assert.equal(await f.count(f.demo, "visits"), 0);
  assert.equal(await f.count(f.real, "visits"), 0);
  assert.equal(await f.count(f.real, "stock_reports"), 1);
});

test("one-report-per-Visit is serialized across different keys and attribution cannot cross reporter/channel/Outlet", async (t) => {
  const f = await setup(t),
    db = services.createDb(f.real);
  const identity = { salesForceId: "a", submissionChannel: "web" };
  const parent = (
    await services.createVisit(db, identity, crypto.randomUUID(), {
      ...visitReport,
      outletId: "one",
      visitedAt: new Date().toISOString(),
    })
  ).data;
  const input = {
    visitId: parent.id,
    outletId: "one",
    reportedAt: parent.visitedAt,
    items: [{ productId: "p", quantity: 0 }],
  };
  for (const [who, body] of [
    [{ ...identity, salesForceId: "b" }, input],
    [{ ...identity, submissionChannel: "telegram" }, input],
    [identity, { ...input, outletId: "two" }],
  ])
    await assert.rejects(
      services.createStockReport(db, who, crypto.randomUUID(), body),
      (e) => [400, 404].includes(e.status)
    );
  const results = await Promise.allSettled(
    Array.from({ length: 3 }, () =>
      services.createStockReport(db, identity, crypto.randomUUID(), input)
    )
  );
  assert.equal(results.filter((r) => r.status === "fulfilled").length, 1);
  assert.ok(
    results
      .filter((r) => r.status === "rejected")
      .every((r) => r.reason.status === 409)
  );
  assert.equal(await f.count(f.real, "stock_reports"), 1);
  assert.equal(await f.count(f.real, "stock_report_items"), 1);
  await assert.rejects(
    services.createStockReport(
      db,
      { ...identity, submissionChannel: "telegram" },
      crypto.randomUUID(),
      input,
      { telegramUserId: "4", userId: "u4", draftKey: crypto.randomUUID() }
    ),
    (e) => e.status === 400
  );
  assert.deepEqual(
    (await f.real.prepare("PRAGMA foreign_key_check").all()).results,
    []
  );
});

test("full-catalog search, item limits and inactive recovery preserve Visit answers and never partially persist", async (t) => {
  const f = await setup(t);
  for (let i = 0; i < 130; i++)
    await f.real
      .prepare("INSERT INTO products(id,name) VALUES(?,?)")
      .bind("z" + String(i).padStart(3, "0"), "Produk " + i)
      .run();
  let r = await f.answerVisit(4, true);
  r = await f.wizard(4, "stockSearch", { value: "Produk" });
  const seen = new Set(r.data.draft.payload.stockCatalog.map((p) => p.id));
  while (r.data.draft.payload.stockCatalogNext) {
    r = await f.wizard(4, "stockSearch", {
      value: "Produk",
      after: r.data.draft.payload.stockCatalogNext,
    });
    for (const p of r.data.draft.payload.stockCatalog) seen.add(p.id);
  }
  assert.equal(seen.size, 130);
  assert.ok(seen.has("z129"));
  const hundred = Array.from({ length: 100 }, (_, n) => ({
    productId: "z" + String(n).padStart(3, "0"),
    quantity: n,
  }));
  r = await f.wizard(4, "stockAdd", { items: hundred });
  assert.equal(r.data.draft.payload.stockItems.length, 100);
  assert.equal(
    (
      await f.wizard(4, "stockAdd", {
        items: [{ productId: "p", quantity: 1 }],
      })
    ).data.notice,
    "invalid_input"
  );
  r = await f.wizard(4, "stockFinish");
  await f.real.exec("UPDATE products SET active=0 WHERE id='z000'");
  r = await f.wizard(4, "confirm");
  assert.equal(r.data.notice, "product_inactive");
  assert.equal(r.data.draft.payload.stockItems.length, 99);
  assert.equal(r.data.draft.payload.totalPurchase, 0);
  assert.equal(await f.count(f.real, "visits"), 0);
  assert.equal(await f.count(f.real, "stock_reports"), 0);
  r = await f.wizard(4, "stockFinish");
  r = await f.wizard(4, "confirm");
  assert.equal(r.data.draft.step, "submitted");
  assert.equal(await f.count(f.real, "visits"), 1);
  assert.equal(await f.count(f.real, "stock_reports"), 1);
});

test("a product revocation inside the native Visit transaction rolls back the complete graph and explicit recovery keeps the key", async (t) => {
  const f = await setup(t);
  await f.answerVisit(4, true);
  await f.wizard(4, "stockAdd", { items: [{ productId: "p", quantity: 0 }] });
  const review = await f.wizard(4, "stockFinish");
  await f.real.exec(
    "CREATE TRIGGER __test_revoke_product AFTER INSERT ON visits BEGIN UPDATE products SET active=0 WHERE id='p'; END"
  );
  assert.equal((await f.wizard(4, "confirm", draftPin(review))).ok, false);
  for (const table of [
    "visits",
    "stock_reports",
    "stock_report_items",
    "demo_write_audit",
  ])
    assert.equal(await f.count(f.real, table), 0);
  assert.equal(
    (await f.real.prepare("SELECT active FROM products WHERE id='p'").first())
      .active,
    1
  );
  const frozen = await f.wizard(4, "peek");
  assert.equal(frozen.data.draft.step, "submitting");
  assert.equal(frozen.data.draft.draftKey, review.data.draft.draftKey);
  assert.deepEqual(
    frozen.data.draft.payload.stockItems,
    review.data.draft.payload.stockItems
  );
  await f.real.exec("DROP TRIGGER __test_revoke_product");
  const saved = await f.wizard(4, "confirm", draftPin(review));
  assert.equal(saved.data.draft.step, "submitted");
  assert.ok(saved.data.draft.payload.stockReportId);
  for (const table of ["visits", "stock_reports", "stock_report_items"])
    assert.equal(await f.count(f.real, table), 1);
});

test("native D1 permission revocation at persistence prevents Visit, stock, items and audits", async (t) => {
  const f = await setup(t);
  await f.answerVisit(4, true);
  await f.wizard(4, "stockAdd", { items: [{ productId: "p", quantity: 3 }] });
  await f.wizard(4, "stockFinish");
  let revoked = false;
  const wrap = (stmt, sql) => ({
    sql,
    stmt,
    bind: (...a) => wrap(stmt.bind(...a), sql),
    first: (...a) => stmt.first(...a),
    all: (...a) => stmt.all(...a),
    raw: (...a) => stmt.raw(...a),
    run: (...a) => stmt.run(...a),
  });
  f.env.DB = {
    prepare: (sql) => wrap(f.real.prepare(sql), sql),
    batch: async (statements) => {
      if (
        !revoked &&
        statements.some((s) =>
          /insert\s+into\s+"?stock_reports/i.test(s.sql ?? "")
        )
      ) {
        revoked = true;
        await f.real.exec("UPDATE users SET status='disabled' WHERE id='u4'");
      }
      return f.real.batch(statements.map((s) => s.stmt ?? s));
    },
  };
  const r = await f.wizard(4, "confirm");
  assert.equal(revoked, true);
  assert.equal(r.ok, false);
  for (const table of [
    "visits",
    "stock_reports",
    "stock_report_items",
    "demo_write_audit",
  ])
    assert.equal(await f.count(f.real, table), 0);
});

test("Demo persistence/simulation, sticky capability, generation fencing and committed receipt recovery remain isolated", async (t) => {
  const f = await setup(t);
  assert.equal((await f.api().demoLogin(actor(4), "u4")).ok, true);
  f.env.DEMO_WRITE_ENABLED = "false";
  await f.answerVisit(4, true);
  await f.wizard(4, "stockAdd", { items: [{ productId: "p", quantity: 0 }] });
  await f.wizard(4, "stockFinish");
  f.env.DEMO_WRITE_ENABLED = "true";
  let r = await f.wizard(4, "confirm");
  assert.equal(r.data.draft.simulation, true);
  assert.equal(r.data.draft.visitId, null);
  assert.equal(await f.count(f.demo, "visits"), 0);
  assert.equal(await f.count(f.demo, "stock_reports"), 0);
  await f.answerVisit(4, true);
  await f.wizard(4, "stockAdd", { items: [{ productId: "v", quantity: 7 }] });
  await f.wizard(4, "stockFinish");
  await f.demo.exec(
    "CREATE TRIGGER fail_finalize BEFORE UPDATE ON telegram_demo_visit_drafts WHEN NEW.step='submitted' BEGIN SELECT RAISE(ABORT,'synthetic'); END"
  );
  assert.equal((await f.wizard(4, "confirm")).ok, false);
  assert.equal(await f.count(f.demo, "visits"), 1);
  assert.equal(await f.count(f.demo, "stock_reports"), 1);
  await f.demo.exec("DROP TRIGGER fail_finalize");
  f.env.DEMO_WRITE_ENABLED = "false";
  r = await f.wizard(4, "confirm");
  assert.equal(r.data.draft.step, "submitted");
  assert.ok(r.data.draft.payload.stockReportId);
  assert.equal(r.data.draft.simulation, undefined);
  assert.equal(await f.count(f.real, "visits"), 0);
  assert.equal(await f.count(f.real, "stock_reports"), 0);
  const old = await f.wizard(4, "start", { value: "001" });
  await f.api().demoLogout(actor(4));
  assert.equal(
    (await f.wizard(4, "answer", { value: "2", ...draftPin(old), demo: true }))
      .ok,
    false
  );
});

test("Outlet ambiguity, exact business IDs, incomplete editing, expiry and legacy callback RPC remain fail-closed", async (t) => {
  const f = await setup(t);
  let r = await f.wizard(4, "start", { value: "003" });
  assert.equal(r.data.notice, "outlet_missing");
  assert.equal(
    (await f.wizard(4, "setField", { value: "totalPurchase 10" })).data.notice,
    "invalid_input"
  );
  r = await f.wizard(4, "answer", { value: "001" });
  const before = r.data.draft;
  r = await f.wizard(4, "answer", {
    value: "2",
    callback: true,
    ...draftPin(r),
  });
  assert.equal(r.ok, false);
  assert.deepEqual((await f.wizard(4, "peek")).data.draft, before);
  await f.real.exec(
    "UPDATE telegram_visit_drafts SET expires_at=0 WHERE user_id='u4'"
  );
  assert.equal((await f.wizard(4, "peek")).data.draft.step, "expired");
  r = await f.wizard(4, "start");
  await f.real.exec(
    "UPDATE outlets SET business_id='AbC' WHERE id='one'; UPDATE outlets SET business_id='abc' WHERE id='two'; INSERT INTO visit_schedules(id,sales_force_id,outlet_id,weekday) VALUES('dup','a','two',1)"
  );
  r = await f.wizard(4, "answer", { value: "ABC" });
  assert.equal(r.data.notice, "outlet_missing");
  const page = (await f.op(4, "outlets", { q: "ABC" })).screen.text;
  assert.match(page, /ambigu/);
  assert.doesNotMatch(page, /\/kunjungan (?:AbC|abc)/);
  assert.equal(await f.count(f.real, "visits"), 0);
});
