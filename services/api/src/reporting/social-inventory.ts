import { z } from "@hono/zod-openapi";
import { and, eq, inArray } from "drizzle-orm";
import type { Bindings } from "../env.ts";
import type { Db } from "../db/client.ts";
import { importItem, socialAccount } from "../db/schema.ts";
import { InsightCms } from "../integrations/insight/cms.ts";
import { assessInsightExports } from "../publishing/insight-export-reconciliation.ts";

const count = z.number().int().nonnegative();
export const SocialInventorySchema = z.object({
  observedAt:z.iso.datetime(),
  complete:z.boolean(),
  total:count,
  accounts:z.array(z.object({accountRef:z.string().nullable(),name:z.string(),channel:z.string(),states:z.record(z.string(),count)})),
  reconciliation:z.object({
    sourceMatched:count,
    mappingMatched:count,
    linkedExports:count,
    observedSent:count,
    failedObservedSent:count,
    existingRemote:count,
    unconfirmedRemote:count,
    identityConflicts:count,
    blockedScopeObserved:count.optional(),
  }).optional(),
});
export type SocialInventory = z.infer<typeof SocialInventorySchema>;

// The existing report is the sole consumer; no second network scan, route,
// scheduler or write. Report scope is determined by the server, not the caller.
// Complete means observed pages reconciled, never an atomic upstream snapshot.
export async function readSocialInventory(env:Bindings, productIds:string[], fetcher:typeof fetch=fetch, db?:Db):Promise<SocialInventory|null> {
  if(!productIds.includes("insight") || !env.INSIGHT_BASE_URL || !env.INSIGHT_STUDIO_INVENTORY_TOKEN || env.INTEGRATION_CMS_MODE!=="live")return null;
  try {
    const cms = new InsightCms({baseUrl:env.INSIGHT_BASE_URL,token:env.INSIGHT_STUDIO_INVENTORY_TOKEN,fetch:fetcher});
    const {rows,total,observedAt} = await cms.listSocialExports();
    const accounts=new Map<string,SocialInventory["accounts"][number]>();
    for(const row of rows){
      const observedId=row.channelId===undefined?row.channel?.id??null:row.channelId;
      const providerConsistent=!!row.channel&&row.channel.id===observedId;
      const key=JSON.stringify([providerConsistent?"provider":"unconfirmed",observedId]);
      const account=accounts.get(key)??{accountRef:observedId,name:providerConsistent?row.channel!.name:observedId?"Canal non confirmé":"Compte non renseigné",channel:providerConsistent?row.channel!.service:"unknown",states:Object.create(null) as Record<string,number>};
      if(account.channel !== (providerConsistent?row.channel!.service:"unknown")) return null;
      account.states[row.state]=(account.states[row.state]??0)+1;
      accounts.set(key,account);
    }
    const result:SocialInventory={observedAt,complete:true,total,accounts:[...accounts.values()]};
    if(!db) return result;
    try {
      const refs=[...new Set(rows.map(r=>`${r.postId}:${r.locale}`))];
      // Only CMS imports in the fixed Insight inventory and exact Insight
      // account mappings; no article bodies, remote IDs or task IDs returned.
      const [imports,mappings]=await db.transaction(async tx=>[
        refs.length?await tx.select({externalRef:importItem.externalRef,url:importItem.url,taskId:importItem.taskId})
          .from(importItem).where(and(eq(importItem.origin,"cms"),inArray(importItem.externalRef,refs))):[],
        await tx.select({productId:socialAccount.productId,provider:socialAccount.provider,channel:socialAccount.channel,
          externalRef:socialAccount.externalRef,active:socialAccount.active})
          .from(socialAccount).where(eq(socialAccount.productId,"insight")),
      ] as const);
      const assessed=assessInsightExports(rows,imports,mappings);
      result.reconciliation={
        sourceMatched:assessed.filter(r=>r.sourceMatched).length,
        mappingMatched:assessed.filter(r=>r.mappingMatched).length,
        linkedExports:assessed.filter(r=>r.taskId!==null).length,
        observedSent:assessed.filter(r=>r.remoteEvidence==="observed_sent").length,
        failedObservedSent:assessed.filter(r=>r.localState==="failed"&&r.remoteEvidence==="observed_sent").length,
        existingRemote:assessed.filter(r=>r.remoteEvidence==="existing_remote").length,
        unconfirmedRemote:assessed.filter(r=>r.remoteEvidence==="unconfirmed_remote").length,
        identityConflicts:assessed.filter(r=>r.disposition==="identity_conflict").length,
        // Older or mixed upstream rows may omit the new scope field.
        // Do not turn missing observations into an apparently measured zero.
        ...(rows.every(r=>r.channelId!==undefined)?{
          blockedScopeObserved:assessed.filter(r=>r.disposition==="blocked_scope_observed").length,
        }:{}),
      };
    } catch { /* Missing reconciliation is unknown, never zero or authority. */ }
    return result;
  }catch{return null;}
}
