import { readFileSync } from "node:fs";
import { createHash } from "node:crypto";
import { spawnSync } from "node:child_process";
import postgres from "postgres";
import { migrationCredentials } from "../src/db/migration-credentials.ts";

// Independent guard before opening any database connection. No URL or provider
// error may be printed. This is not a general-purpose migration entry point.
const host = "ep-dark-base-bhbt4h5i.c-10.eu-central-1.aws.neon.tech";
const database = "trigenys_studio_staging";
const owner = "trigenys_studio_staging_owner";
const runtime = "trigenys_studio_staging_runtime";
async function run() {
  const raw = process.env.DATABASE_URL;
  if (!raw) throw Error("missing lease");
  const url = new URL(raw);
  if (url.protocol !== "postgresql:" || url.hostname !== host || url.username !== owner ||
      url.pathname !== "/" + database || !url.password || url.hash ||
      (url.port && url.port !== "5432") || url.search)
    throw Error("staging target mismatch");
  const credentials = migrationCredentials(raw);
  if (credentials.ssl !== "verify-full") throw Error("TLS required");
  const journal = JSON.parse(readFileSync("drizzle/meta/_journal.json","utf8")) as {entries:{tag:string;when:number}[]};
  const expected = journal.entries.map(entry => ({
    created_at:String(entry.when),
    hash:createHash("sha256").update(readFileSync("drizzle/"+entry.tag+".sql")).digest("hex")
  }));
  if (!expected.length || expected.some((x,i)=>i>0&&Number(x.created_at)<=Number(expected[i-1]!.created_at))) throw Error("journal invalid");
  const client=postgres({...credentials,max:1,fetch_types:false,connect_timeout:15});
  try {
    const [identity]=await client`select current_database() as db,current_user as role`;
    if(identity?.db!==database||identity?.role!==owner)throw Error("connected target mismatch");
    const [journalTable]=await client`select to_regclass('drizzle.drizzle_migrations') is not null as present`;
    const before=journalTable?.present ? await client`select created_at::text as created_at,hash from drizzle.drizzle_migrations order by created_at` : [];
    if(before.length>expected.length||before.some((row,i)=>row.created_at!==expected[i]?.created_at||row.hash!==expected[i]?.hash))
      throw Error("migration history mismatch");
    // Use the existing production migration command, not a second migration engine.
    const migration=spawnSync("npm",["run","db:migrate"],{env:{...process.env,DATABASE_URL:raw},stdio:"ignore",timeout:6*60*1000});
    if(migration.status!==0)throw Error("migration failed");
    const after=await client`select created_at::text as created_at,hash from drizzle.drizzle_migrations order by created_at`;
    if(after.length!==expected.length||after.some((row,i)=>row.created_at!==expected[i]?.created_at||row.hash!==expected[i]?.hash))
      throw Error("migration verification failed");
    const [grants]=await client`
      select not (r.rolsuper or r.rolcreatedb or r.rolcreaterole or r.rolbypassrls or r.rolreplication)
        and not has_schema_privilege(r.rolname,'public','CREATE')
        and not has_database_privilege(r.rolname,current_database(),'CREATE')
        and has_schema_privilege(r.rolname,'public','USAGE')
        and has_table_privilege(r.rolname,'public.audit_event','INSERT')
        and not exists(select 1 from pg_class c join pg_namespace n on n.oid=c.relnamespace
          where n.nspname='public' and c.relkind in ('r','p')
          and (c.relowner=r.oid or not has_table_privilege(r.rolname,c.oid,'SELECT')
            or not has_table_privilege(r.rolname,c.oid,'INSERT')
            or (c.relname<>'audit_event' and (not has_table_privilege(r.rolname,c.oid,'UPDATE') or not has_table_privilege(r.rolname,c.oid,'DELETE')))))
        and exists(select 1 from pg_trigger where tgrelid='public.audit_event'::regclass
          and tgname='audit_event_append_only' and tgenabled in ('O','A'))
        as qualified
      from pg_roles r where r.rolname=${runtime}`;
    if(grants?.qualified!==true)throw Error("runtime grant metadata mismatch");
    return {status:"VERIFIED",migrations:after.length,runtimeGrants:true};
  } finally { await client.end({timeout:5}); }
}
try { const receipt=await run(); console.log(JSON.stringify(receipt)); }
catch { process.exitCode=1; }
