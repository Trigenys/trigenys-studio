import { describe, expect, it } from "vitest";
import { stagingMigrationTarget, assertStagingMigrationTls, assertStagingMigrationIdentity } from "../src/db/staging-migration-target.ts";
import { migrationCredentials } from "../src/db/migration-credentials.ts";
const base="postgresql://trigenys_studio_staging_owner:fixture-only@ep-dark-base-bhbt4h5i.c-10.eu-central-1.aws.neon.tech/trigenys_studio_staging";
describe("staging migration lease target",()=>{
  it("normalizes the provider hint under the existing verified TLS policy",()=>{
    for(const url of [base,base+"?channel_binding=require"]){
      const target=stagingMigrationTarget(url);
      expect(target).toBe(base);
      const credentials=migrationCredentials(target);
      expect(credentials.ssl).toBe("verify-full");
      expect(credentials.database).toBe("trigenys_studio_staging");
    }
  });
  it("rejects TLS overrides, arbitrary options, duplicates and other identities",()=>{
    for(const url of [
      base+"?sslmode=disable",base+"?sslmode=require",base+"?channel_binding=disable",
      base+"?channel_binding=require&channel_binding=require",
      base+"?channel_binding=require&options=anything",base+"?host=other",base+"#fragment",
      base.replace("staging_owner","owner"),base.replace("/trigenys_studio_staging","/trigenys_studio"),
      base.replace("ep-dark-base-bhbt4h5i","ep-other"),base.replace(".tech/",".tech:5433/"),
      undefined
    ]) expect(()=>stagingMigrationTarget(url)).toThrow(/^STAGING_/);
  });
});

describe("Neon migration trust boundaries",()=>{
  it("requires verified TLS and refuses a process-wide certificate override",()=>{
    expect(()=>assertStagingMigrationTls("verify-full",undefined)).not.toThrow();
    for(const mode of [false,"require","prefer","disable",undefined])
      expect(()=>assertStagingMigrationTls(mode,undefined)).toThrow("STAGING_TLS_REQUIRED");
    expect(()=>assertStagingMigrationTls("verify-full","0")).toThrow("STAGING_TLS_REQUIRED");
  });
  it("keeps target identity independent of proxy-to-backend TLS telemetry",()=>{
    const correct={db:"trigenys_studio_staging",role:"trigenys_studio_staging_owner"};
    for(const tls of [true,false,null]){
      const observed={...correct,tls};
      expect(()=>assertStagingMigrationIdentity(observed)).not.toThrow();
    }
    for(const identity of [undefined,{...correct,db:"trigenys_studio"},{...correct,role:"trigenys_studio_staging_runtime"}])
      expect(()=>assertStagingMigrationIdentity(identity)).toThrow("STAGING_CONNECTED_TARGET_MISMATCH");
  });
});
