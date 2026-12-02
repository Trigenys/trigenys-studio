import { and, eq, gte, inArray, isNotNull, lt } from "drizzle-orm";
import type { Db } from "../db/client.ts";
import { delivery, socialAccount } from "../db/schema.ts";

// Douala is UTC+01:00 year-round. Calendar weeks are Monday to Sunday.
// Contract activation, event exclusions and attribution are intentionally
// separate from this operational evidence: no compliance score is inferred.
const DAY = 86_400_000;
const OFFSET = 3_600_000;
const CHANNELS = ["linkedin", "facebook", "threads"] as const;

export function weeksOfMonth(month: string): { from: Date; to: Date }[] {
  const [year, number] = month.split("-").map(Number) as [number, number];
  const first = Date.UTC(year, number - 1, 1);
  const end = Date.UTC(year, number, 1);
  const monday = first - ((new Date(first).getUTCDay() + 6) % 7) * DAY;
  const weeks = [];
  for (let start = monday; start < end; start += 7 * DAY) {
    weeks.push({ from: new Date(start - OFFSET), to: new Date(start + 7 * DAY - OFFSET) });
  }
  return weeks;
}

export type WeeklyDelivery = { externalId: string | null; channel: string; sentAt: Date | null };
export function summarizeWeeks(month: string, rows: WeeklyDelivery[]) {
  return weeksOfMonth(month).map(({ from, to }) => {
    const seen = new Set<string>();
    const sent = CHANNELS.map(channel => {
      let count = 0;
      for (const row of rows) {
        if (row.channel !== channel || !row.externalId || !row.sentAt || row.sentAt < from || row.sentAt >= to) continue;
        if (seen.has(row.externalId)) continue;
        seen.add(row.externalId);
        count++;
      }
      return { channel, count };
    });
    return { from: from.toISOString(), to: to.toISOString(), sent };
  });
}

export async function weeklyDeliveryEvidence(db: Db, month: string, productIds: string[] | null) {
  const weeks = weeksOfMonth(month);
  const rows = await db.select({
    externalId: delivery.externalId,
    channel: socialAccount.channel,
    sentAt: delivery.sentAt,
  }).from(delivery)
    .innerJoin(socialAccount, eq(socialAccount.id, delivery.socialAccountId))
    .where(and(
      eq(delivery.status, "sent"),
      isNotNull(delivery.externalId),
      gte(delivery.sentAt, weeks[0]!.from),
      lt(delivery.sentAt, weeks[weeks.length - 1]!.to),
      productIds ? inArray(socialAccount.productId, productIds.length ? productIds : ["-"]) : undefined,
    ));
  return summarizeWeeks(month, rows);
}
