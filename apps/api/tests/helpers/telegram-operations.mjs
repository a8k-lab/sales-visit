import assert from "node:assert/strict";
import { fileURLToPath } from "node:url";

import { visitQuestions } from "@sales-visit/contracts";
import { build } from "esbuild";

import { businessClock } from "../../src/summary.ts";
import { dualD1 } from "./dual-d1.mjs";
const compiled = await build({
  stdin: {
    contents:
      'export {botService} from "./bot-service.ts"; export {createVisit,createStockReport,submissionId} from "./operations.ts"; export {createDb} from "@sales-visit/db";',
    resolveDir: fileURLToPath(new URL("../../src/", import.meta.url)),
    sourcefile: "telegram-test-services.ts",
  },
  bundle: true,
  write: false,
  format: "esm",
  platform: "node",
  target: "es2022",
});
export const services = await import(
  "data:text/javascript;base64," +
    Buffer.from(compiled.outputFiles[0].text).toString("base64")
);
export const actor = (id) => ({ telegramUserId: String(id) });
export const count = async (db, table) =>
  (await db.prepare("SELECT count(*) n FROM " + table).first()).n;
export const continuation = (result) => {
  assert.equal(result.ok, true, JSON.stringify(result));
  const found = /\/lanjut ([0-9a-f-]{36})/.exec(result.screen.text);
  assert.ok(found, result.screen.text);
  return found[1];
};
export const draftPin = (result) => ({
  draftKey: result.data.draft.draftKey,
  revision: result.data.draft.revision,
});
export async function setup(t) {
  const f = await dualD1(t),
    clock = businessClock();
  f.env.WEB_ORIGINS = "https://web.example.test";
  for (const [db, demo] of [
    [f.real, false],
    [f.demo, true],
  ]) {
    await db
      .prepare(
        "INSERT INTO sales_force(id,name,demo_only) VALUES('a','Anggota A',?),('b','Anggota B',?),('zero','Tanpa Jadwal',?)"
      )
      .bind(+demo, +demo, +demo)
      .run();
    await db
      .prepare(
        "INSERT INTO outlets(id,name,business_id,no_rs,demo_only) VALUES('one','Outlet Satu','001','RS-1',?),('two','Outlet Dua','002','RS-2',?),('free','Tanpa Jadwal','003','RS-3',?)"
      )
      .bind(+demo, +demo, +demo)
      .run();
    await db.exec(
      "INSERT INTO products(id,name) VALUES('p','Perdana'),('v','Voucher')"
    );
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
  const api = () => services.botService(f.env);
  const op = (id, view, params = {}) =>
    api().telegram(actor(id), {
      action: "open",
      view,
      params,
      messageId: ++seq,
    });
  const wizard = (id, action, params = {}) =>
    api().visitWizard(actor(id), { action, ...params, messageId: ++seq });
  const next = (id, token) =>
    api().telegram(actor(id), {
      action: "continue",
      token,
      command: "lanjut",
      messageId: ++seq,
    });
  const answerVisit = async (id = 4, stock = false) => {
    let r = await wizard(id, "start", { value: "001" });
    assert.equal(r.ok, true, JSON.stringify(r));
    assert.equal(r.data.draft.step, "notes");
    for (const [key, , kind] of visitQuestions)
      r = await wizard(id, "answer", {
        value: kind === "boolean" ? "n" : key === "reportingWeek" ? "2" : "0",
      });
    assert.equal(r.data.draft.step, "stockChoice");
    r = await wizard(id, "answer", { value: stock ? "y" : "n" });
    assert.equal(r.data.draft.step, stock ? "stockItems" : "review");
    return r;
  };
  return { ...f, api, op, wizard, next, answerVisit, clock, count };
}
