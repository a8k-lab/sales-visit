import assert from "node:assert/strict";
import { test } from "node:test";

import {
  telegramOperationSchema,
  visitWizardInputSchema,
  commandRegistry,
  definition,
  effective,
  visibleCommands,
  summaryText,
} from "../src/index.ts";
import { sampleSummary } from "./summary-fixture.mjs";
test("typed Telegram operations remain bounded and wizard input cannot supply attribution or simulation mode", () => {
  assert.equal(
    telegramOperationSchema.safeParse({
      action: "open",
      view: "home",
      messageId: 1,
    }).success,
    true
  );
  for (const input of [
    { action: "open", view: "invalid", messageId: 1 },
    { action: "callback", token: "not-a-uuid", index: 0, messageId: 1 },
    { action: "callback", index: 100, messageId: 1 },
    { action: "text", text: "a".repeat(2001), messageId: 1 },
    { action: "open", messageId: 0 },
    { action: "open", messageId: 1, role: "owner" },
    {
      action: "open",
      messageId: 1,
      params: Object.fromEntries(
        Array.from({ length: 25 }, (_, i) => ["k" + i, "v"])
      ),
    },
  ])
    assert.equal(telegramOperationSchema.safeParse(input).success, false);
  for (const extra of [
    { salesForceId: "other" },
    { userId: "other" },
    { simulationOnly: false },
    { payload: {} },
    { callback: true },
  ])
    assert.equal(
      visitWizardInputSchema.safeParse({
        action: "start",
        messageId: 1,
        ...extra,
      }).success,
      false
    );
  assert.equal(
    visitWizardInputSchema.safeParse({
      action: "answer",
      callback: true,
      draftKey: "00000000-0000-4000-8000-000000000000",
      revision: 0,
      messageId: 1,
    }).success,
    true
  );
});
test("readOnly describes realm persistence rather than role authority; simulated commands and real canonicals are accurately labelled", () => {
  for (const role of ["owner", "admin", "supervisor", "sales_force"]) {
    const account = {
      id: "u",
      status: "active",
      role,
      salesForceId: role === "sales_force" ? "sf" : null,
    };
    const selected = (writable) => ({
      ok: true,
      data: {
        account: {
          id: "d",
          name: "Demo",
          role,
          salesForceId: account.salesForceId,
        },
        expiresAt: Date.now() + 10000,
        ...(writable ? { writable: true } : {}),
      },
    });
    assert.equal(effective(account, selected(false)).readOnly, true);
    assert.equal(effective(account, selected(true)).readOnly, false);
    assert.equal(
      effective(account, { ok: false, code: "disabled" }).readOnly,
      false
    );
    const names = visibleCommands(account, selected(false)).map(
      (d) => d.command
    );
    assert.ok(!names.includes("approve"));
    assert.ok(!names.includes("reject"));
    assert.equal(names.includes("kunjungan"), role === "sales_force");
    const summary = sampleSummary(role);
    summary.readOnly = true;
    const text = summaryText(summary);
    if (role === "sales_force") {
      assert.match(text, /\/kunjungan[^\n]*simulasi[^\n]*tidak disimpan/i);
      summary.readOnly = false;
      const writable = summaryText(summary);
      assert.match(writable, /\/kunjungan\b/);
      assert.doesNotMatch(writable, /\/laporanstok\b/);
      assert.doesNotMatch(writable, /simulasi|tidak disimpan/i);
    } else assert.doesNotMatch(text, /\/kunjungan|\/laporanstok/);
  }
  for (const d of commandRegistry)
    for (const alias of d.aliases ?? []) assert.equal(definition(alias), d);
  assert.ok(
    !visibleCommands(
      { id: "u", role: "sales_force", status: "active", salesForceId: null },
      { ok: false, code: "disabled" }
    ).some((d) => d.command === "kunjungan")
  );
});
