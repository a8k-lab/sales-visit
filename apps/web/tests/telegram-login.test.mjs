import assert from "node:assert/strict";
import { createRequire } from "node:module";
import { test } from "node:test";
import { fileURLToPath } from "node:url";

import { build } from "esbuild";
import { Window } from "happy-dom";

const window = new Window({ url: "https://dashboard.example/login" });
for (const key of [
  "window",
  "document",
  "location",
  "sessionStorage",
  "HTMLElement",
  "Element",
  "Node",
  "Event",
  "MouseEvent",
  "MutationObserver",
  "ResizeObserver",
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
const { createElement, act, StrictMode } = await import("react");
const { createRoot } = await import("react-dom/client");
const fixture = { api: null, finishLogin: null, auth: null };
globalThis.telegramLoginFixture = fixture;
window.Telegram = {
  Login: { auth: (...args) => fixture.auth(...args), close() {} },
};
const bundled = await build({
  entryPoints: [
    fileURLToPath(
      new URL("../src/features/auth/components/login-form.tsx", import.meta.url)
    ),
  ],
  bundle: true,
  write: false,
  format: "cjs",
  platform: "node",
  jsx: "automatic",
  external: ["react", "react/*", "react-dom", "react-dom/*"],
  tsconfig: fileURLToPath(new URL("../tsconfig.app.json", import.meta.url)),
  plugins: [
    {
      name: "auth-boundary",
      setup(builder) {
        builder.onResolve({ filter: /^\.\.\/session$/ }, () => ({
          path: "session",
          namespace: "fixture",
        }));
        builder.onResolve({ filter: /^\.\/demo-login$/ }, () => ({
          path: "demo",
          namespace: "fixture",
        }));
        builder.onLoad({ filter: /.*/, namespace: "fixture" }, ({ path }) => ({
          contents:
            path === "demo"
              ? "export const DemoLogin = () => null;"
              : `
        export const api = (...args) => globalThis.telegramLoginFixture.api(...args);
        export const finishLogin = (...args) => globalThis.telegramLoginFixture.finishLogin(...args);
        export const finishDemoLogin = async () => {};
        export const restoreSession = async () => null;
        export const currentAccount = () => null;
        export const safeReturn = () => '/dashboard';`,
          loader: "js",
        }));
      },
    },
  ],
});
const module = { exports: {} };
new Function("require", "module", "exports", bundled.outputFiles[0].text)(
  createRequire(import.meta.url),
  module,
  module.exports
);
const { LoginForm } = module.exports;
const tick = async (delay = 10) =>
  act(async () => {
    await new Promise((resolve) => setTimeout(resolve, delay));
  });
const button = (container) => container.querySelector("button");
const mount = async (t) => {
  const container = document.createElement("div");
  document.body.append(container);
  const root = createRoot(container);
  await act(async () =>
    root.render(createElement(StrictMode, null, createElement(LoginForm)))
  );
  let disposed = false;
  const dispose = async () => {
    if (disposed) return;
    disposed = true;
    await act(async () => root.unmount());
    container.remove();
  };
  t.after(dispose);
  return { container, dispose };
};
const challenge = (index = 1, expiresAt = Date.now() + 180000) => ({
  challenge: String(index).repeat(64),
  nonce: String(index).repeat(64),
  expiresAt,
});

test("mount prepares once under Strict Mode; only an explicit click opens Telegram synchronously", async (t) => {
  let calls = 0,
    release,
    opens = 0,
    callback;
  fixture.api = async (path) => {
    if (path === "/auth/config") return { clientId: 123456 };
    calls++;
    return new Promise((resolve) => {
      release = resolve;
    });
  };
  fixture.auth = (options, cb) => {
    opens++;
    callback = cb;
    assert.equal(options.nonce, "1".repeat(64));
  };
  const { container } = await mount(t);
  assert.equal(calls, 1);
  assert.equal(button(container).disabled, true);
  assert.equal(button(container).textContent, "Memuat…");
  assert.ok(!container.textContent.includes("Siapkan Login Telegram"));
  assert.equal(opens, 0);
  await act(async () => release(challenge()));
  assert.equal(button(container).textContent, "Masuk dengan Telegram");
  assert.equal(button(container).disabled, false);
  await act(async () => {
    button(container).click();
    button(container).click();
    assert.equal(opens, 1);
  });
  let finishes = 0;
  fixture.finishLogin = async (token, id) => {
    finishes++;
    assert.equal(token, "verified-by-server-later");
    assert.equal(id, "1".repeat(64));
    throw new Error("synthetic rejection");
  };
  await act(async () => {
    callback({ id_token: "verified-by-server-later" });
    callback({ id_token: "duplicate" });
  });
  assert.equal(finishes, 1);
  assert.equal(calls, 2, "a failed callback obtains a new challenge");
  assert.ok(
    container.textContent.includes("Tidak bisa masuk atau sesi berakhir")
  );
});

test("initialization failure recovers through the primary interaction without the old preparation button", async (t) => {
  let calls = 0;
  fixture.api = async (path) => {
    if (path === "/auth/config") return { clientId: 123456 };
    if (++calls === 1) throw new Error("offline");
    return challenge(2);
  };
  fixture.auth = () => assert.fail("must not open automatically");
  const { container } = await mount(t);
  await tick();
  assert.ok(container.textContent.includes("Belum bisa masuk"));
  assert.equal(button(container).textContent, "Masuk dengan Telegram");
  assert.ok(!container.textContent.includes("Siapkan Login Telegram"));
  await act(async () => button(container).click());
  assert.equal(calls, 2);
  assert.equal(button(container).disabled, false);
});

test("expired preparation is rejected, and a remount does not reuse a settled challenge", async (t) => {
  let calls = 0;
  fixture.api = async (path) =>
    path === "/auth/config"
      ? { clientId: 123456 }
      : challenge(++calls, calls === 1 ? Date.now() - 1 : Date.now() + 180000);
  fixture.auth = () => assert.fail("must not open automatically");
  const first = await mount(t);
  await tick();
  assert.ok(first.container.textContent.includes("Belum bisa masuk"));
  await act(async () => button(first.container).click());
  assert.equal(calls, 2);
  // Test an actual fresh mount as the equivalent of a page reload. Unmount
  // cleanup must invalidate outstanding callbacks and the authorization state.
  await first.dispose();
  const second = await mount(t);
  await tick();
  assert.equal(calls, 3);
  assert.equal(button(second.container).textContent, "Masuk dengan Telegram");
});

test("near-expiry preparation refreshes in the background without opening Telegram", async (t) => {
  let calls = 0;
  fixture.api = async (path) =>
    path === "/auth/config"
      ? { clientId: 123456 }
      : challenge(++calls, Date.now() + (calls === 1 ? 5100 : 180000));
  fixture.auth = () => assert.fail("must not open automatically");
  const { container } = await mount(t);
  await tick(200);
  assert.equal(calls, 2);
  assert.equal(button(container).disabled, false);
});
