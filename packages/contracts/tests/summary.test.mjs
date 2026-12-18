import assert from "node:assert/strict";
import { test } from "node:test";

import { completion, summaryText } from "../src/summary.ts";
import { sampleSummary } from "./summary-fixture.mjs";
test("summary progress, missing amounts, and read-only commands stay accurate", () => {
  assert.deepEqual(completion(0, 0), {
    scheduled: 0,
    completed: 0,
    remaining: 0,
    percentage: 0,
  });
  assert.equal(completion(2, 20).percentage, 100);
  assert.equal(completion(8, 5).percentage, 62.5);

  const summary = sampleSummary("sales_force");
  summary.name = "😀".repeat(10000);
  summary.salesForceId = "界".repeat(10000);
  summary.month.totalPurchase = null;
  const text = summaryText(summary);
  assert.ok(text.length <= 4096);
  assert.match(text, /\/kunjungan\b/);
  assert.match(text, /\/laporanstok\b/);
  summary.month.totalPurchase = 0;
  const zero = summaryText(summary);
  assert.match(zero, /\bRp\s*0\b/i);
  assert.equal(text, zero.replace(/\bRp\s*0\b/i, "—"));

  summary.readOnly = true;
  const simulation = summaryText(summary);
  assert.match(simulation, /\/kunjungan[^\n]*simulasi[^\n]*tidak disimpan/i);
  assert.match(simulation, /\/laporanstok[^\n]*simulasi[^\n]*tidak disimpan/i);
});
