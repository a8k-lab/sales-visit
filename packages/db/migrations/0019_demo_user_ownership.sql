-- Explicit ownership separate from fixture fingerprints: no business rows or
-- provenance receipts are changed. No classification based solely on ID prefixes.
CREATE TABLE demo_user_ownership (
  user_id text PRIMARY KEY NOT NULL REFERENCES users(id) ON DELETE RESTRICT,
  sandbox_identity text UNIQUE,
  created_at integer NOT NULL DEFAULT (unixepoch() * 1000)
);
INSERT INTO demo_user_ownership(user_id)
SELECT u.id FROM users u WHERE NOT EXISTS(SELECT 1 FROM telegram_identities t WHERE t.user_id=u.id)
AND (
  EXISTS(SELECT 1 FROM sales_force sf WHERE sf.id=u.sales_force_id AND sf.demo_only=1)
  OR (u.sales_force_id IS NULL AND u.status='active' AND u.created_at=1793664000000 AND u.updated_at=1793664000000 AND EXISTS(
    SELECT 1 FROM json_each('[ ["demo-admin-01","Budi Santoso","admin"], ["demo-admin-02","Rina Handayani","admin"], ["demo-supervisor-01","Agus Setiawan","supervisor"], ["demo-supervisor-02","Maya Sari","supervisor"], ["demo-supervisor-03","Hendra Wijaya","supervisor"], ["demo-supervisor-04","Lina Marlina","supervisor"] ]') b
    WHERE json_extract(b.value,'$[0]')=u.id AND json_extract(b.value,'$[1]')=u.display_name AND json_extract(b.value,'$[2]')=u.role))
  OR EXISTS(SELECT 1 FROM demo_fixture_state receipt WHERE receipt.table_name='users'
    AND json_array_length(receipt.record_key)=1 AND json_extract(receipt.record_key,'$[0]')=u.id
    AND json_type(receipt.record_json)='object' AND (SELECT count(*) FROM json_each(receipt.record_json))=7
    AND json_type(receipt.record_json,'$.id')='text' AND json_extract(receipt.record_json,'$.id')=u.id
    AND json_type(receipt.record_json,'$.display_name')=CASE WHEN u.display_name IS NULL THEN 'null' ELSE 'text' END
    AND json_extract(receipt.record_json,'$.display_name') IS u.display_name
    AND json_type(receipt.record_json,'$.status')='text' AND json_extract(receipt.record_json,'$.status')=u.status
    AND json_type(receipt.record_json,'$.role')=CASE WHEN u.role IS NULL THEN 'null' ELSE 'text' END
    AND json_extract(receipt.record_json,'$.role') IS u.role
    AND json_type(receipt.record_json,'$.sales_force_id')=CASE WHEN u.sales_force_id IS NULL THEN 'null' ELSE 'text' END
    AND json_extract(receipt.record_json,'$.sales_force_id') IS u.sales_force_id
    AND json_type(receipt.record_json,'$.created_at')='integer' AND json_extract(receipt.record_json,'$.created_at')=u.created_at
    AND json_type(receipt.record_json,'$.updated_at')='integer' AND json_extract(receipt.record_json,'$.updated_at')=u.updated_at)
  OR EXISTS(SELECT 1 FROM access_audit a WHERE a.target_user_id=u.id AND a.action='register'
    AND json_extract(a.after_state,'$.channel') IS NULL
    AND json_extract(a.after_state,'$.displayName')=u.display_name
    AND json_extract(a.after_state,'$.status')=u.status AND json_extract(a.after_state,'$.role')=u.role
    AND json_extract(a.after_state,'$.salesForceId') IS u.sales_force_id)
);

-- UNION prevents flattening deep ownership predicates into every administrative
-- statement (D1 limits expression depth to 100). It also recognizes a baseline
-- freshly seeded/reconciled after this migration without changing fixture rows.
CREATE VIEW demo_owned_user_ids AS
SELECT user_id FROM demo_user_ownership
UNION
SELECT u.id FROM users u JOIN sales_force sf ON sf.id=u.sales_force_id WHERE sf.demo_only=1
UNION
SELECT u.id FROM users u WHERE u.sales_force_id IS NULL AND u.status='active'
AND u.created_at=1793664000000 AND u.updated_at=1793664000000 AND EXISTS(
 SELECT 1 FROM json_each('[["demo-admin-01","Budi Santoso","admin"],["demo-admin-02","Rina Handayani","admin"],["demo-supervisor-01","Agus Setiawan","supervisor"],["demo-supervisor-02","Maya Sari","supervisor"],["demo-supervisor-03","Hendra Wijaya","supervisor"],["demo-supervisor-04","Lina Marlina","supervisor"]]') baseline
 WHERE json_extract(baseline.value,'$[0]')=u.id AND json_extract(baseline.value,'$[1]')=u.display_name AND json_extract(baseline.value,'$[2]')=u.role);

-- Keep complete graph predicates behind non-flattenable views as well: import
-- uses them inside a JSON all-row transaction gate, within D1's depth limit.
CREATE VIEW management_user_scope AS
SELECT u.id AS user_id,1 AS demo_mode FROM users u
WHERE EXISTS(SELECT 1 FROM demo_owned_user_ids ownership WHERE ownership.user_id=u.id)
AND NOT EXISTS(SELECT 1 FROM telegram_identities identity WHERE identity.user_id=u.id)
AND (u.sales_force_id IS NULL OR EXISTS(SELECT 1 FROM sales_force owner WHERE owner.id=u.sales_force_id AND owner.demo_only=1
 AND NOT EXISTS(SELECT 1 FROM users mixed_user JOIN telegram_identities mixed_identity ON mixed_identity.user_id=mixed_user.id WHERE mixed_user.sales_force_id=owner.id)))
UNION ALL
SELECT u.id,0 FROM users u
WHERE NOT EXISTS(SELECT 1 FROM demo_owned_user_ids ownership WHERE ownership.user_id=u.id)
AND (u.sales_force_id IS NULL OR EXISTS(SELECT 1 FROM sales_force owner WHERE owner.id=u.sales_force_id AND owner.demo_only=0
 AND NOT EXISTS(SELECT 1 FROM users mixed_user WHERE mixed_user.sales_force_id=owner.id
 AND EXISTS(SELECT 1 FROM demo_owned_user_ids ownership WHERE ownership.user_id=mixed_user.id))));

CREATE VIEW management_sales_force_scope AS
SELECT DISTINCT sf.id AS sales_force_id,sf.demo_only AS demo_mode FROM sales_force sf WHERE sf.demo_only IN (0,1)
AND NOT EXISTS(SELECT 1 FROM users claimant WHERE claimant.sales_force_id=sf.id
 AND NOT EXISTS(SELECT 1 FROM management_user_scope scope WHERE scope.user_id=claimant.id AND scope.demo_mode=sf.demo_only))
AND NOT EXISTS(SELECT 1 FROM sales_force_supervisors assignment JOIN users supervisor ON supervisor.id=assignment.supervisor_user_id
 WHERE assignment.sales_force_id=sf.id
 AND NOT EXISTS(SELECT 1 FROM management_user_scope scope WHERE scope.user_id=supervisor.id AND scope.demo_mode=sf.demo_only));
