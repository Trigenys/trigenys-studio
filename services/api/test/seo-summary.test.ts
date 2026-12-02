import { describe, expect, it } from "vitest";
import { readSeoSummary } from "../src/reporting/seo-summary.ts";
const env = { SEO_STUDIO_BASE_URL: "https://seo.example", SEO_STUDIO_READ_TOKEN: "test-token" };
const window = { currentStart:"2026-11-23",currentEnd:"2026-11-29",previousStart:"2026-11-16",previousEnd:"2026-11-22" };
const metrics = {clicks:2,impressions:100,ctr:.02,position:8};
describe("SEO summary reader", () => {
  it("uses only the read endpoint and filters unauthorized products", async () => {
    const result = await readSeoSummary(env, ["insight"], async (input, init) => {
      expect(String(input)).toBe("https://seo.example/v1/studio/summary");
      expect(new Headers(init?.headers).get("authorization")).toBe("Bearer test-token");
      expect(init?.redirect).toBe("manual");
      return Response.json({checkedAt:"2026-12-02T07:00:00Z",window,products:[
        {productId:"insight",focus:"Insight",status:"available",current:metrics,previous:metrics},
        {productId:"precis",focus:"Précis",status:"available",current:metrics,previous:metrics},
      ]});
    });
    expect(result?.products.map(p=>p.productId)).toEqual(["insight"]);
  });
  it("returns unavailable instead of fabricated zero for missing config or malformed data", async () => {
    expect(await readSeoSummary({}, ["insight"], async () => {throw Error("must not fetch");})).toBeNull();
    expect(await readSeoSummary(env, ["insight"], async () => Response.json({invalid:true}))).toBeNull();
    expect(await readSeoSummary(env, ["insight"], async () => new Response("",{status:403}))).toBeNull();
  });
});
