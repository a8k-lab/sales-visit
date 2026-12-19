import assert from "node:assert/strict";
import { test } from "node:test";
import { fileURLToPath } from "node:url";

import { commandRegistry, validateRegistry } from "@sales-visit/contracts";
import { build } from "esbuild";

import { helpSections } from "../../bot/src/registration/help.ts";
import {
  commandMenu,
  syncCommandMenu,
} from "../../bot/src/registration/menu.ts";
const compiled = await build({
  entryPoints: [
    fileURLToPath(new URL("../../bot/src/commands.ts", import.meta.url)),
  ],
  bundle: true,
  write: false,
  format: "esm",
  platform: "browser",
  target: "es2022",
});
const { installCommands } = await import(
  "data:text/javascript;base64," +
    Buffer.from(compiled.outputFiles[0].text).toString("base64")
);
const handlers = new Set();
installCommands(
  {
    use() {},
    on() {},
    callbackQuery() {},
    command(name) {
      assert.ok(!handlers.has(name), name);
      handlers.add(name);
    },
  },
  {}
);
const general = ["start", "help", "me", "website"],
  common = [
    "ringkasan",
    "target",
    "belumvisit",
    "outlet",
    "produk",
    "riwayat",
    "riwayatstok",
    "detailkunjungan",
    "detailstok",
  ],
  monitor = ["salesforce", "jadwalsales"],
  sf = [
    "jadwal",
    "kunjungan",
    "edit",
    "review",
    "draft",
    "konfirmasi",
    "batal",
    "kembali",
  ],
  admin = ["pending", "approve", "reject", "user", "supervisor"],
  demoCommands = ["demo", "demo_login", "demo_status", "demo_logout"];
const account = (role, status = "active") => ({
  id: "u",
  telegramUserId: "900",
  role,
  status,
  salesForceId: role === "sales_force" ? "sf" : null,
  username: null,
  firstName: "Test",
  lastName: null,
  createdAt: 1,
});
function expected(role, readonly = false) {
  return [
    ...general,
    ...common,
    ...(role === "sales_force" ? sf : monitor),
    ...(role === "supervisor" ? ["tim"] : []),
    ...(["owner", "admin"].includes(role)
      ? admin.filter((c) => !readonly || !["approve", "reject"].includes(c))
      : []),
  ];
}
function check(profile, demo, names) {
  const text = helpSections(profile, demo).join("\n\n"),
    menu = commandMenu(profile, demo ?? { ok: false, code: "disabled" });
  assert.ok(text.length > 0 && text.length < 4096);
  assert.doesNotMatch(text, /\b(?:APP_ENV|DEMO_AUTH_ENABLED)\b|\/laporanstok/);
  const listed = [...text.matchAll(/^\/(\w+)\b/gm)].map((m) => m[1]);
  assert.deepEqual(listed.toSorted(), names.toSorted());
  assert.deepEqual(menu.map((c) => c.command).toSorted(), names.toSorted());
  for (const name of listed) assert.ok(handlers.has(name), name);
  assert.ok(
    menu.every(
      (c) =>
        /^[a-z0-9_]{1,32}$/.test(c.command) &&
        c.description.length > 0 &&
        c.description.length <= 256
    )
  );
  for (const d of commandRegistry) {
    if (d.web || d.contextual)
      assert.ok(!listed.includes(d.command), d.command);
    for (const alias of d.aliases ?? []) {
      assert.ok(handlers.has(alias));
      assert.ok(!listed.includes(alias));
    }
  }
  return text;
}
test("central registry validates all canonical names/aliases and role/status help never advertises retired handlers", () => {
  assert.doesNotThrow(() => validateRegistry());
  assert.throws(() =>
    validateRegistry([...commandRegistry, commandRegistry[0]])
  );
  assert.throws(() =>
    validateRegistry([{ ...commandRegistry[0], description: "" }])
  );
  check(null, undefined, [...general, "register"]);
  for (const status of ["pending", "disabled", "rejected"])
    check(account("admin", status), undefined, general);
  for (const role of ["owner", "admin", "supervisor", "sales_force"])
    check(account(role), undefined, expected(role));
  for (const name of [
    "outletinternal",
    "outlets",
    "users",
    "supervisors",
    "dashboard",
    "carioutlet",
    "editoutletinternal",
    "hapusoutletinternal",
  ])
    assert.ok(!handlers.has(name));
  for (const d of commandRegistry.filter((entry) => entry.web))
    assert.ok(
      !handlers.has(d.command),
      "retired mutations are intercepted without registered CRUD handlers"
    );
});
test("effective Demo persona overrides real Owner/Admin; readonly, writable, expired and unavailable menus are distinct", () => {
  check(account("admin"), { ok: true, data: null }, [
    ...expected("admin"),
    ...demoCommands,
  ]);
  for (const role of ["owner", "admin", "supervisor", "sales_force"])
    for (const writable of [true, false]) {
      const demo = {
        ok: true,
        data: {
          account: {
            id: "selected",
            name: "Demo",
            role,
            salesForceId: role === "sales_force" ? "sf" : null,
          },
          expiresAt: Date.now() + 3600000,
          ...(writable ? { writable: true } : {}),
        },
      };
      const names = [...expected(role, !writable), ...demoCommands];
      const text = check(account("owner"), demo, names);
      check(null, demo, names);
      if (!writable) assert.match(text, /simulasi[\s\S]*tidak disimpan/i);
      if (role !== "sales_force") assert.doesNotMatch(text, /^\/kunjungan /m);
    }
  for (const code of ["expired", "unavailable"])
    check(account("admin"), { ok: false, code }, [...general, ...demoCommands]);
});
test("private-chat command menu sync advertises canonicals only, rejects other chat/sender scopes and survives Telegram failure", async () => {
  const calls = [],
    ctx = {
      chat: { id: 900, type: "private" },
      from: { id: 900 },
      api: { setMyCommands: async (...a) => calls.push(a) },
    };
  await syncCommandMenu(ctx, account("sales_force"), {
    ok: false,
    code: "disabled",
  });
  assert.equal(calls.length, 1);
  assert.deepEqual(calls[0][1], { scope: { type: "chat", chat_id: 900 } });
  assert.ok(calls[0][0].some((c) => c.command === "kunjungan"));
  assert.ok(!calls[0][0].some((c) => c.command === "laporanstok"));
  for (const name of [
    "tambahstok",
    "editstok",
    "cariproduk",
    "selesai",
    "produklanjut",
  ])
    assert.ok(!calls[0][0].some((c) => c.command === name));
  assert.ok(
    !calls[0][0].some((c) =>
      ["salesvisit", "buatlaporankunjungan"].includes(c.command)
    )
  );
  await syncCommandMenu(
    { ...ctx, chat: { id: 900, type: "group" } },
    account("sales_force"),
    { ok: false, code: "disabled" }
  );
  await syncCommandMenu({ ...ctx, from: { id: 901 } }, account("sales_force"), {
    ok: false,
    code: "disabled",
  });
  assert.equal(calls.length, 1);
  await syncCommandMenu(
    {
      ...ctx,
      api: {
        setMyCommands: async () => {
          throw Error("network");
        },
      },
    },
    account("sales_force"),
    { ok: false, code: "disabled" }
  );
});
