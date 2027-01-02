# Limited release: security, notifications and retention

**Do not publish this change directly.** The account confirmation, restricted database
role and deletion procedure need deployment validation; the default flags remain off.
Keep the AWS listing Limited, Render Free and Neon Free. No paid upgrades, external
keep-alives or public exposure are included. The free listing must describe the
actual fictional sample scope (not general AI, arbitrary RFP uploads or production use).

## 1. Account confirmation

The Render Free service cannot use standard SMTP ports. An optional Resend HTTPS
integration sends a transactional account-created confirmation. Account creation
and the outbox insert are one database statement. The worker uses a stable idempotency
key, five attempts maximum, a five-minute lease, a 23-hour retry window, and a
20/day shared send-attempt cap. Provider acceptance is **not delivery**. Check the
provider event log and actual recipient inbox before accepting the launch gate.
A failed/expired notification is marked failed; the operator must handle it after
confirming it has not already been delivered. No background work is guaranteed while
Render is asleep. Registering buyers see immediate in-app confirmation and next steps,
and account status shows the notification result.

- Verify a domain/subdomain you control (for example, notify.converture.com) in
  Resend. Add only the provider-supplied DNS records; do not modify unrelated MX.
- Use the Free plan, no paid add-ons or an overage-enabled plan, and a sending-only
  API key restricted to the verified domain. Do not paste the key into chat/GitHub.
- Add secret variables in Render **only when ready to test**:
  - `RESEND_API_KEY`: sending key stored only in Render
  - `MARKETPLACE_EMAIL_FROM`: a mailbox-format sender on the verified domain
  - `MARKETPLACE_EMAIL_ENABLED=true`
- Confirm the recipient can receive the email and the support reply-to works.
  Verify provider retention/deletion/DPA and update the customer-facing EULA's
  provider disclosure before enabling for third-party buyers. No AI receives email
  or other account details. No real procurement documents are sent to Resend.

## 2. Protected audit logging

The migration contains the existing tables plus the outbox and a protected
`bp_mp_security.audit_log` schema. It stores a server timestamp, a fixed event code,
and optionally an HMAC-pseudonymized AWS account identifier. No raw email, passwords,
IP addresses, session/registration tokens, provider response, or documents. The
runtime cannot read, update, delete, truncate, directly insert or drop audit rows;
it may execute only the append function. Separate owner/admin credentials are not
stored in Render. Repeated denied requests are rate-limited for storage safety;
review logs for abnormal volume. The owner can still administer the log, so restrict
owner access/MFA and record reviews. This is database access-control protection,
not an immutable external archive or protection against a compromised DB owner.

**Branch-first migration and permission checks:**

1. Use a temporary isolated schema-only Neon test branch (or isolated local
   PostgreSQL) and synthetic data. Check remaining Free usage before enabling a
   branch endpoint. Use the direct URL as administrator. Keep all secrets private.
2. Create a restricted permission role (or direct restricted login) as database
   owner. For the deployed Neon arrangement, use a passwordless group:
   `CREATE ROLE bp_mp_runtime NOLOGIN NOSUPERUSER NOCREATEDB NOCREATEROLE NOBYPASSRLS;`
   Create a separate provider-generated **read_write**, non-admin login
   `bp_mp_runtime_login` scoped to `neondb` and `public` (all seven public tables
   currently belong to this app). Grant the permission group to the login:
   `GRANT bp_mp_runtime TO bp_mp_runtime_login WITH INHERIT TRUE, SET FALSE;`
   Keep the group NOLOGIN. Never put the actual password in a SQL statement,
   chat, repository or logs. The ordinary Neon Console role creation wizard
   grants administrator privileges; use Neon's explicit least-privilege role
   provisioning instead. Verify role grants against the actual database and
   rerun the app's audit startup assertion as the login. Do not grant the login
   membership in the owner role. Reassess the public-schema grants if unrelated
   tables are added.
3. Run `node scripts/marketplace-security-migrate.mjs --apply` with
   `MARKETPLACE_ADMIN_DATABASE_URL` set privately to the **direct test-branch**
   owner connection. Review the source in `server/marketplace/securityMigration.mjs`.
4. Test sign-in, license lifecycle, and with the runtime role verify direct
   SELECT/INSERT/UPDATE/DELETE/TRUNCATE of the audit table fail while the
   append function succeeds. Run the test suite. Repeat on production only when
   authorized and after reviewing the migration plan.
5. In the Render service set `MARKETPLACE_DATABASE_URL` to the restricted pooled
   runtime connection, `MARKETPLACE_AUDIT_ENABLED=true` and
   `MARKETPLACE_AUDIT_KEY` to a unique 32-byte hex secret in the **same deployment**.
   The runtime refuses to start if permissions are unsafe or the key is missing.
   Do not set the admin URL in Render. The security-enabled runtime does not run DDL.
6. Keep security logs for at least one calendar year. Review access and storage
   weekly. A privileged operator may delete only entries older than one calendar
   year after checking security/legal holds. Never let cleanup or the app
   truncate this table. Monitor free storage; verify actual available capacity.
   Secure and document any archive and its rotation before using one.

Emergency/incident: restrict access, preserve evidence, investigate using the
protected owner channel; respond via bfarah@converture.com and notify affected
customers and applicable authorities as required. Never request passwords/tokens
by email. Document incident timestamps, scope, remediation, notices, and follow-up.

## 3. Account deletion and retention

The account page offers password-reconfirmed, same-origin self-service deletion
with explicit consent, even for inactive buyers. It removes the local account,
sessions, notification rows and registration tickets. It does not cancel the AWS
subscription. Short-lived quota counters, minimal license references needed for
entitlement/replay protection, and pseudonymized security records remain for
security/anti-abuse under EULA section 7(e). An active customer may re-register from
AWS. An email already accepted or in flight can still arrive; handle provider
deletion requests separately.

The protected operator retention script checks a recent successful license queue
sync, locks the relevant tables briefly, and uses a 28-day threshold for inactive
account/license removal (two days ahead of the 30-day EULA maximum). Active and
recent licenses are protected. Expired registration/session/quota/outbox records
are also removed. The script defaults to a read-only count, no personal data
printed. Never run apply on a stale sync or unresolved incident/legal hold.

**Daily owner checklist (independent of Render uptime):**

1. Verify successful SQS drain and license state reconciliation while the service
   is awake. Resolve stale checkpoints before proceeding.
2. Use the direct administrative DATABASE URL stored privately and the correct
   AWS Marketplace product code. Run `node scripts/marketplace-retention.mjs`.
   Review counts and any holds. Test first with synthetic data only.
3. Execute `node scripts/marketplace-retention.mjs --apply` only after review and
   `MARKETPLACE_RETENTION_APPROVED=true`. Review counts and audit event. Do not
   set these admin secrets or execute destructive maintenance in the public app.
4. For an email privacy request, verify identity through the existing account
   password or an authorized secure support process, record the request date
   privately, handle necessary provider deletion, and complete within 30 days.
   Never ask a customer to share credentials. For an expired subscription,
   confirm the 28-day maintenance is done before day 30.
5. Inventory database restoration history, independent snapshots, branches,
   downloaded exports and provider backups. Remove unnecessary backup copies
   within the EULA's 90-day maximum, except documented mandatory retention.
   If restoration is required, reapply verified deletions before returning to use.
   A point-in-time restore window is not proof every backup was deleted.
6. Keep daily evidence of maintenance, privacy request completion and backup
   rotation. No reliance on process timers on a sleeping free host. This manual
   daily procedure needs an assigned operator and validation before publication.

## Launch gate

- Customer receives account confirmation (live verified domain test).
- Separate runtime role, protected audit events, retention dry run and apply
  verified in an isolated database; no password/secret exposure.
- Privacy notice and EULA updated for actual providers and retention; support
  reachable; backup rotation and daily retention operator confirmed.
- Security dependency review and live customer workflow/activation/cancellation
  validated after deploying the exact reviewed commit.
- Evaluate service availability and billing controls: Render Free may sleep,
  suspend or exceed included resources. Public approval is not guaranteed.
