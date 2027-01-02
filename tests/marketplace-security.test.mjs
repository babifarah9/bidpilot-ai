import test from "node:test";
import assert from "node:assert/strict";
import express from "express";
import { PGlite } from "@electric-sql/pglite";
import { createStore, SCHEMA, digest, token, hashPassword } from "../server/marketplace/core.mjs";
import { AUDIT_SCHEMA, assertAuditRole, createAuditWriter, auditSubject } from "../server/marketplace/audit.mjs";
import { RUNTIME_GRANTS, migrateSecurity } from "../server/marketplace/securityMigration.mjs";
import { notificationConfiguration, createEmailSender, createNotificationWorker } from "../server/marketplace/notification.mjs";
import { retentionMaintenance } from "../server/marketplace/retention.mjs";
import { configuration, installRoutes } from "../server/marketplace/index.mjs";

const code="test-product",account="111111111111",other="222222222222",key="ab".repeat(32);
const license=id=>"arn:aws:license-manager::333333333333:license:l-"+id;
const origin="https://bidpilot.test";
const config={productCode:code,productId:"prod-test",sellerAccountId:"333333333333",origin,aiEnabled:false,accountAiLimit:2,globalAiLimit:3,accountParseLimit:2,globalParseLimit:3};
const env={MARKETPLACE_ENABLED:"true",MARKETPLACE_PUBLIC_ORIGIN:origin,MARKETPLACE_DATABASE_URL:"test",AWS_MARKETPLACE_PRODUCT_CODE:code,AWS_MARKETPLACE_PRODUCT_ID:"prod-test",AWS_MARKETPLACE_SELLER_ACCOUNT_ID:config.sellerAccountId,AWS_MARKETPLACE_QUEUE_URL:"https://sqs.us-east-1.amazonaws.com/"+config.sellerAccountId+"/test"};
async function database(t){
  const db=new PGlite();await db.exec(SCHEMA);await db.exec(AUDIT_SCHEMA);t.after(()=>db.close());return db;
}
async function register(store,accountId, suffix) {
  const email=suffix+"@example.invalid",hash=await hashPassword("long-test-password");
  const ticket=digest(token());
  assert.equal(await store.beginRegistration({accountId,licenseArn:license(suffix)},digest(token()),ticket),"new");
  assert.ok(await store.completeRegistration(ticket,email,hash));return {email,hash};
}
test("security and account email are opt-in; invalid configurations fail closed",()=>{
  assert.equal(configuration(env).auditEnabled,false);
  assert.equal(configuration(env).email,null);
  assert.throws(()=>configuration({...env,MARKETPLACE_AUDIT_ENABLED:"true"}),/audit key/);
  assert.equal(configuration({...env,MARKETPLACE_AUDIT_ENABLED:"true",MARKETPLACE_AUDIT_KEY:key}).auditEnabled,true);
  assert.throws(()=>notificationConfiguration({MARKETPLACE_EMAIL_ENABLED:"true",RESEND_API_KEY:"test"}),/verified sender/);
  assert.equal(notificationConfiguration({MARKETPLACE_EMAIL_ENABLED:"true",RESEND_API_KEY:"test",MARKETPLACE_EMAIL_FROM:"test@example.invalid"}).from,"test@example.invalid");
});
test("audit role cannot read, update, delete, truncate or directly insert protected records",async t=>{
  const db=await database(t);
  await db.exec("CREATE ROLE bp_mp_runtime LOGIN");
  await db.exec(RUNTIME_GRANTS);
  await assert.rejects(assertAuditRole(db),/separate restricted/);
  await db.exec("SET ROLE bp_mp_runtime");
  await assertAuditRole(db);
  const audit=createAuditWriter(db,key);
  await audit("LOGIN_ACCEPTED",account);
  await assert.rejects(audit("raw-password-or-email",account),/Invalid audit event/);
  for(const sql of [
    "SELECT * FROM bp_mp_security.audit_log",
    "UPDATE bp_mp_security.audit_log SET event_type='LOGIN_REJECTED'",
    "DELETE FROM bp_mp_security.audit_log",
    "TRUNCATE bp_mp_security.audit_log",
    "INSERT INTO bp_mp_security.audit_log(event_type) VALUES('LOGIN_ACCEPTED')",
    "DROP TABLE bp_mp_security.audit_log",
    "CREATE TABLE bp_mp_security.evil(id int)"
  ]) await assert.rejects(db.query(sql),/permission denied|must be owner/);
  await db.exec("RESET ROLE");
  const rows=(await db.query("SELECT event_type,subject_hash,occurred_at FROM bp_mp_security.audit_log")).rows;
  assert.equal(rows.length,1);assert.equal(rows[0].event_type,"LOGIN_ACCEPTED");
  assert.equal(rows[0].subject_hash,auditSubject(account,key));assert.notEqual(rows[0].subject_hash,account);
  assert.equal(JSON.stringify(rows).includes(account),false);
  assert.ok(rows[0].occurred_at);
});
test("notification queued transactionally only for enabled accounts; provider request contains fixed confirmation only",async t=>{
  const db=await database(t),store=createStore(db,code,{emailEnabled:true,auditKey:key});
  const {email}=await register(store,account,"alice");
  const job=await store.claimNotification();assert.equal(job.email,email);assert.equal(job.attempts,1);
  assert.equal(await store.claimNotification(),null); // lease avoids duplicate send
  let request;
  const send=createEmailSender({from:"sender@example.invalid",apiKey:"test"},origin,async(url,opts)=>{
    request={url,opts};
    return new Response(JSON.stringify({id:"fake-provider-id"}),{status:200});
  });
  assert.deepEqual(await send(job),{accepted:true,retryable:true});
  assert.equal(request.url,"https://api.resend.com/emails");
  assert.equal(request.opts.headers["Idempotency-Key"],"bp-account-"+job.notification_id);
  const body=JSON.parse(request.opts.body);
  assert.deepEqual(body.to,[email]);assert.match(body.text,/account has been created/);assert.match(body.text,/marketplace\/login/);
  assert.equal(request.opts.body.includes(account),false);
  await store.finishNotification(job,"accepted");
  assert.equal(await store.notificationStatus(account),"accepted");
  const disabled=createStore(db,code);await register(disabled,other,"bob");
  assert.equal(await disabled.notificationStatus(other),null);
});
test("notification retry uses same idempotency key, bounded retries and explicit provider acceptance",async t=>{
  const db=await database(t),store=createStore(db,code,{emailEnabled:true,auditKey:key});
  await register(store,account,"retry");
  const calls=[];let fail=true;
  const send=createEmailSender({from:"sender@example.invalid",apiKey:"test"},origin,async(url,opts)=>{
    calls.push(opts.headers["Idempotency-Key"]);return fail?new Response("temporary",{status:503}):new Response(JSON.stringify({id:"ok"}),{status:200});
  });
  const worker=createNotificationWorker(store,send);
  await Promise.all([worker.flush(),worker.flush()]);assert.equal(calls.length,1);
  assert.equal(await store.notificationStatus(account),"pending");
  await db.query("UPDATE bp_mp_notifications SET next_attempt_at=now()-interval '1 minute'");
  fail=false;await worker.flush();
  assert.equal(await store.notificationStatus(account),"accepted");
  assert.equal(calls[0],calls[1]);
  assert.equal((await db.query("SELECT event_type FROM bp_mp_security.audit_log")).rows[0].event_type,"NOTIFICATION_ACCEPTED");
});
test("notification failures cannot trigger unbounded attempts or paid overage",async t=>{
  const db=await database(t),store=createStore(db,code,{emailEnabled:true,auditKey:key});
  await register(store,account,"failure");let calls=0;
  const worker=createNotificationWorker(store,async()=>{calls++;return {accepted:false,retryable:true};});
  for(let i=0;i<7;i++){await db.query("UPDATE bp_mp_notifications SET next_attempt_at=now()-interval '1 minute'");await worker.flush();}
  assert.equal(calls,5);assert.equal(await store.notificationStatus(account),"failed");
  assert.equal((await db.query("SELECT event_type FROM bp_mp_security.audit_log")).rows[0].event_type,"NOTIFICATION_FAILED");
});
test("self-service deletion needs session, matching origin, password and explicit confirmation; leaves AWS license intact",async t=>{
  const db=await database(t),store=createStore(db,code,{emailEnabled:true,auditKey:key});
  const {email}=await register(store,account,"delete");
  const session=token();await store.session(account,digest(session));
  await register(store,other,"keep");
  const app=express();installRoutes(app,config,store,async()=>{throw Error("unused");},{refresh:async()=>{}},{secureCookies:false});
  const server=app.listen(0,"127.0.0.1");await new Promise(r=>server.once("listening",r));t.after(()=>new Promise(r=>server.close(r)));
  const base="http://127.0.0.1:"+server.address().port,cookie="bp_marketplace_session="+session;
  const post=(body,requestOrigin=origin,authenticated=true)=>fetch(base+"/marketplace/delete-account",{method:"POST",redirect:"manual",headers:{origin:requestOrigin,"content-type":"application/x-www-form-urlencoded",...(authenticated?{cookie}:{})},body:new URLSearchParams(body)});
  assert.equal((await post({password:"long-test-password",confirm:"yes"},origin,false)).status,303);
  assert.equal((await post({password:"long-test-password",confirm:"yes"},"https://attacker.invalid")).status,403);
  assert.equal((await post({password:"wrong-long-password",confirm:"yes"})).status,400);
  assert.equal((await post({password:"long-test-password"})).status,400);
  assert.ok(await store.findBuyer(email));
  const deleted=await post({password:"long-test-password",confirm:"yes"});
  assert.equal(deleted.status,200);assert.match(await deleted.text(),/BidPilot account deleted/);
  assert.equal(await store.findBuyer(email),null);assert.equal(await store.getSession(digest(session)),null);
  assert.equal(await store.notificationStatus(account),null);
  assert.ok(await store.findBuyer("keep@example.invalid"));
  assert.equal((await db.query("SELECT count(*)::int AS n FROM bp_mp_licenses WHERE aws_account_id=$1",[account])).rows[0].n,1);
  const logs=(await db.query("SELECT event_type,subject_hash FROM bp_mp_security.audit_log")).rows;
  assert.ok(logs.some(l=>l.event_type==="ACCOUNT_DELETED"&&l.subject_hash===auditSubject(account,key)));
});
test("retention dry run and apply delete only expired inactive account data, preserve active and recent licenses, and require fresh queue",async t=>{
  const db=await database(t),store=createStore(db,code,{emailEnabled:true});
  const expired="111111111111",active="222222222222",recent="444444444444";
  await register(store,expired,"expired");await register(store,active,"active");await register(store,recent,"recent");
  await db.query("UPDATE bp_mp_licenses SET state='revoked',updated_at=now()-interval '29 days' WHERE aws_account_id=$1",[expired]);
  await db.query("UPDATE bp_mp_licenses SET state='active',updated_at=now()-interval '45 days' WHERE aws_account_id=$1",[active]);
  await db.query("UPDATE bp_mp_licenses SET state='revoked',updated_at=now()-interval '2 days' WHERE aws_account_id=$1",[recent]);
  await store.session(expired,digest("obsolete-session"));
  await assert.rejects(retentionMaintenance(db,code),/sync must be fresh/);
  await store.markSync();
  const plan=await retentionMaintenance(db,code);assert.equal(plan.accounts,1);assert.equal(plan.applied,false);
  assert.ok(await store.findBuyer("expired@example.invalid"));
  const result=await retentionMaintenance(db,code,{apply:true});assert.equal(result.applied,true);
  assert.equal(await store.findBuyer("expired@example.invalid"),null);assert.equal(await store.getSession(digest("obsolete-session")),null);
  assert.ok(await store.findBuyer("active@example.invalid"));assert.ok(await store.findBuyer("recent@example.invalid"));
  assert.equal((await db.query("SELECT count(*)::int n FROM bp_mp_licenses")).rows[0].n,2);
  assert.equal(await store.notificationStatus(expired),null);
  assert.equal((await db.query("SELECT event_type FROM bp_mp_security.audit_log")).rows[0].event_type,"RETENTION_PURGE");
});

test("migration accepts a disabled permission group but rejects elevated attributes",async()=>{
  const calls=[];const db={query:async(sql)=>{calls.push(sql);return {rows:sql.startsWith("SELECT rolcanlogin")?[{rolcanlogin:false,rolsuper:false,rolcreaterole:false,rolcreatedb:false,rolbypassrls:false}]:[]};}};
  await migrateSecurity(db);assert.equal(calls.at(-1),"COMMIT");assert.ok(calls.includes(RUNTIME_GRANTS));
  await assert.rejects(migrateSecurity({query:async()=>({rows:[{rolcanlogin:false,rolcreaterole:true}]})}),/nonprivileged runtime permission role/);
});
