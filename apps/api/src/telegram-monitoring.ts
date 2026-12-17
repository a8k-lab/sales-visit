import type { BotActor } from "@sales-visit/contracts";

import { dedicatedDemoSql } from "./database-context.ts";
import { planningBatch, type PlanningStatement } from "./planning-access.ts";
import { businessClock } from "./summary.ts";
import { matchesTarget } from "./web-schedule-table.ts";
export function datedClock(date?: string) {
  if (date) {
    if (
      !/^\d{4}-\d{2}-\d{2}$/.test(date) ||
      !Number.isFinite(Date.parse(date + "T12:00:00+07:00")) ||
      new Date(date + "T12:00:00+07:00").toISOString().slice(0, 10) !== date
    )
      throw Error("Tanggal tidak valid.");
  }
  return businessClock(
    date ? Date.parse(date + "T12:00:00+07:00") : Date.now()
  );
}
/** Each query places its live guard before its own parameters. The same serialized
 * batch checks authorization and returns data; a preflight alone is insufficient. */
export async function telegramBatch(
  db: D1Database,
  actor: BotActor,
  pin: string,
  values: (string | number | null)[],
  queries: (guard: string) => PlanningStatement[],
  demo: boolean
) {
  const result = await planningBatch(
    db,
    actor,
    "catalog",
    (guard) => [
      { sql: `SELECT 1 WHERE ${guard} AND ${pin}`, values },
      ...queries(`(${guard} AND ${pin})`).map((q) => ({
        sql: q.sql,
        values: [...values, ...(q.values ?? [])],
      })),
    ],
    demo
  );
  if (!result.ok || !result.data[0]?.results.length)
    throw Error("Akun atau sesi berubah. Buka /start kembali.");
  return result.data.slice(1) as D1Result<Record<string, unknown>>[];
}
export async function telegramMonitoring(
  db: D1Database,
  actor: BotActor,
  pin: string,
  pinValues: (string | number | null)[],
  params: Record<string, string>,
  demo: boolean,
  team = false
) {
  const clock = datedClock(params.date),
    offset = Number(params.offset ?? 0);
  if (!Number.isSafeInteger(offset) || offset < 0 || offset > 100000)
    throw Error("Halaman tidak valid.");
  const week = params.all === "true",
    start = week ? clock.start - (clock.weekday - 1) * 86400000 : clock.start,
    end = start + (week ? 7 : 1) * 86400000;
  const days = Array.from({ length: week ? 7 : 1 }, (_, i) => [
    start + i * 86400000,
    week ? i + 1 : clock.weekday,
  ]);
  const cte = (
    guard: string
  ) => `,members AS(SELECT sf.id,sf.name FROM sales_force sf WHERE ${guard} AND (${dedicatedDemoSql} OR sf.demo_only=0) AND ((SELECT role FROM actor) IN ('owner','admin') OR ((SELECT role FROM actor)='sales_force' AND sf.id=(SELECT salesForceId FROM actor)) OR EXISTS(SELECT 1 FROM sales_force_supervisors a WHERE a.sales_force_id=sf.id AND a.supervisor_user_id=(SELECT userId FROM actor) AND (SELECT role FROM actor)='supervisor')) AND (?='' OR sf.id=?) AND instr(lower(sf.id||' '||sf.name),lower(?))>0),calendar(dayStart,weekday) AS(VALUES ${days.map(() => "(?,?)").join(",")}),targets AS(
 SELECT s.id,s.sales_force_id salesForceId,s.outlet_id outletId,c.dayStart,c.weekday,o.name outletName,o.business_id businessId,o.no_rs noRs,m.name salesForceName FROM visit_schedules s JOIN members m ON m.id=s.sales_force_id JOIN outlets o ON o.id=s.outlet_id JOIN calendar c ON c.weekday=s.weekday WHERE (${dedicatedDemoSql} OR (s.demo_only=0 AND o.demo_only=0))
 ),dated AS(SELECT t.*,(SELECT v.id FROM visits v WHERE ${matchesTarget} ORDER BY v.visited_at DESC,v.id LIMIT 1) visitId FROM targets t)`;
  const bindings = [
    params.salesForceId ?? "",
    params.salesForceId ?? "",
    params.q ?? "",
    ...days.flat(),
  ];
  const result = await telegramBatch(
    db,
    actor,
    pin,
    pinValues,
    (guard) => [
      {
        sql: `${cte(guard)} SELECT count(*) target,coalesce(sum(visitId IS NOT NULL),0) completed,(SELECT count(*) FROM members) members,(SELECT count(*) FROM members m WHERE EXISTS(SELECT 1 FROM users u WHERE u.sales_force_id=m.id AND u.status='active' AND u.role='sales_force')) activeMembers,
 (SELECT count(*) FROM visits v JOIN members m ON m.id=v.sales_force_id JOIN outlets o ON o.id=v.outlet_id WHERE v.visited_at>=? AND v.visited_at<? AND (${dedicatedDemoSql} OR o.demo_only=0)) visits,
 (SELECT count(*) FROM visits v JOIN members m ON m.id=v.sales_force_id JOIN outlets o ON o.id=v.outlet_id WHERE v.visited_at>=? AND v.visited_at<? AND (${dedicatedDemoSql} OR o.demo_only=0) AND NOT EXISTS(SELECT 1 FROM targets t WHERE ${matchesTarget})) unscheduled FROM dated`,
        values: [...bindings, start, end, start, end],
      },
      team
        ? {
            sql: `${cte(guard)} SELECT m.id,m.name,count(d.id) target,coalesce(sum(d.visitId IS NOT NULL),0) completed FROM members m LEFT JOIN dated d ON d.salesForceId=m.id GROUP BY m.id ORDER BY m.name COLLATE NOCASE,m.id LIMIT 11 OFFSET ?`,
            values: [...bindings, offset],
          }
        : {
            sql: `${cte(guard)} SELECT * FROM dated WHERE (?<>1 OR visitId IS NULL) ORDER BY dayStart,salesForceName COLLATE NOCASE,outletName COLLATE NOCASE,id LIMIT 11 OFFSET ?`,
            values: [...bindings, params.pending === "true" ? 1 : 0, offset],
          },
    ],
    demo
  );
  const rows = result[1]!.results,
    totals = result[0]!.results[0]!;
  return {
    date: clock.today,
    weekday: clock.weekday,
    dateFrom: new Date(start + 7 * 3600000).toISOString().slice(0, 10),
    dateTo: new Date(end - 86400000 + 7 * 3600000).toISOString().slice(0, 10),
    target: Number(totals.target),
    completed: Number(totals.completed),
    members: Number(totals.members),
    activeMembers: Number(totals.activeMembers),
    visits: Number(totals.visits),
    unscheduled: Number(totals.unscheduled),
    items: rows.slice(0, 10),
    next: rows.length > 10 ? offset + 10 : null,
  };
}
