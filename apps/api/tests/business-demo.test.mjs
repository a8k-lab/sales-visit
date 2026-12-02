import assert from "node:assert/strict";
import { test } from "node:test";
import { fileURLToPath } from "node:url";

import { build } from "esbuild";

import { dualD1 } from "./helpers/dual-d1.mjs";
const bundled = await build({
  entryPoints: [
    fileURLToPath(new URL("../src/bot-service.ts", import.meta.url)),
  ],
  bundle: true,
  write: false,
  format: "esm",
  platform: "browser",
  target: "es2022",
});
const { botService } = await import(
  "data:text/javascript;base64," +
    Buffer.from(bundled.outputFiles[0].text).toString("base64")
);
test("business reads isolate Demo Admin from real data; read-only mode denies mutations but not authorized administration reads", async (t) => {
  const { real, demo, env } = await dualD1(t);
  for (const [db, realm] of [
    [real, "real"],
    [demo, "demo"],
  ])
    await db.batch([
      db
        .prepare("INSERT INTO sales_force(id,name) VALUES(?,?)")
        .bind(realm, realm === "real" ? "REAL PRIVATE SF" : "Synthetic SF"),
      db
        .prepare(
          "INSERT INTO users(id,display_name,status,role) VALUES(?,?,'active','admin')"
        )
        .bind(
          `${realm}-admin`,
          realm === "real" ? "REAL PRIVATE ADMIN" : "Demo Admin"
        ),
      db
        .prepare("INSERT INTO outlets(id,name,business_id) VALUES(?,?,?)")
        .bind(
          `${realm}-out`,
          realm === "real" ? "REAL PRIVATE OUTLET" : "Demo Outlet",
          `${realm}001`
        ),
      db
        .prepare(
          "INSERT INTO visits(id,outlet_id,sales_force_id,visited_at,submission_channel) VALUES(?,?,?,?,'web')"
        )
        .bind(`${realm}-visit`, `${realm}-out`, realm, Date.now()),
    ]);
  await real
    .prepare(
      "INSERT INTO telegram_identities(user_id,telegram_user_id) VALUES('real-admin','100')"
    )
    .run();
  const before = (await real.prepare("SELECT * FROM visits").all()).results;
  const service = botService({ ...env, DEMO_WRITE_ENABLED: "false" }),
    actor = { telegramUserId: "100" };
  assert.ok((await service.demoLogin(actor, "demo-admin")).ok);
  for (const path of [
    "/dashboard/overview",
    "/sales-force?view=page",
    "/visits?view=page",
    "/stock-reports?view=page",
    "/supervisors",
    "/supervisor-assignments",
    "/admin/user-import/template",
  ]) {
    const result = await service.business(actor, { path });
    assert.ok(result.ok, path);
    assert.doesNotMatch(
      JSON.stringify(result.data),
      /REAL PRIVATE|real-visit|real-admin/
    );
  }
  assert.equal(
    (await service.business(actor, { path: "/visits/real-visit" })).ok,
    false
  );
  for (const [path, method] of [
    ["/admin/user-import/preview", "POST"],
    ["/admin/user-import/commit", "POST"],
    ["/supervisor-assignments", "PUT"],
    ["/admin/sales-force/create", "POST"],
  ])
    assert.equal(
      (await service.business(actor, { path, method, body: {} })).ok,
      false
    );
  assert.equal(
    (await demo.prepare("SELECT count(*) AS n FROM access_audit").first()).n,
    0
  );
  assert.equal(
    (await demo.prepare("SELECT count(*) AS n FROM web_sessions").first()).n,
    0
  );
  assert.deepEqual(
    (await real.prepare("SELECT * FROM visits").all()).results,
    before
  );
});
