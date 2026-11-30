import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";

import { parse } from "jsonc-parser";

import { validateDevSandbox } from "./dev-sandbox-config.mjs";

const read = (path) =>
  parse(readFileSync(new URL(`../${path}`, import.meta.url), "utf8"));
const fixtures = () => [
  read("apps/api/wrangler.dev.jsonc"),
  read("apps/bot/wrangler.dev.jsonc"),
  read("apps/web/wrangler.dev.jsonc"),
  read("apps/api/wrangler.jsonc"),
];
test("development sandbox pins the isolated D1 and bot service target", () => {
  assert.doesNotThrow(() => validateDevSandbox(...fixtures()));
  const readOnly = fixtures();
  readOnly[0].vars.DEMO_WRITE_ENABLED = "false";
  assert.doesNotThrow(() => validateDevSandbox(...readOnly));
  for (const mutate of [
    ([a]) => {
      delete a.vars.DEMO_WRITE_ENABLED;
    },
    ([a]) => {
      a.vars.DEMO_WRITE_ENABLED = "TRUE";
    },
    ([a]) => {
      a.vars.APP_ENV = "production";
    },
    ([a, , , p]) => {
      a.d1_databases[0].database_id = p.d1_databases[0].database_id;
    },
    ([, b]) => {
      b.services[0].service = "sales-visit-api";
    },
    ([a, , , p]) => {
      a.d1_databases[0].preview_database_id = p.d1_databases[0].database_id;
    },
    ([a]) => {
      a.services = [{ binding: "DB", service: "production" }];
    },
    ([a]) => {
      a.env = { production: {} };
    },
    ([, , w]) => {
      w.d1_databases = [{}];
    },
  ]) {
    const config = fixtures();
    mutate(config);
    assert.throws(() => validateDevSandbox(...config), /not approved/);
  }
});
