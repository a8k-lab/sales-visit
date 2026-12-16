import assert from "node:assert/strict";
import { createRequire } from "node:module";
import { test } from "node:test";
import { fileURLToPath } from "node:url";

import { build } from "esbuild";
import { Window } from "happy-dom";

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
  "sessionStorage",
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
  if (path.startsWith("/visits/outlet-options")) {
    state.optionRequests = (state.optionRequests ?? []).concat(path);
    if (state.optionFailure) throw new Error("options unavailable");
    const after = new URL(path, "http://localhost").searchParams.get("after");
    return (
      state.optionPages?.[after ?? "first"] ?? { items: [outlet], next: null }
    );
  }
  if (path === "/visits") {
    state.posts.push(init);
    return state.save();
  }
  if (path === "/auth/demo/accounts")
    return { environment: "local", items: [] };
  if (path.startsWith("/visits/export.xlsx")) {
    state.exports = (state.exports ?? []).concat(path);
    return state.exportSave();
  }
  if (path.startsWith("/outlets?")) return { items: [outlet] };
  if (path.startsWith("/products?"))
    return { items: [{ id: "product", name: "Product" }] };
  if (path === "/stock-reports") {
    state.stockPosts = (state.stockPosts ?? []).concat(init);
    return { id: "saved-stock" };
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
          b.onResolve(
            { filter: /^(?:@\/features\/auth\/session|\.\.\/session)$/ },
            () => ({
              path: "session",
              namespace: "fixture",
            })
          );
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
                  ? `export const useAccount=()=>({role:globalThis.salesWorkflow.role??'sales_force',demo:globalThis.salesWorkflow.demo,name:'Budi',salesForceId:'SF001'}); export const currentAccount=useAccount; export class SessionExpiredError extends Error {} export const roleLabel=(r)=>({admin:'Admin',supervisor:'Supervisor',sales_force:'Sales Force'}[r]); export const api=(...a)=>globalThis.salesWorkflow.api(...a); export const ApiError = globalThis.salesWorkflow.ApiError ??= class extends Error {constructor(status,details){super('API error');this.status=status;this.details=details}};`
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
const DashboardBreadcrumbs = await component(
  "../src/app/components/dashboard-breadcrumbs.tsx",
  "DashboardBreadcrumbs"
);
const NewVisitPage = await component(
  "../src/features/visits/pages/new-visit-page.tsx",
  "NewVisitPage"
);
const StockEntryPage = await component(
  "../src/features/stock-reports/pages/stock-entry-page.tsx",
  "StockEntryPage"
);
const SchedulesPage = await component(
  "../src/features/visits/pages/schedules-page.tsx",
  "SchedulesPage"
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

test("breadcrumb UI follows navigation, preserves visit filters and links stock details to the authorized list", async () => {
  state.role = "sales_force";
  state.search = {};
  state.location = {
    pathname: "/visits/private-uuid",
    search: { q: "00012", offset: "25" },
  };
  const view = await mount(DashboardBreadcrumbs);
  const list = new URL(view.container.querySelector("a").href);
  assert.equal(list.pathname, "/visits");
  assert.equal(list.searchParams.get("q"), "00012");
  assert.equal(list.searchParams.get("offset"), "25");
  assert.doesNotMatch(view.container.textContent, /private-uuid/);
  state.location = {
    pathname: "/stock-reports/another-private-id",
    search: {},
  };
  await view.rerender();
  assert.equal(
    view.container.querySelector("a").getAttribute("href"),
    "/directory?kind=stock-reports"
  );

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
  assert.equal(view.container.querySelector("#outlet").value, "outlet-a");
  await submit(view);
  assert.equal(state.posts.length, 0);
  await fill(view);
  await input(view.container.querySelector("#totalPurchase"), "-1");
  await submit(view);
  assert.equal(state.posts.length, 0);
  await input(view.container.querySelector("#totalPurchase"), "0");
  state.save = async () => {
    throw new Error("network");
  };
  await submit(view);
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
test("assigned outlet selector loads every page, keeps string IDs and refuses unauthorized schedule preselection", async () => {
  state.allowed = true;
  state.posts = [];
  state.optionRequests = [];
  const many = Array.from({ length: 125 }, (_, i) => ({
    id: String(i + 1).padStart(5, "0"),
    businessId: String(i + 1).padStart(7, "0"),
    name: `Outlet ${i + 1}`,
  }));
  state.optionPages = {
    first: { items: many.slice(0, 100), next: "00100" },
    "00100": { items: [many[99], ...many.slice(100)], next: null },
  };
  state.search = { outlet: "00125" };
  const view = await mount(NewVisitPage);
  await tick();
  const select = view.container.querySelector("#outlet");
  assert.equal(select.options.length, 126); // placeholder + 125 unique options
  assert.equal(select.value, "00125");
  assert.deepEqual(state.optionRequests, [
    "/visits/outlet-options",
    "/visits/outlet-options?after=00100",
  ]);
  state.search = { outlet: "exclusive-to-another-sf" };
  await view.rerender();
  await tick();
  assert.equal(select.value, "");
  assert.equal(
    view.container.querySelector('button[type="submit"]').disabled,
    true
  );
  await submit(view);
  assert.equal(state.posts.length, 0);
  await view.dispose();
  state.optionPages = undefined;
});

test("outlet selection can recover from a failed load and blocks submission after assignment is revoked", async () => {
  state.allowed = true;
  state.search = { outlet: "outlet-a" };
  state.optionFailure = true;
  const failed = await mount(NewVisitPage);
  await tick();
  assert.equal(
    failed.container.querySelector('button[type="submit"]').disabled,
    true
  );
  state.optionFailure = false;
  await act(async () =>
    failed.container.querySelector('form button[type="button"]').click()
  );
  assert.equal(failed.container.querySelector("#outlet").value, "outlet-a");
  state.posts = [];
  await fill(failed);
  state.save = async () => {
    state.optionPages = { first: { items: [], next: null } };
    throw new state.ApiError(404);
  };
  await submit(failed);
  await tick();
  assert.equal(state.posts.length, 1);
  assert.equal(failed.container.querySelector("#outlet").value, "");
  assert.equal(failed.container.querySelector("#totalPurchase").value, "0");
  assert.equal(
    failed.container.querySelector('button[type="submit"]').disabled,
    true
  );
  await failed.dispose();
  state.optionPages = undefined;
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
  assert.equal(state.posts.length, 0);
  assert.equal(state.navigate.length, 0);
  await view.dispose();
});
test("Stock Report creation keeps its linked Visit optional and invalidates dashboard/history data automatically", async () => {
  state.allowed = true;
  state.stockPosts = [];
  const before = state.invalidations;
  const view = await mount(StockEntryPage);
  await tick(300);
  await input(view.container.querySelector("#stock-outlet"), "outlet-a");
  await act(async () =>
    [...view.container.querySelectorAll("button")]
      .find((b) => /Tambah produk/.test(b.textContent))
      .click()
  );
  await input(
    view.container.querySelector('select[id^="product-"]'),
    "product"
  );
  await input(view.container.querySelector('input[id^="quantity-"]'), "0");
  await submit(view);
  assert.equal(state.stockPosts.length, 1);
  assert.equal(JSON.parse(state.stockPosts[0].body).visitId, undefined);
  assert.equal(state.invalidations, before + 1);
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
    links.some((a) => a.getAttribute("href") === "/visits/new?outlet=outlet-a")
  );
  assert.ok(links.some((a) => a.getAttribute("href") === "/visits/visit-b?"));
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
      .find((b) => b.textContent === "Reset filter")
      .click()
  );
  assert.deepEqual(state.navigate.at(-1).search, {});
  await history.dispose();
  state.data = visit;
  const detail = await mount(VisitDetailPage);
  assert.doesNotMatch(detail.container.textContent, /Rp\s*0\b/i);
  await detail.dispose();
});

test("Excel export preserves all active filters, excludes pagination, prevents concurrent requests and handles errors/empty results", async () => {
  state.role = "sales_force";
  state.demo = { environment: "local", writable: false };
  state.exports = [];
  state.navigate = [];
  state.search = validateVisitSearch({
    q: "Rupiah",
    member: "SF001",
    outlet: "outlet-a",
    channel: "web",
    stock: "with",
    date: "2026-11-11",
    dateFrom: "2026-11-01",
    dateTo: "2026-11-30",
    reportingWeek: "2",
    reportingMonth: "11",
    reportingYear: "2026",
    offset: "25",
  });
  state.data = {
    items: [],
    total: 30,
    members: { items: [{ id: "SF001", name: "Budi" }], total: 1 },
    outlets: { items: [outlet], total: 1 },
  };
  let release;
  state.exportSave = () =>
    new Promise((resolve) => {
      release = resolve;
    });
  const oldCreate = URL.createObjectURL,
    oldClick = window.HTMLAnchorElement.prototype.click;
  const downloads = [];
  URL.createObjectURL = () => "blob:export-test";
  window.HTMLAnchorElement.prototype.click = function () {
    downloads.push(this.download);
  };
  const view = await mount(VisitsPage);
  const button = () => view.container.querySelector("button[aria-busy]");
  await act(async () => button().click());
  assert.equal(button().disabled, true);
  await act(async () => button().click());
  assert.equal(state.exports.length, 1);
  const query = new URL(state.exports[0], "https://example.test").searchParams;
  assert.equal(query.get("offset"), null);
  assert.equal(query.get("limit"), null);
  assert.equal(query.get("view"), null);
  for (const [key, value] of Object.entries({
    q: "Rupiah",
    salesForceId: "SF001",
    outletId: "outlet-a",
    channel: "web",
    stock: "with",
    date: "2026-11-11",
    dateFrom: "2026-11-01",
    dateTo: "2026-11-30",
    reportingWeek: "2",
    reportingMonth: "11",
    reportingYear: "2026",
  }))
    assert.equal(query.get(key), value);
  await act(async () =>
    release({
      blob: new Blob(["synthetic fixture"], {
        type: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
      }),
      filename: "laporan-kunjungan-2026-11.xlsx",
    })
  );
  await tick();
  assert.deepEqual(downloads, ["laporan-kunjungan-2026-11.xlsx"]);
  assert.equal(state.navigate.length, 0);
  state.exportSave = async () => {
    throw new state.ApiError(413);
  };
  await act(async () => button().click());
  await tick();
  assert.equal(downloads.length, 1);
  assert.equal(button().disabled, false);
  const count = state.exports.length;
  state.data = { ...state.data, total: 0 };
  await view.rerender();
  await act(async () => button().click());
  assert.equal(state.exports.length, count);
  await view.dispose();
  URL.createObjectURL = oldCreate;
  window.HTMLAnchorElement.prototype.click = oldClick;
  state.demo = undefined;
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
