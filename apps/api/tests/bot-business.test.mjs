import assert from "node:assert/strict";
import { test } from "node:test";

import { commandRegistry } from "@sales-visit/contracts";

import { businessCommands } from "../../bot/src/business/commands.ts";
import { operationParameters } from "../../bot/src/operational.ts";
test("canonical business adapters and legacy aliases use the same typed operational service, preserve filters and never register administrative mutations", async () => {
  const commands = new Map(),
    calls = [],
    messages = [];
  const api = {
    telegram: async (actor, input) => {
      calls.push({ actor, input });
      return { ok: true, screen: { text: "Hasil sesuai akses", buttons: [] } };
    },
  };
  businessCommands(
    { command: (name, handler) => commands.set(name, handler) },
    api
  );
  const run = async (name, match = "") => {
    messages.length = 0;
    assert.ok(commands.has(name), name);
    await commands.get(name)({
      match,
      from: { id: 100, first_name: "Verified" },
      message: { message_id: 12 },
      reply: async (text) => messages.push(text),
    });
    return messages.join("\n");
  };
  for (const [canonical, alias] of [
    ["ringkasan", "summary"],
    ["salesforce", "detailsalesforce"],
    ["riwayat", "riwayatvisit"],
    ["detailkunjungan", "detailvisit"],
    ["riwayatstok", "stockreport"],
  ]) {
    const match =
      canonical === "detailkunjungan"
        ? "V001"
        : canonical === "riwayat"
          ? "salesForceId=SF001 date=2026-06-12 channel=web stock=without"
          : canonical === "salesforce"
            ? "SF001"
            : "";
    await run(canonical, match);
    const expected = calls.at(-1);
    await run(alias, match);
    assert.deepEqual(calls.at(-1), expected);
    assert.equal(expected.actor.telegramUserId, "100");
    assert.equal(expected.input.command, canonical);
  }
  await run(
    "riwayat",
    "dateFrom=2026-06-01 dateTo=2026-06-30 reportingWeek=2 reportingMonth=6 reportingYear=2026 channel=telegram stock=with offset=10"
  );
  assert.deepEqual(calls.at(-1).input.params, {
    dateFrom: "2026-06-01",
    dateTo: "2026-06-30",
    reportingWeek: "2",
    reportingMonth: "6",
    reportingYear: "2026",
    channel: "telegram",
    stock: "with",
    offset: "10",
  });
  for (const command of [
    "produk",
    "salesforce",
    "supervisor",
    "riwayatstok",
    "tim",
    "target",
    "belumvisit",
    "website",
  ])
    assert.match(
      await run(command),
      /Hasil/,
      "no-argument discovery now opens interactive selection/search"
    );
  for (const command of ["detailkunjungan", "detailstok"]) {
    const before = calls.length;
    assert.match(await run(command), /Parameter tidak valid/);
    assert.equal(calls.length, before);
  }
  for (const d of commandRegistry.filter((entry) => entry.web))
    assert.equal(commands.has(d.command), false);
  assert.throws(() =>
    operationParameters("riwayat", "channel=web channel=telegram")
  );
  assert.throws(() => operationParameters("riwayat", "unknown=1"));
  assert.throws(() => operationParameters("jadwal", "someday"));
  assert.deepEqual(operationParameters("jadwal", "semua"), { all: "true" });
  assert.equal(operationParameters("riwayat", "mingguini").period, "mingguini");
});
