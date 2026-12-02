import { z } from "@hono/zod-openapi";
import type { Bindings } from "../env.ts";
const ExportRow = z.object({
  id: z.string(), state: z.string(), postId: z.number().int(),
  channel: z.object({ id: z.string(), name: z.string(), service: z.string() }).nullable(),
  bufferPostId: z.string().nullable(), updatedAt: z.iso.datetime({offset:true}),
});
const Page = z.object({ok:z.literal(true),docs:z.array(ExportRow),totalDocs:z.number().int().nonnegative(),page:z.number().int(),hasNextPage:z.boolean()});
export const SocialInventorySchema = z.object({
  observedAt:z.iso.datetime(),
  complete:z.boolean(),
  total:z.number().int().nonnegative(),
  accounts:z.array(z.object({accountRef:z.string().nullable(),name:z.string(),channel:z.string(),states:z.record(z.string(),z.number().int().nonnegative())})),
});
export type SocialInventory = z.infer<typeof SocialInventorySchema>;

// Only stored Insight exports. No Buffer refresh, mutation, task adoption, or
// proof of delivery. Do not call for other product scopes.
export async function readSocialInventory(env:Bindings, productIds:string[], fetcher:typeof fetch=fetch):Promise<SocialInventory|null> {
  if(!productIds.includes("insight") || !env.INSIGHT_BASE_URL || !env.INSIGHT_STUDIO_INVENTORY_TOKEN || env.INTEGRATION_CMS_MODE!=="live")return null;
  try {
    const url=new URL("/api/editorial-os",env.INSIGHT_BASE_URL);
    if(url.protocol!=="https:" || url.username || url.password)return null;
    const rows=new Map<string,z.infer<typeof ExportRow>>();
    const signal=AbortSignal.timeout(5000);
    let total=-1, complete=false, consistent=true;
    for(let page=1;page<=3;page++){
      const res=await fetcher(url.toString(),{method:"POST",headers:{"content-type":"application/json",authorization:"Bearer "+env.INSIGHT_STUDIO_INVENTORY_TOKEN},body:JSON.stringify({operation:"buffer-list-posts",refresh:false,limit:100,page}),redirect: "manual",signal});
      if(!res.ok)return null;
      const p=Page.safeParse(await res.json());
      if(!p.success || p.data.page!==page)return null;
      if(total!==-1 && total!==p.data.totalDocs)consistent=false;
      total=p.data.totalDocs;
      for(const row of p.data.docs){if(rows.has(row.id))consistent=false;rows.set(row.id,row);}
      if(!p.data.hasNextPage){complete=consistent && rows.size===total;break;}
    }
    const accounts=new Map<string,SocialInventory["accounts"][number]>();
    for(const row of rows.values()){
      const key=row.channel?.id ?? "";
      const account=accounts.get(key)??{accountRef:row.channel?.id??null,name:row.channel?.name??"Compte non renseigné",channel:row.channel?.service??"unknown",states:Object.create(null) as Record<string,number>};
      account.states[row.state]=(account.states[row.state]??0)+1;
      accounts.set(key,account);
    }
    return {observedAt:new Date().toISOString(),complete,total,accounts:[...accounts.values()]};
  }catch{return null;}
}
