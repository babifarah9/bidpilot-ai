import { SCHEMA } from "./core.mjs";
import { AUDIT_SCHEMA } from "./audit.mjs";

// bp_mp_runtime is a least-privilege permission role. It may be a NOLOGIN
// group inherited by a separate provider-generated restricted login, or a
// direct restricted login. Neither may own audit objects or inherit owner/admin
// privileges. Never put a database password in SQL history or source code.
export const RUNTIME_ROLE = "bp_mp_runtime";
export const RUNTIME_GRANTS = `
GRANT USAGE ON SCHEMA public TO bp_mp_runtime;
GRANT SELECT,INSERT,UPDATE,DELETE ON TABLE
 public.bp_mp_licenses,public.bp_mp_buyers,public.bp_mp_registration,public.bp_mp_sessions,
 public.bp_mp_quota,public.bp_mp_sync,public.bp_mp_notifications TO bp_mp_runtime;
GRANT USAGE ON SCHEMA bp_mp_security TO bp_mp_runtime;
REVOKE ALL ON TABLE bp_mp_security.audit_log FROM bp_mp_runtime;
REVOKE ALL ON SEQUENCE bp_mp_security.audit_log_id_seq FROM bp_mp_runtime;
GRANT EXECUTE ON FUNCTION bp_mp_security.write_event(text,text) TO bp_mp_runtime;
`;
export async function migrateSecurity(db) {
  const role=await db.query("SELECT rolcanlogin,rolsuper,rolcreaterole,rolcreatedb,rolbypassrls FROM pg_roles WHERE rolname=$1",[RUNTIME_ROLE]);
  const r=role.rows[0];
  if(!r || r.rolsuper || r.rolcreaterole || r.rolcreatedb || r.rolbypassrls) throw Error("Create a separate nonprivileged runtime permission role before running the migration");
  await db.query("BEGIN");
  try {
    await db.query(SCHEMA);
    await db.query(AUDIT_SCHEMA);
    await db.query(RUNTIME_GRANTS);
    await db.query("COMMIT");
  } catch(e) {await db.query("ROLLBACK");throw e;}
}
