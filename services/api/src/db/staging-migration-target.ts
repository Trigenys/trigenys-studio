import { migrationCredentials } from "./migration-credentials.ts";
export const STAGING_DATABASE = "trigenys_studio_staging";
export const STAGING_OWNER = "trigenys_studio_staging_owner";
export const STAGING_RUNTIME = "trigenys_studio_staging_runtime";
const HOST = "ep-dark-base-bhbt4h5i.c-10.eu-central-1.aws.neon.tech";

/** AppFactory strips SSL options. Neon may retain its generated
 * channel_binding=require hint. The locked postgres.js 3.4.9 driver and
 * existing Drizzle credential adapter use verified TLS, not SCRAM-PLUS.
 * Accept ONLY this known provider hint, never a TLS override, arbitrary
 * query parameter, duplicate parameter, or other target.
 */
export function stagingMigrationTarget(raw: string | undefined) {
  if (!raw) throw Error("STAGING_LEASE_MISSING");
  let url: URL;
  try { url = new URL(raw); } catch { throw Error("STAGING_TARGET_INVALID"); }
  if (url.protocol !== "postgresql:" || url.hostname !== HOST ||
      url.username !== STAGING_OWNER || url.pathname !== "/" + STAGING_DATABASE ||
      !url.password || url.hash || (url.port && url.port !== "5432"))
    throw Error("STAGING_TARGET_INVALID");
  const parameters = [...url.searchParams.entries()];
  if (parameters.length > 1 || parameters.some(([key,value]) => key !== "channel_binding" || value !== "require"))
    throw Error("STAGING_LEASE_OPTIONS_INVALID");
  // Use the existing migration TLS policy, never forward provider options
  // to the driver or CLI. No claim that SCRAM channel binding is enforced.
  url.search = "";
  const databaseUrl = url.toString();
  const credentials = migrationCredentials(databaseUrl);
  if (credentials.ssl !== "verify-full") throw Error("STAGING_TLS_REQUIRED");
  return { databaseUrl, credentials };
}
