import {
  planningIdSchema,
  type VisitOutletOption,
} from "@sales-visit/contracts";
import type { Context } from "hono";

import { businessDatabase } from "./database-context.ts";
import { demoEligibility } from "./demo-auth.ts";
import { visitOutletAssignment } from "./visit-outlet-scope.ts";
import type { WebEnv } from "./web-auth.ts";

export async function visitOutletOptions(c: Context<WebEnv>) {
  const account = c.get("account");
  if (account.role !== "sales_force" || !account.salesForceId)
    return c.json({ error: "Forbidden" }, 403);
  const after = c.req.query("after");
  if (after !== undefined && !planningIdSchema.safeParse(after).success)
    return c.json({ error: "Invalid request" }, 400);
  const demo = !!account.demo;
  const rows = await businessDatabase(c)
    .prepare(`SELECT o.id,o.name,o.business_id AS businessId
    FROM outlets o WHERE o.id > ? AND EXISTS(SELECT 1 FROM users u
      WHERE u.id=? AND u.status='active' AND u.role='sales_force' AND u.sales_force_id=?
        AND (SELECT count(*) FROM users claimant WHERE claimant.sales_force_id=u.sales_force_id)=1
        AND ${demo ? demoEligibility : "EXISTS(SELECT 1 FROM telegram_identities t WHERE t.user_id=u.id)"}
        AND ${visitOutletAssignment("u.sales_force_id", "o.id", demo)})
    ORDER BY o.id COLLATE BINARY LIMIT 101`)
    .bind(after ?? "", account.id, account.salesForceId)
    .all<VisitOutletOption>();
  const items = rows.results.slice(0, 100);
  return c.json({
    items,
    next: rows.results.length > 100 ? items.at(-1)!.id : null,
  });
}
