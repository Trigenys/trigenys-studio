import { describe, expect, it } from "vitest";
import { assertNotifyReceipt } from "../src/integrations/notify/receipt.ts";

const email = { project: "trigenys-studio", channel: "email" as const, eventId: "a".repeat(64) };
const whatsapp = { ...email, channel: "whatsapp_waha" as const };
describe("Notify receipts", () => {
  it("accepts only a receipt that matches the exact event, channel and project", async () => {
    await expect(assertNotifyReceipt(Response.json({ accepted: true, ...email }, { status: 202 }), "notify", email)).resolves.toBeUndefined();
    for (const patch of [{ project: "other" }, { eventId: "b".repeat(64) }, { channel: "whatsapp_waha" }, { accepted: false }]) {
      await expect(assertNotifyReceipt(Response.json({ accepted: true, ...email, ...patch }, { status: 202 }), "notify", email)).rejects.toMatchObject({ disposition: "uncertain" });
    }
  });
  it("does not accept partial or malformed WhatsApp group receipts", async () => {
    const complete = { accepted: true, ...whatsapp, recipients: 2, acceptedRecipients: 2 };
    await expect(assertNotifyReceipt(Response.json(complete, { status: 202 }), "notify", whatsapp)).resolves.toBeUndefined();
    for (const patch of [{ recipients: 0, acceptedRecipients: 0 }, { acceptedRecipients: 1 }, { recipients: "2" }, { recipients: 9, acceptedRecipients: 9 }]) {
      await expect(assertNotifyReceipt(Response.json({ ...complete, ...patch }, { status: 202 }), "notify", whatsapp)).rejects.toMatchObject({ disposition: "uncertain" });
    }
  });
  it("only retries known confirmed refusals; does not retry unknown or partially accepted outcomes", async () => {
    for (const [status, code, target, disposition] of [
      [503, "CHANNEL_DISABLED", email, "retry"],
      [503, "SMTP_REJECTED", email, "retry"],
      [429, "PROVIDER_RATE_LIMITED", email, "retry"],
      [503, "EMAIL_DELIVERY_UNRESOLVED", email, "uncertain"],
      [503, "EMAIL_RECEIPT_UNAVAILABLE", email, "uncertain"],
      [503, "DELIVERY_IN_PROGRESS", whatsapp, "uncertain"],
      [503, "PROVIDER_RATE_LIMITED", whatsapp, "uncertain"],
      [503, "GROUP_ROUTE_UNASSIGNED", whatsapp, "uncertain"],
      [409, "EVENT_ID_REUSED", email, "uncertain"],
      [400, "INVALID_EMAIL_EVENT", email, "failed"],
      [401, "UNAUTHORIZED", email, "failed"],
    ] as const) {
      await expect(assertNotifyReceipt(Response.json({ error: code }, { status }), "notify", target)).rejects.toMatchObject({ disposition });
    }
    await expect(assertNotifyReceipt(new Response("not JSON", { status: 503 }), "notify", email)).rejects.toMatchObject({ disposition: "uncertain" });
  });
});
