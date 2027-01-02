// Count-only dry run by default. Apply only after reviewing the dry run,
// fresh license sync, and confirming no legal/security retention hold.
import pg from "pg";
import { retentionMaintenance } from "../server/marketplace/retention.mjs";
const url=process.env.MARKETPLACE_ADMIN_DATABASE_URL;
const args=process.argv.slice(2);
const apply=args.length===1 && args[0]==="--apply";
if(!url||new URL(url).hostname.includes("-pooler")||(args.length && !apply)||
   (apply&&process.env.MARKETPLACE_RETENTION_APPROVED!=="true")) throw Error("Direct admin URL required; applying requires --apply and MARKETPLACE_RETENTION_APPROVED=true");
const client=new pg.Client({connectionString:url,connectionTimeoutMillis:8000});
try {
  await client.connect();
  console.log(JSON.stringify(await retentionMaintenance(client,process.env.AWS_MARKETPLACE_PRODUCT_CODE,{apply})));
} catch {console.error("Retention operation stopped; check fresh license sync, permissions and schema.");process.exitCode=1;}
finally {await client.end();}
