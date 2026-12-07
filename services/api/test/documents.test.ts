import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { product } from "../src/db/schema.ts";
import { createHarness, type Harness } from "./support/harness.ts";

let h: Harness;
let admin: string;
let editor: string;
let outsider: string;
// eslint-disable-next-line @typescript-eslint/no-explicit-any
const json = (res: Response): Promise<any> => res.json();

const b64 = (bytes: number[] | string) => Buffer.from(typeof bytes === "string" ? bytes : Uint8Array.from(bytes)).toString("base64");
const pdf = (tag: string) => ({ filename: `${tag}.pdf`, mime: "application/pdf", base64: b64(`%PDF-1.4 ${tag}`) });
const post = (path: string, body: unknown, token: string, headers: Record<string, string> = {}) =>
  h.request(path, { method: "POST", headers: { "content-type": "application/json", ...headers }, body: JSON.stringify(body) }, token);

beforeAll(async () => {
  h = await createHarness();
  admin = await h.signIn("root@example.com", "Root");
  await h.grant(await h.userIdOf(admin), "admin");
  editor = await h.signIn("ed@example.com", "Edna");
  await h.grant(await h.userIdOf(editor), "operator", "alpha-doc");
  outsider = await h.signIn("out@example.com", "Otto");
  await h.db.insert(product).values([
    { id: "alpha-doc", name: "Alpha" },
    { id: "beta-doc", name: "Beta" },
  ]);
});

afterAll(() => h.close());

describe("documents", () => {
  let productDoc: string;
  let orgDoc: string;

  it("lets an operator create a product document and refuses other scopes", async () => {
    const ok = await post("/documents", { productId: "alpha-doc", title: "Cahier des charges", category: "specification", file: pdf("spec") }, editor);
    expect(ok.status).toBe(201);
    const doc = await json(ok);
    productDoc = doc.id;
    expect(doc).toMatchObject({ productId: "alpha-doc", category: "specification", latest: { n: 1, filename: "spec.pdf", mime: "application/pdf" } });
    expect(doc.versions).toHaveLength(1);

    expect((await post("/documents", { productId: "beta-doc", title: "Nope", file: pdf("x") }, editor)).status).toBe(403);
    expect((await post("/documents", { productId: null, title: "Org", file: pdf("x") }, editor)).status).toBe(403);
    expect((await post("/documents", { productId: "alpha-doc", title: "Nope", file: pdf("x") }, outsider)).status).toBe(403);
    expect((await post("/documents", { productId: "alpha-doc", title: "Nope", file: pdf("x") }, "")).status).toBe(401);
  });

  it("lets a global admin create an organisation document", async () => {
    const res = await post("/documents", { productId: null, title: "Charte financière", category: "financial", file: pdf("fin") }, admin);
    expect(res.status).toBe(201);
    orgDoc = (await json(res)).id;
    expect((await post("/documents", { productId: "ghost", title: "x", file: pdf("g") }, admin)).status).toBe(404);
  });

  it("rejects files that lie about their type, oversized files and bad names", async () => {
    const lie = { filename: "a.pdf", mime: "application/pdf", base64: b64("not a pdf") };
    expect((await post("/documents", { productId: "alpha-doc", title: "Lie", file: lie }, editor)).status).toBe(422);
    const big = { filename: "big.txt", mime: "text/plain", base64: Buffer.alloc(5 * 1024 * 1024 + 1, 97).toString("base64") };
    expect((await post("/documents", { productId: "alpha-doc", title: "Big", file: big }, editor)).status).toBe(413);
    const nul = { filename: "a.txt", mime: "text/plain", base64: b64([97, 0, 98]) };
    expect((await post("/documents", { productId: "alpha-doc", title: "Nul", file: nul }, editor)).status).toBe(422);
    expect((await post("/documents", { productId: "alpha-doc", title: "Path", file: { ...pdf("p"), filename: "../etc/passwd" } }, editor)).status).toBe(400);
    expect((await post("/documents", { productId: "alpha-doc", title: "Exe", file: { filename: "a.exe", mime: "application/x-msdownload", base64: b64("MZ") } }, editor)).status).toBe(400);
  });

  it("replays an idempotent creation", async () => {
    const body = { productId: "alpha-doc", title: "Once", file: pdf("once") };
    const first = await json(await post("/documents", body, editor, { "idempotency-key": "k1" }));
    const second = await json(await post("/documents", body, editor, { "idempotency-key": "k1" }));
    expect(second.id).toBe(first.id);
  });

  it("versions a document and treats identical content as a no-op", async () => {
    const v2 = await post(`/documents/${productDoc}/versions`, { file: pdf("spec-v2") }, editor);
    expect(v2.status).toBe(201);
    const detail = await json(v2);
    expect(detail.latest.n).toBe(2);
    expect(detail.versions.map((v: { n: number }) => v.n)).toEqual([2, 1]);

    const again = await post(`/documents/${productDoc}/versions`, { file: pdf("spec-v2") }, editor);
    expect(again.status).toBe(200);
    expect((await json(again)).versions).toHaveLength(2);

    expect((await post(`/documents/${orgDoc}/versions`, { file: pdf("o2") }, editor)).status).toBe(403);
    expect((await post(`/documents/${productDoc}/versions`, { file: pdf("z") }, outsider)).status).toBe(403);
  });

  it("downloads each version with safe headers", async () => {
    const v1 = await h.request(`/documents/${productDoc}/versions/1/content`, {}, editor);
    expect(v1.status).toBe(200);
    expect(await v1.text()).toBe("%PDF-1.4 spec");
    expect(v1.headers.get("content-type")).toBe("application/pdf");
    expect(v1.headers.get("content-disposition")).toContain('attachment; filename="spec.pdf"');
    expect(v1.headers.get("x-content-type-options")).toBe("nosniff");
    expect(await (await h.request(`/documents/${productDoc}/versions/2/content`, {}, editor)).text()).toBe("%PDF-1.4 spec-v2");
    expect((await h.request(`/documents/${productDoc}/versions/9/content`, {}, editor)).status).toBe(404);
    expect((await h.request(`/documents/${productDoc}/versions/1/content`, {}, outsider)).status).toBe(403);
  });

  it("scopes the list to organisation documents plus readable products, and searches", async () => {
    await post("/documents", { productId: "beta-doc", title: "Beta secret", file: pdf("beta") }, admin);
    const mine = await json(await h.request("/documents", {}, editor));
    const titles = mine.map((d: { title: string }) => d.title);
    expect(titles).toContain("Charte financière");
    expect(titles).toContain("Cahier des charges");
    expect(titles).not.toContain("Beta secret");
    expect(mine.find((d: { id: string }) => d.id === productDoc).latest.n).toBe(2);

    const all = await json(await h.request("/documents", {}, admin));
    expect(all.map((d: { title: string }) => d.title)).toContain("Beta secret");

    const byFile = await json(await h.request("/documents?q=spec-v2", {}, editor));
    expect(byFile.map((d: { id: string }) => d.id)).toEqual([productDoc]);
    const byName = await json(await h.request("/documents?q=spec", {}, editor));
    expect(byName.map((d: { id: string }) => d.id)).toEqual([productDoc]);
    const orgOnly = await json(await h.request("/documents?organisation=true", {}, editor));
    expect(orgOnly.map((d: { id: string }) => d.id)).toEqual([orgDoc]);
    expect(await json(await h.request("/documents?productId=beta-doc", {}, editor))).toEqual([]);
    expect((await json(await h.request("/documents?category=financial", {}, admin))).map((d: { id: string }) => d.id)).toEqual([orgDoc]);
    expect((await h.request("/documents", {}, outsider)).status).toBe(403);
  });

  it("hides a product document from non-members in the detail view", async () => {
    expect((await h.request(`/documents/${productDoc}`, {}, outsider)).status).toBe(403);
    expect((await h.request(`/documents/${orgDoc}`, {}, editor)).status).toBe(200);
    expect((await h.request("/documents/not-a-uuid", {}, admin)).status).toBe(404);
  });
});
