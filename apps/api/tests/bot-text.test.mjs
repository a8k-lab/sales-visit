import assert from "node:assert/strict";
import { test } from "node:test";

import {
  commandRegistry,
  definition,
  visibleCommands,
} from "@sales-visit/contracts";

import { operationParameters } from "../../bot/src/operational.ts";
import { helpSections } from "../../bot/src/registration/help.ts";
import { renderScreen, textMessages } from "../../bot/src/screen.ts";
import { visitCommands } from "../../bot/src/visits/commands.ts";
import { visibleText } from "./helpers/telegram-text.mjs";

test("text renderer escapes untrusted HTML, balances chunks, formats IDs/commands and never emits keyboards or edits", async () => {
  const payload = '<script>alert("unsafe")</script>&'.repeat(700);
  const messages = textMessages(
    "Judul\nID Outlet: 0000123\n/kunjungan 0000123\n" + payload
  );
  assert.ok(messages.length > 1);
  assert.match(messages.join(""), /ID Outlet: <code>0000123<\/code>/);
  assert.match(messages.join(""), /<code>\/kunjungan 0000123<\/code>/);
  assert.doesNotMatch(messages.join(""), /<script>|<\/script>/);
  assert.equal((messages.join("").match(/&lt;script&gt;/g) ?? []).length, 700);
  for (const part of messages) {
    assert.ok(part.length <= 3900);
    assert.equal(
      (part.match(/<code>/g) ?? []).length,
      (part.match(/<\/code>/g) ?? []).length
    );
    assert.equal(
      (part.match(/<b>/g) ?? []).length,
      (part.match(/<\/b>/g) ?? []).length
    );
  }
  const sent = [];
  const ctx = {
    reply: async (text, options) => sent.push({ text, options }),
    editMessageText: () => assert.fail("must not edit"),
  };
  await renderScreen(ctx, {
    text: payload,
    buttons: [[{ label: "legacy", url: "https://example.test" }]],
  });
  assert.ok(sent.length > 1);
  for (const response of sent) {
    assert.equal(response.options.parse_mode, "HTML");
    assert.equal(response.options.reply_markup, undefined);
    assert.ok(response.text.length <= 4096);
  }
  assert.equal(
    visibleText(textMessages("ID Produk: <unsafe>&")[0]),
    "ID Produk: <unsafe>&"
  );
});

test("canonical registry, role/context help, aliases and deterministic explicit date/search parsing agree", (t) => {
  const demo = { ok: false, code: "disabled" };
  const sf = {
    id: "u",
    realm: "real",
    status: "active",
    role: "sales_force",
    salesForceId: "001",
  };
  const names = visibleCommands(sf, demo).map((d) => d.command);
  for (const name of ["edit", "review", "kunjungan", "draft"])
    assert.ok(names.includes(name));
  for (const name of [
    "laporanstok",
    "tambahstok",
    "editstok",
    "hapusstok",
    "selesai",
    "lewati",
    "produklanjut",
    "approve",
  ])
    assert.ok(!names.includes(name));
  for (const [alias, canonical] of [
    ["summary", "ringkasan"],
    ["detailsalesforce", "salesforce"],
    ["riwayatvisit", "riwayat"],
    ["detailvisit", "detailkunjungan"],
    ["stockreport", "riwayatstok"],
    ["buatlaporankunjungan", "kunjungan"],
    ["salesvisit", "kunjungan"],
    ["produklanjut", "selesai"],
  ])
    assert.equal(definition(alias), definition(canonical));
  const help = helpSections(sf, demo, "stok").join("\n");
  assert.match(help, /\/tambahstok/);
  assert.doesNotMatch(help, /\/laporanstok/);
  assert.doesNotMatch(
    helpSections({ ...sf, role: "supervisor" }, demo, "stok").join(""),
    /\/tambahstok/
  );
  assert.match(helpSections(sf, demo, "edit").join(""), /\/edit periode 3/);
  assert.ok(commandRegistry.filter((d) => d.web).every((d) => d.deprecated));
  assert.deepEqual(operationParameters("outlet", "0000123"), { q: "0000123" });
  assert.deepEqual(operationParameters("produk", "Internet page=2"), {
    q: "Internet",
    offset: "10",
  });
  assert.deepEqual(operationParameters("riwayat", "bulanini channel=web"), {
    period: "bulanini",
    channel: "web",
  });
  for (const input of [
    "Internet page=0",
    "Internet page=10002",
    "q=A q=B",
    "q=A channel=web channel=telegram",
  ])
    assert.throws(() => operationParameters("produk", input));
  assert.throws(() =>
    operationParameters("riwayat", "bulanini date=2026-12-01")
  );
  t.mock.method(Date, "now", () => Date.parse("2026-12-17T18:00:00Z"));
  assert.equal(operationParameters("jadwal", "hariini").date, "2026-12-18");
  assert.equal(operationParameters("jadwal", "besok").date, "2026-12-19");
  assert.equal(operationParameters("jadwal", "kemarin").date, "2026-12-17");
  assert.equal(operationParameters("jadwal", "senin").date, "2026-12-14");
});

test("an ordinary answer pins the observed question, draft revision and Demo context rather than retargeting a newer peek", async () => {
  let onText,
    peeks = 0;
  const writes = [];
  const draft = {
    draftKey: "11111111-1111-4111-8111-111111111111",
    revision: 7,
    step: "notes",
    payload: { workflow: "visit", outletId: "one" },
    expiresAt: Date.now() + 60000,
    simulation: true,
  };
  const original = {
    ok: true,
    data: { draft, context: "demo:original-generation" },
  };
  const api = {
    visitWizard: async (_actor, input) => {
      if (input.action === "peek")
        return ++peeks === 1
          ? original
          : {
              ok: true,
              data: {
                draft: {
                  ...draft,
                  revision: 8,
                  draftKey: "22222222-2222-4222-8222-222222222222",
                },
                context: "real:other-account",
              },
            };
      writes.push(input);
      return original;
    },
  };
  visitCommands(
    {
      command() {},
      on(_event, handler) {
        onText = handler;
      },
    },
    api
  );
  await onText(
    {
      from: { id: 4 },
      message: { message_id: 123, text: "2" },
      reply: async () => {},
    },
    () => assert.fail("an active answer must not fall through")
  );
  assert.equal(writes.length, 1);
  assert.equal(writes[0].draftKey, draft.draftKey);
  assert.equal(writes[0].revision, 7);
  assert.equal(writes[0].expectedContext, original.data.context);
  assert.equal(writes[0].field, "notes");
  assert.equal(writes[0].value, "2");
  assert.equal(writes[0].messageId, 123);
});
