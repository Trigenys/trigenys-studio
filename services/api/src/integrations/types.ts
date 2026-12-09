// Integration contracts. Product logic depends on these interfaces only;
// adapters (mock today, live later) are selected by configuration.

export const SOCIAL_CHANNELS = ["linkedin", "x", "instagram", "facebook", "threads"] as const;
export type Channel = (typeof SOCIAL_CHANNELS)[number];
export const isSocialChannel = (value: string): value is Channel => (SOCIAL_CHANNELS as readonly string[]).includes(value);

export type PublishRequest = {
  idempotencyKey: string;
  accountRef: string;
  channel: Channel;
  body: string;
  mediaUrls: string[];
  scheduledAt?: string;
};

export type PublishResult =
  | { status: "scheduled" | "published"; externalId: string; permalink?: string; sentAt?: string }
  | { status: "failed"; error: string; retryable: boolean; uncertain?: boolean; retryAfterSeconds?: number; code?: string };

// A channel as the provider knows it, offered to admins to map accounts.
export type ProviderAccount = { externalRef: string; service: string; name: string };

// What the provider reports about a post it holds.
export type RemotePost = {
  externalId: string;
  status: "scheduled" | "sent" | "error";
  permalink?: string;
  sentAt?: string;
  error?: string;
};

export interface Publisher {
  readonly name: string;
  publish(request: PublishRequest): Promise<PublishResult>;
  cancel(externalId: string): Promise<void>;
  // Optional capabilities. The outbox degrades explicitly without them: no
  // reconciliation means an uncertain send is failed, never re-sent.
  listAccounts?(): Promise<ProviderAccount[]>;
  status?(externalId: string): Promise<RemotePost | null>;
  lookup?(query: { accountRef: string; body: string; since: string }): Promise<RemotePost | null>;
}

// What Studio reads from the CMS: enough to preview an article and link it
// to a task without copying its body. `externalRef` is stable across syncs.
export type CmsArticle = {
  externalRef: string;
  locale: string;
  title: string;
  excerpt: string;
  status: "draft" | "published";
  // Explicit upstream fact; absent in legacy adapters means unknown.
  isPublic?: boolean;
  url: string | null;
  publishedAt: string | null;
  updatedAt: string;
};

export type ListQuery = {
  // Only items changed after this instant (ISO); adapters without such a
  // filter return the most recent ones and the sync dedupes.
  since?: string;
  limit: number;
};

export type CmsListQuery = ListQuery & { locale?: "fr" | "en" };

export type CmsRevisionManifest = {
  postId: number;
  algorithm: "insight-post-document-v1-sha256";
  documentHash: string;
  localeHashes: { fr: string; en: string };
  status: "draft" | "published";
  reviewUrl: string;
};

// Persisted Insight observations, not live Buffer delivery confirmations.
export type CmsSocialExport = {
  id: string;
  postId: number;
  locale: "fr" | "en";
  channel: { id: string; service: string; name: string } | null;
  channelId?: string | null;
  state: string;
  bufferPostId: string | null;
  bufferStatus: string | null;
  sourceURL: string | null;
  createdAt: string;
  updatedAt: string;
};
export type CmsSocialInventory = {
  rows: CmsSocialExport[];
  total: number;
  observedAt: string;
  consistency: "bounded_non_atomic";
  liveDeliveryVerified: false;
  publicationAuthorized: false;
};

export interface Cms {
  readonly name: string;
  listArticles(query: CmsListQuery): Promise<CmsArticle[]>;
  getRevisionManifest?(postId: number): Promise<CmsRevisionManifest>;
  getPublishedRevisionManifest?(postId: number): Promise<CmsRevisionManifest>;
  listSocialExports?(): Promise<CmsSocialInventory>;
}

// A topic the radar proposes, with where it came from and when it was seen.
export type RadarTopic = {
  externalRef: string;
  title: string;
  angle: string | null;
  format: string | null;
  vertical: string | null;
  score: number | null;
  sources: string[];
  observedAt: string;
  updatedAt: string;
};

export interface Radar {
  readonly name: string;
  listProposals(query: ListQuery): Promise<RadarTopic[]>;
}

export type MetricTarget = { kind: "deliverable" | "url"; ref: string };

export type MetricSnapshot = {
  target: MetricTarget;
  measuredAt: string;
  metrics: Record<string, number>;
};

// `verified` says whether the numbers come from a real measurement source.
// A mock is never verified: its snapshots are neither persisted nor shown as
// measures. `fetch` returns null when the provider has not measured the target yet.
export interface MetricsProvider {
  readonly name: string;
  readonly verified: boolean;
  fetch(target: MetricTarget): Promise<MetricSnapshot | null>;
}

export type LlmRequest = {
  step: string;
  // Optional system framing; adapters that have no notion of it prepend it.
  system?: string;
  prompt: string;
  contextRefs: string[];
};

export type LlmResult = {
  model: string;
  output: string;
  tokens: { input: number; output: number };
};

export interface Llm {
  readonly name: string;
  complete(request: LlmRequest): Promise<LlmResult>;
}

export type Mail = {
  to: string;
  template: "magic-link" | "alert" | "task-assigned";
  // Branded HTML part; without it the provider adapter renders `text`.
  html?: string;
  subject: string;
  text: string;
  // Stable identity of this send attempt, for providers that deduplicate.
  key?: string;
};

export interface Mailer {
  readonly name: string;
  send(mail: Mail): Promise<void>;
}

// A short message posted to the team's group chat (WhatsApp through Trigenys
// Notify). There is no recipient: Notify owns the destination group.
export type GroupMessage = {
  text: string;
  // An https link shown under the text, with an optional label.
  link?: string;
  linkLabel?: string;
  // Stable identity of this send attempt, for providers that deduplicate.
  key: string;
};

export interface GroupMessenger {
  readonly name: string;
  send(message: GroupMessage): Promise<void>;
}

export type MediaObject = { bytes: Uint8Array; mime: string };

// Content-addressed object storage for logos and rendered visuals. Keys are
// chosen by the API (never by a client); a put of the same key is idempotent.
export interface MediaStore {
  readonly name: string;
  put(key: string, bytes: Uint8Array, mime: string): Promise<void>;
  get(key: string): Promise<MediaObject | null>;
}

export type Integrations = {
  publisher: Publisher;
  cms: Cms;
  radar: Radar;
  metrics: MetricsProvider;
  llm: Llm;
  email: Mailer;
  whatsapp: GroupMessenger;
  media: MediaStore;
};
