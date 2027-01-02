# Limited buyer evaluation and public launch gate

This change supports an invited external buyer while the AWS Marketplace
listing remains Limited. It is NOT a production-readiness certification,
permission to publish, or an instruction to upgrade any paid plan.

## Evaluation mode

- Keep MARKETPLACE_AI_ENABLED=false and MARKETPLACE_AI_TEST_MODE=true.
- MARKETPLACE_AI_TEST_BUYER_ACCOUNT_IDS is optional. It defaults to empty
  (seller only). Add an actual separate AWS ID only after the buyer is approved
  for Limited visibility in AWS Partner Central and has confirmed their
  eligibility: adult professional in US/Canada, using hypothetical data only.
  No account ID, credentials or personal details belong in public source code.
- Each invited buyer must independently subscribe, register and hold an active
  Marketplace license. A revoked or unapproved account cannot call live AI.
- Analysis uses only the server-owned, fixed TEST-2027-001 RFP and fictional
  company profile; proposal generation uses a fixed synthetic prompt. No
  customer-provided title, profile, document, text, or instruction is sent to
  Gemini. Readiness uses a local checklist. Custom uploads are disabled for
  external evaluation accounts. Static demo results are labeled separately.
- Invited buyers are capped at 3 AI actions per UTC day (or the configured
  lower limit), including failed requests, with a shared cap of at most 10
  actions per UTC day across all evaluation accounts when invitees are set.
  Local reviews use separate quotas. These are request caps, not billing
  caps. Provider errors and rate limits can still occur.
- Remove an ID to revoke invitation-specific privileges. No new infrastructure
  or billing plan is needed for this limited test. Do not turn on general AI.

## Public listing gate

AWS's free-product seller eligibility calls for production-ready software.
The SaaS guidelines apply to non-AWS deployments too. Render explicitly warns
against production use of its free instances. The current sleeping test
instance, provisional account management and free external AI service must
not be represented as an unrestricted production service.

Before submitting for public review:
1. Decide on a supported production deployment with predictable cost exposure;
   verify actual quotas/billing, support obligations and operational resilience.
2. Decide on actual free-edition functionality. If an evaluation-only offering
   is intended, ask AWS Seller Operations whether that scope qualifies.
   No approval or exception is assumed.
3. Implement/review customer account confirmation notification, recovery,
   data-handling disclosures (collection/storage/use/sharing/retention/backup),
   deletion workflows, protected security audit logging retained one year,
   security incident reporting/notification, encryption and tenant isolation.
   Verify vulnerability remediation and dependency maintenance.
4. Confirm AI permitted regions, age/professional eligibility, privacy terms;
   unpaid Gemini input/output may be used for product improvement and reviewed
   by humans. Do not send confidential, personal or sensitive content. Do not
   claim AI guarantees, uninterrupted availability, or unsupported certifications.
5. Align listing title, description, highlights, EULA, support and usage
   instructions with actual delivered scope. Test with an independent buyer
   under Limited visibility before requesting public review.
6. Cancel test subscriptions before submitting the listing, then request
   public visibility and await AWS review.

Official references:
- https://docs.aws.amazon.com/marketplace/latest/userguide/seller-eligibility.html
- https://docs.aws.amazon.com/marketplace/latest/userguide/saas-guidelines.html
- https://docs.aws.amazon.com/marketplace/latest/userguide/saas-create-product.html
- https://render.com/docs/free
- https://aistudio.google.com/docs/terms

## Interactive fixed sample (optional; no model usage)

Keep `MARKETPLACE_AI_ENABLED=false` and `MARKETPLACE_AI_TEST_MODE=true`.
Set `MARKETPLACE_FREE_SAMPLE_ENABLED=true` only after the change is reviewed and deployed for Limited testing.
All active license holders, including the seller, then access the built-in TEST-2027-001 assessment, fixed five-section proposal template, and local readiness checklist.
This is a curated teaching example, not live AI inference or arbitrary-file parsing. No customer prompts or data reach Gemini.
Seller self-subscription now exercises the same local path as external buyers. With the flag enabled, no account uses live Gemini or arbitrary uploads, including invited accounts. The previous seller-only technical test path remains available when the flag is disabled on a Limited test deployment.
Sample actions use an independent 20/account and 100/shared daily UTC quota; no metered usage or overage is billed by the app.
The existing authentication, current license checks, same-origin checks and separate quota apply; revocation blocks the API. Set MARKETPLACE_REQUIRED=true in the Marketplace service as an explicit safeguard. The known BidPilot Marketplace Render service and populated integration credentials also prevent ungated startup even when MARKETPLACE_ENABLED is false or missing.
Export files indicate fictional data, local sample and no submission.

The privacy notice at /marketplace/privacy is accessible before registration. Account/privacy/security support: bfarah@converture.com.
Before public visibility, review the AWS seller requirements and reconcile the listing with actual feature limits. Operational prerequisites remain: verified email notification, protected year-long security audit retention, a verified account-deletion/backup-retention procedure, and production reliability and cost controls. No public visibility or paid services are authorized by this change.
