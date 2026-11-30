import { z } from "@hono/zod-openapi";
import { WATCH_ACTION_STATUSES, WATCH_ITEM_KINDS } from "../db/schema.ts";

// Ingestion contract for watch (veille) reports. Shared by the REST route
// and the MCP tool so both accept exactly the same payload.

const day = z.iso.date();
const text = (max: number) => z.string().trim().min(1).max(max);
const optionalText = (max: number) => z.string().trim().max(max).optional();

// Only web links: a report is rendered as clickable links in the app.
export const WatchLinkSchema = z
  .object({ label: text(120), url: z.url({ protocol: /^https?$/ }).max(2000) })
  .openapi("WatchLink");

export const WatchCounterSchema = z
  .object({ label: text(80), value: z.number().int().min(0).max(1_000_000) })
  .openapi("WatchCounter");

export const WatchItemSchema = z
  .object({
    kind: z.enum(WATCH_ITEM_KINDS),
    title: text(300),
    organization: optionalText(200),
    // Free label from the agent ("à vérifier", "contact envoyé", "non retenu"...).
    status: optionalText(80),
    amount: z
      .object({ value: z.number().min(0), currency: z.string().regex(/^[A-Z]{3}$/, "ISO 4217"), qualifier: optionalText(40) })
      .optional(),
    dueOn: day.optional(),
    startsOn: day.optional(),
    endsOn: day.optional(),
    location: optionalText(200),
    notes: optionalText(2000),
    links: z.array(WatchLinkSchema).max(10).default([]),
  })
  .openapi("WatchItem");

export const WatchSectionSchema = z
  .object({ title: text(120), items: z.array(WatchItemSchema).max(100).default([]) })
  .openapi("WatchSection");

export const WatchActionInputSchema = z
  .object({
    key: z
      .string()
      .regex(/^[a-z0-9][a-z0-9-]{0,79}$/, "lowercase slug")
      .optional()
      .openapi({ description: "Stable identifier across re-sends; derived from the title when absent" }),
    title: text(300),
    detail: optionalText(2000),
    dueOn: day.optional(),
    links: z.array(WatchLinkSchema).max(10).default([]),
  })
  .openapi("WatchActionInput");

export const WatchReportInputSchema = z
  .object({
    source: z
      .string()
      .regex(/^[a-z0-9][a-z0-9-]{1,62}$/, "lowercase slug")
      .openapi({ description: "Producer of the report, e.g. radar-emploi-trigenys", example: "radar-emploi-trigenys" }),
    reportDate: day.openapi({ description: "Day the report covers; one report per (source, reportDate)", example: "2026-11-28" }),
    title: text(200),
    periodStart: day.optional(),
    periodEnd: day.optional(),
    summary: optionalText(4000),
    counters: z.array(WatchCounterSchema).max(20).default([]),
    sections: z.array(WatchSectionSchema).max(20).default([]),
    actions: z.array(WatchActionInputSchema).max(20).default([]),
  })
  .refine((r) => !r.periodStart || !r.periodEnd || r.periodStart <= r.periodEnd, {
    message: "periodStart must not be after periodEnd",
    path: ["periodEnd"],
  })
  .openapi("WatchReportInput");

export type WatchReportInput = z.infer<typeof WatchReportInputSchema>;

export const WATCH_ACTION_STATUS = z.enum(WATCH_ACTION_STATUSES);
