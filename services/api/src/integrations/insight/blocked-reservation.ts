import { z } from "zod";
import { UpstreamError } from "../upstream.ts";

const digest=z.string().regex(/^[a-f0-9]{64}$/);
export type BlockedHandoff = {
  envelope:{reviewBody:string;taskId:string;approvalId:string;contentVersionId:string;contentHash:string;assetSetHash:string;providerPayloadSha256:string;payloadSha256:string};
  permit:string;expiresAt:number;publicationAuthorized:false;providerCallAuthorized:false;
};
const reviewIdentity=z.object({postId:z.number().int().positive(),locale:z.enum(["fr","en"]),channelId:z.string().min(1)});
const receipt=z.object({
  ok:z.literal(true),claimId:z.uuid(),exportId:z.uuid(),postId:z.number().int().positive(),locale:z.enum(["fr","en"]),
  channelId:z.string(),occurrenceKey:z.literal("campaign:initial"),taskId:z.uuid(),approvalId:z.uuid(),
  payloadSha256:digest,createdAt:z.iso.datetime(),state:z.literal("reserved"),exportState:z.literal("blocked"),
  approvalAuthenticated:z.literal(true),mediaBytesObserved:z.literal(true),publicRevisionObserved:z.literal(true),
  publicationAuthorized:z.literal(false),providerCallAuthorized:z.literal(false),
}).strict();

// Only the internally derived, signed blocked-handoff contract is sent.
// No inventory bearer, redirects, automatic retry, or generic operations.
export async function sendBlockedReservation(base:string,fetcher:typeof fetch,handoff:BlockedHandoff) {
  const fail=(reason:string,status?:number):never=>{throw new UpstreamError("insight-cms",reason,status)};
  if(handoff.publicationAuthorized!==false||handoff.providerCallAuthorized!==false||
      !Number.isSafeInteger(handoff.expiresAt)||handoff.expiresAt<=Date.now()||
      !/^[A-Za-z0-9_-]+\.[a-f0-9]{64}$/.test(handoff.permit)||handoff.permit.length>4096)
    return fail("Invalid or expired blocked handoff");
  let identity:z.infer<typeof reviewIdentity>;
  try{identity=reviewIdentity.parse(JSON.parse(handoff.envelope.reviewBody))}catch{return fail("Invalid review identity")}
  const body=JSON.stringify({operation:"reserve-blocked-social-intent",envelope:handoff.envelope});
  if(new TextEncoder().encode(body).length>32768)return fail("Blocked handoff exceeds limit");
  let response:Response;
  try{
    response=await fetcher(base+"/api/editorial-os",{method:"POST",redirect:"manual",
      signal:AbortSignal.timeout(Math.min(30000,handoff.expiresAt-Date.now())),
      headers:{"content-type":"application/json",authorization:"StudioReservation "+handoff.permit},body});
  }catch{return fail("Blocked reservation outcome unknown; reconcile before retry")}
  if(!response.ok){await response.body?.cancel().catch(()=>undefined);return fail("Blocked reservation refused or outcome unknown",response.status)}
  const reader=response.body?.getReader();
  if(!reader)return fail("Blocked reservation receipt unavailable");
  let raw="";
  let bytes=0;
  const decoder=new TextDecoder("utf-8",{fatal:true,ignoreBOM:false});
  try{
    for(;;){const part=await reader.read();if(part.done)break;bytes+=part.value.byteLength;
      if(bytes>16384)return fail("Blocked reservation receipt exceeds limit");
      raw+=decoder.decode(part.value,{stream:true});
    }
    raw+=decoder.decode();
  }catch{return fail("Blocked reservation receipt unavailable")}
  finally{await reader.cancel().catch(()=>undefined);reader.releaseLock()}
  let parsed:unknown;
  try{parsed=JSON.parse(raw)}catch{return fail("Invalid blocked reservation receipt")}
  const valid=receipt.safeParse(parsed);
  if(!valid.success)return fail("Invalid blocked reservation receipt");
  const r=valid.data;
  if(r.postId!==identity.postId||r.locale!==identity.locale||r.channelId!==identity.channelId||
    r.taskId!==handoff.envelope.taskId||r.approvalId!==handoff.envelope.approvalId||
    r.payloadSha256!==handoff.envelope.payloadSha256)
    return fail("Blocked reservation receipt identity mismatch");
  return r;
}
