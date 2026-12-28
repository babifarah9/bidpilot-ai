// Operator-only. Run first against an isolated Neon branch with synthetic data.
// Direct admin connection only; never put this credential in Render.
import pg from "pg";
import { migrateSecurity } from "../server/marketplace/securityMigration.mjs";
const url=process.env.MARKETPLACE_ADMIN_DATABASE_URL;
if(process.argv.length!==3 || process.argv[2]!=="--apply" || !url || new URL(url).hostname.includes("-pooler"))
  throw new Error("Requires --apply and a direct MARKETPLACE_ADMIN_DATABASE_URL set privately");
const client=new pg.Client({connectionString:url,connectionTimeoutMillis:8000});
try {await client.connect();await migrateSecurity(client);console.log("Marketplace schema and security grants applied. Verify the runtime permissions separately.");}
catch {console.error("Marketplace security migration failed. Review configuration and roles locally.");process.exitCode=1;}
finally {await client.end();}
