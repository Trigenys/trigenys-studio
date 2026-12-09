// Read-only assessment of persisted Insight export observations.
// Not a live Buffer lookup, retry decision, cross-system lock, or authorization.
import type { CmsSocialExport } from "../integrations/types.ts";
export type ExportObservation = Omit<CmsSocialExport, "createdAt" | "updatedAt" | "channel"> & { channel: { id: string; service: string } | null };
export type ImportObservation = {
  externalRef: string;
  url: string | null;
  taskId: string | null;
};
export type AccountObservation = {
  productId: string;
  provider: string;
  channel: string;
  externalRef: string | null;
  active: boolean;
};
type Disposition = "identity_conflict" | "unmatched_source" | "unmapped_channel" |
  "observed_sent" | "existing_remote" | "unconfirmed_remote" | "blocked_scope_observed";
const ref = (row: ExportObservation) => `${row.postId}:${row.locale}`;
const observedChannelId = (row: ExportObservation) => row.channelId === undefined ? row.channel?.id ?? null : row.channelId;
const key = (row: ExportObservation) => JSON.stringify([row.postId,row.locale,observedChannelId(row)]);
function index<T>(rows: readonly T[], getKey: (r: T) => string) {
  const groups = new Map<string,T[]>();
  for (const row of rows) {
    const k = getKey(row);
    const group = groups.get(k);
    if (group) group.push(row); else groups.set(k,[row]);
  }
  return groups;
}
function sameSource(source: string | null, canonical: string | null) {
  if (!source || !canonical) return false;
  try {
    const a = new URL(source), b = new URL(canonical);
    if (a.protocol !== "https:" || b.protocol !== "https:" || a.username || a.password || b.username || b.password) return false;
    if (a.origin !== b.origin || a.pathname !== b.pathname || a.hash || b.hash || b.search) return false;
    // Ignore only known attribution fields, not arbitrary business parameters.
    for (const name of a.searchParams.keys()) {
      if (!["utm_source","utm_medium","utm_campaign","utm_content","utm_term"].includes(name)) return false;
    }
    return true;
  } catch { return false; }
}

export function assessInsightExports(
  exports: readonly ExportObservation[],
  imports: readonly ImportObservation[],
  accounts: readonly AccountObservation[],
) {
  const byId = index(exports, r => r.id);
  const byKey = index(exports,key);
  const byRemote = index(exports.filter(r => !!r.bufferPostId),r => r.bufferPostId!);
  const byImport = index(imports,r => r.externalRef);
  const byAccount = index(accounts.filter(a => a.productId === "insight" && a.provider === "buffer" && !!a.externalRef),a => a.externalRef!);
  return exports.map(row => {
    const matches = byImport.get(ref(row)) ?? [];
    const source = matches.length === 1 ? matches[0]! : null;
    const channelId = observedChannelId(row);
    const mappings = row.channel && row.channel.id === channelId ? byAccount.get(row.channel.id) ?? [] : [];
    const mapping = !!row.channel && mappings.length === 1 && mappings[0]!.active && mappings[0]!.channel === row.channel.service;
    const blockedScope = row.state === "blocked" && !row.channel && !!channelId &&
      !row.bufferPostId && !row.bufferStatus && !row.sourceURL;
    const conflict = !row.id || !Number.isSafeInteger(row.postId) || row.postId < 1 ||
      !["fr","en"].includes(row.locale) || !channelId || (!!row.channel && row.channel.id !== channelId) || (!row.channel && !blockedScope) ||
      (byId.get(row.id)?.length ?? 0) > 1 || (byKey.get(key(row))?.length ?? 0) > 1 ||
      (!!row.bufferPostId && (byRemote.get(row.bufferPostId)?.length ?? 0) > 1) ||
      matches.length > 1 || mappings.length > 1;
    const sourceMatched = !!source && sameSource(row.sourceURL,source.url);
    // Keep a sent observation visible even if local state is failed. Never
    // manufacture certainty from an absent ID, a stale record or a draft.
    const remoteEvidence = row.bufferStatus === "sent" ? "observed_sent" :
      row.bufferPostId ? "existing_remote" : "unconfirmed_remote";
    const disposition: Disposition = conflict ? "identity_conflict" :
      blockedScope ? "blocked_scope_observed" : !sourceMatched ? "unmatched_source" : !mapping ? "unmapped_channel" : remoteEvidence;
    return {
      exportId: row.id, externalRef: ref(row), channelId,
      taskId: sourceMatched ? source?.taskId ?? null : null,
      localState: row.state, observedRemoteStatus: row.bufferStatus,
      remoteEvidence, sourceMatched, mappingMatched: mapping, disposition,
      // Absence from this bounded observation is never proof a new post is safe.
      publicationAuthorized: false as const, retryAuthorized: false as const,
    };
  });
}
