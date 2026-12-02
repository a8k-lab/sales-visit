import { pathToFileURL } from "node:url";

import {
  databaseExecutor,
  readConfig,
  validateDatabasePair,
  realTarget,
} from "./database-targets.mjs";
import {
  snapshot,
  planTransfer,
  verifyTransfer,
  verifyBackup,
  fingerprint,
  transferTables,
  recordKey,
  literal,
  stages,
  parseMaintenanceArgs,
} from "./demo-transfer.mjs";

export async function cleanup({
  target = "dev",
  apply = false,
  confirm,
  backupManifest,
  sourceRun,
  destinationRun,
  output = console.log,
} = {}) {
  const pair = validateDatabasePair(readConfig(target), {
    local: target === "local",
  });
  const from = sourceRun ?? (await databaseExecutor(target, "DB")),
    to = destinationRun ?? (await databaseExecutor(target, "DEMO_DB"));
  const before = await snapshot(from),
    destination = await snapshot(to),
    plan = planTransfer(before, destination);
  // Independent fresh verification, not a stale success flag or ID-prefix rule.
  verifyTransfer(
    plan,
    destination,
    (await to("SELECT * FROM maintenance_archive;"))[0].results
  );
  if ((await to("PRAGMA foreign_key_check;"))[0].results.length)
    throw new Error("Transfer FK verification required before cleanup");
  const order = transferTables
    .toReversed()
    .filter((table) => table !== "products");
  const planned = Object.fromEntries(
    order.map((table) => [
      table,
      plan.selected[table].filter(
        (row) => table !== "demo_fixture_state" || row.table_name !== "products"
      ),
    ])
  );
  // Archived applicable source audits must also be removed before restrictive
  // User FKs permit deletion. Every one has just been verified in DEMO_DB.
  for (const archived of plan.archives)
    if (planned[archived.table_name])
      planned[archived.table_name].push(JSON.parse(archived.record_json));
  const users =
    plan.selected.users.map((r) => literal(r.id)).join(",") || "NULL";
  const sessions = (
    await from(
      `SELECT user_id,demo_mode FROM web_sessions WHERE user_id IN (${users});`
    )
  )[0].results;
  if (sessions.some((s) => s.demo_mode !== 1))
    throw new Error(
      "Ambiguous real credential references a legacy demo user; cleanup refused"
    );
  output(
    `Verified cleanup source: ${realTarget.name}; products and shared product provenance are preserved.`
  );
  output(
    JSON.stringify(Object.fromEntries(order.map((t) => [t, planned[t].length])))
  );
  if (!apply) return { plan, planned };
  if (confirm !== "cleanup-legacy-demo:sales-visit-dev")
    throw new Error(
      "Cleanup requires --confirm=cleanup-legacy-demo:sales-visit-dev"
    );
  verifyBackup(backupManifest, plan.sourceFingerprint, pair);
  if (fingerprint(await snapshot(from)) !== plan.sourceFingerprint)
    throw new Error("Source changed; cleanup refused");
  await from(
    `DELETE FROM web_sessions WHERE demo_mode=1 AND user_id IN (${users}); DELETE FROM telegram_demo_sessions WHERE user_id IN (${users});`,
    true
  );
  for (const table of order)
    for (const stage of stages(planned[table])) {
      const sql = stage
        .map((row) => {
          const where = Object.entries(row)
            .map(([column, value]) => `"${column}" IS ${literal(value)}`)
            .join(" AND ");
          return `DELETE FROM "${table}" WHERE ${where};`;
        })
        .join("\n");
      await from(sql, true);
    }
  const after = await snapshot(from);
  for (const table of transferTables) {
    const removed = new Set(
      (planned[table] ?? []).map((r) => recordKey(table, r))
    );
    const expected = before[table].filter(
      (r) => !removed.has(recordKey(table, r))
    );
    if (
      fingerprint({ [table]: after[table] }) !==
      fingerprint({ [table]: expected })
    )
      throw new Error(
        `Cleanup verification failed: ${table}; stop and use the approved recovery plan`
      );
  }
  if ((await from("PRAGMA foreign_key_check;"))[0].results.length)
    throw new Error("Source FK verification failed");
  output(
    "Cleanup verified; all unrelated source business rows remain unchanged. Compatibility filters remain enabled."
  );
  return { plan, planned };
}
if (
  process.argv[1] &&
  import.meta.url === pathToFileURL(process.argv[1]).href
) {
  try {
    const args = parseMaintenanceArgs(process.argv.slice(2));
    if (args.verifyOnly)
      throw new Error("Use transfer --verify-only before cleanup");
    await cleanup(args);
  } catch (error) {
    console.error(error.message);
    process.exitCode = 1;
  }
}
