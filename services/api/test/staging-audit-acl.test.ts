import { PGlite } from "@electric-sql/pglite";
import { describe, expect, it } from "vitest";
import { STAGING_AUDIT_ACL_SQL, STAGING_AUDIT_ACL_CHECK_SQL } from "../src/db/staging-audit-acl.ts";

describe("staging audit least privilege", () => {
  it("removes mutation privileges, preserves appending and unrelated table permissions, and is replayable", async () => {
    const db = new PGlite();
    try {
      await db.exec(`
        CREATE ROLE trigenys_studio_staging_runtime;
        CREATE TABLE public.audit_event (id integer primary key, payload text);
        CREATE TABLE public.product (id integer primary key);
        GRANT SELECT, INSERT, UPDATE, DELETE ON public.audit_event, public.product TO trigenys_studio_staging_runtime;
      `);
      const check = () => db.query<{ qualified: boolean }>(STAGING_AUDIT_ACL_CHECK_SQL);
      expect((await check()).rows[0]?.qualified).toBe(false);
      for (let i = 0; i < 2; i++) {
        await db.exec(STAGING_AUDIT_ACL_SQL);
        expect((await check()).rows[0]?.qualified).toBe(true);
      }
      await db.exec("SET ROLE trigenys_studio_staging_runtime");
      await db.exec("INSERT INTO public.audit_event VALUES (1, 'fixture')");
      expect((await db.query("SELECT id FROM public.audit_event")).rows).toEqual([{id:1}]);
      await expect(db.exec("UPDATE public.audit_event SET payload='changed' WHERE id=1")).rejects.toThrow();
      await expect(db.exec("DELETE FROM public.audit_event WHERE id=1")).rejects.toThrow();
      await expect(db.exec("TRUNCATE public.audit_event")).rejects.toThrow();
      await db.exec("INSERT INTO public.product VALUES (1); UPDATE public.product SET id=2 WHERE id=1; DELETE FROM public.product WHERE id=2");
      await db.exec("RESET ROLE");
    } finally { await db.close(); }
  });

  it("revokes direct column grants as PostgreSQL specifies", async () => {
    const db = new PGlite();
    try {
      await db.exec(`
        CREATE ROLE trigenys_studio_staging_runtime;
        CREATE TABLE public.audit_event (id integer primary key, payload text);
        GRANT SELECT, INSERT ON public.audit_event TO trigenys_studio_staging_runtime;
        GRANT UPDATE(payload) ON public.audit_event TO trigenys_studio_staging_runtime;
      `);
      const check = () => db.query<{qualified:boolean}>(STAGING_AUDIT_ACL_CHECK_SQL);
      expect((await check()).rows[0]?.qualified).toBe(false);
      await db.exec(STAGING_AUDIT_ACL_SQL);
      expect((await check()).rows[0]?.qualified).toBe(true);
    } finally { await db.close(); }
  });

  it("fails closed when inherited permissions remain after direct revocation", async () => {
    const db = new PGlite();
    try {
      await db.exec(`
        CREATE ROLE audit_fixture_group;
        CREATE ROLE trigenys_studio_staging_runtime INHERIT;
        GRANT audit_fixture_group TO trigenys_studio_staging_runtime;
        CREATE TABLE public.audit_event (id integer primary key, payload text);
        GRANT SELECT, INSERT ON public.audit_event TO trigenys_studio_staging_runtime;
        GRANT UPDATE(payload) ON public.audit_event TO audit_fixture_group;
      `);
      const check = () => db.query<{qualified:boolean}>(STAGING_AUDIT_ACL_CHECK_SQL);
      expect((await check()).rows[0]?.qualified).toBe(false);
      await db.exec(STAGING_AUDIT_ACL_SQL);
      expect((await check()).rows[0]?.qualified).toBe(false);
      await db.exec("REVOKE UPDATE(payload) ON public.audit_event FROM audit_fixture_group");
      expect((await check()).rows[0]?.qualified).toBe(true);
    } finally { await db.close(); }
  });
});
