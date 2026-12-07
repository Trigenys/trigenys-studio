// Content version conflict guard under a real race (R-02).
//
// PGlite runs one connection, so it cannot hold two open transactions at once.
// This suite runs only when TEST_DATABASE_URL points at a real PostgreSQL
// server (CI provides one as a service container). It creates a throwaway
// database, serves the app through the production driver with a pool of five
// connections, and makes the writers collide on purpose:
//   1. a gate transaction locks the task row (FOR UPDATE);
//   2. every writer is sent, each opens its own transaction and blocks on that
//      lock: pg_locks shows them all waiting, so they all read before any
//      of them could have written;
//   3. the gate commits and the writers run in the order PostgreSQL wakes them.
// Exactly one write based on the shared version may succeed, and the refused
// ones must leave no trace.
import { randomUUID } from "node:crypto";
import { and, eq } from "drizzle-orm";
import postgres from "postgres";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { approval, auditEvent, contentVersion, idempotencyKey, product, task, taskTransition } from "../src/db/schema.ts";
import { createHarness, type Harness } from "./support/harness.ts";

const serverUrl = process.env.TEST_DATABASE_URL;
// CI sets this so a lost service container cannot turn the proof into a skip.
if (process.env.REQUIRE_REAL_POSTGRES === "1" && !serverUrl) {
  throw new Error("REQUIRE_REAL_POSTGRES=1 but TEST_DATABASE_URL is not set");
}

describe.skipIf(!serverUrl)("content version conflict guard on real PostgreSQL", () => {
  const dbName = `studio_race_${randomUUID().replace(/-/g, "").slice(0, 12)}`;
  let admin: postgres.Sql;
  let gate: postgres.Sql;
  let h: Harness;
  let operator: string;
  let reviewer: string;

  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const parse = (res: Response): Promise<any> => res.json();
  const post = (path: string, body: unknown, token: string, headers: Record<string, string> = {}) =>
    h.request(
      path,
      { method: "POST", headers: { "content-type": "application/json", ...headers }, body: JSON.stringify(body) },
      token,
    );
  const save = (id: string, body: string, baseVersionId: string | null, headers?: Record<string, string>) =>
    post(`/tasks/${id}/versions`, { channel: "linkedin", body, baseVersionId }, operator, headers);

  beforeAll(async () => {
    admin = postgres(serverUrl!, { max: 1, onnotice: () => {} });
    await admin.unsafe(`create database ${dbName}`);
    const url = new URL(serverUrl!);
    url.pathname = `/${dbName}`;
    gate = postgres(url.toString(), { max: 1, onnotice: () => {} });
    h = await createHarness({ connectionString: url.toString() });
    operator = await h.signIn("operator@example.com");
    reviewer = await h.signIn("reviewer@example.com");
    await h.grant(await h.userIdOf(operator), "operator", "insight");
    await h.grant(await h.userIdOf(reviewer), "reviewer");
    await h.db.insert(product).values({ id: "insight", name: "Trigenys Insight" });
  }, 60_000);

  afterAll(async () => {
    await h?.close();
    await gate?.end({ timeout: 5 });
    await admin?.unsafe(`drop database if exists ${dbName} with (force)`);
    await admin?.end({ timeout: 5 });
  });

  const newTask = async (): Promise<{ id: string; v1: string }> => {
    const created = await post("/tasks", { productId: "insight", type: "post", title: "Course" }, operator);
    expect(created.status).toBe(201);
    const { id } = await parse(created);
    expect((await post(`/tasks/${id}/transitions`, { to: "preparing" }, operator)).status).toBe(200);
    const v1 = await save(id, "v1", null);
    expect(v1.status).toBe(201);
    return { id, v1: (await parse(v1)).id };
  };

  const approve = async (id: string) => {
    for (const to of ["reviewing", "visuals", "awaiting_approval"]) {
      expect((await post(`/tasks/${id}/transitions`, { to }, operator)).status).toBe(200);
    }
    expect((await post(`/tasks/${id}/approvals`, { decision: "approved" }, reviewer)).status).toBe(201);
  };

  // Every row a content write can touch, for one task.
  const footprint = async (id: string) => {
    const [t] = await h.db.select().from(task).where(eq(task.id, id));
    const versions = await h.db.select().from(contentVersion).where(eq(contentVersion.taskId, id));
    const transitions = await h.db.select().from(taskTransition).where(eq(taskTransition.taskId, id));
    const approvals = await h.db.select().from(approval).where(eq(approval.taskId, id));
    const writes = await h.db
      .select()
      .from(auditEvent)
      .where(and(eq(auditEvent.action, "content.version"), eq(auditEvent.resourceId, id)));
    const keys = await h.db.select().from(idempotencyKey);
    return { task: t!, versions, transitions, approvals, writes, keys };
  };

  // Holds the task row lock until every writer waits on it, then releases.
  const collide = async (id: string, writers: Array<() => Response | Promise<Response>>): Promise<Response[]> => {
    let release!: () => void;
    const released = new Promise<void>((resolve) => (release = resolve));
    let locked!: () => void;
    const isLocked = new Promise<void>((resolve) => (locked = resolve));
    const holder = gate.begin(async (sql) => {
      await sql`select id from task where id = ${id} for update`;
      locked();
      await released;
    });
    await isLocked;
    const responses = Promise.all(writers.map((w) => w()));
    const deadline = Date.now() + 15_000;
    for (;;) {
      const [row] = await admin<{ waiting: number }[]>`
        select count(*)::int as waiting from pg_stat_activity
        where datname = ${dbName} and wait_event_type = 'Lock'`;
      const waiting = row?.waiting ?? 0;
      if (waiting >= writers.length) break;
      if (Date.now() > deadline) {
        release();
        await holder;
        throw new Error(`only ${waiting} of ${writers.length} writers reached the lock`);
      }
      await new Promise((r) => setTimeout(r, 20));
    }
    release();
    await holder;
    return responses;
  };

  it("lets exactly one of two concurrent writers based on the same version succeed", async () => {
    const { id, v1 } = await newTask();
    const before = await footprint(id);

    const results = await collide(id, [() => save(id, "writer A", v1), () => save(id, "writer B", v1)]);
    const statuses = results.map((r) => r.status).sort();
    expect(statuses).toEqual([201, 409]);

    const loser = results.find((r) => r.status === 409)!;
    const problem = await parse(loser);
    expect(problem).toMatchObject({ status: 409, title: "Stale content version" });
    const winner = await parse(results.find((r) => r.status === 201)!);
    expect(problem.detail).toContain(winner.id);

    const after = await footprint(id);
    expect(after.versions).toHaveLength(before.versions.length + 1);
    expect(after.versions.map((v) => v.body)).toContain(winner.body);
    expect(after.writes).toHaveLength(before.writes.length + 1);
    expect(after.transitions).toHaveLength(before.transitions.length);
    expect(after.task.state).toBe("preparing");
  });

  it("keeps exactly one winner among five concurrent writers", async () => {
    const { id, v1 } = await newTask();
    const writers = ["A", "B", "C", "D", "E"].map((w) => () => save(id, `writer ${w}`, v1));
    const results = await collide(id, writers);
    expect(results.filter((r) => r.status === 201)).toHaveLength(1);
    expect(results.filter((r) => r.status === 409)).toHaveLength(4);
    const after = await footprint(id);
    expect(after.versions.map((v) => v.n).sort()).toEqual([1, 2]);
  });

  it("leaves no side effect from the refused write on an approved task", async () => {
    const { id, v1 } = await newTask();
    await approve(id);
    const before = await footprint(id);
    expect(before.task.state).toBe("approved");

    const results = await collide(id, [
      () => save(id, "edit A", v1, { "idempotency-key": `race-a-${id}` }),
      () => save(id, "edit B", v1, { "idempotency-key": `race-b-${id}` }),
    ]);
    expect(results.map((r) => r.status).sort()).toEqual([201, 409]);

    const after = await footprint(id);
    // The winner sends the task back to preparing once: one transition, one
    // version, one audited write, one stored idempotent response.
    expect(after.task.state).toBe("preparing");
    expect(after.task.version).toBe(before.task.version + 1);
    expect(after.versions).toHaveLength(before.versions.length + 1);
    expect(after.transitions).toHaveLength(before.transitions.length + 1);
    expect(after.transitions.filter((t) => t.reason === "content changed after submission")).toHaveLength(1);
    expect(after.writes).toHaveLength(before.writes.length + 1);
    expect(after.approvals).toEqual(before.approvals);
    expect(after.keys).toHaveLength(before.keys.length + 1);
  });
});
