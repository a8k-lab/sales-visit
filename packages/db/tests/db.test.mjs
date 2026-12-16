import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
import { DatabaseSync } from "node:sqlite";
import { test } from "node:test";

import { createDb, stockReports, visits } from "@sales-visit/db";

function database(t) {
  const db = new DatabaseSync(":memory:");
  t.after(() => db.close());
  db.exec("PRAGMA foreign_keys = ON");
  const directory = new URL("../migrations/", import.meta.url);
  for (const file of readdirSync(directory)
    .filter((entry) => entry.endsWith(".sql"))
    .toSorted()) {
    db.exec(readFileSync(new URL(file, directory), "utf8"));
  }
  db.exec(`
    INSERT INTO sales_force (id, name) VALUES ('sf-1', 'Field Staff');
    INSERT INTO outlets (id, name) VALUES ('outlet-1', 'Outlet'), ('outlet-2', 'Other');
    INSERT INTO products (id, name) VALUES ('product-1', 'Voucher');
  `);
  return db;
}

function insertVisit(db, overrides = {}) {
  const query = createDb({})
    .insert(visits)
    .values({
      id: "visit-1",
      outletId: "outlet-1",
      salesForceId: "sf-1",
      visitedAt: new Date("2026-11-02T02:00:00Z"),
      submissionChannel: "web",
      ...overrides,
    })
    .toSQL();
  db.prepare(query.sql).run(...query.params);
}

function insertReport(db, overrides = {}) {
  const query = createDb({})
    .insert(stockReports)
    .values({
      id: "report-1",
      outletId: "outlet-1",
      reporterSalesForceId: "sf-1",
      reportedAt: new Date("2026-11-02T02:00:00Z"),
      submissionChannel: "telegram",
      ...overrides,
    })
    .toSQL();
  db.prepare(query.sql).run(...query.params);
}

test("generated migrations support separate visits, standalone reports, and history", (t) => {
  const db = database(t);
  insertVisit(db);
  assert.equal(
    db.prepare("SELECT count(*) AS n FROM stock_reports").get().n,
    0
  );
  insertReport(db);
  insertReport(db, {
    id: "report-2",
    visitId: "visit-1",
    submissionChannel: "web",
  });
  insertReport(db, { id: "report-3", visitId: "visit-1" });
  assert.equal(
    db.prepare("SELECT count(*) AS n FROM stock_reports").get().n,
    3
  );
  assert.deepEqual(db.prepare("PRAGMA foreign_key_check").all(), []);
});

test("SQL enforces references, same-outlet linking, channels, and history protection", (t) => {
  const db = database(t);
  insertVisit(db);
  for (const overrides of [
    { outletId: "missing" },
    { reporterSalesForceId: "missing" },
    { visitId: "missing" },
    { visitId: "visit-1", outletId: "outlet-2" },
    { submissionChannel: "other" },
    { id: " " },
  ]) {
    assert.throws(() => insertReport(db, overrides));
  }
  assert.throws(() =>
    insertVisit(db, { id: "visit-2", salesForceId: "missing" })
  );
  assert.throws(() =>
    insertVisit(db, { id: "visit-2", submissionChannel: "other" })
  );
  insertReport(db, { visitId: "visit-1" });
  for (const table of ["visits", "outlets", "sales_force"]) {
    assert.throws(() => db.exec(`DELETE FROM ${table}`));
  }
});

test("item keys, quantities, and master-data constraints are enforced", (t) => {
  const db = database(t);
  insertReport(db);
  const insert = db.prepare("INSERT INTO stock_report_items VALUES (?, ?, ?)");
  for (const quantity of [
    -1,
    1.5,
    Number.MAX_SAFE_INTEGER + 1,
    "invalid",
    null,
  ]) {
    assert.throws(() => insert.run("report-1", "product-1", quantity));
  }
  assert.throws(() => insert.run("missing", "product-1", 1));
  assert.throws(() => insert.run("report-1", "missing", 1));
  insert.run("report-1", "product-1", 0);
  assert.throws(() => insert.run("report-1", "product-1", 2));
  assert.throws(() => db.exec("DELETE FROM stock_reports"));
  assert.throws(() => db.exec("DELETE FROM products"));
  for (const table of ["sales_force", "outlets", "products"]) {
    assert.throws(() =>
      db.exec(`INSERT INTO ${table} (id, name) VALUES (' ', 'Name')`)
    );
    assert.throws(() =>
      db.exec(`INSERT INTO ${table} (id, name) VALUES ('new', ' ')`)
    );
    // Names are not business identifiers and may repeat.
    db.exec(
      `INSERT INTO ${table} (id, name) SELECT 'new', name FROM ${table} LIMIT 1`
    );
  }
});
