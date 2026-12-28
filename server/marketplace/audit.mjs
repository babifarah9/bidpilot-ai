import { createHmac } from "node:crypto";

// Applied by a separate database owner, never by the Render runtime.
export const AUDIT_EVENTS = [
  "REGISTRATION_REJECTED","REGISTRATION_STARTED","ACCOUNT_CREATED","LOGIN_REJECTED","LOGIN_ACCEPTED",
  "LOGOUT","ORIGIN_REJECTED","LICENSE_ACTIVE_RECEIVED","LICENSE_REVOKED_RECEIVED",
  "ENTITLEMENT_REJECTED","QUOTA_REJECTED","API_ACCESS_GRANTED","ACCOUNT_DELETE_REQUEST",
  "ACCOUNT_DELETED","NOTIFICATION_ACCEPTED","NOTIFICATION_FAILED","RETENTION_PURGE"
];
export const AUDIT_SCHEMA = `
CREATE SCHEMA IF NOT EXISTS bp_mp_security;
REVOKE ALL ON SCHEMA bp_mp_security FROM PUBLIC;
CREATE TABLE IF NOT EXISTS bp_mp_security.audit_log (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  occurred_at timestamptz NOT NULL DEFAULT now(),
  event_type text NOT NULL CHECK (event_type IN (${AUDIT_EVENTS.map(x=>"'"+x+"'").join(",")})),
  subject_hash text CHECK (subject_hash IS NULL OR subject_hash ~ '^[0-9a-f]{64}$')
);
CREATE INDEX IF NOT EXISTS bp_mp_audit_time ON bp_mp_security.audit_log(occurred_at);
REVOKE ALL ON TABLE bp_mp_security.audit_log FROM PUBLIC;
CREATE OR REPLACE FUNCTION bp_mp_security.write_event(p_event text,p_subject text)
RETURNS void LANGUAGE sql SECURITY DEFINER SET search_path=pg_catalog
AS $$ INSERT INTO bp_mp_security.audit_log(event_type,subject_hash) VALUES(p_event,p_subject) $$;
REVOKE ALL ON FUNCTION bp_mp_security.write_event(text,text) FROM PUBLIC;
`;

// No passwords, raw account ids, email addresses, session tokens, IPs,
// request bodies, provider responses, or free-text messages enter these logs.
export function auditSubject(accountId,key) {
  if (accountId == null) return null;
  if (!/^\d{12}$/.test(accountId)) throw new Error("Invalid audit subject");
  return createHmac("sha256",Buffer.from(key,"hex")).update("bidpilot-marketplace:"+accountId).digest("hex");
}
export function createAuditWriter(db,key) {
  if (!/^[0-9a-f]{64}$/i.test(key??"")) throw new Error("Audit key must be a 32-byte hex secret");
  return async(event,accountId=null)=>{
    if (!AUDIT_EVENTS.includes(event)) throw new Error("Invalid audit event");
    await db.query("SELECT bp_mp_security.write_event($1,$2)",[event,auditSubject(accountId,key)]);
  };
}

// Refuse to start a security-enabled deployment if its role owns, can read,
// edit, truncate, or drop the audit log, or can modify the security schema.
export async function assertAuditRole(db) {
  const result=await db.query(`
    SELECT (
      NOT r.rolsuper AND NOT r.rolcreaterole AND NOT r.rolcreatedb AND NOT r.rolbypassrls
      AND NOT EXISTS (SELECT 1 FROM pg_roles elevated WHERE elevated.rolname IN ('neon_superuser','pg_read_all_data','pg_write_all_data','pg_maintain','pg_database_owner') AND pg_has_role(current_user,elevated.oid,'MEMBER'))
      AND NOT pg_has_role(current_user,c.relowner,'MEMBER')
      AND NOT pg_has_role(current_user,n.nspowner,'MEMBER')
      AND NOT pg_has_role(current_user,p.proowner,'MEMBER')
      AND NOT has_schema_privilege(current_user,n.oid,'CREATE')
      AND NOT has_table_privilege(current_user,c.oid,'SELECT,INSERT,UPDATE,DELETE,TRUNCATE,REFERENCES,TRIGGER')
      AND NOT has_any_column_privilege(current_user,c.oid,'SELECT,INSERT,UPDATE,REFERENCES')
      AND p.prosecdef AND has_schema_privilege(current_user,n.oid,'USAGE')
      AND has_function_privilege(current_user,p.oid,'EXECUTE')
    ) AS restricted
    FROM pg_class c JOIN pg_namespace n ON n.oid=c.relnamespace
    JOIN pg_proc p ON p.pronamespace=n.oid AND p.oid=to_regprocedure('bp_mp_security.write_event(text,text)')
    JOIN pg_roles r ON r.rolname=current_user
    WHERE n.nspname='bp_mp_security' AND c.relname='audit_log'
  `);
  if(result.rows[0]?.restricted!==true) throw new Error("Audit log requires a separate restricted runtime database role");
}
