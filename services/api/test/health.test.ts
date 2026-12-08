import { describe, expect, it } from "vitest";
import { createApp, openApiInfo } from "../src/app.ts";

const app = createApp();
// eslint-disable-next-line @typescript-eslint/no-explicit-any
const json = (res: Response): Promise<any> => res.json();

describe("GET /health", () => {
  it("reports ok without touching the database", async () => {
    const res = await app.request("/health", {}, { SERVICE_NAME: "test-api" });
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body).toMatchObject({
      status: "ok",
      service: "test-api",
      database: "unchecked",
      integrations: { publisher: "mock", cms: "mock", metrics: "mock", llm: "mock" },
    });
  });

  it("reports no build identity when the runtime exposes no version metadata", async () => {
    const res = await app.request("/health", {}, {});
    expect((await json(res)).build).toBeNull();
  });

  it("reports the served Worker version from the version metadata binding", async () => {
    const meta = { id: "5c0d2f6e-1a2b-4c3d-8e9f-0a1b2c3d4e5f", tag: "3914d5e0c1a2b3c4d5e6f708192a3b4c5d6e7f80", timestamp: "2026-12-07T15:00:00.000Z" };
    const res = await app.request("/health", {}, { CF_VERSION_METADATA: meta });
    expect((await json(res)).build).toEqual({ versionId: meta.id, tag: meta.tag, createdAt: meta.timestamp });
  });

  it("maps an untagged version to a null tag", async () => {
    const res = await app.request("/health", {}, { CF_VERSION_METADATA: { id: "v-1", tag: "", timestamp: "" } });
    expect((await json(res)).build).toEqual({ versionId: "v-1", tag: null, createdAt: null });
  });

  it("reports an unconfigured database on a deep check without binding", async () => {
    const res = await app.request("/health?deep=true", {}, {});
    expect(res.status).toBe(200);
    expect((await json(res)).database).toBe("unconfigured");
  });

  it("rejects an invalid query with a problem document", async () => {
    const res = await app.request("/health?deep=maybe", {}, {});
    expect(res.status).toBe(400);
    expect(res.headers.get("content-type")).toBe("application/problem+json");
    expect((await json(res)).errors[0].path).toBe("deep");
  });
});

describe("GET /health/ready", () => {
  it("is not ready without a Hyperdrive binding", async () => {
    const res = await app.request("/health/ready", {}, {});
    expect(res.status).toBe(503);
    expect(await json(res)).toMatchObject({ status: "not_ready", database: "unconfigured", migrations: { state: "unknown", applied: null } });
  });

  it("is not ready when the database does not answer", async () => {
    const env = { HYPERDRIVE: { connectionString: "postgres://u:p@127.0.0.1:1/none" } };
    const res = await app.request("/health/ready", {}, env);
    expect(res.status).toBe(503);
    expect(await json(res)).toMatchObject({ status: "not_ready", database: "unavailable", migrations: { state: "unknown", applied: null } });
  });
});

describe("errors", () => {
  it("returns a problem document on unknown routes", async () => {
    const res = await app.request("/nope", {}, {});
    expect(res.status).toBe(404);
    expect(await res.json()).toMatchObject({ status: 404, instance: "/nope" });
  });
});

describe("OpenAPI", () => {
  it("serves a 3.1 document with the health route and Problem schema", async () => {
    const res = await app.request("/openapi.json", {}, {});
    expect(res.status).toBe(200);
    const doc = await json(res);
    expect(doc.openapi).toBe("3.1.0");
    expect(doc.info.version).toBe(openApiInfo.info.version);
    expect(doc.paths["/health"].get).toBeDefined();
    expect(doc.components.schemas.Problem).toBeDefined();
  });
});
