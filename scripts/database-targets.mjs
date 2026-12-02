import { spawnSync } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

import { parse } from "jsonc-parser";

import {
  createRefreshApi,
  parseD1Response,
} from "./demo-refresh-execution.mjs";
import { sqlMetrics } from "./demo-refresh-preflight.mjs";

export const realTarget = Object.freeze({
  binding: "DB",
  name: "sales-visit-dev",
  id: "66aadb98-21f9-413e-8646-7347555b2268",
});
export const demoName = "sales-visit-demo";
export const reservedId = "c4af99fa-e52e-4329-b04e-5d92598c63da";
export const localDemoId = "00000000-0000-4000-8000-000000000002";
export const root = new URL("../", import.meta.url);
export const readConfig = (target = "dev") =>
  parse(
    readFileSync(new URL(`apps/api/wrangler.${target}.jsonc`, root), "utf8")
  );
export function validateDatabasePair(
  config,
  { local = false, allowUnprovisioned = false } = {}
) {
  const real = config.d1_databases?.find((d) => d.binding === "DB"),
    demo = config.d1_databases?.find((d) => d.binding === "DEMO_DB");
  if (
    config.name !== "sales-visit-api-dev" ||
    config.d1_databases?.length !== 2 ||
    config.env ||
    !real ||
    !demo ||
    real.database_name !== realTarget.name ||
    real.database_id !== realTarget.id ||
    demo.database_name !== demoName ||
    [real, demo].some(
      (d) =>
        d.migrations_dir !== "../../packages/db/migrations" ||
        Object.keys(d).length !== 4
    ) ||
    String(demo.database_id).toLowerCase() === real.database_id.toLowerCase() ||
    String(demo.database_id).toLowerCase() === reservedId ||
    config.vars?.ACCOUNT_REALM_MODE !== "dual-d1" ||
    config.vars?.APP_ENV !== (local ? "local" : "staging")
  )
    throw new Error("Unapproved active real/demo database configuration");
  const id = demo.database_id;
  if (
    local
      ? id !== localDemoId
      : !/^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i.test(id ?? "") ||
        id.startsWith("00000000-")
  ) {
    if (!(allowUnprovisioned && !local && id === "<DEMO_DATABASE_UUID>"))
      throw new Error(
        "Owner-provided sales-visit-demo UUID required; remote operations are blocked"
      );
  }
  return { real, demo };
}
export function rejectOverrides(env) {
  for (const key of [
    "WRANGLER_ENV",
    "WRANGLER_API_ENVIRONMENT",
    "WRANGLER_CONFIG",
    "WRANGLER_CI_OVERRIDE_NAME",
    "CLOUDFLARE_API_BASE_URL",
    "CF_API_BASE_URL",
    "CF_ACCOUNT_ID",
    "CF_API_KEY",
    "CLOUDFLARE_API_KEY",
  ])
    if (env[key]) throw new Error("Environment target overrides are forbidden");
}
// Target selection is fixed by the command, not forwarded CLI arguments. All
// remote reads/writes attest actual Cloudflare UUID AND name before SQL dispatch.
export async function databaseExecutor(
  target,
  binding,
  { env = process.env, spawn = spawnSync, inspect } = {}
) {
  if (
    !["local", "dev"].includes(target) ||
    !["DB", "DEMO_DB"].includes(binding)
  )
    throw new Error("Invalid explicit database target");
  rejectOverrides(env);
  const config = readConfig(target),
    pair = validateDatabasePair(config, { local: target === "local" }),
    db = binding === "DB" ? pair.real : pair.demo;
  const fingerprint = JSON.stringify(config);
  let api;
  if (target === "dev") {
    api =
      inspect ??
      createRefreshApi(env.CLOUDFLARE_ACCOUNT_ID, env.CLOUDFLARE_API_TOKEN);
    if ((await api("")).id !== env.CLOUDFLARE_ACCOUNT_ID)
      throw new Error("Cloudflare account mismatch");
    const actual = await api(`/d1/database/${db.database_id}`);
    if (actual.uuid !== db.database_id || actual.name !== db.database_name)
      throw new Error("Remote D1 identity mismatch");
  }
  return async (sql, write = false) => {
    sqlMetrics(sql);
    if (JSON.stringify(readConfig(target)) !== fingerprint)
      throw new Error("Configuration changed after target verification");
    if (api && !write) {
      const response = await api(`/d1/database/${db.database_id}/query`, {
        sql,
      });
      if (!Array.isArray(response) || response.some((r) => r.success !== true))
        throw new Error("D1 query did not return a verified result");
      return response;
    }
    const dir = mkdtempSync(join(tmpdir(), "sales-visit-d1-"));
    try {
      const file = join(dir, "query.sql"),
        empty = join(dir, "empty.env");
      writeFileSync(file, sql);
      writeFileSync(empty, "");
      const result = spawn(
        process.execPath,
        [
          fileURLToPath(
            new URL("apps/api/node_modules/wrangler/bin/wrangler.js", root)
          ),
          "d1",
          "execute",
          binding,
          target === "dev" ? "--remote" : "--local",
          "--config",
          `wrangler.${target}.jsonc`,
          "--env-file",
          empty,
          "--json",
          "--file",
          file,
        ],
        {
          cwd: fileURLToPath(new URL("apps/api/", root)),
          encoding: "utf8",
          env: {
            PATH: env.PATH,
            HOME: env.HOME,
            USERPROFILE: env.USERPROFILE,
            SystemRoot: env.SystemRoot,
            PNPM_HOME: env.PNPM_HOME,
            ...(target === "dev"
              ? {
                  CLOUDFLARE_ACCOUNT_ID: env.CLOUDFLARE_ACCOUNT_ID,
                  CLOUDFLARE_API_TOKEN: env.CLOUDFLARE_API_TOKEN,
                }
              : {}),
            WRANGLER_SEND_METRICS: "false",
          },
          maxBuffer: 32 * 1024 * 1024,
          timeout: 180000,
        }
      );
      if (result.error || result.status !== 0)
        throw new Error(
          write
            ? "D1 write outcome is unknown; verify canonical state before retry (SQL/output withheld)"
            : "D1 read failed (SQL/output withheld)"
        );
      return parseD1Response(result.stdout, "maintenance.receipt", write);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  };
}
