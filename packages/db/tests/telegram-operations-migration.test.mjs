import assert from "node:assert/strict";
import { readFileSync, readdirSync } from "node:fs";
import { DatabaseSync } from "node:sqlite";
import { test } from "node:test";
const folder = new URL("../migrations/", import.meta.url),
  files = readdirSync(folder)
    .filter((f) => f.endsWith(".sql"))
    .toSorted();
test("0025 is additive over the seeded 0024 schema, snapshots/journal agree, and permission transitions invalidate only navigation/revisions", () => {
  const db = new DatabaseSync(":memory:");
  try {
    db.exec("PRAGMA foreign_keys=ON");
    for (const file of files.filter((f) => f < "0025"))
      db.exec(readFileSync(new URL(file, folder), "utf8"));
    db.exec(
      readFileSync(
        new URL("../../../apps/api/seeds/demo.sql", import.meta.url),
        "utf8"
      )
    );
    const tables = [
      "users",
      "sales_force",
      "outlets",
      "products",
      "visit_schedules",
      "visits",
      "stock_reports",
      "stock_report_items",
      "access_audit",
      "demo_fixture_state",
    ];
    const before = Object.fromEntries(
      tables.map((table) => [table, db.prepare("SELECT * FROM " + table).all()])
    );
    db.exec(
      readFileSync(new URL("0025_telegram_operations.sql", folder), "utf8")
    );
    for (const table of tables)
      assert.deepEqual(
        db.prepare("SELECT * FROM " + table).all(),
        before[table],
        table
      );
    assert.equal(
      db.prepare("SELECT count(*) n FROM telegram_interactions").get().n,
      0
    );
    const triggers = db
      .prepare(
        "SELECT name FROM sqlite_master WHERE type='trigger' AND (name LIKE 'recovery_epoch_telegram_interactions_%' OR name='telegram_interactions_account_changed')"
      )
      .all();
    assert.equal(triggers.length, 4);
    db.exec(
      "INSERT INTO sales_force(id,name) VALUES('check-sf','Verifikasi'); INSERT INTO users(id,status,role,sales_force_id) VALUES('check-user','active','sales_force','check-sf'); INSERT INTO telegram_identities(user_id,telegram_user_id) VALUES('check-user','777'); INSERT INTO telegram_visit_drafts(user_id,submission_key,sales_force_id,step,payload,revision,last_message,expires_at) VALUES('check-user','00000000-0000-4000-8000-000000000000','check-sf','outlet','{}',0,1,9999999999999); INSERT INTO telegram_interactions(id,actor_telegram_id,context_key,kind,state,expires_at) VALUES('nav','777','real','navigation','{}',9999999999999)"
    );
    assert.throws(() =>
      db.exec(
        "INSERT INTO telegram_interactions(id,actor_telegram_id,context_key,kind,state,expires_at) VALUES('invalid','777','real','prompt','not json',1)"
      )
    );
    db.exec(
      "UPDATE users SET role='supervisor' WHERE id='check-user'; UPDATE users SET role='sales_force' WHERE id='check-user'"
    );
    assert.equal(
      db.prepare("SELECT count(*) n FROM telegram_interactions").get().n,
      0
    );
    const draft = db
      .prepare("SELECT * FROM telegram_visit_drafts WHERE user_id='check-user'")
      .get();
    assert.equal(draft.revision, 2);
    assert.equal(draft.payload, "{}");
    assert.equal(draft.submission_key, "00000000-0000-4000-8000-000000000000");
    assert.deepEqual(db.prepare("PRAGMA foreign_key_check").all(), []);
    const snapshot = JSON.parse(
        readFileSync(new URL("meta/0025_snapshot.json", folder), "utf8")
      ),
      previous = JSON.parse(
        readFileSync(new URL("meta/0024_snapshot.json", folder), "utf8")
      ),
      journal = JSON.parse(
        readFileSync(new URL("meta/_journal.json", folder), "utf8")
      );
    assert.equal(snapshot.prevId, previous.id);
    assert.equal(journal.entries.at(-1).tag, "0025_telegram_operations");
    assert.ok(snapshot.tables.telegram_interactions);
    assert.deepEqual(
      Object.keys(snapshot.tables.telegram_interactions.columns).toSorted(),
      db
        .prepare("PRAGMA table_info(telegram_interactions)")
        .all()
        .map((c) => c.name)
        .toSorted()
    );
  } finally {
    db.close();
  }
});
