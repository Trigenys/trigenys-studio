import { PGlite } from "@electric-sql/pglite";
import { describe, expect, it } from "vitest";
import { expectedStagingJournal, assertStagingJournal, assertReadOnlySnapshot, STAGING_DB_RUNTIME_CHECK_SQL } from "../scripts/staging-db-readiness.ts";

describe("fresh staging DB verification",()=>{
  const read=(path:string)=>path.endsWith("_journal.json")?JSON.stringify({entries:[{tag:"0000_test",when:1},{tag:"0001_test",when:2}]}):"SELECT 1;";
  it("binds the ordered migration timestamps and file hashes",()=>{
    const expected=expectedStagingJournal(read);
    expect(assertStagingJournal(expected,expected)).toMatch(/^[a-f0-9]{64}$/);
    for(const observed of [expected.slice(1),[...expected].reverse(),[{...expected[0]!,hash:"0".repeat(64)},expected[1]!],[...expected,expected[1]!]])
      expect(()=>assertStagingJournal(expected,observed)).toThrow("JOURNAL_MISMATCH");
  });
  it("rejects malformed, unordered and unsafe local journals before reading SQL",()=>{
    for(const entries of [[],[{tag:"../other",when:1}],[{tag:"0000_a",when:2},{tag:"0001_b",when:1}],[{tag:"0000_a",when:1},{tag:"0000_a",when:2}]]){
      const read=(path:string)=>path.endsWith("_journal.json")?JSON.stringify({entries}):"SELECT 1;";
      expect(()=>expectedStagingJournal(read)).toThrow("JOURNAL_LOCAL");
    }
  });
  it("requires actual read-only repeatable-read transaction settings",()=>{
    expect(()=>assertReadOnlySnapshot({read_only:"on",isolation:"repeatable read"})).not.toThrow();
    for(const x of [undefined,{read_only:"off",isolation:"repeatable read"},{read_only:"on",isolation:"read committed"}])
      expect(()=>assertReadOnlySnapshot(x)).toThrow("READ_ONLY_REQUIRED");
  });
  it("checks actual role grants and detects migration schema access or a disabled audit trigger",async()=>{
    const db=new PGlite();
    try {
      await db.exec(`
        CREATE ROLE runtime_fixture;
        CREATE SCHEMA drizzle;
        CREATE TABLE public.audit_event(id integer primary key);
        CREATE TABLE public.product(id integer primary key);
        CREATE FUNCTION public.reject_audit_change() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN RAISE EXCEPTION 'immutable'; END; $$;
        CREATE TRIGGER audit_event_append_only BEFORE UPDATE OR DELETE ON public.audit_event FOR EACH ROW EXECUTE FUNCTION public.reject_audit_change();
        REVOKE CREATE ON SCHEMA public FROM PUBLIC;
        GRANT USAGE ON SCHEMA public TO runtime_fixture;
        GRANT SELECT,INSERT ON public.audit_event TO runtime_fixture;
        GRANT SELECT,INSERT,UPDATE,DELETE ON public.product TO runtime_fixture;
      `);
      const check=async()=> (await db.query<{qualified:boolean}>(STAGING_DB_RUNTIME_CHECK_SQL,["runtime_fixture"])).rows[0]?.qualified;
      expect(await check()).toBe(true);
      await db.exec("GRANT USAGE ON SCHEMA drizzle TO runtime_fixture");
      expect(await check()).toBe(false);
      await db.exec("REVOKE USAGE ON SCHEMA drizzle FROM runtime_fixture; ALTER TABLE public.audit_event DISABLE TRIGGER audit_event_append_only");
      expect(await check()).toBe(false);
      await db.exec("ALTER TABLE public.audit_event ENABLE TRIGGER audit_event_append_only; REVOKE UPDATE ON public.product FROM runtime_fixture");
      expect(await check()).toBe(false);
    } finally {await db.close();}
  });
});
