import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";

export type JournalEntry = {created_at:string;hash:string};

export function expectedStagingJournal(read:(path:string)=>string|Buffer = path=>readFileSync(path)){
  const journal=JSON.parse(String(read("drizzle/meta/_journal.json"))) as {entries?:unknown};
  if(!Array.isArray(journal.entries)||journal.entries.length<1||journal.entries.length>1000)throw Error("JOURNAL_LOCAL");
  const tags=new Set<string>();
  let previous=-1;
  return journal.entries.map((entry:unknown):JournalEntry=>{
    if(!entry||typeof entry!=="object"||Array.isArray(entry))throw Error("JOURNAL_LOCAL");
    const {tag,when}=entry as {tag?:unknown;when?:unknown};
    if(typeof tag!=="string"||!/^\d{4}_[a-z0-9_]+$/.test(tag)||tags.has(tag)||
      typeof when!=="number"||!Number.isSafeInteger(when)||when<=previous)throw Error("JOURNAL_LOCAL");
    tags.add(tag);previous=when;
    return {created_at:String(when),hash:createHash("sha256").update(read("drizzle/"+tag+".sql")).digest("hex")};
  });
}
export function assertStagingJournal(expected:readonly JournalEntry[],actual:readonly {created_at:unknown;hash:unknown}[]){
  if(expected.length<1||expected.length!==actual.length||actual.some((row,i)=>row.created_at!==expected[i]?.created_at||row.hash!==expected[i]?.hash))
    throw Error("JOURNAL_MISMATCH");
  return createHash("sha256").update(JSON.stringify(expected)).digest("hex");
}

// Read-only equivalent of the qualified migration grant check, including the
// denial of access to the migration schema and membership in the owner role.
export const STAGING_DB_RUNTIME_CHECK_SQL = `
  SELECT NOT (r.rolsuper OR r.rolcreatedb OR r.rolcreaterole OR r.rolbypassrls OR r.rolreplication)
    AND NOT has_schema_privilege(r.rolname,'public','CREATE')
    AND NOT has_database_privilege(r.rolname,current_database(),'CREATE')
    AND has_schema_privilege(r.rolname,'public','USAGE')
    AND NOT has_schema_privilege(r.rolname,'drizzle','USAGE')
    AND NOT pg_has_role(r.rolname,current_user,'MEMBER')
    AND NOT EXISTS(SELECT 1 FROM pg_class c JOIN pg_namespace n ON n.oid=c.relnamespace
      WHERE n.nspname='public' AND c.relkind IN ('r','p')
      AND (c.relowner=r.oid OR NOT has_table_privilege(r.rolname,c.oid,'SELECT')
        OR NOT has_table_privilege(r.rolname,c.oid,'INSERT')
        OR (c.relname<>'audit_event' AND (NOT has_table_privilege(r.rolname,c.oid,'UPDATE')
          OR NOT has_table_privilege(r.rolname,c.oid,'DELETE')))))
    AND EXISTS(SELECT 1 FROM pg_trigger WHERE tgrelid='public.audit_event'::regclass
      AND tgname='audit_event_append_only' AND tgenabled IN ('O','A'))
    AS qualified
  FROM pg_roles r WHERE r.rolname=$1
`;
export function assertReadOnlySnapshot(identity:{read_only?:unknown;isolation?:unknown}|undefined){
  if(identity?.read_only!=="on"||identity?.isolation!=="repeatable read")throw Error("READ_ONLY_REQUIRED");
}
