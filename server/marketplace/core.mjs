import { createHash, randomBytes, scrypt as scryptCallback, timingSafeEqual } from "node:crypto";
import { promisify } from "node:util";
const scrypt = promisify(scryptCallback);
export const token = () => randomBytes(32).toString("base64url");
export const digest = value => createHash("sha256").update(value).digest("hex");
export const validAccount = value => typeof value === "string" && /^\d{12}$/.test(value);
export const normalizeLicense = value => {
  if (typeof value !== "string" || value.length > 512) return null;
  const normalized = value.startsWith("aws:") ? "arn:" + value : value;
  // License Manager documents a global ARN, while Marketplace manufacturer
  // events document a regional, bare license ID. Use one canonical identity
  // (partition + owning account + license ID) for both trusted AWS sources.
  const match = /^arn:(aws(?:-[a-z0-9-]+)?):license-manager:([a-z0-9-]*):(\d{12}):(?:license:)?(l-[A-Za-z0-9-]+)$/.exec(normalized);
  return match ? `arn:${match[1]}:license-manager::${match[3]}:license:${match[4]}` : null;
};
export const emailAddress = value => {
  if (typeof value !== "string") return null;
  const email = value.trim().toLowerCase();
  return email.length <= 254 && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) ? email : null;
};
export const validPassword = value => typeof value === "string" && value.length >= 12 && value.length <= 128;
export async function hashPassword(password) {
  const salt = randomBytes(16);
  const key = await scrypt(password, salt, 64);
  return salt.toString("hex") + ":" + key.toString("hex");
}
export async function verifyPassword(password, stored) {
  if (!validPassword(password)) return false;
  // Use a fixed dummy salt to reduce email enumeration by timing.
  const candidate = stored && /^([a-f0-9]{32}):([a-f0-9]{128})$/.test(stored) ? stored : "00".repeat(16) + ":" + "00".repeat(64);
  const [salt, hash] = candidate.split(":");
  const result = await scrypt(password, Buffer.from(salt, "hex"), 64);
  return Boolean(stored) && timingSafeEqual(Buffer.from(hash, "hex"), result);
}
import { createAuditWriter } from "./audit.mjs";
export const SCHEMA = `
CREATE TABLE IF NOT EXISTS bp_mp_licenses (
  license_arn text PRIMARY KEY,
  aws_account_id text NOT NULL,
  product_code text NOT NULL,
  state text NOT NULL CHECK (state IN ('pending','active','revoked')),
  event_at timestamptz,
  event_id text,
  updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS bp_mp_license_account ON bp_mp_licenses(aws_account_id, product_code, state);
CREATE TABLE IF NOT EXISTS bp_mp_buyers (
  aws_account_id text PRIMARY KEY,
  email text NOT NULL UNIQUE,
  password_hash text NOT NULL,
  data_notice_accepted_at timestamptz NOT NULL DEFAULT now(),
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE IF NOT EXISTS bp_mp_registration (
  ticket_hash text PRIMARY KEY,
  aws_account_id text NOT NULL,
  license_arn text NOT NULL REFERENCES bp_mp_licenses(license_arn),
  marketplace_token_hash text NOT NULL UNIQUE,
  expires_at timestamptz NOT NULL
);
CREATE TABLE IF NOT EXISTS bp_mp_sessions (
  session_hash text PRIMARY KEY,
  aws_account_id text NOT NULL REFERENCES bp_mp_buyers(aws_account_id) ON DELETE CASCADE,
  expires_at timestamptz NOT NULL
);
CREATE INDEX IF NOT EXISTS bp_mp_sessions_expiry ON bp_mp_sessions(expires_at);
CREATE TABLE IF NOT EXISTS bp_mp_quota (
  day date NOT NULL,
  scope text NOT NULL,
  category text NOT NULL,
  used integer NOT NULL CHECK (used >= 0),
  PRIMARY KEY(day, scope, category)
);
CREATE TABLE IF NOT EXISTS bp_mp_notifications (
  notification_id text PRIMARY KEY,
  aws_account_id text NOT NULL REFERENCES bp_mp_buyers(aws_account_id) ON DELETE CASCADE,
  status text NOT NULL DEFAULT 'pending' CHECK (status IN ('pending','accepted','failed')),
  attempts integer NOT NULL DEFAULT 0 CHECK (attempts BETWEEN 0 AND 5),
  created_at timestamptz NOT NULL DEFAULT now(),
  next_attempt_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS bp_mp_notification_due ON bp_mp_notifications(status,next_attempt_at);
CREATE TABLE IF NOT EXISTS bp_mp_sync (
  product_code text PRIMARY KEY,
  last_drained_at timestamptz NOT NULL
);
`;
export function resolvedBuyer(result, productCode) {
  const accountId = result?.CustomerAWSAccountId;
  const licenseArn = normalizeLicense(result?.LicenseArn);
  if (!validAccount(accountId)) throw Object.assign(new Error("Invalid Marketplace buyer account"), {code:"BP-MP-ACCOUNT"});
  if (!licenseArn) throw Object.assign(new Error("Invalid Marketplace license identity"), {code:"BP-MP-LICENSE"});
  if (result?.ProductCode !== productCode) throw Object.assign(new Error("Invalid Marketplace product"), {code:"BP-MP-PRODUCT"});
  return { accountId, licenseArn, productCode };
}
// Only the two manufacturer license lifecycle notifications grant/revoke access.
// A dedicated SQS queue must accept messages only from the configured EventBridge rule.
export function parseLicenseEvent(event, config) {
  if (event?.source !== "aws.agreement-marketplace") return null;
  const type = event["detail-type"];
  if (type !== "License Updated - Manufacturer" && type !== "License Deprovisioned - Manufacturer") return null;
  if (event.detail?.product?.id !== config.productId) return null;
  const d = event.detail;
  const accountId = d.acceptor?.accountId;
  const licenseArn = normalizeLicense(d.license?.arn);
  const at = new Date(event.time);
  if (event.account !== config.sellerAccountId || d.catalog !== "AWSMarketplace" ||
      d.product?.code !== config.productCode || !validAccount(accountId) || !licenseArn ||
      !Number.isFinite(at.getTime()) || at.getTime() > Date.now() + 300_000 || typeof event.id !== "string" || !event.id) {
    throw new Error("Invalid targeted Marketplace license event; operator review required");
  }
  return { accountId, licenseArn, productCode: config.productCode, state: type === "License Updated - Manufacturer" ? "active" : "revoked", at: at.toISOString(), id: event.id };
}
export function createStore(db, productCode,{auditKey=null,emailEnabled=false}={}) {
  const query = (sql, values = []) => db.query(sql, values);
  const audit=auditKey ? createAuditWriter(db,auditKey) : async()=>{};
  return {
    audit,
    async ensureSchema({migrate=true}={}) {
      if(migrate) await db.query(SCHEMA);
      const legacy = await query("SELECT 1 FROM bp_mp_licenses WHERE license_arn !~ '^arn:aws(-[a-z0-9-]+)?:license-manager::[0-9]{12}:license:l-[A-Za-z0-9-]+$' LIMIT 1");
      if (legacy.rows.length) throw new Error("Legacy Marketplace license identities require reconciliation before activation");
    },
    async beginRegistration(buyer, tokenHash, ticketHash) {
      const license = await query(`INSERT INTO bp_mp_licenses (license_arn,aws_account_id,product_code,state)
        VALUES ($1,$2,$3,'pending') ON CONFLICT(license_arn) DO NOTHING RETURNING license_arn`,
        [buyer.licenseArn, buyer.accountId, productCode]);
      const existing = await query("SELECT aws_account_id,product_code FROM bp_mp_licenses WHERE license_arn=$1", [buyer.licenseArn]);
      if (!existing.rows[0] || existing.rows[0].aws_account_id !== buyer.accountId || existing.rows[0].product_code !== productCode) throw new Error("Marketplace license ownership mismatch");
      const account = await query("SELECT 1 FROM bp_mp_buyers WHERE aws_account_id=$1", [buyer.accountId]);
      if (account.rows.length) return "existing";
      const ticket = await query(`INSERT INTO bp_mp_registration (ticket_hash,aws_account_id,license_arn,marketplace_token_hash,expires_at)
        VALUES ($1,$2,$3,$4,now()+interval '15 minutes') ON CONFLICT DO NOTHING RETURNING ticket_hash`,
        [ticketHash,buyer.accountId,buyer.licenseArn,tokenHash]);
      return ticket.rows.length ? "new" : "replayed";
    },
    async completeRegistration(ticketHash,email,passwordHash) {
      const result = await query(`WITH claimed AS (
        DELETE FROM bp_mp_registration WHERE ticket_hash=$1 AND expires_at>now()
        RETURNING aws_account_id
      )
      ,created AS (
        INSERT INTO bp_mp_buyers (aws_account_id,email,password_hash)
        SELECT aws_account_id,$2,$3 FROM claimed
        ON CONFLICT DO NOTHING RETURNING aws_account_id,email
      ),queued AS (
        INSERT INTO bp_mp_notifications(notification_id,aws_account_id)
        SELECT $4,aws_account_id FROM created WHERE $5::boolean RETURNING notification_id
      ) SELECT created.aws_account_id,created.email FROM created LEFT JOIN queued ON true`, [ticketHash,email,passwordHash,digest(token()),emailEnabled]);
      return result.rows[0] || null;
    },
    async findBuyer(email) {
      const result = await query("SELECT aws_account_id,email,password_hash FROM bp_mp_buyers WHERE email=$1", [email]);
      return result.rows[0] || null;
    },
    async session(accountId, sessionHash) {
      await query("INSERT INTO bp_mp_sessions (session_hash,aws_account_id,expires_at) VALUES ($1,$2,now()+interval '8 hours')",[sessionHash,accountId]);
    },
    async getSession(sessionHash) {
      const result = await query(`SELECT b.aws_account_id,b.email,
        EXISTS (SELECT 1 FROM bp_mp_licenses l WHERE l.aws_account_id=b.aws_account_id AND l.product_code=$2 AND l.state='active') AS active
        FROM bp_mp_sessions s JOIN bp_mp_buyers b USING(aws_account_id) WHERE s.session_hash=$1 AND s.expires_at>now()`, [sessionHash,productCode]);
      return result.rows[0] || null;
    },
    async endSession(sessionHash) { await query("DELETE FROM bp_mp_sessions WHERE session_hash=$1", [sessionHash]); },
    async applyEvent(event) {
      await audit(event.state==="active"?"LICENSE_ACTIVE_RECEIVED":"LICENSE_REVOKED_RECEIVED",event.accountId);
      const result = await query(`INSERT INTO bp_mp_licenses (license_arn,aws_account_id,product_code,state,event_at,event_id)
        VALUES ($1,$2,$3,$4,$5,$6)
        ON CONFLICT (license_arn) DO UPDATE SET state=EXCLUDED.state,event_at=EXCLUDED.event_at,event_id=EXCLUDED.event_id,updated_at=now()
        WHERE bp_mp_licenses.aws_account_id=EXCLUDED.aws_account_id AND bp_mp_licenses.product_code=EXCLUDED.product_code
          AND (bp_mp_licenses.event_at IS NULL OR EXCLUDED.event_at>bp_mp_licenses.event_at OR
            (EXCLUDED.event_at=bp_mp_licenses.event_at AND EXCLUDED.state='revoked' AND bp_mp_licenses.state<>'revoked'))
        RETURNING license_arn`,[event.licenseArn,event.accountId,event.productCode,event.state,event.at,event.id]);
      // Duplicates and out-of-order messages are harmless; a mismatch is not.
      const actual = await query("SELECT aws_account_id,product_code FROM bp_mp_licenses WHERE license_arn=$1",[event.licenseArn]);
      if (actual.rows[0]?.aws_account_id !== event.accountId || actual.rows[0]?.product_code !== event.productCode) throw new Error("License owner mismatch");
      return result.rows.length > 0;
    },
    async lastSync() {
      const result = await query("SELECT last_drained_at FROM bp_mp_sync WHERE product_code=$1",[productCode]);
      return result.rows[0]?.last_drained_at || null;
    },
    async markSync() {
      await query(`INSERT INTO bp_mp_sync (product_code,last_drained_at) VALUES($1,now())
        ON CONFLICT(product_code) DO UPDATE SET last_drained_at=EXCLUDED.last_drained_at`,[productCode]);
    },
    // Atomic daily counters. A customer's allowance is consumed first, so a rejected
    // repeat request cannot exhaust the entire global allowance. No overage billing.
    async reserve(accountId, category, perAccount, global) {
      const result = await query(`WITH buyer AS (
        INSERT INTO bp_mp_quota(day,scope,category,used) VALUES ((now() AT TIME ZONE 'UTC')::date,$1,$2,1)
        ON CONFLICT(day,scope,category) DO UPDATE SET used=bp_mp_quota.used+1 WHERE bp_mp_quota.used<$3
        RETURNING used
      ), total AS (
        INSERT INTO bp_mp_quota(day,scope,category,used) SELECT (now() AT TIME ZONE 'UTC')::date,'global',$2,1 FROM buyer
        ON CONFLICT(day,scope,category) DO UPDATE SET used=bp_mp_quota.used+1 WHERE bp_mp_quota.used<$4
        RETURNING used
      ) SELECT EXISTS(SELECT 1 FROM total) AS allowed`, [accountId,category,perAccount,global]);
      return result.rows[0].allowed;
    },
    async claimNotification() {
      const result=await query(`WITH candidate AS (
        SELECT notification_id FROM bp_mp_notifications WHERE status='pending' AND attempts<5
          AND next_attempt_at<=now() AND created_at>now()-interval '23 hours'
        ORDER BY created_at LIMIT 1 FOR UPDATE SKIP LOCKED
      ),claimed AS (
        UPDATE bp_mp_notifications n SET attempts=n.attempts+1,next_attempt_at=now()+interval '5 minutes'
        FROM candidate c WHERE n.notification_id=c.notification_id
        RETURNING n.notification_id,n.aws_account_id,n.attempts
      ) SELECT claimed.*, b.email FROM claimed JOIN bp_mp_buyers b USING(aws_account_id)`);
      return result.rows[0]||null;
    },
    async finishNotification(job,status) {
      if(!["accepted","pending","failed"].includes(status)) throw new Error("Invalid notification status");
      await query("UPDATE bp_mp_notifications SET status=$3 WHERE notification_id=$1 AND attempts=$2 AND status='pending'",[job.notification_id,job.attempts,status]);
    },
    async notificationStatus(accountId) {
      const result=await query("SELECT status FROM bp_mp_notifications WHERE aws_account_id=$1 ORDER BY created_at DESC LIMIT 1",[accountId]);
      return result.rows[0]?.status||null;
    },
    async deleteVerifiedBuyer(accountId,passwordHash) {
      // Authentication is checked by the caller and the original hash must still match.
      // Leave minimal Marketplace license references to prevent stale events/replay;
      // the operator retention job purges expired inactive references.
      await audit("ACCOUNT_DELETE_REQUEST",accountId);
      const result=await query(`WITH deleted AS (
        DELETE FROM bp_mp_buyers WHERE aws_account_id=$1 AND password_hash=$2 RETURNING aws_account_id
      ), tickets AS (
        DELETE FROM bp_mp_registration WHERE aws_account_id IN (SELECT aws_account_id FROM deleted)
      ) SELECT EXISTS(SELECT 1 FROM deleted) AS removed`,[accountId,passwordHash]);
      // Quotas are retained for at most seven days for abuse prevention.
      if(result.rows[0]?.removed) await audit("ACCOUNT_DELETED",accountId);
      return result.rows[0]?.removed===true;
    },
    async cleanup() {
      await query("UPDATE bp_mp_notifications SET status='failed' WHERE status='pending' AND (created_at<=now()-interval '23 hours' OR (attempts>=5 AND next_attempt_at<=now()))");
      await query("DELETE FROM bp_mp_notifications WHERE created_at<now()-interval '28 days'");
      await query("DELETE FROM bp_mp_sessions WHERE expires_at < now()");
      await query("DELETE FROM bp_mp_registration WHERE expires_at < now() - interval '1 day'");
      await query("DELETE FROM bp_mp_quota WHERE day < (now() AT TIME ZONE 'UTC')::date - 7");
    }
  };
}
