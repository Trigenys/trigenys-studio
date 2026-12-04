import postgres from "postgres";
import { migrationCredentials } from "../src/db/migration-credentials.ts";
import { STAGING_AUDIT_ACL_CHECK_SQL } from "../src/db/staging-audit-acl.ts";
import { stagingMigrationTarget, assertStagingMigrationTls, assertStagingMigrationIdentity, STAGING_DATABASE, STAGING_RUNTIME } from "../src/db/staging-migration-target.ts";
import { expectedStagingJournal, assertStagingJournal, assertReadOnlySnapshot, STAGING_DB_RUNTIME_CHECK_SQL } from "./staging-db-readiness.ts";

let phase="TARGET";
async function run(){
  const raw=stagingMigrationTarget(process.env.DATABASE_URL);
  const credentials=migrationCredentials(raw);
  assertStagingMigrationTls(credentials.ssl,process.env.NODE_TLS_REJECT_UNAUTHORIZED);
  const revision=process.env.GITHUB_SHA;
  if(process.env.GITHUB_REPOSITORY!=="Trigenys/trigenys-studio"||
    typeof revision!=="string"||!(/^[a-f0-9]{40}$/).test(revision))throw Error("REVISION_INVALID");
  phase="JOURNAL_LOCAL";
  const expected=expectedStagingJournal();
  phase="CONNECT";
  const client=postgres({...credentials,max:1,fetch_types:false,connect_timeout:15,onnotice:()=>{}});
  try {
    return await client.begin("isolation level repeatable read read only",async tx=>{
      phase="CONNECT_IDENTITY";
      const [identity]=await tx`select current_database() as db,current_user as role,
        current_setting('transaction_read_only') as read_only,
        current_setting('transaction_isolation') as isolation`;
      assertStagingMigrationIdentity(identity);
      assertReadOnlySnapshot(identity);
      phase="JOURNAL";
      const actual=await tx<{created_at:string;hash:string}[]>`select created_at::text as created_at,hash from drizzle.drizzle_migrations order by created_at`;
      const journalSha256=assertStagingJournal(expected,actual);
      phase="AUDIT_ACL";
      const [audit]=await tx.unsafe(STAGING_AUDIT_ACL_CHECK_SQL);
      if(audit?.qualified!==true)throw Error("AUDIT_ACL");
      phase="RUNTIME_GRANTS";
      const [grants]=await tx.unsafe(STAGING_DB_RUNTIME_CHECK_SQL,[STAGING_RUNTIME]);
      if(grants?.qualified!==true)throw Error("RUNTIME_GRANTS");
      const [tables]=await tx`select count(*)::int as count from information_schema.tables
        where table_schema='public' and table_type='BASE TABLE'`;
      if(typeof tables?.count!=="number"||!Number.isSafeInteger(tables.count)||tables.count<1)throw Error("TABLE_COUNT");
      return {schemaVersion:1,status:"VERIFIED_STAGING_DB_READ_ONLY",repository:"Trigenys/trigenys-studio",
        database:STAGING_DATABASE,revision,migrations:actual.length,journalSha256,tables:tables.count,
        checkedAt:new Date().toISOString(),readOnly:true,isolation:"repeatable read",
        clientTlsPolicy:"verify-full",runtimeGrants:true,auditAcl:true,deploymentAuthorized:false};
    });
  } finally { await client.end({timeout:5}); }
}
try { console.log(JSON.stringify(await run())); }
catch {
  // Fixed phases only. Do not print a provider error, database URL or credential.
  console.log(JSON.stringify({status:"FAILED",phase}));
  process.exitCode=1;
}
