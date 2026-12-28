// Explicit opt-in transactional email integration for a verified sender.
// HTTPS is supported on Render Free, unlike SMTP. No provider SDK required.
import { emailAddress } from "./core.mjs";
export function notificationConfiguration(env=process.env) {
  if(env.MARKETPLACE_EMAIL_ENABLED!=="true") return null;
  const from=emailAddress(env.MARKETPLACE_EMAIL_FROM);
  if(!from || !env.RESEND_API_KEY || /\s/.test(env.RESEND_API_KEY)) throw new Error("Account email requires an API key and verified sender");
  return {from,apiKey:env.RESEND_API_KEY};
}

export function createEmailSender(config,origin,fetchImpl=fetch) {
  if(!config) return null;
  // Origin has already been validated by Marketplace configuration.
  const endpoint="https://api.resend.com/emails";
  return async job=>{
    const text=[
      "Your Converture BidPilot AI account has been created.",
      "Sign in here: "+origin+"/marketplace/login",
      "Check your AWS Marketplace subscription status on the account page. Access is available once AWS confirms an active license.",
      "If the license is pending, refresh the account page; if it remains pending, contact bfarah@converture.com.",
      "Use only the fictional evaluation workflow and do not enter confidential or personal procurement data.",
      "Support and security reports: bfarah@converture.com",
      "Privacy notice: "+origin+"/marketplace/privacy"
    ].join("\n\n");
    try {
      const response=await fetchImpl(endpoint,{
        method:"POST",redirect:"error",signal:AbortSignal.timeout(8000),
        headers:{Authorization:"Bearer "+config.apiKey,"Content-Type":"application/json","Idempotency-Key":"bp-account-"+job.notification_id},
        body:JSON.stringify({from:"Converture BidPilot AI <"+config.from+">",to:[job.email],subject:"Your BidPilot AI account has been created",text,reply_to:"bfarah@converture.com"})
      });
      if(!response.ok) return {accepted:false,retryable:response.status===408 || response.status===409 || response.status===429 || response.status>=500};
      const result=await response.json();
      return {accepted:typeof result?.id==="string"&&result.id.length>0,retryable:true};
    } catch {return {accepted:false,retryable:true};}
  };
}

// Persistent queue with bounded attempts, stable provider idempotency keys and
// a shared 20/day send-attempt limit (well below the free provider allowance).
// No auto-upgrade, billing or raw API response is used.
export function createNotificationWorker(store,send) {
  let inFlight=null;
  return {
    flush() {
      if(!send) return Promise.resolve();
      if(inFlight) return inFlight;
      inFlight=(async()=>{
        for(let i=0;i<3;i++) {
          const job=await store.claimNotification();
          if(!job) return;
          if(!await store.reserve(job.aws_account_id,"notification",5,20)) {
            await store.finishNotification(job,"failed");
            await store.audit("NOTIFICATION_FAILED",job.aws_account_id);
            return;
          }
          const outcome=await send(job);
          const status=outcome.accepted?"accepted":outcome.retryable&&job.attempts<5?"pending":"failed";
          await store.finishNotification(job,status);
          if(status!=="pending") await store.audit(status==="accepted"?"NOTIFICATION_ACCEPTED":"NOTIFICATION_FAILED",job.aws_account_id);
        }
      })().finally(()=>{inFlight=null;});
      return inFlight;
    }
  };
}
