import assert from "node:assert/strict";
import { readFileSync, readdirSync } from "node:fs";
import { test } from "node:test";
import { fileURLToPath } from "node:url";

import { commandRegistry } from "@sales-visit/contracts";
import { build } from "esbuild";
import { Miniflare, convertV4MiniflareOptions } from "miniflare";

import { sqlStatements } from "../../../scripts/demo-refresh-preflight.mjs";
async function bundle(path) {
  return (
    await build({
      entryPoints: [fileURLToPath(new URL(path, import.meta.url))],
      bundle: true,
      write: false,
      format: "esm",
      platform: "browser",
      target: "es2022",
      external: ["cloudflare:workers"],
    })
  ).outputFiles[0].text;
}
const helpers = await import(
  "data:text/javascript;base64," +
    Buffer.from(await bundle("../../bot/src/planning/shared.ts")).toString(
      "base64"
    )
);
const {
  encodeToken: enc,
  decodeToken: dec,
  replyBlocks,
  planningResult,
} = helpers;
test("opaque tokens, safe message packing, and all sanitized result codes", async () => {
  for (const id of [
    "simple-01",
    " spaced ",
    " Outlet 日本😀 +/=~ ",
    "~reserved",
    "\uFEFFid",
    "a".repeat(256),
    "😀".repeat(128),
  ])
    assert.equal(dec(enc(id)), id);
  for (const token of [
    "~",
    "~Zg",
    "~Zh",
    "~wA",
    "~YQ==",
    "~IA",
    "~AA",
    "with space",
    "x".repeat(257),
    "~" + "A".repeat(1500),
  ])
    assert.throws(() => dec(token));
  const messages = [],
    ctx = { reply: async (text) => messages.push(text) };
  await replyBlocks(ctx, ["x".repeat(4096), "y".repeat(4095), "z"]);
  assert.deepEqual(
    messages.map((s) => s.length),
    [4096, 4095, 1]
  );
  await assert.rejects(replyBlocks(ctx, ["x".repeat(4097)]));
  assert.doesNotMatch(
    helpers.nextPage("/outlets ", "x".repeat(257)),
    /Berikutnya:/
  );
  assert.match(helpers.nextPage("/outlets ", "x".repeat(257)), /batas operasi/);
  assert.ok(helpers.label("x".repeat(10000)).length <= 257);
  for (const code of [
    "invalid",
    "forbidden",
    "not_found",
    "referenced",
    "duplicate",
    "reference_not_found",
    "unavailable",
  ]) {
    assert.equal(
      await planningResult(ctx, async () => ({ ok: false, code })),
      undefined
    );
    assert.ok(messages.at(-1).length > 10);
  }
  await planningResult(ctx, async () => {
    throw Error("sensitive SQL/token");
  });
  assert.match(messages.at(-1), /hasil[^.!?\n]*belum pasti/i);
  assert.match(messages.at(-1), /periksa daftar sebelum mencoba lagi/i);
  assert.doesNotMatch(messages.join(""), /sensitive/);
});
test("Telegram planning console, retired mutation boundaries and retained private planning RPC compatibility on migrated native D1", async (t) => {
  const sent = [];
  let failSend = false;
  const mf = new Miniflare(
    convertV4MiniflareOptions({
      workers: [
        {
          name: "api",
          modules: true,
          compatibilityDate: "2026-11-02",
          script: await bundle("../src/worker.ts"),
          d1Databases: { DB: "bot-planning" },
          bindings: { WEB_ORIGINS: "https://web.example.test" },
        },
        {
          name: "probe",
          modules: true,
          compatibilityDate: "2026-11-02",
          script:
            "export default {async fetch(r,e){const {method,args}=await r.json();return Response.json(await e.IDENTITY[method](...args));}}",
          serviceBindings: {
            IDENTITY: { name: "api", entrypoint: "BotIdentity" },
          },
        },
        {
          name: "bot",
          modules: true,
          compatibilityDate: "2026-11-02",
          script: await bundle("../../bot/src/index.ts"),
          bindings: {
            TELEGRAM_BOT_TOKEN: "123:synthetic",
            TELEGRAM_WEBHOOK_SECRET: "synthetic",
          },
          serviceBindings: {
            IDENTITY: { name: "api", entrypoint: "BotIdentity" },
          },
          outboundService: async (req) => {
            assert.equal(new URL(req.url).hostname, "api.telegram.org");
            if (req.url.endsWith("/getMe"))
              return Response.json({
                ok: true,
                result: {
                  id: 123,
                  is_bot: true,
                  first_name: "Test",
                  username: "test_bot",
                },
              });
            const body = await req.json();
            if (
              req.url.endsWith("/setMyCommands") ||
              req.url.endsWith("/answerCallbackQuery")
            )
              return Response.json({ ok: true, result: true });
            assert.ok(
              req.url.endsWith("/sendMessage") ||
                req.url.endsWith("/editMessageText")
            );
            assert.ok(
              body.parse_mode === undefined || body.parse_mode === "HTML"
            );
            assert.equal(body.reply_markup, undefined);
            assert.ok(body.text.length <= 4096);
            for (const b of body.reply_markup?.inline_keyboard.flat() ?? [])
              if (b.callback_data)
                assert.ok(Buffer.byteLength(b.callback_data) <= 64);
            sent.push(body);
            if (failSend)
              return Response.json(
                { ok: false, error_code: 403, description: "Forbidden" },
                { status: 403 }
              );
            return Response.json({
              ok: true,
              result: {
                message_id: sent.length,
                date: 1,
                chat: { id: body.chat_id, type: "private" },
                text: body.text,
              },
            });
          },
        },
      ],
    })
  );
  t.after(() => mf.dispose());
  const db = await mf.getD1Database("DB", "api"),
    folder = new URL("../../../packages/db/migrations/", import.meta.url);
  for (const file of readdirSync(folder)
    .filter((f) => f.endsWith(".sql"))
    .toSorted())
    await db.batch(
      sqlStatements(
        readFileSync(new URL(file, folder), "utf8").replace(/^\s*--.*$/gm, "")
      ).map((s) => db.prepare(s))
    );
  const sf = " SF 日本 + ";
  await db
    .prepare(
      "INSERT INTO sales_force(id,name) VALUES(?,'SF sintetis'),('other','RAHASIA SF LAIN')"
    )
    .bind(sf)
    .run();
  for (const [id, status, role, link] of [
    [1, "active", "admin", null],
    [2, "active", "supervisor", null],
    [3, "active", "sales_force", sf],
    [4, "disabled", "admin", null],
    [5, "pending", null, null],
    [6, "rejected", null, null],
  ])
    await db.batch([
      db
        .prepare(
          "INSERT INTO users(id,status,role,sales_force_id) VALUES(?,?,?,?)"
        )
        .bind("u" + id, status, role, link),
      db
        .prepare(
          "INSERT INTO telegram_identities(user_id,telegram_user_id) VALUES(?,?)"
        )
        .bind("u" + id, String(id)),
    ]);
  await db
    .prepare(
      "INSERT INTO sales_force_supervisors(sales_force_id,supervisor_user_id) VALUES(?,'u2')"
    )
    .bind(sf)
    .run();
  let seq = 0;
  const count = async (table) =>
    (await db.prepare("SELECT count(*) n FROM " + table).first()).n;
  const rpc = async (method, id, input) => {
    const response = await (
      await mf.getWorker("probe")
    ).fetch("https://probe/", {
      method: "POST",
      body: JSON.stringify({
        method,
        args: [
          { telegramUserId: String(id) },
          ...(input === undefined ? [] : [input]),
        ],
      }),
    });
    assert.equal(response.status, 200);
    return response.json();
  };
  async function command(id, text, options = {}) {
    sent.length = 0;
    const n = ++seq,
      response = await (
        await mf.getWorker("bot")
      ).fetch("https://bot/", {
        method: "POST",
        headers: {
          "X-Telegram-Bot-Api-Secret-Token": "synthetic",
          "Content-Type": "application/json",
        },
        body: JSON.stringify({
          update_id: n,
          message: {
            message_id: n,
            date: 1,
            chat: {
              id: options.chatId ?? id,
              type: options.group ? "group" : "private",
            },
            from: { id, first_name: "Synthetic", is_bot: false },
            forward_origin: {
              type: "user",
              sender_user: { id: 1, is_bot: false, first_name: "Admin" },
              date: 1,
            },
            text,
            entities: [
              {
                type: "bot_command",
                offset: 0,
                length: text.split(" ")[0].length,
              },
            ],
          },
        }),
      });
    assert.equal(response.status, options.status ?? 200, text);
    return sent
      .map((m) =>
        m.text
          .replaceAll(/<\/?(?:b|code)>/g, "")
          .replaceAll("&lt;", "<")
          .replaceAll("&gt;", ">")
          .replaceAll("&amp;", "&")
      )
      .join("\n");
  }
  async function press(data, id = 3) {
    sent.length = 0;
    const n = ++seq,
      response = await (
        await mf.getWorker("bot")
      ).fetch("https://bot/", {
        method: "POST",
        headers: {
          "X-Telegram-Bot-Api-Secret-Token": "synthetic",
          "Content-Type": "application/json",
        },
        body: JSON.stringify({
          update_id: n,
          callback_query: {
            id: String(n),
            from: { id, is_bot: false, first_name: "Synthetic" },
            chat_instance: "test",
            data,
            message: { message_id: n, date: 1, chat: { id, type: "private" } },
          },
        }),
      });
    assert.equal(response.status, 200);
    return sent.map((m) => m.text).join("\n");
  }
  let outlet;
  await t.test(
    "inactive, unregistered, own/monitor roles, private chats and forwarded identity remain isolated",
    async () => {
      for (const id of [4, 5, 6, 999])
        assert.match(await command(id, "/outlet missing"), /Akses ditolak/);
      assert.match(
        await command(2, "/tambahoutlet 001 RS Forbidden"),
        /Akses ditolak/
      );
      assert.match(
        await command(3, "/tambahoutlet 001 RS Spoof", { chatId: 1 }),
        /chat pribadi/
      );
      assert.match(
        await command(1, "/tambahoutlet 001 RS Group", { group: true }),
        /chat pribadi/
      );
      assert.equal(await count("outlets"), 0);
      for (const id of [1, 2, 4, 5, 6, 999])
        assert.match(await command(id, "/jadwal"), /Akses ditolak/);
      assert.match(await command(3, "/jadwal"), /Tidak ada jadwal/);
      assert.match(
        await command(3, "/jadwalsales " + enc(sf)),
        /Akses ditolak/
      );
    }
  );
  await t.test(
    "every retired administration command redirects without mutation, including confirmation suffixes",
    async () => {
      const before = await count("access_audit");
      for (const d of commandRegistry.filter((entry) => entry.web)) {
        assert.match(
          await command(1, "/" + d.command + " 001 Extra KONFIRMASI"),
          /melalui aplikasi Web/
        );
        assert.ok(
          sent
            .map((m) => m.text)
            .join("\n")
            .includes("https://web.example.test" + d.web)
        );
        assert.match(
          await command(3, "/" + d.command + " KONFIRMASI"),
          /Akses ditolak/
        );
      }
      assert.equal(await count("outlets"), 0);
      assert.equal(await count("visit_schedules"), 0);
      assert.equal(await count("access_audit"), before);
    }
  );
  await t.test(
    "retained private Outlet RPC preserves immutable keys, duplicate checks, role guards, rename and reference-safe deletion",
    async () => {
      for (const id of [2, 3, 4, 5, 6, 999])
        assert.equal(
          (
            await rpc("createOutlet", id, {
              businessId: "001",
              noRs: "RS",
              name: "Toko",
            })
          ).ok,
          false
        );
      const created = await rpc("createOutlet", 1, {
        businessId: "001",
        noRs: "RS-1",
        name: "Toko <b>& sintetis",
      });
      assert.equal(created.ok, true);
      outlet = created.data;
      assert.notEqual(outlet.id, outlet.businessId);
      assert.equal(
        (
          await rpc("createOutlet", 1, {
            businessId: "001",
            noRs: "RS",
            name: "Duplikat",
          })
        ).code,
        "duplicate"
      );
      assert.equal(
        (await rpc("getOutlet", 1, { businessId: "001" })).data.id,
        outlet.id
      );
      const changed = await rpc("updateOutlet", 1, {
        businessId: "001",
        noRs: "RS-2",
        name: "Nama baru",
      });
      assert.equal(changed.data.id, outlet.id);
      assert.equal(changed.data.businessId, "001");
      assert.equal(changed.data.noRs, "RS-2");
      const temporary = await rpc("createOutlet", 1, {
        businessId: "TEMP",
        noRs: "TEMP",
        name: "Temporary",
      });
      assert.equal(
        (await rpc("deleteOutlet", 1, { businessId: "TEMP" })).ok,
        true
      );
      assert.equal(
        (await rpc("getOutlet", 1, { businessId: "TEMP" })).code,
        "not_found"
      );
      assert.ok(temporary.data.id);
    }
  );
  await t.test(
    "retained schedule RPC uses immutable business associations, current permissions, deduplication and atomic auditing",
    async () => {
      for (const id of [2, 3, 4, 5, 6, 999])
        assert.equal(
          (
            await rpc("createSchedule", id, {
              salesForceId: sf,
              outletId: outlet.id,
              weekday: 1,
            })
          ).ok,
          false
        );
      for (let weekday = 1; weekday <= 7; weekday++)
        assert.equal(
          (
            await rpc("createSchedule", 1, {
              salesForceId: sf,
              outletId: outlet.id,
              weekday,
            })
          ).ok,
          true
        );
      assert.equal(
        (
          await rpc("createSchedule", 1, {
            salesForceId: sf,
            outletId: outlet.id,
            weekday: 1,
          })
        ).code,
        "duplicate"
      );
      assert.equal(await count("visit_schedule_audit"), 7);
      assert.equal(
        (await rpc("deleteOutlet", 1, { businessId: "001" })).code,
        "referenced"
      );
      const own = await rpc("ownSchedule", 3, {});
      assert.equal(own.data.items.length, 7);
      assert.ok(own.data.items.every((r) => r.salesForceId === sf));
      const team = await rpc("listSchedules", 2, { salesForceCode: sf });
      assert.equal(team.data.items.length, 7);
      assert.equal(
        (await rpc("listSchedules", 2, { salesForceCode: "other" })).code,
        "reference_not_found"
      );
      assert.equal(
        (await rpc("ownSchedule", 3, { salesForceId: "other" })).ok,
        false
      );
    }
  );
  await t.test(
    "no-argument discovery and weekday selection replace technical usage templates while preserving scoped reads",
    async () => {
      assert.match(await command(2, "/jadwalsales"), /\/jadwalsales/);
      assert.ok(!sent.at(-1).text.includes("RAHASIA SF LAIN"));
      assert.match(
        await command(2, "/jadwalsales " + enc(sf) + " SeNiN"),
        /Nama baru/
      );
      assert.match(await command(3, "/jadwal semua"), /sampai/);
      assert.doesNotMatch(
        sent.map((m) => m.text).join(""),
        /Internal ID\/token|Telegram ID:|after=/
      );
      assert.match(
        await command(3, "/jadwal someday"),
        /Parameter tidak valid/
      );
      assert.match(await command(3, "/produk"), /\/produk/);
    }
  );
  await t.test(
    "native command pagination retains source scope and checks current team membership",
    async () => {
      for (let i = 0; i < 13; i++) {
        const id = "page-" + i;
        await db
          .prepare("INSERT INTO outlets(id,name,business_id) VALUES(?,?,?)")
          .bind(id, "Halaman " + i, "BIZ-" + i)
          .run();
        await rpc("createSchedule", 1, {
          salesForceId: sf,
          outletId: id,
          weekday: 1,
        });
      }
      const page = await command(3, "/jadwal senin");
      const token = /\/lanjut ([0-9a-f-]{36})/.exec(page)?.[1];
      assert.ok(token);
      const before = await count("visit_schedules");
      assert.match(await press(`ti:${token}:0`), /\/draft/);
      assert.equal(await count("visit_schedules"), before);
      assert.match(await command(3, "/lanjut " + token), /Jadwal kunjungan/);
      assert.match(
        await command(3, "/lanjut " + token),
        /kedaluwarsa|sudah dipakai/
      );
      assert.doesNotMatch(
        await command(2, "/jadwalsales other"),
        /RAHASIA SF LAIN/
      );
      await db
        .prepare("DELETE FROM sales_force_supervisors WHERE sales_force_id=?")
        .bind(sf)
        .run();
      assert.doesNotMatch(
        await command(2, "/jadwalsales " + enc(sf)),
        /Nama baru/
      );
    }
  );
  await t.test(
    "Unicode and legacy name display is bounded plain text, never serialized internal operation tokens",
    async () => {
      const business = "😀".repeat(128),
        created = await rpc("createOutlet", 1, {
          businessId: business,
          noRs: "RS-UNICODE",
          name: "Nama 日本 <script>& *teks*",
        });
      assert.equal(created.ok, true);
      await command(1, "/outlet " + enc(business));
      assert.match(sent.map((m) => m.text).join(""), /Nama 日本/);
      assert.ok(sent.every((m) => m.text.length <= 4096 && !m.reply_markup));
      assert.match(sent.map((m) => m.text).join(""), /&lt;script&gt;/);
      assert.equal(
        (await rpc("getOutlet", 1, { businessId: business })).data.businessId,
        business
      );
      assert.deepEqual(
        (await db.prepare("PRAGMA foreign_key_check").all()).results,
        []
      );
    }
  );
  await t.test(
    "planning delivery denial is acknowledged without retrying operational writes; ordinary registration still works",
    async () => {
      failSend = true;
      await command(3, "/jadwal", { status: 200 });
      assert.ok(sent.length > 0);
      assert.equal(await count("visits"), 0);
      failSend = false;
      assert.match(await command(999, "/register"), /menunggu persetujuan/);
      const own = await rpc("ownSchedule", 3, { weekday: 1 });
      assert.ok(own.data.items.length > 0);
      assert.deepEqual(
        (await db.prepare("PRAGMA foreign_key_check").all()).results,
        []
      );
    }
  );
});
