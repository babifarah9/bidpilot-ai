// Operator-only maintenance. Requires fresh confirmed Marketplace queue sync
// before removing inactive license records. A 28-day threshold leaves a
// two-day margin for the EULA's 30-day maximum. No buyer data is printed.
const candidates=`
 SELECT aws_account_id FROM bp_mp_licenses WHERE product_code=$1
 GROUP BY aws_account_id
 HAVING bool_and(state<>'active' AND updated_at<now()-interval '28 days')
`;
const expiredLicenses=`
 SELECT license_arn FROM bp_mp_licenses l
 WHERE product_code=$1 AND state<>'active' AND updated_at<now()-interval '28 days'
   AND NOT EXISTS (SELECT 1 FROM bp_mp_registration r WHERE r.license_arn=l.license_arn)
`;
export async function retentionMaintenance(db,productCode,{apply=false}={}) {
  if(typeof productCode!=="string"||!productCode) throw Error("Marketplace product code required");
  await db.query("BEGIN");
  try {
    await db.query("SET LOCAL lock_timeout='5s'");
    // Prevent a concurrent subscription activation or account registration
    // from changing the eligible set during deletion. No runtime timer.
    if(apply) await db.query("LOCK TABLE bp_mp_licenses,bp_mp_buyers,bp_mp_registration,bp_mp_sessions,bp_mp_notifications,bp_mp_quota IN SHARE ROW EXCLUSIVE MODE");
    const fresh=await db.query("SELECT EXISTS(SELECT 1 FROM bp_mp_sync WHERE product_code=$1 AND last_drained_at>now()-interval '30 minutes') AS fresh",[productCode]);
    if(!fresh.rows[0]?.fresh) throw Error("Marketplace license sync must be fresh before retention maintenance");
    const counts=await db.query(`WITH expired AS (${candidates})
       SELECT (SELECT count(*)::int FROM bp_mp_buyers b JOIN expired USING(aws_account_id)) AS accounts,
        (SELECT count(*)::int FROM bp_mp_registration r JOIN expired USING(aws_account_id)) AS registration_tickets,
        (SELECT count(*)::int FROM bp_mp_licenses WHERE product_code=$1 AND state<>'active' AND updated_at<now()-interval '28 days') AS old_inactive_licenses`,[productCode]);
    if(apply) {
      const params=[productCode];
      await db.query(`DELETE FROM bp_mp_registration WHERE aws_account_id IN (${candidates})`,params);
      await db.query(`DELETE FROM bp_mp_buyers WHERE aws_account_id IN (${candidates})`,params); // sessions+outbox cascade
      await db.query(`DELETE FROM bp_mp_licenses WHERE license_arn IN (${expiredLicenses})`,params);
      await db.query("DELETE FROM bp_mp_registration WHERE expires_at<now()-interval '1 day'");
      await db.query("DELETE FROM bp_mp_sessions WHERE expires_at<now()");
      await db.query("DELETE FROM bp_mp_notifications WHERE created_at<now()-interval '28 days'");
      await db.query("DELETE FROM bp_mp_quota WHERE day<(now() AT TIME ZONE 'UTC')::date-7");
      await db.query("SELECT bp_mp_security.write_event('RETENTION_PURGE',NULL)");
      await db.query("COMMIT");
    } else await db.query("ROLLBACK");
    return {...counts.rows[0],applied:apply};
  } catch(e) {await db.query("ROLLBACK");throw e;}
}
