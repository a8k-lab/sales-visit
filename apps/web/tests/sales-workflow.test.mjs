import assert from "node:assert/strict";
import { createRequire } from "node:module";
import { test } from "node:test";
import { fileURLToPath } from "node:url";

import { build } from "esbuild";
import { Window } from "happy-dom";

import { sampleSummary } from "../../../packages/contracts/tests/summary-fixture.mjs";

const window = new Window({ url: "http://localhost" });
for (const key of [
  "window",
  "document",
  "HTMLElement",
  "Element",
  "Node",
  "Event",
  "MouseEvent",
  "MutationObserver",
  "ResizeObserver",
  "HTMLInputElement",
])
  Object.defineProperty(globalThis, key, {
    configurable: true,
    value:
      key === "window"
        ? window
        : key === "document"
          ? window.document
          : window[key],
  });
globalThis.requestAnimationFrame = window.requestAnimationFrame.bind(window);
globalThis.cancelAnimationFrame = window.cancelAnimationFrame.bind(window);
globalThis.getComputedStyle = window.getComputedStyle.bind(window);
globalThis.IS_REACT_ACT_ENVIRONMENT = true;
const { createElement, act } = await import("react");
const { createRoot } = await import("react-dom/client");
const require = createRequire(import.meta.url);
const state = (globalThis.salesWorkflow = {
  search: { outlet: "outlet-a" },
  data: {},
  navigate: [],
  invalidations: 0,
  allowed: true,
  posts: [],
});
const outlet = { id: "outlet-a", businessId: "0000123", name: "Outlet A" };
state.api = async (path, init) => {
  if (path === "/visits/entry-permission") return { allowed: state.allowed };
  if (path.startsWith("/outlets/")) return outlet;
  if (path.startsWith("/outlets?")) return { items: [outlet] };
  if (path === "/visits") {
    state.posts.push(init);
    return state.save();
  }
  throw new Error(`Unexpected request: ${path}`);
};
async function component(path, name) {
  const bundle = await build({
    entryPoints: [fileURLToPath(new URL(path, import.meta.url))],
    bundle: true,
    write: false,
    format: "cjs",
    platform: "node",
    jsx: "automatic",
    external: ["react", "react/*", "react-dom", "react-dom/*"],
    tsconfig: fileURLToPath(new URL("../tsconfig.app.json", import.meta.url)),
    plugins: [
      {
        name: "boundaries",
        setup(b) {
          b.onResolve({ filter: /^@\/features\/auth\/session$/ }, () => ({
            path: "session",
            namespace: "fixture",
          }));
          b.onResolve({ filter: /^@tanstack\/react-router$/ }, () => ({
            path: "router",
            namespace: "fixture",
          }));
          // Keep the form logic and shared schemas real; replace only the dropdown
          // primitive to make deterministic keyboard-independent value entry possible.
          b.onResolve({ filter: /\/components\/entry-select$/ }, () => ({
            path: "select",
            namespace: "fixture",
          }));
          b.onLoad(
            { filter: /.*/, namespace: "fixture" },
            ({ path: fixture }) => ({
              loader: "jsx",
              contents:
                fixture === "session"
                  ? `export const useAccount=()=>({role:globalThis.salesWorkflow.role??'sales_force',name:'Budi',salesForceId:'SF001'}); export const api=(...a)=>globalThis.salesWorkflow.api(...a); export class ApiError extends Error {}`
                  : fixture === "router"
                    ? `import {createElement} from 'react'; export const useSearch=(o)=>o?.select?o.select(globalThis.salesWorkflow.search):globalThis.salesWorkflow.search; export const useLoaderData=()=>globalThis.salesWorkflow.data; export const useNavigate=()=>async(v)=>{globalThis.salesWorkflow.navigate.push(v)}; export const useRouter=()=>({invalidate:async()=>{globalThis.salesWorkflow.invalidations++}}); export const useRouterState=(o)=>o.select({location:globalThis.salesWorkflow.location}); export const Link=({to,search,params,children,...p})=>createElement('a',{...p,href:to.replace('$visitId',params?.visitId??'')+'?'+new URLSearchParams(search)},children);`
                    : `export function EntrySelect({id,label,value,onChange,options,error}) {return <label>{label}<select id={id} value={value} onChange={e=>onChange(e.target.value)}><option value="">Pilih</option>{options.map(o=><option key={o.value} value={o.value}>{o.label}</option>)}</select>{error&&<span role="alert">{error}</span>}</label>}`,
            })
          );
        },
      },
    ],
  });
  const module = { exports: {} };
  new Function("require", "module", "exports", bundle.outputFiles[0].text)(
    require,
    module,
    module.exports
  );
  return module.exports[name];
}
const dashboardBreadcrumb = await component(
  "../src/app/components/breadcrumb-config.ts",
  "dashboardBreadcrumb"
);
const DashboardBreadcrumbs = await component(
  "../src/app/components/dashboard-breadcrumbs.tsx",
  "DashboardBreadcrumbs"
);
const NewVisitPage = await component(
  "../src/features/visits/pages/new-visit-page.tsx",
  "NewVisitPage"
);
const SchedulesPage = await component(
  "../src/features/visits/pages/schedules-page.tsx",
  "SchedulesPage"
);
const WorkspacePage = await component(
  "../src/features/auth/pages/workspace-page.tsx",
  "WorkspacePage"
);
const VisitsPage = await component(
  "../src/features/visits/pages/visits-page.tsx",
  "VisitsPage"
);
const VisitDetailPage = await component(
  "../src/features/visits/pages/visit-detail-page.tsx",
  "VisitDetailPage"
);
const validateVisitSearch = await component(
  "../src/features/visits/lib/filter-visits.ts",
  "validateVisitSearch"
);
const RupiahInput = await component(
  "../src/features/visits/components/rupiah-input.tsx",
  "RupiahInput"
);
const tick = async (ms = 20) =>
  act(async () => {
    await new Promise((r) => setTimeout(r, ms));
  });
async function mount(Component, props = {}) {
  const container = document.createElement("div");
  document.body.append(container);
  const root = createRoot(container);
  await act(async () => root.render(createElement(Component, props)));
  return {
    container,
    rerender: async () =>
      act(async () => root.render(createElement(Component, props))),
    dispose: async () => {
      await act(async () => root.unmount());
      container.remove();
    },
  };
}
test("central breadcrumb labels cover every dashboard route and enforce role-specific destinations", () => {
  const rows = [
    ["/workspace", "sales_force", undefined, "Dashboard"],
    ["/overview", "admin", undefined, "Dashboard"],
    ["/overview", "supervisor", undefined, "Dashboard"],
    ["/schedules", "sales_force", "Kunjungan", "Jadwal Kunjungan"],
    ["/schedules", "admin", "Kunjungan", "Jadwal Kunjungan"],
    ["/schedules", "supervisor", "Kunjungan", "Jadwal Kunjungan"],
    ["/visits/new", "sales_force", "Kunjungan", "Buat Laporan Kunjungan"],
    ["/visits", "sales_force", "Kunjungan", "Daftar Kunjungan"],
    ["/visits/private-uuid", "sales_force", "Kunjungan", "Detail Kunjungan"],
    ["/outlets", "admin", "Outlet", "Daftar Outlet"],
    ["/outlets/private-uuid/", "supervisor", "Outlet", "Detail Outlet"],
    ["/stock-reports/new", "sales_force", "Stok", "Buat Laporan Stok"],
    [
      "/stock-reports/private-uuid",
      "sales_force",
      "Stok",
      "Detail Laporan Stok",
    ],
    [
      "/directory",
      "sales_force",
      "Stok",
      "Daftar Laporan Stok",
      "stock-reports",
    ],
    ["/directory", "admin", "Sales Force", "Daftar Sales Force", "sales-force"],
    ["/directory", "supervisor", "Produk", "Daftar Produk", "products"],
    ["/users", "admin", "Manajemen Pengguna", "Daftar Pengguna"],
    [
      "/master/sales-force",
      "admin",
      "Manajemen Sales Force",
      "Daftar Sales Force",
    ],
    [
      "/supervisor-assignments",
      "admin",
      "Manajemen Supervisor",
      "Penugasan Supervisor",
    ],
  ];
  for (const [path, role, parent, title, kind] of rows) {
    const page = dashboardBreadcrumb(path, role, kind);
    assert.equal(page?.title, title, path);
    assert.equal(page?.parent?.title, parent, path);
    assert.doesNotMatch(page.title, /private-uuid/);
    if (page.parent)
      assert.ok(
        dashboardBreadcrumb(page.parent.to, role, page.parent.kind),
        `${role} may open ${page.parent.to}`
      );
  }
  for (const role of ["admin", "supervisor", "sales_force"]) {
    for (const path of [
      "/visits",
      "/visits/uuid",
      "/outlets",
      "/outlets/uuid",
      "/stock-reports/uuid",
    ])
      assert.ok(dashboardBreadcrumb(path, role));
  }
  for (const role of ["sales_force", "supervisor"]) {
    for (const path of [
      "/users",
      "/master/sales-force",
      "/supervisor-assignments",
    ])
      assert.equal(dashboardBreadcrumb(path, role), null);
  }
  for (const path of ["/workspace", "/visits/new", "/stock-reports/new"])
    assert.equal(dashboardBreadcrumb(path, "admin"), null);
  assert.equal(dashboardBreadcrumb("/overview", "sales_force"), null);
  assert.equal(
    dashboardBreadcrumb("/directory", "sales_force", "sales-force"),
    null
  );
  assert.equal(dashboardBreadcrumb("/visits/uuid/edit", "admin"), null);
  assert.equal(dashboardBreadcrumb("/login", "admin"), null);
  assert.equal(dashboardBreadcrumb("/visits", undefined), null);
});
test("breadcrumb UI follows navigation, preserves visit filters and links stock details to the authorized list", async () => {
  state.role = "sales_force";
  state.search = {};
  state.location = {
    pathname: "/visits/private-uuid",
    search: { q: "00012", offset: "25" },
  };
  const view = await mount(DashboardBreadcrumbs);
  assert.match(view.container.textContent, /KunjunganDetail Kunjungan/);
  assert.equal(
    view.container.querySelector('[aria-current="page"]').textContent,
    "Detail Kunjungan"
  );
  assert.ok(
    view.container.querySelector('[data-slot="breadcrumb-separator"] svg')
  );
  assert.match(
    view.container.querySelector("a").getAttribute("href"),
    /q=00012/
  );
  assert.doesNotMatch(view.container.textContent, /private-uuid/);
  state.location = {
    pathname: "/stock-reports/another-private-id",
    search: {},
  };
  await view.rerender();
  assert.match(view.container.textContent, /StokDetail Laporan Stok/);
  assert.equal(
    view.container.querySelector("a").getAttribute("href"),
    "/directory?kind=stock-reports"
  );
  state.location = { pathname: "/workspace", search: {} };
  await view.rerender();
  assert.equal(view.container.textContent, "Dashboard");
  assert.equal(view.container.querySelector("a"), null);
  state.location = { pathname: "/users", search: {} };
  await view.rerender();
  assert.equal(view.container.textContent, "");
  await view.dispose();
});

async function input(control, value) {
  assert.ok(control);
  await act(async () => {
    const proto =
      control.tagName === "SELECT"
        ? window.HTMLSelectElement.prototype
        : window.HTMLInputElement.prototype;
    Object.getOwnPropertyDescriptor(proto, "value").set.call(control, value);
    control.dispatchEvent(
      new window.Event(control.tagName === "SELECT" ? "change" : "input", {
        bubbles: true,
      })
    );
  });
}
async function submit(view) {
  await act(async () =>
    view.container
      .querySelector("form")
      .dispatchEvent(
        new window.Event("submit", { bubbles: true, cancelable: true })
      )
  );
}
async function fill(view) {
  for (const element of view.container.querySelectorAll(
    'input[inputmode="numeric"]'
  ))
    await input(element, "0");
  await input(view.container.querySelector("#reportingWeek"), "1");
  for (const id of ["isCvmActive", "isVoiceActive", "isDigitalActive"])
    await input(view.container.querySelector("#" + id), "N");
}
test("dedicated report form validates, retains failed input, retries the same idempotency key and redirects only after persistence", async () => {
  state.search = { outlet: "outlet-a" };
  state.allowed = true;
  state.posts = [];
  state.navigate = [];
  const view = await mount(NewVisitPage);
  await tick(300);
  assert.match(view.container.textContent, /0000123 — Outlet A/);
  assert.doesNotMatch(
    view.container.textContent,
    /produk laporan stok|Tambahkan produk/i
  );
  await submit(view);
  assert.equal(state.posts.length, 0);
  assert.match(view.container.textContent, /Pilih Ya atau Tidak/);
  await fill(view);
  await input(view.container.querySelector("#totalPurchase"), "-1");
  await submit(view);
  assert.equal(state.posts.length, 0);
  await input(view.container.querySelector("#totalPurchase"), "0");
  state.save = async () => {
    throw new Error("network");
  };
  await submit(view);
  assert.match(view.container.textContent, /belum dapat dipastikan/);
  assert.equal(view.container.querySelector("#totalPurchase").value, "0");
  assert.equal(state.navigate.length, 0);
  let confirm;
  state.save = () =>
    new Promise((r) => {
      confirm = r;
    });
  await submit(view);
  assert.equal(
    view.container.querySelector('button[type="submit"]').disabled,
    true
  );
  await submit(view);
  assert.equal(state.posts.length, 2);
  assert.equal(
    state.posts[0].headers["Idempotency-Key"],
    state.posts[1].headers["Idempotency-Key"]
  );
  assert.equal(state.posts[0].body, state.posts[1].body);
  const body = JSON.parse(state.posts[0].body);
  assert.equal(body.outletId, "outlet-a");
  assert.equal(body.totalPurchase, 0);
  assert.equal(body.isCvmActive, false);
  assert.equal(body.salesForceId, undefined);
  assert.equal(body.stockReport, undefined);
  assert.equal(
    body.visitedAt,
    new Date(
      `${view.container.querySelector("#visitedAt").value}:00+07:00`
    ).toISOString()
  );
  await act(async () => confirm({ id: "saved-visit" }));
  await tick();
  assert.equal(state.navigate[0].to, "/visits/$visitId");
  assert.equal(state.navigate[0].params.visitId, "saved-visit");
  assert.equal(state.invalidations, 1);
  await view.dispose();
});
test("demo form previews without POST or a false success", async () => {
  state.search = { outlet: "outlet-a" };
  state.allowed = false;
  state.posts = [];
  state.navigate = [];
  const view = await mount(NewVisitPage);
  await tick(300);
  await fill(view);
  await submit(view);
  assert.match(view.container.textContent, /Demo Mode hanya baca/);
  assert.equal(state.posts.length, 0);
  assert.equal(state.navigate.length, 0);
  await view.dispose();
});
test("schedule actions preserve the opaque outlet key and link completed records to authorized details", async () => {
  state.search = { weekday: "today", q: "", after: "" };
  state.data = {
    today: "2026-11-27",
    weekday: 5,
    next: null,
    items: [
      {
        id: "s1",
        weekday: 5,
        outletId: "outlet-a",
        outletName: "Outlet A",
        outletBusinessId: "0000123",
        applicableDate: "2026-11-27",
        completedVisitId: null,
      },
      {
        id: "s2",
        weekday: 5,
        outletId: "outlet-b",
        outletName: "Outlet B",
        applicableDate: "2026-11-27",
        completedVisitId: "visit-b",
      },
    ],
  };
  const view = await mount(SchedulesPage);
  const links = [...view.container.querySelectorAll("a")];
  assert.ok(
    links.some(
      (a) =>
        a.textContent === "Buat Laporan" &&
        a.getAttribute("href") === "/visits/new?outlet=outlet-a"
    )
  );
  assert.ok(
    links.some(
      (a) =>
        a.textContent === "Lihat Detail" &&
        a.getAttribute("href") === "/visits/visit-b?"
    )
  );
  assert.match(view.container.textContent, /0000123/);
  await view.dispose();
});
test("dashboard renders distinct monthly outlets, current completion progress and all workflow actions", async () => {
  const summary = sampleSummary();
  state.data = { summary, schedules: { items: [], next: null } };
  const view = await mount(WorkspacePage);
  assert.equal(view.container.querySelector("progress").value, 62.5);
  const cards = [...view.container.querySelectorAll('[data-slot="card"]')];
  assert.ok(
    cards.some((c) => /Outlet unik dikunjungi bulan ini18/.test(c.textContent))
  );
  assert.ok(cards.some((c) => /Kunjungan bulan ini24/.test(c.textContent)));
  for (const title of [
    "Buat Laporan Kunjungan",
    "Jadwal Kunjungan",
    "Daftar Kunjungan",
    "Daftar Outlet",
  ])
    assert.match(view.container.textContent, new RegExp(title));
  await view.dispose();
});
test("history retains range filters through pagination and offers a clear reset; legacy detail never fabricates zero", async () => {
  state.search = validateVisitSearch({
    dateFrom: "2026-11-01",
    dateTo: "2026-11-27",
    reportingWeek: "2",
    reportingMonth: "11",
    reportingYear: "2026",
  });
  const visit = {
    id: "legacy",
    outletId: "outlet-a",
    salesForceId: "SF001",
    visitedAt: "2026-11-27T02:00:00Z",
    submissionChannel: "web",
    outlet,
    member: { id: "SF001", name: "Budi" },
    stockReportCount: 0,
    stockReports: [],
  };
  state.data = {
    items: [visit],
    total: 30,
    members: { items: [], total: 0 },
    outlets: { items: [outlet], total: 1 },
  };
  state.navigate = [];
  const history = await mount(VisitsPage);
  assert.equal(
    history.container.querySelector("#dateFrom").value,
    "2026-11-01"
  );
  await act(async () =>
    [...history.container.querySelectorAll("button")]
      .find((b) => b.textContent === "Berikutnya")
      .click()
  );
  const updated = state.navigate.at(-1).search(state.search);
  assert.equal(updated.offset, "25");
  assert.equal(updated.reportingWeek, "2");
  assert.equal(updated.dateTo, "2026-11-27");
  await act(async () =>
    [...history.container.querySelectorAll("button")]
      .find((b) => b.textContent === "Hapus filter")
      .click()
  );
  assert.deepEqual(state.navigate.at(-1).search, {});
  await history.dispose();
  state.data = visit;
  const detail = await mount(VisitDetailPage);
  assert.match(
    detail.container.textContent,
    /belum tersedia pada laporan lama/
  );
  assert.doesNotMatch(detail.container.textContent, /Rp 0/);
  assert.match(detail.container.textContent, /0000123/);
  await detail.dispose();
});
test("Rupiah input formats zero and grouped amounts but does not repair malformed or fractional pastes", async () => {
  let value = "";
  const view = await mount(RupiahInput, {
    id: "money",
    value: "",
    onValueChange: (v) => {
      value = v;
    },
  });
  const control = view.container.querySelector("input");
  await input(control, "0");
  assert.equal(value, "0");
  await input(control, "Rp 1.234.567");
  assert.equal(value, "1.234.567");
  await input(control, "1,5");
  assert.equal(value, "1,5");
  await input(control, "abc100");
  assert.equal(value, "abc100");
  await view.dispose();
});
