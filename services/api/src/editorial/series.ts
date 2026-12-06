// Pure editorial planning domain. No network, database or publishing side effects.
export type EpisodeInput = Readonly<{
  key: string;
  title: string;
  brief: string;
  prepareAt: string;
  reviewBy: string;
  publishAt: string;
}>;
export type Episode = Readonly<EpisodeInput & { position: number; productionKey: string }>;
export type SeriesPlan = Readonly<{
  productId: string;
  seriesKey: string;
  season: number;
  timeZone: string;
  episodes: readonly Episode[];
}>;
export type SeriesInput = Omit<SeriesPlan, "episodes"> & { episodes: readonly EpisodeInput[] };
export type TaskLink = Readonly<{ productionKey: string; productId: string; taskId: string }>;
export type ProductionIntent = Readonly<{
  idempotencyKey: string;
  productId: string;
  type: "article";
  title: string;
  brief: string;
  dueAt: string;
  targetPublishAt: string;
}>;

function key(value: string): string {
  if (!/^[a-z0-9][a-z0-9-]{0,39}$/.test(value)) throw new RangeError("Invalid editorial key");
  return value;
}
function instant(value: string): number {
  const match = /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2}):(\d{2})(?:\.\d{1,3})?(?:Z|[+-]\d{2}:\d{2})$/.exec(value);
  if (!match) throw new RangeError("Expected explicit-offset ISO instant");
  const year = Number(match[1]), month = Number(match[2]), day = Number(match[3]);
  const leap = year % 4 === 0 && (year % 100 !== 0 || year % 400 === 0);
  const days = [31, leap ? 29 : 28, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31];
  if (month < 1 || month > 12 || day < 1 || day > days[month - 1]! ||
      Number(match[4]) > 23 || Number(match[5]) > 59 || Number(match[6]) > 59) {
    throw new RangeError("Invalid calendar instant");
  }
  const ms = Date.parse(value);
  if (!Number.isFinite(ms)) throw new RangeError("Invalid instant");
  return ms;
}
function required(value: string, max: number): string {
  const trimmed = value.trim();
  if (!trimmed || trimmed.length > max) throw new RangeError("Invalid editorial text");
  return trimmed;
}

// Explicit instants are authoritative; the IANA zone is for display, not recurrence.
// An episode's logical key must be retained across rescheduling or title edits.
export function createSeriesPlan(input: SeriesInput): SeriesPlan {
  const productId = key(input.productId), seriesKey = key(input.seriesKey);
  if (!Number.isInteger(input.season) || input.season < 1 || input.season > 9999) {
    throw new RangeError("Invalid season");
  }
  if (!input.timeZone || /^[+-]/.test(input.timeZone)) throw new RangeError("Invalid time zone");
  const timeZone = new Intl.DateTimeFormat("en", { timeZone: input.timeZone }).resolvedOptions().timeZone;
  if (!input.episodes.length || input.episodes.length > 100) throw new RangeError("Invalid episode count");
  const seen = new Set<string>();
  let previous = -Infinity;
  const episodes = input.episodes.map((item, index): Episode => {
    const episodeKey = key(item.key);
    if (seen.has(episodeKey)) throw new RangeError("Duplicate episode key");
    seen.add(episodeKey);
    const prepare = instant(item.prepareAt), review = instant(item.reviewBy), publish = instant(item.publishAt);
    if (!(prepare <= review && review < publish && previous < publish)) {
      throw new RangeError("Invalid or unordered editorial windows");
    }
    previous = publish;
    return Object.freeze({
      key: episodeKey, title: required(item.title, 200), brief: required(item.brief, 19000),
      prepareAt: new Date(prepare).toISOString(), reviewBy: new Date(review).toISOString(),
      publishAt: new Date(publish).toISOString(), position: index + 1,
      productionKey: `series:${productId}:${seriesKey}:${input.season}:${episodeKey}`,
    });
  });
  return Object.freeze({ productId, seriesKey, season: input.season, timeZone, episodes: Object.freeze(episodes) });
}

// Pure planner. A complete, authorized link snapshot is required from the future repository.
// Retrying the same intent uses the same key; the adapter must enforce it durably.
// Never interprets a missing task as approval or emits a publication intent.
export function planProduction(plan: SeriesPlan, now: string, links: readonly TaskLink[]): readonly ProductionIntent[] {
  const at = instant(now);
  const linked = new Set<string>(), tasks = new Set<string>();
  const known = new Set(plan.episodes.map(e => e.productionKey));
  for (const link of links) {
    if (link.productId !== plan.productId || !known.has(link.productionKey) || !link.taskId.trim() ||
        linked.has(link.productionKey) || tasks.has(link.taskId)) throw new RangeError("Conflicting task link");
    linked.add(link.productionKey);
    tasks.add(link.taskId);
  }
  return plan.episodes.filter(e => !linked.has(e.productionKey) &&
    instant(e.prepareAt) <= at && at < instant(e.publishAt)).map(e => ({
      idempotencyKey: e.productionKey, productId: plan.productId, type: "article",
      title: e.title, brief: e.brief, dueAt: e.reviewBy, targetPublishAt: e.publishAt,
    }));
}
