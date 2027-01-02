import express from "express";
import pg from "pg";
import { MarketplaceMeteringClient, ResolveCustomerCommand } from "@aws-sdk/client-marketplace-metering";
import { SQSClient, ReceiveMessageCommand, DeleteMessageCommand } from "@aws-sdk/client-sqs";
import { assertAuditRole } from "./audit.mjs";
import { notificationConfiguration, createEmailSender, createNotificationWorker } from "./notification.mjs";
import { createStore, digest, emailAddress, hashPassword, parseLicenseEvent, resolvedBuyer, token, validAccount, validPassword, verifyPassword } from "./core.mjs";

const SESSION = "bp_marketplace_session", TICKET = "bp_marketplace_ticket";
const parseCookies = req => Object.fromEntries((req.headers.cookie || "").split(";").map(p => p.trim().split(/=(.*)/s, 2)).filter(a => a.length === 2));
const cookieToken = (req, name) => {
  const value = parseCookies(req)[name];
  return typeof value === "string" && /^[A-Za-z0-9_-]{43}$/.test(value) ? value : null;
};
const esc = s => String(s ?? "").replace(/[&<>"']/g, c=>({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[c]));
const delayLimit = 12 * 24 * 60 * 60 * 1000; // queue retention MUST be 14 days
function page(res,title,body,status=200) {
  return res.status(status).type("html").set({
    "Cache-Control":"no-store",
    "Content-Security-Policy":"default-src 'none'; style-src 'unsafe-inline'; form-action 'self'; frame-ancestors 'none'; base-uri 'none'",
    "X-Content-Type-Options":"nosniff",
    // Preserve the Origin header on same-origin form POSTs, without sending cross-site referrers.
    "Referrer-Policy":"same-origin"
  }).send(`<!doctype html><html lang="en"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>${esc(title)} | BidPilot AI</title><style>
  *{box-sizing:border-box}body{font:16px system-ui,sans-serif;background:#081b38;color:#e6f0ff;margin:0;min-height:100vh;display:grid;place-items:center;padding:24px}main{width:min(100%,520px);padding:32px;border-radius:18px;background:#102b53;border:1px solid #315480}h1{font-size:26px;margin:12px 0}p{line-height:1.5;color:#d4e4f7}label{display:block;margin:16px 0 6px;font-weight:600}input:not([type=checkbox]){display:block;width:100%;border:1px solid #698ab3;background:#091f41;color:white;padding:12px;border-radius:8px;font:inherit}button,.button{display:inline-block;background:#4cddf3;color:#07213c;padding:12px 18px;border:0;border-radius:8px;font-weight:700;font-size:16px;text-decoration:none;cursor:pointer;margin-top:18px}a{color:#91ddff}small{color:#a5c7e9}.brand{font-weight:800;color:#69e3f4}.check{font-size:14px;line-height:1.5;font-weight:400}.status{padding:12px;background:#092147;border-radius:8px}.foot{margin-top:24px;font-size:13px}</style>
  <main><div class="brand">BidPilot AI <small>by Converture</small></div><h1>${esc(title)}</h1>${body}
  <p class="foot">Need help? Contact <a href="mailto:bfarah@converture.com">bfarah@converture.com</a> for account, product, or security support. <a href="/marketplace/privacy">Privacy &amp; data notice</a>.</p></main></html>`);
}
const notice = "<p class='status'>Free edition for adult professional evaluation only. Use the built-in fictional sample; do not submit real procurement documents or personal, confidential, classified, or export-controlled information to the workspace. The free sample uses illustrative local results, not live generative AI. Separately authorized technical tests use only fixed synthetic data. See the privacy and data notice below.</p>";
const signInForm = msg => `${msg ? "<p>"+esc(msg)+"</p>" : ""}${notice}<form method="post" action="/marketplace/login"><label>Email address</label><input name="email" type="email" required maxlength="254" autocomplete="email"><label>Password</label><input name="password" type="password" required minlength="12" maxlength="128" autocomplete="current-password"><button>Sign in</button></form><p>New buyer? Start from the AWS Marketplace product listing.</p>`;
const signUpForm = `${notice}<form method="post" action="/aws-marketplace/complete"><label>Email address</label><input name="email" type="email" required maxlength="254" autocomplete="email"><label>Choose a password</label><input name="password" type="password" required minlength="12" maxlength="128" autocomplete="new-password"><label class="check"><input type="checkbox" name="notice" value="yes" required> I have read the data notice and will use only the fictional evaluation workflow.</label><button>Create account</button></form><p>Your account is activated only after AWS confirms the license.</p>`;
const limit = (value, dflt, max) => {
  if (value === undefined || value === "") return dflt;
  const n = Number(value);
  if (!Number.isInteger(n) || n < 1 || n > max) throw new Error("Marketplace quota out of safe range");
  return n;
};
export function configuration(env=process.env) {
  if (env.MARKETPLACE_ENABLED !== "true") {
    // The Marketplace service must never fall back to the standalone, ungated
    // demo because its boolean flag was removed, misspelled or set to false.
    // Render supplies these documented deployment identifiers independently.
    const marketplaceDeployment = env.MARKETPLACE_REQUIRED === "true" ||
      env.RENDER_EXTERNAL_URL === "https://bidpilot-ai.onrender.com" ||
      env.RENDER_EXTERNAL_HOSTNAME === "bidpilot-ai.onrender.com" ||
      (env.RENDER === "true" && env.RENDER_SERVICE_NAME === "bidpilot-ai") ||
      Boolean(env.MARKETPLACE_DATABASE_URL && env.AWS_MARKETPLACE_PRODUCT_CODE);
    if (marketplaceDeployment) throw new Error("Marketplace authentication is required for this deployment");
    return null; // Local development and unrelated standalone demos.
  }
  const origin = env.MARKETPLACE_PUBLIC_ORIGIN;
  if (!origin || new URL(origin).origin !== origin || !origin.startsWith("https://")) throw new Error("MARKETPLACE_PUBLIC_ORIGIN must be an exact HTTPS origin");
  if (!env.MARKETPLACE_DATABASE_URL || !env.AWS_MARKETPLACE_PRODUCT_CODE || !env.AWS_MARKETPLACE_PRODUCT_ID ||
      !validAccount(env.AWS_MARKETPLACE_SELLER_ACCOUNT_ID) || !env.AWS_MARKETPLACE_QUEUE_URL) throw new Error("Incomplete Marketplace configuration");
  const queue = new URL(env.AWS_MARKETPLACE_QUEUE_URL);
  if (queue.protocol !== "https:" || !/^sqs\.[a-z0-9-]+\.amazonaws\.com$/.test(queue.hostname) ||
      !queue.pathname.startsWith("/"+env.AWS_MARKETPLACE_SELLER_ACCOUNT_ID+"/")) throw new Error("Expected dedicated seller-owned standard SQS queue URL");
  const aiEnabled = env.MARKETPLACE_AI_ENABLED === "true";
  const aiTestMode = env.MARKETPLACE_AI_TEST_MODE === "true";
  const freeSampleEnabled = env.MARKETPLACE_FREE_SAMPLE_ENABLED === "true";
  if (freeSampleEnabled && (!aiTestMode || aiEnabled)) throw new Error("Free sample requires restricted synthetic mode");
  // Explicit invitation only. A valid AWS subscription alone does not grant live AI.
  const invitedAccounts = (env.MARKETPLACE_AI_TEST_BUYER_ACCOUNT_IDS || "").trim();
  const aiTestBuyerAccounts = invitedAccounts ? [...new Set(invitedAccounts.split(",").map(s=>s.trim()))] : [];
  if (aiTestBuyerAccounts.length>10 || aiTestBuyerAccounts.some(id=>!validAccount(id)) ||
      (aiTestBuyerAccounts.length && !aiTestMode)) throw new Error("Invalid limited-evaluation buyer allowlist");
  if (aiTestMode && aiEnabled) throw new Error("Synthetic test mode and general AI access are mutually exclusive");
  if ((aiEnabled || aiTestMode) && (!env.GEMINI_API_KEY || !env.GEMINI_MODEL)) throw new Error("AI enabled without server credential and explicitly selected model");
  const auditEnabled=env.MARKETPLACE_AUDIT_ENABLED==="true";
  const auditKey=auditEnabled ? env.MARKETPLACE_AUDIT_KEY : null;
  if(auditEnabled && !/^[0-9a-f]{64}$/i.test(auditKey??"")) throw new Error("Protected audit logging requires a separate 32-byte hex audit key");
  const email=notificationConfiguration(env);
  return { auditEnabled,auditKey,email,origin, databaseUrl: env.MARKETPLACE_DATABASE_URL, queueUrl: queue.toString(),
    region: env.AWS_REGION || "us-east-1", productId: env.AWS_MARKETPLACE_PRODUCT_ID,
    productCode: env.AWS_MARKETPLACE_PRODUCT_CODE, sellerAccountId: env.AWS_MARKETPLACE_SELLER_ACCOUNT_ID,
    aiEnabled, aiTestMode, aiTestBuyerAccounts, freeSampleEnabled, sampleAccountLimit:20, sampleGlobalLimit:100, accountAiLimit: limit(env.MARKETPLACE_AI_PER_ACCOUNT_DAY,3,20),
    globalAiLimit: limit(env.MARKETPLACE_AI_GLOBAL_DAY,10,100), accountParseLimit: 20, globalParseLimit: 100 };
}
// Single shared polling loop. On-demand refresh tolerates Render cold-starts,
// while a stale or failed drain fails closed instead of using old access state.
export function createQueueSync(store, config, queue, {clock=Date.now}={}) {
  let lastOk = 0, inFlight = null, lastAttempt = 0;
  async function drain() {
    const checkpoint = await store.lastSync();
    if (checkpoint && clock() - new Date(checkpoint).getTime() > delayLimit) {
      throw new Error("Marketplace event checkpoint too old; reconcile licenses before reopening access");
    }
    for(let batch=0; batch<5; batch++) {
      const messages = await queue.receive();
      if (!messages.length) {
        await store.markSync();
        lastOk=clock();
        return;
      }
      for(const m of messages) {
        const event = parseLicenseEvent(JSON.parse(m.Body),config);
        if (event) await store.applyEvent(event);
        await queue.remove(m.ReceiptHandle);
      }
    }
    throw new Error("Marketplace event backlog; retry drain");
  }
  return {
    async refresh() {
      if (lastOk && clock()-lastOk < 30_000) return;
      if (inFlight) return inFlight;
      if (lastAttempt && clock()-lastAttempt < 5_000) throw new Error("Marketplace sync retry cooldown");
      lastAttempt=clock();
      inFlight=drain().finally(()=>{inFlight=null;});
      return inFlight;
    }
  };
}
function requestLimiter(windowMs, perKey, global) {
  let windowStart=0, entries=new Map(), count=0;
  return (req,res,next)=>{
    const now=Date.now();
    if(now-windowStart>=windowMs) {windowStart=now;entries=new Map();count=0;}
    const key=req.ip || "unknown";
    const n=entries.get(key)||0;
    if(n>=perKey || count>=global) return res.status(429).send("Too many requests. Please try again later.");
    entries.set(key,n+1); count++; next();
  };
}
// This does not grant a license, and must only be used after session and
// active-license checks. The operator verifies invitees are adult professional
// evaluators in supported US/Canada locations before adding their AWS account.
// In release sample mode even the seller follows the exact same local path.
// This enables an end-to-end self-subscription test without any Gemini calls.
const localSampleAccess = (config,buyer) => Boolean(config.freeSampleEnabled && config.aiTestMode && !config.aiEnabled && buyer?.active);
const syntheticAccess = (config,buyer) => Boolean(config.aiTestMode && buyer?.active && !localSampleAccess(config,buyer) &&
  (buyer.aws_account_id === config.sellerAccountId || config.aiTestBuyerAccounts?.includes(buyer.aws_account_id)));
const externalPreview = (config,buyer) => Boolean(config.aiTestMode && buyer &&
  buyer.aws_account_id !== config.sellerAccountId);
const syntheticQuota = (config,buyer) => ({
  account: externalPreview(config,buyer) ? Math.min(config.accountAiLimit,3) : config.accountAiLimit,
  global: config.aiTestBuyerAccounts?.length ? Math.min(config.globalAiLimit,10) : config.globalAiLimit
});
const evaluationNotice = (config,buyer) => {
  if (!config.aiTestMode) return "";
  if (!buyer?.active) return "<p>Live evaluation is available only with an active license and an approved test account.</p>";
  if (localSampleAccess(config,buyer)) return `<p class="status">Free fictional evaluation: run the built-in sample assessment, proposal template and readiness checklist without external AI. Custom uploads and live AI are disabled for this account. ${config.sampleAccountLimit} sample actions per account and ${config.sampleGlobalLimit} shared daily (UTC). Do not enter real or personal data.</p>`;
  if (!syntheticAccess(config,buyer)) return "<p>Limited evaluation: explore the preloaded fictional walkthrough. Live AI requires a separately approved test account. Custom uploads are disabled.</p>";
  const quotas=syntheticQuota(config,buyer);
  return `<p class="status">Limited evaluation: live AI uses only the built-in fictional RFP and fictional company profile. ${quotas.account} AI actions per AWS account per UTC day; ${quotas.global} shared across evaluation accounts. Actions that encounter errors may consume allowance. AI availability is not guaranteed. Readiness review is local. Do not enter real or personal data. ${externalPreview(config,buyer) ? "Custom uploads and AI refinement are disabled." : "Only the original synthetic RFP is supported for AI analysis."}</p>`;
};
export function installRoutes(app, config, store, resolve, sync, {secureCookies=true,notify=()=>Promise.resolve()}={}) {
  const form = express.urlencoded({extended:false,limit:"16kb",parameterLimit:10});
  const limitRegistration = requestLimiter(60_000,10,60);
  const limitLogin = requestLimiter(60_000,8,60);
  const cookieOptions = {httpOnly:true,secure:secureCookies,sameSite:"lax",path:"/"};
  const clear = (res,key)=>res.clearCookie(key,cookieOptions);
  const audit=(event,id=null)=>store.audit ? store.audit(event,id) : Promise.resolve();
  // Bound anonymous and repeated denied-request records; untrusted traffic must
  // not exhaust the database on the free edition. Accepted operations are logged.
  let denialWindow=0, anonymousDenials=0;
  const auditDenial=async(event,id=null)=>{
    if(!config.auditEnabled) return;
    if(id) {if(await store.reserve(id,"denial-audit",5,100)) await audit(event,id);return;}
    if(Date.now()-denialWindow>=60_000){denialWindow=Date.now();anonymousDenials=0;}
    if(anonymousDenials++<10) await audit(event);
  };
  const sameOrigin = (req,res,next) => {
    if(req.headers.origin===config.origin) return next();
    auditDenial("ORIGIN_REJECTED").then(()=>res.status(403).send("Origin not allowed")).catch(()=>res.status(503).send("Security logging unavailable"));
  };
  const safe = handler => (req,res,next) => Promise.resolve(handler(req,res,next)).catch(()=> {
    // Don't log or return tokens, raw provider errors, credentials or customer data.
    if (!res.headersSent) page(res,"Temporarily unavailable","<p>Please try again later. No access has been granted.</p>",503);
    else next(new Error("Marketplace request failed"));
  });
  async function session(req) {
    const t=cookieToken(req,SESSION);
    return t ? store.getSession(digest(t)) : null;
  }
  async function establish(res,accountId) {
    const t=token();
    await store.session(accountId,digest(t));
    res.cookie(SESSION,t,{...cookieOptions,maxAge:8*60*60*1000});
  }
  app.get("/aws-marketplace/register",(req,res)=>page(res,"Connect your AWS subscription","<p>Subscribe on AWS Marketplace, then select the setup button there. Existing buyers may <a href='/marketplace/login'>sign in</a>.</p>"));
  app.post("/aws-marketplace/register",limitRegistration,form,safe(async (req,res)=>{
    const raw=req.body?.["x-amzn-marketplace-token"];
    if (!req.is("application/x-www-form-urlencoded") || typeof raw!=="string" || raw.length<1 || raw.length>8192) {await audit("REGISTRATION_REJECTED");return page(res,"Invalid registration","<p>Return to AWS Marketplace and restart registration.</p>",400);}
    // Expose only fixed diagnostic codes, never the AWS response, token,
    // exception message, contact details, or account IDs.
    const validationFailure = async code => {
      await audit("REGISTRATION_REJECTED");
      console.warn("Marketplace registration validation failed:", code);
      return page(res,"Unable to validate AWS registration",`<p>Return to AWS Marketplace and retry setup, or contact support.</p><p>Support reference: ${esc(code)}</p>`,400);
    };
    let resolved;
    try { resolved=await resolve(raw); }
    catch (err) {
      const sdkCodes = {
        AccessDeniedException:"BP-MP-PERMISSION",
        UnauthorizedException:"BP-MP-PERMISSION",
        InvalidTokenException:"BP-MP-TOKEN",
        ExpiredTokenException:"BP-MP-TOKEN",
        DisabledApiException:"BP-MP-DISABLED",
        ThrottlingException:"BP-MP-THROTTLED",
        CredentialsProviderError:"BP-MP-CREDENTIALS",
        UnrecognizedClientException:"BP-MP-CREDENTIALS",
        InvalidSignatureException:"BP-MP-CREDENTIALS",
      };
      return validationFailure(Object.hasOwn(sdkCodes,err?.name) ? sdkCodes[err.name] : "BP-MP-AWS");
    }
    let buyer;
    try { buyer=resolvedBuyer(resolved,config.productCode); }
    catch (err) {
      const codes=["BP-MP-ACCOUNT","BP-MP-LICENSE","BP-MP-PRODUCT"];
      return validationFailure(codes.includes(err?.code) ? err.code : "BP-MP-RESPONSE");
    }
    await audit("REGISTRATION_STARTED",buyer.accountId);
    const t=token();
    const result=await store.beginRegistration(buyer,digest(raw),digest(t));
    if(result==="existing") return res.redirect(303,"/marketplace/login");
    if(result==="replayed") return page(res,"Registration already started","<p>Restart setup from Marketplace or sign in to your existing account.</p>",409);
    res.cookie(TICKET,t,{...cookieOptions,maxAge:15*60*1000});
    return res.redirect(303,"/aws-marketplace/complete");
  }));
  app.get("/aws-marketplace/complete",(req,res)=>cookieToken(req,TICKET)
    ? page(res,"Create your BidPilot AI account",signUpForm)
    : res.redirect(303,"/aws-marketplace/register"));
  app.post("/aws-marketplace/complete",limitRegistration,sameOrigin,form,safe(async(req,res)=>{
    const t=cookieToken(req,TICKET), email=emailAddress(req.body?.email), password=req.body?.password;
    if(!t || !email || !validPassword(password) || req.body?.notice!=="yes") {await audit("REGISTRATION_REJECTED");return page(res,"Complete your registration","<p>Valid email, 12–128 character password and data notice acceptance are required.</p>"+signUpForm,400);}
    const buyer=await store.completeRegistration(digest(t),email,await hashPassword(password));
    clear(res,TICKET);
    if(!buyer) {await audit("REGISTRATION_REJECTED");return page(res,"Registration not completed","<p>Your registration expired or an account already exists. Sign in or restart setup from AWS Marketplace.</p>",409);}
    await audit("ACCOUNT_CREATED",buyer.aws_account_id);
    await establish(res,buyer.aws_account_id);
    // The confirmation is queued in the same transaction as account creation.
    // A failed provider call must not lose the account or expose an API error.
    void notify().catch(()=>console.warn("Marketplace notification deferred"));
    return res.redirect(303,"/marketplace/account?created=1");
  }));
  app.get("/marketplace/privacy",(req,res)=>page(res,"Privacy and data notice",'<p>This free edition is for fictional professional evaluation, not production procurement. Do not enter confidential, personal, export-controlled or other restricted information into the workspace.</p><p>Account registration stores your email, password hash, AWS account and license identifiers, event status, session and registration token hashes, and usage counters. Payment information is handled by AWS, not this app. The free workspace is temporary; keep any exported fictional work locally.</p><p>Service providers include AWS Marketplace and SQS, Render hosting, and Neon PostgreSQL. Providers may process data in other countries, including the United States. When account email is enabled, Resend receives the recipient email address, fixed transactional confirmation and delivery metadata, not procurement data, passwords or AWS license identifiers. Resend stores email data in the United States, indicates 30-day retention for sent emails and associated delivery logs, and describes a seven-day backup cycle. Earlier provider erasure requests can be coordinated through Converture support where applicable. See <a href="https://resend.com/security/gdpr/">Resend privacy information</a>. The standard free evaluation uses no external AI. Separately authorized live technical tests transmit only the fixed fictional RFP and profile to Google Gemini; its free-tier processing may be used for service improvement and human review.</p><p>To request account access, correction, deletion, or report a security issue, email <a href="mailto:bfarah@converture.com">bfarah@converture.com</a>. Do not send passwords, tokens, or confidential procurement material. Account records are used to provide access, send account confirmations when enabled, and operate and secure the service; they are not used for advertising. Sessions expire after eight hours, registration tickets after 15 minutes (removed during housekeeping), and anti-abuse counters are removed after seven days. Necessary account data is kept while subscribed; verified deletion or data no longer needed is addressed within 30 days under the EULA, subject to its security and legal exceptions. Security logs are kept at least one year and contain pseudonymous identifiers rather than email, credentials or work content when protected logging is enabled. Residual backup copies must rotate out within 90 days under the EULA, subject to mandatory retention. Account deletion does not cancel an AWS subscription. Exported files remain your responsibility.</p>'));
  app.get("/marketplace/login",(req,res)=>page(res,"Sign in",signInForm()));
  app.post("/marketplace/login",limitLogin,sameOrigin,form,safe(async(req,res)=>{
    const email=emailAddress(req.body?.email);
    const buyer=email ? await store.findBuyer(email) : null;
    if(!await verifyPassword(req.body?.password,buyer?.password_hash) || !buyer) {await audit("LOGIN_REJECTED");return page(res,"Sign in",signInForm("Email or password is incorrect."),401);}
    await audit("LOGIN_ACCEPTED",buyer.aws_account_id);
    // Rotate the browser's existing session rather than leaving an old session active.
    const old=cookieToken(req,SESSION); if(old) await store.endSession(digest(old));
    await establish(res,buyer.aws_account_id);
    return res.redirect(303,"/marketplace/account");
  }));
  app.get("/marketplace/account",safe(async(req,res)=>{
    const buyer=await session(req);
    if(!buyer) return res.redirect(303,"/marketplace/login");
    let current=null, synced=false;
    try { await sync.refresh(); current=await session(req); synced=true; } catch { /* fail closed */ }
    const status=synced && current?.active ? "Active" : synced ? "Awaiting AWS license confirmation or license no longer active" : "License status temporarily unavailable";
    const notification=config.email && store.notificationStatus ? await store.notificationStatus(buyer.aws_account_id) : null;
    const emailStatus=notification==="accepted" ? "<p>Account confirmation email accepted by the email provider; check your inbox and spam folder.</p>" : notification==="pending" ? "<p>Account confirmation email is queued. You can use the instructions on this page now.</p>" : notification==="failed" ? "<p>Account confirmation email could not be sent. Contact support for assistance.</p>" : "";
    const created=req.query.created==="1" ? "<p class='status'>Account created. Check your subscription status below; when it is active, select Open BidPilot AI. If activation remains pending, refresh or contact support.</p>" : "";
    return page(res,"Your Marketplace account",`${created}${emailStatus}<p>Signed in as ${esc(buyer.email)}</p><p class="status">Subscription: ${esc(status)}</p>${synced && current?.active ? '<a class="button" href="/">Open BidPilot AI</a>' : '<p><a href="/marketplace/account">Refresh subscription status</a></p>'}${notice}${evaluationNotice(config,synced ? current : null)}<form method="post" action="/marketplace/logout"><button>Sign out</button></form><p><a href="/marketplace/delete-account">Delete account data</a></p>`);
  }));
  app.post("/marketplace/logout",sameOrigin,safe(async(req,res)=>{
    const t=cookieToken(req,SESSION); if(t) {const buyer=await session(req);if(buyer) await audit("LOGOUT",buyer.aws_account_id);await store.endSession(digest(t));}
    clear(res,SESSION); return res.set("Clear-Site-Data",'"cache", "storage"').redirect(303,"/marketplace/login");
  }));
  const deletionForm='<p>This permanently removes your local BidPilot account, sessions and pending registration and notification records. It does not cancel an AWS Marketplace subscription; minimal license references, security logs and short-lived anti-abuse counters may remain as permitted by the EULA. Export any fictional drafts first. Cancel the subscription in AWS if you no longer need it.</p><form method="post" action="/marketplace/delete-account"><label>Current password</label><input name="password" type="password" required minlength="12" maxlength="128" autocomplete="current-password"><label class="check"><input type="checkbox" name="confirm" value="yes" required> I understand this deletes my BidPilot account data.</label><button>Delete my BidPilot account</button></form><p><a href="/marketplace/account">Return to account</a></p>';
  app.get("/marketplace/delete-account",safe(async(req,res)=>{
    if(!await session(req)) return res.redirect(303,"/marketplace/login");
    return page(res,"Delete account data",deletionForm);
  }));
  app.post("/marketplace/delete-account",limitLogin,sameOrigin,form,safe(async(req,res)=>{
    const buyer=await session(req);
    if(!buyer) return res.redirect(303,"/marketplace/login");
    const stored=await store.findBuyer(buyer.email);
    if(req.body?.confirm!=="yes" || stored?.aws_account_id!==buyer.aws_account_id || !await verifyPassword(req.body?.password,stored?.password_hash)) {
      await audit("LOGIN_REJECTED");return page(res,"Delete account data","<p>Confirmation and the current password are required.</p>"+deletionForm,400);
    }
    if(!await store.deleteVerifiedBuyer(buyer.aws_account_id,stored.password_hash)) return page(res,"Account not deleted","<p>Please sign in again or contact support.</p>",409);
    clear(res,SESSION);clear(res,TICKET);
    res.set("Clear-Site-Data",'"cache", "storage"');
    return page(res,"BidPilot account deleted","<p>Your local account and sessions were deleted. AWS Marketplace subscription status is unchanged. Contact support for provider data requests or security questions.</p><p><a href='/aws-marketplace/register'>Register again from AWS Marketplace if needed</a>.</p>");
  }));
  app.get("/marketplace/session",safe(async(req,res)=>{
    const buyer=await session(req);
    const allowed=syntheticAccess(config,buyer);
    return res.set("Cache-Control","no-store").json({enabled:true,signedIn:Boolean(buyer),aiTestMode:allowed,
      evaluationMode:Boolean(config.aiTestMode),localSampleMode:localSampleAccess(config,buyer),
      ...(localSampleAccess(config,buyer) ? {sampleAccountLimit:config.sampleAccountLimit,sampleGlobalLimit:config.sampleGlobalLimit} : {}),sampleOnly:Boolean(config.freeSampleEnabled || externalPreview(config,buyer)),
      ...(allowed ? {aiAccountLimit:syntheticQuota(config,buyer).account,aiGlobalLimit:syntheticQuota(config,buyer).global} : {})});
  }));
  app.use("/api",async(req,res,next)=>{
    if(req.method==="GET" && req.path==="/health") return next();
    try {
      const buyer=await session(req);
      if(!buyer) return res.status(401).json({success:false,error:"Marketplace sign-in required"});
      await sync.refresh();
      const current=await session(req);
      if(!current?.active) {await auditDenial("ENTITLEMENT_REJECTED",buyer.aws_account_id);return res.status(403).json({success:false,error:"Active AWS Marketplace license required"});}
      if(req.method!=="GET" && req.headers.origin!==config.origin) {await auditDenial("ORIGIN_REJECTED",current.aws_account_id);return res.status(403).json({success:false,error:"Origin not allowed"});}
      if(req.method==="POST") {
        const parse=req.path==="/parse-document";
        if(parse && (localSampleAccess(config,current) || externalPreview(config,current))) return res.status(403).json({success:false,error:"Custom uploads are disabled during limited buyer evaluation. Use the built-in fictional package."});
        const approvedTest = syntheticAccess(config,current);
        const freeSample = localSampleAccess(config,current) && ["/analyze-opportunity","/generate-proposal","/readiness-review"].includes(req.path);
        const localReview = approvedTest && req.path === "/readiness-review";
        const syntheticTest = approvedTest && ["/analyze-opportunity", "/generate-proposal"].includes(req.path);
        if(!parse && !localReview && !freeSample && !config.aiEnabled && !syntheticTest) return res.status(503).json({success:false,error:"AI service not enabled for the current free plan"});
        const quotas=approvedTest ? syntheticQuota(config,current) : {account:config.accountAiLimit,global:config.globalAiLimit};
        const allowed=await store.reserve(current.aws_account_id,freeSample?"sample":localReview?"review":parse?"parse":"ai",freeSample?config.sampleAccountLimit:localReview?10:parse?config.accountParseLimit:quotas.account,freeSample?config.sampleGlobalLimit:localReview?10:parse?config.globalParseLimit:quotas.global);
        res.locals.freeSample=freeSample;
        if(!allowed) { /* Cap logging of repeated quota denials to avoid free-tier storage abuse. */
          if(config.auditEnabled && await store.reserve(current.aws_account_id,"quota-audit",1,100)) await audit("QUOTA_REJECTED",current.aws_account_id);
          return res.status(429).json({success:false,error:"Free usage allowance reached. Try again tomorrow (UTC)."});
        }
        await audit("API_ACCESS_GRANTED",current.aws_account_id);
      }
      res.set("Cache-Control","no-store"); next();
    } catch { return res.status(503).json({success:false,error:"Marketplace subscription status unavailable. Try again later."}); }
  });
  app.get("*",safe(async(req,res,next)=>{
    if(req.path !== "/" && req.path !== "/index.html" && !String(req.headers.accept || "").includes("text/html")) return next();
    const buyer=await session(req);
    if(!buyer) return res.redirect(303,"/marketplace/login");
    try { await sync.refresh(); if(!(await session(req))?.active) return res.redirect(303,"/marketplace/account"); }
    catch { return res.redirect(303,"/marketplace/account"); }
    res.set("Cache-Control","no-store"); next();
  }));
}
export async function mountMarketplace(app) {
  const config=configuration();
  if(!config) return false;
  app.set("trust proxy",1);
  const pool=new pg.Pool({connectionString:config.databaseUrl,max:3,idleTimeoutMillis:15_000,connectionTimeoutMillis:8_000});
  const store=createStore(pool,config.productCode,{auditKey:config.auditKey,emailEnabled:Boolean(config.email)});
  if(config.auditEnabled) await assertAuditRole(pool);
  await store.ensureSchema({migrate:!config.auditEnabled});
  await store.cleanup();
  const metering=new MarketplaceMeteringClient({region:config.region,maxAttempts:2});
  const sqs=new SQSClient({region:config.region,maxAttempts:2});
  const sync=createQueueSync(store,config,{
    async receive() {
      const result=await sqs.send(new ReceiveMessageCommand({QueueUrl:config.queueUrl,MaxNumberOfMessages:10,WaitTimeSeconds:2,VisibilityTimeout:60}));
      return result.Messages || [];
    },
    async remove(receipt) { await sqs.send(new DeleteMessageCommand({QueueUrl:config.queueUrl,ReceiptHandle:receipt})); }
  });
  const notifier=createNotificationWorker(store,createEmailSender(config.email,config.origin));
  const flush=()=>notifier.flush();
  installRoutes(app,config,store,raw=>metering.send(new ResolveCustomerCommand({RegistrationToken:raw})),sync,{notify:flush});
  if(config.email) {
    void flush().catch(()=>console.warn("Marketplace notification deferred"));
    const emailTimer=setInterval(()=>flush().catch(()=>console.warn("Marketplace notification deferred")),60_000);emailTimer.unref();
  }
  // Keep up with license events while Render is awake. No external keep-alive.
  const timer=setInterval(()=>sync.refresh().catch(()=>console.warn("Marketplace license sync deferred")),60_000);
  timer.unref();
  const cleanup=setInterval(()=>store.cleanup().catch(()=>console.warn("Marketplace housekeeping deferred")),3600_000);
  cleanup.unref();
  return true;
}
