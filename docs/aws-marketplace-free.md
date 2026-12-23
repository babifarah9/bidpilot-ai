# BidPilot AI — AWS Marketplace free-edition integration

**Status: development/testing only.** This branch does not deploy anything, create
AWS or database resources, or change the existing Render service. Do not enter a
fulfillment URL in Partner Central until the deployment and live AWS tests are complete.
Do not merge to main until Converture approves the configuration and cost exposure.

## Design

AWS Marketplace POSTs its registration token to the fulfillment endpoint.
The server calls ResolveCustomer, validates the product code, AWS account and
license ARN, and issues a short-lived, single-use registration ticket. Customers
create a local account; salted scrypt password hashes and hashed, expiring session
tokens are stored in PostgreSQL. Access starts only after a corresponding AWS
manufacturer license update arrives; deprovisioning removes access. A dedicated
EventBridge-to-SQS integration is required for new SaaS products. The server
checks license events before authorizing API operations and deliberately denies
access when checks fail. The free edition does not meter usage to AWS or collect
payment information. The buyer interface exposes usage-limit errors rather than
silently generating a demo proposal for a real opportunity.

## Proposed configuration (not provisioned)

| Service | Plan / role |
|---|---|
| Existing Render web service | Keep Free plan; no paid add-ons, no keep-alive service |
| PostgreSQL | A free-tier persistent database (e.g. Neon), confirm limits and no paid upgrade |
| AWS EventBridge | AWS service events routed to a dedicated standard SQS queue |
| AWS SQS | Normal free-tier request allowance if available; 14-day retention |
| Gemini | Disabled by default for the Marketplace edition. Choose a verified free-tier model/project with billing disabled before enabling |

These are targets, **not a guarantee of a zero bill**. Check the account's
actual free allowances, available quotas, region, other AWS usage, and pricing
before creating resources. Alerts are not hard spending caps. Render free
instances can sleep and may exceed capacity; the database and AI free plans may
change or suspend. Avoid paid plans and never enable overages. The AI cap defaults
to 3 AI actions per AWS customer/account per UTC day and 10 across all accounts.
These are application-request limits, not provider billing caps. Parse requests
are limited to 20 per account and 100 globally; AI calls have an output cap.

## Setup sequence after approval

1. In AWS Partner Central open product `prod-smlwz63ssolzc`; obtain the
   actual **product code**, not the product ID. Confirm seller profile review is
   complete and that the intended procurement option is Free (not paid).
2. Verify free-tier eligibility and billing settings. Set AWS budget alerts
   if desired; they cannot guarantee no charges. In us-east-1, create a dedicated
   standard SQS queue, 14-day message retention. Set up EventBridge in the
   seller account with a rule limited to this product, using the manufacturer
   event types below. Set a queue resource policy allowing
   `events.amazonaws.com` to call `sqs:SendMessage` only from the exact
   rule ARN; do not allow arbitrary publishers. Protect the queue and rule from
   unauthorized changes. Do not enable paid archives, external keep-alives or
   other add-ons. Validate event delivery before subscriptions.
   Example event pattern (replace PRODUCT_CODE):
   ```json
   {
     "source": ["aws.agreement-marketplace"],
     "detail-type": ["License Updated - Manufacturer", "License Deprovisioned - Manufacturer"],
     "detail": {"product": {"id": ["prod-smlwz63ssolzc"], "code": ["PRODUCT_CODE"]}}
   }
   ```
3. Use a least-privilege runtime identity with `aws-marketplace:ResolveCustomer`
   and SQS receive/delete permissions scoped to the exact queue ARN. Confirm
   IAM documentation for supported resource scoping of ResolveCustomer. Never
   attach administrator policies or use root credentials. Prefer short-lived
   credentials where feasible; external app credentials must be securely
   managed and rotated. Never put credentials in a repository or chat.
4. Create a persistent database on an explicitly free plan if available. Use
   SSL and a dedicated application database/user. Set secrets in Render's
   environment settings (not GitHub). See `.env.example` for the configuration.
   Required values: `MARKETPLACE_DATABASE_URL`, `AWS_MARKETPLACE_PRODUCT_CODE`,
   `AWS_MARKETPLACE_PRODUCT_ID`, `AWS_MARKETPLACE_SELLER_ACCOUNT_ID`,
   `AWS_MARKETPLACE_QUEUE_URL`, `AWS_REGION`, `MARKETPLACE_PUBLIC_ORIGIN`.
   The proposed origin is `https://bidpilot-ai.onrender.com`.
   The seller account is 242663533003. Set `MARKETPLACE_ENABLED=true`
   only when fully configured and ready for a controlled deployment.
5. Confirm the Gemini free-tier model, disabled billing, and data processing
   terms; set `GEMINI_MODEL` and `GEMINI_API_KEY` in Render secrets.
   Keep `MARKETPLACE_AI_ENABLED=false` until costs and real AI calls have been
   tested. This mode intentionally restricts inputs to public or synthetic
   procurement information. Do not advertise confidential/regulated data use.
6. Run the tests below, approve the branch, configure and deploy with approval,
   then verify the HTTPS endpoint and actual AWS ResolveCustomer, registration,
   license update, cancellation, and activation in limited-visibility testing.
   Verify buyer-facing privacy terms and support contact. Only then use the
   fulfillment URL:
   `https://bidpilot-ai.onrender.com/aws-marketplace/register`.
   Publish only when the customer experience is operational, not just a landing page.

## Local verification

```sh
npm ci
npm run test:marketplace
npm run lint
npm run build
```

The tests use local PostgreSQL-compatible PGlite and simulated AWS responses;
they do not call AWS, Render, a database provider, or Gemini. They verify
registration, activation, replay handling, event ordering, sessions, cancellation,
request origins, throttling and fail-closed sync. Live integration, actual
database connectivity and provider eligibility still need validation.

## Operational limitations and readiness

- Existing bid workspace data is held in browser memory, not in persistent
  customer workspaces. Accounts and licenses persist. Export needed files
  before closing the browser. One login per AWS account in this initial version.
- Initial onboarding has no self-serve email verification or password reset;
  implement secure account recovery and review abuse protections before general access.
- Free Render can sleep. Cold starts and license-event delay affect availability.
  The queue must be provisioned before accepting subscriptions. The sync checkpoint
  stops access if the last successful drain is older than 12 days. An operator must
  reconcile actual license state after a queue outage; never simply reset that
  checkpoint. Review queue metrics and test revocation timing under load. SQS
  receive can occasionally return an empty batch even with messages in flight.
- Free AI eligibility is not validated by application code. A provider request
  limit is not a billing hard cap. No production SLA, full security review,
  penetration test, or live AWS integration is represented by the local tests.
- The existing app's document parsing, AI accuracy, sample data handling and
  proposal workflow must be reviewed for production use. AI output is not a
  procurement compliance guarantee; users must review and verify it.

AWS references:
- https://docs.aws.amazon.com/marketplace/latest/userguide/saas-product-customer-setup.html
- https://docs.aws.amazon.com/marketplace/latest/userguide/saas-integrate.html
- https://docs.aws.amazon.com/marketplace/latest/userguide/saas-eventbridge-integration.html
- https://aws.amazon.com/sqs/pricing/
- https://render.com/docs/free
