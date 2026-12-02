import assert from "node:assert/strict";
import { test } from "node:test";
import { fileURLToPath } from "node:url";

import { build } from "esbuild";

import { helpSections } from "../../bot/src/registration/help.ts";
import {
  commandMenu,
  syncCommandMenu,
} from "../../bot/src/registration/menu.ts";
const bundle = await build({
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
    Buffer.from(bundle.outputFiles[0].text).toString("base64")
);
const handlers = new Set();
installCommands(
  {
    use() {},
    on() {},
    callbackQuery() {},
    command(name) {
      handlers.add(name);
    },
  },
  {}
);
const general = ["start", "help", "me"];
const monitor = ["jadwalsales", "outlet", "detailsalesforce"];
const reports = [
  "summary",
  "riwayatvisit",
  "detailvisit",
  "stockreport",
  "detailstok",
  "produk",
];
const assignments = ["supervisor", "penugasan"];
const writes = [
  "pending",
  "user",
  "approve",
  "reject",
  "setrole",
  "disable",
  "enable",
  "templatepengguna",
  "importpengguna",
  "tambahoutlet",
  "editoutlet",
  "hapusoutlet",
  "tambahjadwal",
  "tambahsalesforce",
  "editsalesforce",
  "hapussalesforce",
  "assignsupervisor",
  "unassignsupervisor",
];
const visit = ["buatlaporankunjungan", "salesvisit", "konfirmasi", "batal"];
const demoCommands = ["demo", "demo_login", "demo_status", "demo_logout"];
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
function check(profile, demo, expected) {
  const sections = helpSections(profile, demo),
    text = sections.join("\n\n");
  assert.ok(text.length > 0 && text.length < 4096);
  assert.match(text, /^👤 Umum\n/);
  const commands = [...text.matchAll(/^\/(\w+)(?: [^—\n]+)? — .+$/gm)].map(
    (match) => match[1]
  );
  assert.deepEqual(commands.toSorted(), expected.toSorted());
  for (const name of commands) assert.ok(handlers.has(name), name);
  const menu = commandMenu(profile, demo ?? { ok: false, code: "disabled" });
  assert.deepEqual(
    menu.map((entry) => entry.command).toSorted(),
    expected.toSorted()
  );
  assert.ok(
    menu.every(
      (entry) =>
        /^[a-z0-9_]{1,32}$/.test(entry.command) &&
        entry.description.length <= 256
    )
  );
  const create = menu.find((entry) => entry.command === "buatlaporankunjungan");
  if (create)
    assert.equal(
      create.description,
      demo?.ok && demo.data
        ? "Simulasi laporan kunjungan outlet"
        : "Membuat laporan kunjungan outlet"
    );
  assert.doesNotMatch(
    text,
    /^\/outletinternal —|Notasi|default:|Alternatif:|Format:|Contoh:|APP_ENV|DEMO_AUTH_ENABLED|hari=|after=|TELEGRAM_ID|KURSOR/
  );
}
test("minimal help lists only registered handlers authorized for each effective role/status", () => {
  for (const removed of [
    "outletinternal",
    "outlets",
    "users",
    "supervisors",
    "salesforce",
    "dashboard",
    "carioutlet",
    "editoutletinternal",
    "hapusoutletinternal",
  ])
    assert.ok(!handlers.has(removed), removed);
  assert.ok(handlers.has("summary"));
  check(null, undefined, [...general, "register"]);
  for (const status of ["pending", "disabled", "rejected"])
    check(account("admin", status), undefined, general);
  check(account("admin"), undefined, [
    ...general,
    ...monitor,
    ...reports,
    ...assignments,
    ...writes,
  ]);
  check(account("supervisor"), undefined, [...general, ...monitor, ...reports]);
  check(account("sales_force"), undefined, [
    ...general,
    "jadwal",
    "outlet",
    ...reports,
    ...visit,
  ]);
});
test("Demo role overrides real Admin; only SF visit simulation is advertised", () => {
  check(account("admin"), { ok: true, data: null }, [
    ...general,
    ...monitor,
    ...reports,
    ...assignments,
    ...writes,
    ...demoCommands,
  ]);
  check(
    account("admin"),
    {
      ok: true,
      data: {
        account: {
          id: "demo-admin",
          name: "Demo",
          role: "admin",
          salesForceId: null,
        },
        expiresAt: Date.now() + 3600000,
        writable: true,
      },
    },
    [
      ...general,
      ...monitor,
      ...reports,
      ...assignments,
      ...writes,
      ...demoCommands,
      "tambahakundemo",
    ]
  );
  for (const role of ["admin", "supervisor", "sales_force"]) {
    const selected = {
      ok: true,
      data: {
        account: { id: "selected", name: "Demo", role, salesForceId: "sf" },
        expiresAt: Date.now() + 3600000,
      },
    };
    const expected = [
      ...general,
      ...demoCommands,
      ...reports,
      ...(role === "sales_force" ? ["jadwal", "outlet", ...visit] : monitor),
      ...(role === "admin"
        ? [...assignments, "pending", "user", "templatepengguna"]
        : []),
    ];
    check(account("admin"), selected, expected);
    check(null, selected, expected);
  }
  check(account("admin"), { ok: false, code: "expired" }, [
    ...general,
    ...demoCommands,
  ]);
});
test("command menu synchronization is private-chat scoped, role-aware and nonfatal", async () => {
  const calls = [];
  const ctx = {
    chat: { id: 900, type: "private" },
    from: { id: 900 },
    api: { setMyCommands: async (...args) => calls.push(args) },
  };
  await syncCommandMenu(ctx, account("sales_force"), {
    ok: false,
    code: "disabled",
  });
  assert.equal(calls.length, 1);
  assert.deepEqual(calls[0][1], { scope: { type: "chat", chat_id: 900 } });
  assert.ok(
    calls[0][0].some((entry) => entry.command === "buatlaporankunjungan")
  );
  assert.ok(calls[0][0].some((entry) => entry.command === "salesvisit"));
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
          throw new Error("network");
        },
      },
    },
    account("sales_force"),
    { ok: false, code: "disabled" }
  );
});
