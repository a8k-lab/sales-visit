import assert from "node:assert/strict";
import { test } from "node:test";

import { sampleSummary } from "../../../packages/contracts/tests/summary-fixture.mjs";
import { businessCommands } from "../../bot/src/business/commands.ts";

test("all new business commands map to shared API contracts, retain filters and require mutation confirmation", async () => {
  const commands = new Map(),
    calls = [],
    messages = [];
  const operationId = "web:9999999999999:00000000-0000-4000-8000-000000000000";
  const api = {
    me: async () => ({ ok: true, data: null }),
    demoStatus: async () => ({ ok: false, code: "disabled" }),
    business: async (actor, input) => {
      calls.push({ actor, ...input });
      const path = new URL(input.path, "http://internal");
      const data = path.pathname.endsWith("operations/new")
        ? { operationId }
        : path.pathname === "/dashboard/summary"
          ? sampleSummary()
          : path.pathname === "/sales-force/SF001"
            ? { id: "SF001", name: "Budi" }
            : path.pathname === "/visits/V001"
              ? {
                  id: "V001",
                  outletId: "O001",
                  salesForceId: "SF001",
                  visitedAt: "2026-06-12",
                  submissionChannel: "web",
                  stockReports: [],
                }
              : path.pathname === "/stock-reports/S001"
                ? {
                    id: "S001",
                    outletId: "O001",
                    reporterSalesForceId: "SF001",
                    reportedAt: "2026-06-12",
                    items: [
                      {
                        productId: "P001",
                        quantity: 3,
                        product: { id: "P001", name: "Perdana" },
                      },
                    ],
                  }
                : path.pathname === "/stock-reports"
                  ? {
                      items: [
                        {
                          id: "S001",
                          outletId: "O001",
                          reporterSalesForceId: "SF001",
                          reportedAt: "2026-06-12",
                          items: [
                            {
                              productId: "P001",
                              quantity: 3,
                              product: { id: "P001", name: "Perdana" },
                            },
                          ],
                        },
                      ],
                      total: 1,
                    }
                  : path.pathname === "/supervisors"
                    ? { items: [{ id: "U001", name: "Andi" }], next: "U001" }
                    : path.pathname === "/supervisor-assignments" &&
                        input.method === "GET"
                      ? {
                          items: [
                            {
                              salesForceId: "SF001",
                              salesForceName: "Budi",
                              supervisorUserId: "U001",
                              supervisorName: "Andi",
                            },
                          ],
                          next: "SF001",
                        }
                      : path.pathname === "/sales-force" ||
                          path.pathname === "/outlets" ||
                          path.pathname === "/visits"
                        ? { items: [], total: 30 }
                        : { id: "new" };
      return { ok: true, data };
    },
  };
  businessCommands(
    {
      command: (name, handler) => commands.set(name, handler),
      on() {},
      token: "fixture",
    },
    api
  );
  const run = async (command, match = "") => {
    messages.length = 0;
    await commands.get(command)({
      match,
      from: { id: 100, first_name: "Verified", username: "verified" },
      reply: async (text) => messages.push(text),
    });
    return messages.join("\n");
  };
  for (const [name, match] of [
    ["summary", ""],
    ["detailsalesforce", "SF001"],
    [
      "riwayatvisit",
      "salesForceId=SF001 date=2026-06-12 channel=web stock=without",
    ],
    ["detailvisit", "V001"],
    ["stockreport", "salesForceId=SF001"],
    ["supervisor", "123"],
    ["penugasan", "q=Andi"],
  ])
    assert.ok((await run(name, match)).length, name);
  assert.ok(calls.every(({ actor }) => actor.telegramUserId === "100"));
  assert.match(
    await run("riwayatvisit", "channel=web date=2026-06-12 offset=10"),
    /channel=web date=2026-06-12 offset=20/
  );
  const stockList = await run("stockreport", "outletId=O001");
  const itemQuantity = /Perdana\W+3\b/i;
  assert.match(stockList, /\/detailstok S001\b/);
  assert.doesNotMatch(stockList, itemQuantity);
  assert.match(await run("detailstok", "S001"), itemQuantity);
  for (const command of [
    "supervisor",
    "detailvisit",
    "detailsalesforce",
    "detailstok",
    "stockreport",
    "produk",
    "penugasan",
  ]) {
    const before = calls.length;
    await run(command, "");
    assert.equal(calls.length, before);
  }
  for (const command of [
    "salesforce",
    "supervisors",
    "dashboard",
    "carioutlet",
  ])
    assert.equal(commands.has(command), false);
  assert.match(await run("penugasan", "q=Andi"), /q=Andi after=SF001/);
  for (const [command, args, expectedMethod, expectedPath, expectedBody] of [
    [
      "tambahsalesforce",
      "SF001 Budi",
      "POST",
      "/admin/sales-force/create",
      { id: "SF001", name: "Budi", operationId },
    ],
    [
      "editsalesforce",
      "SF001 Baru",
      "POST",
      "/admin/sales-force/rename",
      { id: "SF001", name: "Baru", expectedName: "Budi", operationId },
    ],
    [
      "hapussalesforce",
      "SF001",
      "POST",
      "/admin/sales-force/delete",
      { id: "SF001", operationId },
    ],
    [
      "assignsupervisor",
      "SF001 U001",
      "PUT",
      "/supervisor-assignments",
      { salesForceId: "SF001", supervisorUserId: "U001" },
    ],
    [
      "unassignsupervisor",
      "SF001",
      "PUT",
      "/supervisor-assignments",
      { salesForceId: "SF001", supervisorUserId: null },
    ],
    [
      "tambahakundemo",
      "admin Demo",
      "POST",
      "/admin/users/demo",
      { role: "admin", displayName: "Demo", operationId },
    ],
  ]) {
    const before = calls.length;
    assert.match(await run(command, args), /\bKONFIRMASI\b/);
    assert.equal(calls.length, before);
    const reply = await run(command, args + " KONFIRMASI");
    const writes = calls.slice(before).filter((call) => call.method !== "GET");
    assert.deepEqual(
      writes.map(({ method, path, body }) => ({ method, path, body })),
      [{ method: expectedMethod, path: expectedPath, body: expectedBody }],
      command
    );
    if (expectedPath.startsWith("/admin/sales-force/"))
      assert.ok(reply.includes(operationId), command);
    else assert.ok(reply.trim(), command);
  }
});
