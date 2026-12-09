import { describe, expect, it } from "vitest";
import { assessInsightExports, type ExportObservation, type AccountObservation } from "../src/publishing/insight-export-reconciliation.ts";

const canonical = "https://insight.example.invalid/fr/posts/example";
const source = { externalRef:"42:fr", url:canonical, taskId:null };
const account: AccountObservation = {productId:"insight",provider:"buffer",channel:"linkedin",externalRef:"channel-1",active:true};
const row: ExportObservation = {id:"export-1",postId:42,locale:"fr",channel:{id:"channel-1",service:"linkedin"},
  state:"failed",bufferPostId:"remote-1",bufferStatus:"sent",sourceURL:canonical+"?utm_source=linkedin&utm_medium=social"};
const inspect = (rows: ExportObservation[], imports=[source], accounts=[account]) => assessInsightExports(rows,imports,accounts);
describe("read-only Insight export reconciliation",()=>{
  it("preserves already-sent remote observation despite failed local state",()=>{
    expect(inspect([row])[0]).toMatchObject({sourceMatched:true,mappingMatched:true,disposition:"observed_sent",
      localState:"failed",publicationAuthorized:false,retryAuthorized:false});
  });
  it("never authorizes replay of a draft or an ambiguous failed export without remote ID",()=>{
    expect(inspect([{...row,bufferStatus:"draft"}])[0]).toMatchObject({disposition:"existing_remote",retryAuthorized:false});
    expect(inspect([{...row,bufferPostId:null,bufferStatus:null}])[0]).toMatchObject({disposition:"unconfirmed_remote",retryAuthorized:false});
  });
  it("detects source and account mismatches without guessing ownership or linking tasks",()=>{
    for(const sourceURL of [canonical+"?other=1",canonical+"#fragment","https://other.invalid/fr/posts/example",null])
      expect(inspect([{...row,sourceURL}])[0]).toMatchObject({sourceMatched:false,taskId:null,disposition:"unmatched_source"});
    expect(inspect([row],[source],[{...account,active:false}])[0]).toMatchObject({disposition:"unmapped_channel",remoteEvidence:"observed_sent"});
    expect(inspect([row],[source],[{...account,productId:"other"}])[0]?.disposition).toBe("unmapped_channel");
    expect(inspect([row],[source],[{...account,channel:"facebook"}])[0]?.disposition).toBe("unmapped_channel");
  });
  it("flags duplicate export identity, article-locale-channel key and remote IDs across distinct channels",()=>{
    expect(inspect([row,{...row,id:"export-2"}]).every(x=>x.disposition==="identity_conflict")).toBe(true);
    expect(inspect([row,{...row,id:"export-2",channel:{id:"channel-2",service:"linkedin"}}]).every(x=>x.disposition==="identity_conflict")).toBe(true);
    expect(inspect([row,row]).every(x=>x.disposition==="identity_conflict")).toBe(true);
    expect(inspect([row],[source,source])[0]?.disposition).toBe("identity_conflict");
    expect(inspect([row],[source],[account,account])[0]?.disposition).toBe("identity_conflict");
  });
  it("keeps translations and channels distinct; never creates new associations",()=>{
    const other={...row,id:"export-2",locale:"en" as const,bufferPostId:"remote-2",sourceURL:canonical.replace("/fr/","/en/")};
    const out=inspect([row,other],[source,{...source,externalRef:"42:en",url:other.sourceURL}]);
    expect(out.map(x=>x.disposition)).toEqual(["observed_sent","observed_sent"]);
    expect(out.every(x=>x.taskId===null&&!x.publicationAuthorized&&!x.retryAuthorized)).toBe(true);
    expect(inspect([])).toEqual([]);
  });
});

describe("stored blocked scope observations",()=>{
  const blocked:ExportObservation={...row,channelId:"channel-1",channel:null,state:"blocked",sourceURL:null,bufferPostId:null,bufferStatus:null};
  it("observes exact blocked scope but never maps provider, source or authorizes retry",()=>{
    expect(inspect([blocked])[0]).toMatchObject({channelId:"channel-1",disposition:"blocked_scope_observed",
      sourceMatched:false,mappingMatched:false,taskId:null,publicationAuthorized:false,retryAuthorized:false});
    expect(inspect([{...blocked,id:"other",channelId:"channel-2"},blocked]).map(x=>x.disposition))
      .toEqual(["blocked_scope_observed","blocked_scope_observed"]);
  });
  it("preserves duplicate-scope conflicts and refuses inconsistent provider identity",()=>{
    expect(inspect([blocked,{...row, id:"other"}]).every(x=>x.disposition==="identity_conflict")).toBe(true);
    expect(inspect([{...row,channelId:"other"}])[0]).toMatchObject({disposition:"identity_conflict",mappingMatched:false});
    expect(inspect([{...row,channelId:null}])[0]).toMatchObject({disposition:"identity_conflict",mappingMatched:false});
    expect(inspect([{...blocked,channelId:undefined}])[0]?.disposition).toBe("identity_conflict");
    expect(inspect([{...blocked,bufferStatus:"sent"}])[0]?.disposition).toBe("identity_conflict");
  });
});
