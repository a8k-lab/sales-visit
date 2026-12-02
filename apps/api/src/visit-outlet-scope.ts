import { dedicatedDemoSql } from "./database-context.ts";

// Trusted SQL expressions only, never request input. An Outlet is handled by an
// SF when any weekday has a current schedule. History alone grants no authority.
// All three ownership markers must agree; mixed demo/real relationships fail shut.
export function visitOutletAssignment(
  salesForce: string,
  outlet: string,
  demo: boolean
) {
  const mode = demo ? 1 : 0;
  return `EXISTS(SELECT 1 FROM visit_schedules visit_assignment
    JOIN sales_force visit_owner ON visit_owner.id=visit_assignment.sales_force_id
    JOIN outlets visit_outlet ON visit_outlet.id=visit_assignment.outlet_id
    WHERE visit_assignment.sales_force_id=${salesForce}
      AND visit_assignment.outlet_id=${outlet}
      AND (${dedicatedDemoSql} OR (visit_assignment.demo_only=${mode}
      AND visit_owner.demo_only=${mode} AND visit_outlet.demo_only=${mode})))`;
}
