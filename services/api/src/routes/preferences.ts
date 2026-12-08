import { createRoute, OpenAPIHono, z } from "@hono/zod-openapi";
import { eq, sql } from "drizzle-orm";
import { audited } from "../auth/audit.ts";
import { requireSession } from "../auth/middleware.ts";
import type { Db } from "../db/client.ts";
import { userPreference } from "../db/schema.ts";
import type { AppEnv } from "../env.ts";
import { jsonBody, problemResponse, security } from "./tasks.ts";

// Organisation defaults: Douala time, XAF as the main currency (owner decision,
// BACKEND-REFACTOR-ROADMAP BE-08). A user only stores what differs.
export const PREFERENCE_DEFAULTS = { timeZone: "Africa/Douala", currency: "XAF" } as const;

// Canonical IANA name (case folded by Intl), or null when unknown. Offsets such
// as "+01:00" are refused: they ignore daylight saving.
export function canonicalTimeZone(value: string): string | null {
  if (!value || /^[+-]/.test(value)) return null;
  try {
    return new Intl.DateTimeFormat("en", { timeZone: value }).resolvedOptions().timeZone;
  } catch {
    return null;
  }
}

const CURRENCIES = new Set(Intl.supportedValuesOf("currency"));
export const isCurrency = (value: string) => /^[A-Z]{3}$/.test(value) && CURRENCIES.has(value);

const PreferencesSchema = z
  .object({
    timeZone: z.string().openapi({ description: "IANA time zone used to display dates", example: "Africa/Douala" }),
    currency: z.string().openapi({ description: "ISO 4217 code used to display amounts", example: "XAF" }),
    defaults: z
      .object({ timeZone: z.string(), currency: z.string() })
      .openapi({ description: "Organisation defaults, applied where the user made no choice" }),
  })
  .openapi("UserPreferences");

const UpdatePreferencesSchema = z
  .object({
    timeZone: z
      .string()
      .max(64)
      .nullable()
      .optional()
      .refine((v) => v == null || canonicalTimeZone(v) !== null, "Unknown IANA time zone")
      .openapi({ description: "null restores the default" }),
    currency: z
      .string()
      .nullable()
      .optional()
      .refine((v) => v == null || isCurrency(v), "Unknown ISO 4217 currency code")
      .openapi({ description: "null restores the default" }),
  })
  .strict()
  .openapi("UpdateUserPreferences");

type Stored = { timeZone: string | null; currency: string | null };

async function stored(db: Db, userId: string): Promise<Stored> {
  const [row] = await db
    .select({ timeZone: userPreference.timeZone, currency: userPreference.currency })
    .from(userPreference)
    .where(eq(userPreference.userId, userId));
  return row ?? { timeZone: null, currency: null };
}

const effective = (s: Stored) => ({
  timeZone: s.timeZone ?? PREFERENCE_DEFAULTS.timeZone,
  currency: s.currency ?? PREFERENCE_DEFAULTS.currency,
  defaults: { ...PREFERENCE_DEFAULTS },
});

const getRoute = createRoute({
  method: "get",
  path: "/me/preferences",
  tags: ["identity"],
  summary: "Display preferences of the caller (time zone, currency), defaults applied",
  security,
  middleware: [requireSession] as const,
  responses: {
    200: { description: "Preferences", content: { "application/json": { schema: PreferencesSchema } } },
    401: problemResponse("No valid session"),
  },
});

const patchRoute = createRoute({
  method: "patch",
  path: "/me/preferences",
  tags: ["identity"],
  summary: "Change the caller's display preferences (audited; unchanged values write nothing)",
  security,
  middleware: [requireSession] as const,
  request: { body: jsonBody(UpdatePreferencesSchema) },
  responses: {
    200: { description: "Preferences", content: { "application/json": { schema: PreferencesSchema } } },
    400: problemResponse("Unknown time zone or currency"),
    401: problemResponse("No valid session"),
  },
});

export const preferenceRoutes = new OpenAPIHono<AppEnv>()
  .openapi(getRoute, async (c) => c.json(effective(await stored(c.var.db, c.var.principal!.userId)), 200))
  .openapi(patchRoute, async (c) => {
    const body = c.req.valid("json");
    const principal = c.var.principal!;
    const db = c.var.db;
    const current = await stored(db, principal.userId);
    const next: Stored = {
      timeZone: body.timeZone === undefined ? current.timeZone : body.timeZone === null ? null : canonicalTimeZone(body.timeZone),
      currency: body.currency === undefined ? current.currency : body.currency,
    };
    const changes = (Object.keys(next) as (keyof Stored)[])
      .filter((k) => next[k] !== current[k])
      .map((k) => ({ field: k, from: current[k], to: next[k] }));
    if (changes.length === 0) return c.json(effective(current), 200);
    await audited(
      db,
      {
        actor: principal,
        action: "preferences.update",
        resource: { type: "user_preference", id: principal.userId },
        requestId: c.var.requestId,
        details: { changes },
      },
      async (tx) => {
        await tx
          .insert(userPreference)
          .values({ userId: principal.userId, ...next })
          .onConflictDoUpdate({ target: userPreference.userId, set: { ...next, updatedAt: sql`now()` } });
      },
    );
    return c.json(effective(next), 200);
  });
