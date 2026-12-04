import { UpstreamError } from "../upstream.ts";

// A missing/mismatched receipt is not evidence that the upstream did not send.
// A new Studio attempt has a new event ID: only confirmed pre-send rejection
// can be retried automatically. Do not retain response bodies or transport errors.
export class NotifyDispatchError extends UpstreamError {
  readonly disposition: "retry" | "failed" | "uncertain";
  constructor(upstream: string, detail: string, disposition: "retry" | "failed" | "uncertain", status?: number) {
    super(upstream, detail, status);
    this.disposition = disposition;
    this.name = "NotifyDispatchError";
  }
}

export async function assertNotifyReceipt(
  res: Response, upstream: string, expected: { project: string; eventId: string; channel: "email" | "whatsapp_waha" },
): Promise<void> {
  const value: unknown = await res.json().catch(() => null);
  const p = value && typeof value === "object" && !Array.isArray(value) ? value as Record<string, unknown> : {};
  if (res.status === 202) {
    const groupQualified = expected.channel === "email" ||
      (typeof p.recipients === "number" && Number.isSafeInteger(p.recipients) && p.recipients > 0 && p.recipients <= 8 && p.acceptedRecipients === p.recipients);
    if (p.accepted !== true || p.project !== expected.project || p.channel !== expected.channel ||
        p.eventId !== expected.eventId || !groupQualified)
      throw new NotifyDispatchError(upstream, "event not accepted or receipt mismatch; remise incertaine", "uncertain", 202);
    return;
  }
  // These codes occur before a transport attempt in Notify's v1 handlers.
  // SMTP_REJECTED is also an explicit confirmed pre-acceptance rejection.
  // WAHA rate-limit/registry errors may follow a partial multi-group send.
  const code = typeof p.error === "string" && /^[A-Z_]{1,64}$/.test(p.error) ? p.error : "";
  const beforeSend = ["CHANNEL_DISABLED", "INGEST_NOT_CONFIGURED",
    expected.channel === "email" ? "EMAIL_NOT_CONFIGURED" : "WHATSAPP_NOT_CONFIGURED"];
  const retry = (res.status === 503 && beforeSend.includes(code)) ||
    (expected.channel === "email" && ((res.status === 503 && code === "SMTP_REJECTED") || (res.status === 429 && code === "PROVIDER_RATE_LIMITED")));
  const terminal = [400, 401, 404, 405, 413, 415].includes(res.status);
  const allowedCodes = [...beforeSend, "SMTP_REJECTED", "PROVIDER_RATE_LIMITED", "EMAIL_DELIVERY_UNRESOLVED",
    "EMAIL_RECEIPT_UNAVAILABLE", "EVENT_ID_REUSED", "GROUP_ROUTE_UNASSIGNED", "DELIVERY_IN_PROGRESS",
    "DELIVERY_REGISTRY_UNAVAILABLE", "UNAUTHORIZED", "LINK_ORIGIN_DENIED", "INVALID_EMAIL_EVENT", "INVALID_WHATSAPP_EVENT"];
  const detail = `HTTP ${res.status}${allowedCodes.includes(code) ? " " + code : ""}`;
  throw new NotifyDispatchError(upstream, detail, retry ? "retry" : terminal ? "failed" : "uncertain", res.status);
}
