import test, { before, after } from "node:test";
import assert from "node:assert/strict";
import express from "express";
import { PGlite } from "@electric-sql/pglite";
import { SCHEMA, createStore, digest, token, hashPassword, verifyPassword, normalizeLicense, resolvedBuyer, parseLicenseEvent } from "../server/marketplace/core.mjs";
import { configuration, createQueueSync, installRoutes } from "../server/marketplace/index.mjs";
const productCode="test-product-code", productId="prod-test", accountId="111111111111", sellerAccountId="222222222222";
const licenseArn="arn:aws:license-manager::222222222222:license:l-abc";
const config={productCode,productId,sellerAccountId,origin:"https://bidpilot.test",aiEnabled:true,accountAiLimit:2,globalAiLimit:3,accountParseLimit:2,globalParseLimit:3};
let db, store;
before(async()=>{db=new PGlite(); await db.exec(SCHEMA); store=createStore(db,productCode);});
after(async()=>{await db.close();});
function awsEvent(type,time,overrides={}) {
  return {id:token(),"detail-type":type,source:"aws.agreement-marketplace",account:sellerAccountId,time,detail:{catalog:"AWSMarketplace",product:{id:productId,code:productCode},license:{arn:"aws:license-manager:us-east-1:222222222222:l-abc"},acceptor:{accountId}},...overrides};
}
const event=(state,time)=>parseLicenseEvent(awsEvent(state==="active"?"License Updated - Manufacturer":"License Deprovisioned - Manufacturer",time),config);
const testEpoch=Date.now()-100000;
const time=n=>new Date(testEpoch+n*1000).toISOString();

test("Marketplace remains disabled unless explicitly enabled; missing config fails closed",()=>{
  assert.equal(configuration({}),null);
  assert.throws(()=>configuration({MARKETPLACE_ENABLED:"true"}));
});
test("Marketplace deployment refuses disabled or malformed authentication without breaking other demos",async()=>{
  const signals = [
    {MARKETPLACE_REQUIRED:"true"},
    {RENDER_EXTERNAL_URL:"https://bidpilot-ai.onrender.com"},
    {RENDER_EXTERNAL_HOSTNAME:"bidpilot-ai.onrender.com"},
    {RENDER:"true",RENDER_SERVICE_NAME:"bidpilot-ai"},
    {MARKETPLACE_DATABASE_URL:"test",AWS_MARKETPLACE_PRODUCT_CODE:productCode}
  ];
  for(const signal of signals){
    assert.throws(()=>configuration(signal),/authentication is required/);
    for(const flag of ["false","TRUE"," true ",""]) {
      assert.throws(()=>configuration({...signal,MARKETPLACE_ENABLED:flag}),/authentication is required/);
    }
  }
  assert.equal(configuration({RENDER:"true",RENDER_SERVICE_NAME:"bidpilot-voice-demo",RENDER_EXTERNAL_URL:"https://bidpilot-voice-demo.onrender.com",MARKETPLACE_ENABLED:"false"}),null);
});

test("ResolveCustomer validates product, account, and license; no legacy identifier",()=>{
  const data={CustomerAWSAccountId:accountId,LicenseArn:licenseArn,ProductCode:productCode};
  assert.deepEqual(resolvedBuyer(data,productCode),{accountId,licenseArn,productCode});
  assert.throws(()=>resolvedBuyer({...data,ProductCode:"wrong"},productCode));
  assert.throws(()=>resolvedBuyer({...data,CustomerAWSAccountId:"invalid"},productCode));
  assert.throws(()=>resolvedBuyer({...data,LicenseArn:undefined},productCode));
});
test("documented global and regional license formats identify the same license without accepting other resources",()=>{
  for (const v of [licenseArn, "aws:license-manager:us-east-1:222222222222:l-abc","arn:aws:license-manager:us-east-1:222222222222:license:l-abc"]) assert.equal(normalizeLicense(v),licenseArn);
  for (const v of ["arn:aws:s3:::l-abc","arn:aws:license-manager::222222222222:grant:l-abc","arn:aws:license-manager::123:license:l-abc","arn:aws:license-manager::222222222222:license:l-abc/other"]) assert.equal(normalizeLicense(v),null);
  assert.notEqual(normalizeLicense("arn:aws:license-manager::111111111111:license:l-abc"),licenseArn);
  assert.equal(parseLicenseEvent(awsEvent("License Updated - Manufacturer",time(1)),config).licenseArn,licenseArn);
});
test("passwords are salted, verified, and not stored in plaintext",async()=>{
  const p="test-password-long";
  const a=await hashPassword(p),b=await hashPassword(p);
  assert.notEqual(a,b); assert.notEqual(a,p);
  assert.equal(await verifyPassword(p,a),true);
  assert.equal(await verifyPassword("wrong-password",a),false);
  assert.equal(await verifyPassword(p,null),false);
});
test("registration is single-use, creates a pending buyer, and does not activate upon ResolveCustomer",async()=>{
  const identity={accountId,licenseArn,productCode};
  assert.equal(await store.beginRegistration(identity,digest("aws-token"),digest("ticket")),"new");
  assert.equal(await store.beginRegistration(identity,digest("aws-token"),digest("other-ticket")),"replayed");
  const buyer=await store.completeRegistration(digest("ticket"),"test@example.com",await hashPassword("long-test-password"));
  assert.equal(buyer.aws_account_id,accountId);
  assert.equal(await store.completeRegistration(digest("ticket"),"other@example.com","invalid"),null);
  await store.session(accountId,digest("session"));
  assert.equal((await store.getSession(digest("session"))).active,false);
  assert.equal(await store.beginRegistration(identity,digest("new-token"),digest("new-ticket")),"existing");
});
test("license event schema rejects spoofed seller and ignores unrelated product",()=>{
  const good=awsEvent("License Updated - Manufacturer",time(1));
  assert.equal(parseLicenseEvent(good,config).state,"active");
  assert.throws(()=>parseLicenseEvent({...good,account:"333333333333"},config));
  assert.equal(parseLicenseEvent({...good,detail:{...good.detail,product:{id:"unrelated",code:"other"}}},config),null);
});
test("event ordering, duplicate delivery and revocation are safe",async()=>{
  await store.applyEvent(event("active",time(2)));
  assert.equal((await store.getSession(digest("session"))).active,true);
  await store.applyEvent(event("revoked",time(3)));
  await store.applyEvent(event("active",time(2))); // late replay
  await store.applyEvent(event("active",time(3))); // tie cannot reinstate
  assert.equal((await store.getSession(digest("session"))).active,false);
  await store.applyEvent(event("active",time(4)));
  assert.equal((await store.getSession(digest("session"))).active,true);
});
test("queue processes before acknowledging, and old checkpoint blocks access",async()=>{
  let pending=[{Body:JSON.stringify(awsEvent("License Updated - Manufacturer",time(5))),ReceiptHandle:"receipt"}],removed=[];
  const queue={receive:async()=>pending.splice(0),remove:async r=>removed.push(r)};
  const sync=createQueueSync(store,config,queue);
  await sync.refresh(); assert.deepEqual(removed,["receipt"]); assert.ok(await store.lastSync());
  const old=createQueueSync({...store,lastSync:async()=>new Date(Date.now()-13*86400_000)},config,queue);
  await assert.rejects(old.refresh(),/checkpoint too old/);
});
test("database quota limits per customer and total, including concurrency",async()=>{
  const results=await Promise.all(Array.from({length:5},()=>store.reserve(accountId,"unit-test",2,3)));
  assert.equal(results.filter(Boolean).length,2);
  assert.equal(await store.reserve("333333333333","unit-test",2,3),true);
  assert.equal(await store.reserve("444444444444","unit-test",2,3),false);
});
test("HTTP lifecycle: token validation, registration, pending access, active access, quota, CSRF, revocation and signout",async t=>{
  const newAccount="555555555555",newLicense="arn:aws:license-manager::222222222222:license:l-http";
  const app=express(); let failSync=false;
  installRoutes(app,config,store,async raw=>{
    if(raw==="permission-denied-test") throw Object.assign(new Error("secret-message-must-not-be-returned"),{name:"AccessDeniedException"});
    if(raw==="wrong-product-test") return {CustomerAWSAccountId:newAccount,LicenseArn:newLicense,ProductCode:"wrong"};
    if(raw!=="valid-token") throw new Error("bad token");
    return {CustomerAWSAccountId:newAccount,LicenseArn:newLicense,ProductCode:productCode};
  },{refresh:async()=>{if(failSync) throw new Error("SQS unavailable");}},{secureCookies:false});
  app.use(express.json());
  app.post("/api/analyze-opportunity",(req,res)=>res.json({success:true}));
  app.get("/",(req,res)=>res.send("app"));
  const server=app.listen(0,"127.0.0.1");
  await new Promise(r=>server.once("listening",r));
  t.after(()=>new Promise(r=>server.close(r)));
  const base="http://127.0.0.1:"+server.address().port;
  let cookie="";
  const get=path=>fetch(base+path,{redirect:"manual",headers:{cookie}});
  const post=(path,body,origin=config.origin)=>fetch(base+path,{method:"POST",redirect:"manual",headers:{"content-type":"application/x-www-form-urlencoded",origin,cookie},body:new URLSearchParams(body)});
  assert.equal((await get("/")).status,303);
  assert.equal((await get("/marketplace/login")).headers.get("referrer-policy"),"same-origin");
  const invalidCredentials={email:"not-a-user@example.invalid",password:"this-is-a-synthetic-test"};
  assert.equal((await post("/marketplace/login",invalidCredentials,"null")).status,403);
  assert.equal((await post("/marketplace/login",invalidCredentials,"https://attacker.test")).status,403);
  assert.equal((await post("/marketplace/login",invalidCredentials)).status,401);
  assert.equal((await post("/api/analyze-opportunity",{})).status,401);
  assert.equal((await post("/aws-marketplace/register",{"x-amzn-marketplace-token":"invalid"})).status,400);
  const permission=await post("/aws-marketplace/register",{"x-amzn-marketplace-token":"permission-denied-test"});
  assert.equal(permission.status,400); const errorPage=await permission.text();
  assert.match(errorPage,/BP-MP-PERMISSION/); assert.doesNotMatch(errorPage,/secret-message-must-not-be-returned/);
  const mismatch=await post("/aws-marketplace/register",{"x-amzn-marketplace-token":"wrong-product-test"});
  assert.equal(mismatch.status,400); assert.match(await mismatch.text(),/BP-MP-PRODUCT/);
  const reg=await post("/aws-marketplace/register",{"x-amzn-marketplace-token":"valid-token"},"https://aws.amazon.com");
  assert.equal(reg.status,303); assert.equal(reg.headers.get("location"),"/aws-marketplace/complete");
  cookie=reg.headers.get("set-cookie").split(";")[0];
  assert.equal((await get("/aws-marketplace/complete")).headers.get("referrer-policy"),"same-origin");
  assert.equal((await post("/aws-marketplace/complete",{email:"new@example.com",password:"new-password-long",notice:"yes"},"https://attacker.test")).status,403);
  const complete=await post("/aws-marketplace/complete",{email:"new@example.com",password:"new-password-long",notice:"yes"});
  assert.equal(complete.status,303);
  const cookies=complete.headers.getSetCookie(); cookie=cookies.find(c=>c.startsWith("bp_marketplace_session=")).split(";")[0];
  assert.equal((await post("/api/analyze-opportunity",{})).status,403);
  await store.applyEvent({accountId:newAccount,licenseArn:newLicense,productCode,state:"active",at:time(6),id:"http-active"});
  assert.equal((await get("/")).status,200);
  assert.equal((await post("/api/analyze-opportunity",{},"https://attacker.test")).status,403);
  assert.equal((await post("/api/analyze-opportunity",{})).status,200);
  assert.equal((await post("/api/analyze-opportunity",{})).status,200);
  assert.equal((await post("/api/analyze-opportunity",{})).status,429);
  failSync=true;
  assert.equal((await post("/api/analyze-opportunity",{})).status,503);
  failSync=false;
  await store.applyEvent({accountId:newAccount,licenseArn:newLicense,productCode,state:"revoked",at:time(7),id:"http-revoked"});
  assert.equal((await post("/api/analyze-opportunity",{})).status,403);
  assert.equal((await post("/marketplace/logout",{})).status,303);
  assert.equal((await post("/api/analyze-opportunity",{})).status,401);
});

test("seller-only synthetic test permits entitled seller analysis, proposal and local review with separate quotas", async t => {
  const testConfig={...config,aiEnabled:false,aiTestMode:true};
  let sessionAccount=sellerAccountId, active=true, reserves=0, reviewReserves=0;
  const fakeStore={
    getSession:async()=>({aws_account_id:sessionAccount,active}),
    reserve:async(_account,category)=>{if(category==="review"){reviewReserves++;return reviewReserves<=1;} reserves++; return reserves<=2;}
  };
  const app=express();
  installRoutes(app,testConfig,fakeStore,async()=>{}, {refresh:async()=>{}},{secureCookies:false});
  app.post("/api/analyze-opportunity",(req,res)=>res.json({success:true}));
  app.post("/api/generate-proposal",(req,res)=>res.json({success:true}));
  app.post("/api/readiness-review",(req,res)=>res.json({success:true}));
  const server=app.listen(0,"127.0.0.1");
  await new Promise(r=>server.once("listening",r));
  t.after(()=>new Promise(r=>server.close(r)));
  const base="http://127.0.0.1:"+server.address().port;
  const cookie="bp_marketplace_session="+token();
  const post=(path,origin=config.origin,withCookie=true)=>fetch(base+path,{method:"POST",headers:{origin,...(withCookie?{cookie}:{})}});
  assert.equal((await post("/api/analyze-opportunity",config.origin,false)).status,401);
  assert.equal((await post("/api/analyze-opportunity","https://attacker.test")).status,403);
  assert.equal((await post("/api/generate-proposal",config.origin,false)).status,401);
  assert.equal((await post("/api/generate-proposal","https://attacker.test")).status,403);
  assert.equal((await post("/api/readiness-review",config.origin,false)).status,401);
  assert.equal((await post("/api/readiness-review","https://attacker.test")).status,403);
  sessionAccount=accountId;
  assert.equal((await post("/api/readiness-review")).status,503);
  assert.equal((await post("/api/generate-proposal")).status,503);
  assert.equal((await post("/api/analyze-opportunity")).status,503);
  sessionAccount=sellerAccountId;
  active=false;
  assert.equal((await post("/api/analyze-opportunity")).status,403);
  assert.equal((await post("/api/generate-proposal")).status,403);
  assert.equal((await post("/api/readiness-review")).status,403);
  active=true;
  assert.equal(reserves,0);
  assert.equal(reviewReserves,0);
  assert.equal((await post("/api/analyze-opportunity")).status,200);
  assert.equal((await post("/api/generate-proposal")).status,200);
  assert.equal((await post("/api/generate-proposal")).status,429);
  assert.equal(reserves,3);
  assert.equal((await post("/api/readiness-review")).status,200);
  assert.equal((await post("/api/readiness-review")).status,429);
  assert.equal(reserves,3);
  assert.equal(reviewReserves,2);
});
test("synthetic test configuration requires explicit model and cannot coexist with general AI",()=>{
  const env={MARKETPLACE_ENABLED:"true",MARKETPLACE_PUBLIC_ORIGIN:"https://bidpilot.test",MARKETPLACE_DATABASE_URL:"test",AWS_MARKETPLACE_PRODUCT_CODE:productCode,AWS_MARKETPLACE_PRODUCT_ID:productId,AWS_MARKETPLACE_SELLER_ACCOUNT_ID:sellerAccountId,AWS_MARKETPLACE_QUEUE_URL:"https://sqs.us-east-1.amazonaws.com/"+sellerAccountId+"/test",MARKETPLACE_AI_TEST_MODE:"true"};
  assert.throws(()=>configuration(env),/explicitly selected model/);
  const configured={...env,GEMINI_API_KEY:"test",GEMINI_MODEL:"gemini-test"};
  assert.equal(configuration(configured).aiTestMode,true);
  assert.equal(configuration(configured).aiEnabled,false);
  assert.throws(()=>configuration({...configured,MARKETPLACE_AI_ENABLED:"true"}),/mutually exclusive/);
});

test("limited external evaluation needs an explicit valid allowlist and keeps general AI disabled",()=>{
  const env={MARKETPLACE_ENABLED:"true",MARKETPLACE_PUBLIC_ORIGIN:"https://bidpilot.test",
    MARKETPLACE_DATABASE_URL:"test",AWS_MARKETPLACE_PRODUCT_CODE:productCode,AWS_MARKETPLACE_PRODUCT_ID:productId,
    AWS_MARKETPLACE_SELLER_ACCOUNT_ID:sellerAccountId,AWS_MARKETPLACE_QUEUE_URL:"https://sqs.us-east-1.amazonaws.com/"+sellerAccountId+"/test",
    MARKETPLACE_AI_TEST_MODE:"true",GEMINI_API_KEY:"test",GEMINI_MODEL:"gemini-test"};
  assert.deepEqual(configuration(env).aiTestBuyerAccounts,[]);
  assert.equal(configuration(env).freeSampleEnabled,false);
  assert.equal(configuration({...env,MARKETPLACE_FREE_SAMPLE_ENABLED:"true"}).freeSampleEnabled,true);
  assert.throws(()=>configuration({...env,MARKETPLACE_AI_TEST_MODE:"false",MARKETPLACE_FREE_SAMPLE_ENABLED:"true"}),/Free sample requires/);
  assert.deepEqual(configuration({...env,MARKETPLACE_AI_TEST_BUYER_ACCOUNT_IDS:accountId+","+accountId}).aiTestBuyerAccounts,[accountId]);
  assert.throws(()=>configuration({...env,MARKETPLACE_AI_TEST_BUYER_ACCOUNT_IDS:"*"}),/allowlist/);
  assert.throws(()=>configuration({...env,MARKETPLACE_AI_TEST_MODE:"false",MARKETPLACE_AI_TEST_BUYER_ACCOUNT_IDS:accountId}),/allowlist/);
  assert.throws(()=>configuration({...env,MARKETPLACE_AI_TEST_BUYER_ACCOUNT_IDS:Array.from({length:11},(_,i)=>String(100000000000+i)).join(",")}),/allowlist/);
});

test("invited external test buyer is isolated, licensed, capped, and cannot upload",async t=>{
  const testConfig={...config,aiEnabled:false,aiTestMode:true,aiTestBuyerAccounts:[accountId],accountAiLimit:20,globalAiLimit:100};
  let sessionAccount=accountId,active=true,reservations=[],aiCount=0;
  const fakeStore={
    getSession:async()=>({email:"fictional@example.invalid",aws_account_id:sessionAccount,active}),
    reserve:async(account,category,perAccount,global)=>{
      reservations.push({account,category,perAccount,global});
      return category==="review" || ++aiCount<=perAccount;
    }
  };
  const app=express();
  installRoutes(app,testConfig,fakeStore,async()=>{}, {refresh:async()=>{}}, {secureCookies:false});
  for(const path of ["analyze-opportunity","generate-proposal","readiness-review","parse-document","unknown-ai"]) app.post("/api/"+path,(req,res)=>res.json({success:true}));
  const server=app.listen(0,"127.0.0.1"); await new Promise(r=>server.once("listening",r)); t.after(()=>new Promise(r=>server.close(r)));
  const base="http://127.0.0.1:"+server.address().port,cookie="bp_marketplace_session="+token();
  const post=(path,origin= config.origin,withCookie=true)=>fetch(base+"/api/"+path,{method:"POST",headers:{origin,...(withCookie?{cookie}:{})}});
  const status=async()=>await (await fetch(base+"/marketplace/session",{headers:{cookie}})).json();
  assert.equal((await status()).aiTestMode,true);
  assert.equal((await status()).sampleOnly,true);
  assert.equal((await status()).aiAccountLimit,3);
  assert.equal((await status()).aiGlobalLimit,10);
  assert.equal((await post("analyze-opportunity",config.origin,false)).status,401);
  assert.equal((await post("analyze-opportunity","https://other.test")).status,403);
  assert.equal((await post("parse-document")).status,403);
  assert.equal((await post("unknown-ai")).status,503);
  active=false;
  assert.equal((await status()).aiTestMode,false);
  assert.equal((await post("generate-proposal")).status,403);
  active=true; sessionAccount="666666666666";
  assert.equal((await status()).aiTestMode,false);
  assert.equal((await post("analyze-opportunity")).status,503);
  assert.equal((await post("readiness-review")).status,503);
  assert.equal((await post("parse-document")).status,403);
  assert.equal(reservations.length,0);
  sessionAccount=accountId;
  for(const path of ["analyze-opportunity","generate-proposal","generate-proposal"]) assert.equal((await post(path)).status,200);
  assert.equal((await post("generate-proposal")).status,429);
  assert.deepEqual(reservations[0],{account:accountId,category:"ai",perAccount:3,global:10});
  assert.equal((await post("readiness-review")).status,200);
  assert.equal(reservations.at(-1).category,"review");
});

test("opt-in fixed sample routes all licensed buyers including the seller to local quotas even if invited",async t=>{
  const enabled={...config,aiEnabled:false,aiTestMode:true,freeSampleEnabled:true,aiTestBuyerAccounts:[accountId],
    sampleAccountLimit:20,sampleGlobalLimit:100};
  let currentAccount=accountId,active=true,attempts=[],synced=true;
  const fakeStore={getSession:async()=>({email:"test@example.invalid",aws_account_id:currentAccount,active}),
    reserve:async(account,category,perAccount,global)=>{attempts.push({account,category,perAccount,global});return attempts.length<5;}};
  const app=express();
  installRoutes(app,enabled,fakeStore,async()=>{}, {refresh:async()=>{if(!synced)throw Error("unavailable");}}, {secureCookies:false});
  for(const path of ["analyze-opportunity","generate-proposal","readiness-review","parse-document","unknown-ai"])
    app.post("/api/"+path,(req,res)=>res.json({local:res.locals.freeSample===true}));
  const server=app.listen(0,"127.0.0.1"); await new Promise(r=>server.once("listening",r)); t.after(()=>new Promise(r=>server.close(r)));
  const base="http://127.0.0.1:"+server.address().port,cookie="bp_marketplace_session="+token();
  const post=(path,origin=config.origin,withCookie=true)=>fetch(base+"/api/"+path,{method:"POST",headers:{origin,...(withCookie?{cookie}:{})}});
  const session=async()=>await (await fetch(base+"/marketplace/session",{headers:{cookie}})).json();
  assert.equal((await session()).localSampleMode,true);
  assert.equal((await session()).aiTestMode,false);
  assert.equal((await post("analyze-opportunity",config.origin,false)).status,401);
  assert.equal((await post("analyze-opportunity","https://other.test")).status,403);
  assert.equal((await post("parse-document")).status,403);
  assert.equal((await post("unknown-ai")).status,503);
  active=false; assert.equal((await post("generate-proposal")).status,403); assert.equal((await session()).localSampleMode,false);
  active=true; synced=false; assert.equal((await post("readiness-review")).status,503); synced=true;
  for(const path of ["analyze-opportunity","generate-proposal","readiness-review"]) {
    const res=await post(path); assert.equal(res.status,200); assert.deepEqual(await res.json(),{local:true});
  }
  assert.deepEqual(attempts[0],{account:accountId,category:"sample",perAccount:20,global:100});
  currentAccount=sellerAccountId;
  const sellerSession=await session();
  assert.equal(sellerSession.localSampleMode,true);
  assert.equal(sellerSession.aiTestMode,false);
  assert.equal(sellerSession.sampleOnly,true);
  assert.equal((await post("parse-document")).status,403);
  assert.equal((await post("unknown-ai")).status,503);
  const seller=await post("generate-proposal"); assert.equal(seller.status,200); assert.deepEqual(await seller.json(),{local:true});
  assert.deepEqual(attempts.at(-1),{account:sellerAccountId,category:"sample",perAccount:20,global:100});
  currentAccount=accountId;
  assert.equal((await post("generate-proposal")).status,429);
  const privacy=await fetch(base+"/marketplace/privacy"); assert.equal(privacy.status,200);
  const disclosure=await privacy.text();
  assert.match(disclosure,/Privacy and data notice/);
  assert.match(disclosure,/30-day retention/);
  assert.match(disclosure,/seven-day backup cycle/);
  assert.match(disclosure,/standard free evaluation uses no external AI/);
  const login=await fetch(base+"/marketplace/login");
  assert.match(await login.text(),/built-in fictional sample/);
});
