import { z } from "zod";
import {
  ALERT_PRIORITIES,
  ALERT_STATES,
  APPROVAL_DECISIONS,
  AUDIT_OUTCOMES,
  DOCUMENT_CATEGORIES,
  IMPORT_ORIGINS,
  IMPORT_STATUSES,
  TASK_STATES,
  WATCH_ACTION_STATUSES,
} from "../db/schema.ts";
import { workflowContract } from "../routes/workflows.ts";
import { APPROVAL_QUEUE_STATES } from "../routes/approvals.ts";
import { INBOX_KINDS, SEARCH_TYPES } from "../routes/workspace.ts";
import { WatchReportInputSchema } from "../watch/contract.ts";
import { EditorialSeasonInputSchema, EditorialRescheduleInputSchema, EditorialCancelInputSchema, EditorialCmsLinkInputSchema, EditorialLeaseClaimInputSchema, EditorialLeaseRenewInputSchema, EditorialLeaseReleaseInputSchema, EditorialLeaseCompleteInputSchema } from "../routes/editorial-series.ts";
import { CreateSocialAccountSchema, UpdateSocialAccountSchema } from "../routes/social-accounts.ts";

// One MCP tool = one REST route replayed in-process. The table is declarative:
// nothing here touches the database or the policies; RBAC, audit and
// idempotency are enforced by the route the tool maps to.

export type RouteCall = {
  method: "GET" | "POST" | "PATCH";
  path: string;
  query?: Record<string, string | number | undefined>;
  body?: unknown;
  idempotencyKey?: string;
};

export type ToolAnnotations = {
  readOnlyHint: boolean;
  destructiveHint: boolean;
  idempotentHint: boolean;
};

export type ToolSpec<S extends z.ZodRawShape = z.ZodRawShape> = {
  name: string;
  description: string;
  input: S;
  annotations: ToolAnnotations;
  toRequest: (args: z.infer<z.ZodObject<S>>) => RouteCall;
};

const READ: ToolAnnotations = { readOnlyHint: true, destructiveHint: false, idempotentHint: true };
const WRITE: ToolAnnotations = { readOnlyHint: false, destructiveHint: false, idempotentHint: false };
const WRITE_IDEMPOTENT: ToolAnnotations = { readOnlyHint: false, destructiveHint: false, idempotentHint: true };

const iso = z.iso.datetime({ offset: true });
const idempotencyKey = z
  .string()
  .min(1)
  .max(200)
  .optional()
  .describe("Replay key: the same key with the same arguments returns the first result instead of acting twice");

function define<S extends z.ZodRawShape>(spec: ToolSpec<S>): ToolSpec {
  return spec as unknown as ToolSpec;
}

const editorialScope = { productId: z.string().min(1).max(40), seriesKey: z.string().min(1).max(40), season: z.number().int().min(1).max(9999) };
const editorialPath = (a: z.infer<z.ZodObject<typeof editorialScope>>) => `/editorial-series/${encodeURIComponent(a.productId)}/${encodeURIComponent(a.seriesKey)}/${a.season}`;

export const TOOLS: ReadonlyArray<ToolSpec> = [
  define({
    name: "prepare_editorial_review",
    description: "Capture l’empreinte CMS FR/EN pour relecture humaine dans la tâche. Ne valide ni ne publie.",
    input: { ...editorialScope, episodeKey: z.string().min(1).max(40) },
    annotations: WRITE,
    toRequest: a => ({ method: "POST", path: editorialPath(a) + "/episodes/" + encodeURIComponent(a.episodeKey) + "/review" }),
  }),
  define({
    name: "issue_editorial_publication_permit",
    description: "Émet une autorisation signée pour un épisode arrivé à échéance, uniquement si approbation Studio et empreinte CMS correspondent. Ne publie rien; transmettre immédiatement au CMS, ne pas journaliser le permis.",
    input: { ...editorialScope, episodeKey: z.string().min(1).max(40) },
    annotations: WRITE,
    toRequest: a => ({ method: "POST", path: editorialPath(a) + "/episodes/" + encodeURIComponent(a.episodeKey) + "/publication-permit" }),
  }),

  define({
    name: "claim_editorial_production",
    description: "Réserve un épisode éligible pour 5 à 30 minutes. UUID unique par tentative, clé de production stable. Aucun brouillon créé.",
    input: { ...editorialScope, episodeKey: z.string().min(1).max(40), ...EditorialLeaseClaimInputSchema.shape },
    annotations: WRITE,
    toRequest: ({ productId, seriesKey, season, episodeKey, ...body }) => ({ method: "POST", path: editorialPath({ productId, seriesKey, season }) + "/episodes/" + encodeURIComponent(episodeKey) + "/production/claim", body }),
  }),
  define({
    name: "renew_editorial_production",
    description: "Renouvelle le bail actif avec son runId et fence. Refuse les anciennes tentatives.",
    input: { ...editorialScope, episodeKey: z.string().min(1).max(40), ...EditorialLeaseRenewInputSchema.shape },
    annotations: WRITE,
    toRequest: ({ productId, seriesKey, season, episodeKey, ...body }) => ({ method: "POST", path: editorialPath({ productId, seriesKey, season }) + "/episodes/" + encodeURIComponent(episodeKey) + "/production/renew", body }),
  }),
  define({
    name: "release_editorial_production",
    description: "Libère le bail courant sans modifier les articles ni la publication.",
    input: { ...editorialScope, episodeKey: z.string().min(1).max(40), ...EditorialLeaseReleaseInputSchema.shape },
    annotations: WRITE,
    toRequest: ({ productId, seriesKey, season, episodeKey, ...body }) => ({ method: "POST", path: editorialPath({ productId, seriesKey, season }) + "/episodes/" + encodeURIComponent(episodeKey) + "/production/release", body }),
  }),
  define({
    name: "complete_editorial_production",
    description: "Finalise le bail courant et rattache les deux imports CMS FR/EN déjà observés. Version de saison, runId, fence et motif requis. Ne publie rien; après un résultat incertain, relire la saison.",
    input: { ...editorialScope, episodeKey: z.string().min(1).max(40), ...EditorialLeaseCompleteInputSchema.shape },
    annotations: WRITE,
    toRequest: ({ productId, seriesKey, season, episodeKey, ...body }) => ({ method: "POST", path: editorialPath({ productId, seriesKey, season }) + "/episodes/" + encodeURIComponent(episodeKey) + "/production/complete", body }),
  }),

  define({
    name: "observe_editorial_season",
    description: "Lecture seule: tâches, clés de production et observations CMS FR/EN d'une saison. Inventaire borné: absence ou échec signifie inconnu. Ne valide ni ne publie; les dates de programmation distante ne sont pas lues.",
    input: editorialScope,
    annotations: READ,
    toRequest: a => ({ method: "GET", path: editorialPath(a) + "/reconciliation" }),
  }),

  define({
    name: "cancel_editorial_episode",
    description: "Annule définitivement un épisode non lié, sans publication ni annulation externe. Version de saison et motif requis.",
    input: { ...editorialScope, episodeKey: z.string().min(1).max(40), ...EditorialCancelInputSchema.shape },
    annotations: WRITE,
    toRequest: ({ productId, seriesKey, season, episodeKey, ...body }) => ({ method: "POST", path: editorialPath({ productId, seriesKey, season }) + "/episodes/" + encodeURIComponent(episodeKey) + "/cancel", body }),
  }),
  define({
    name: "link_editorial_cms",
    description: "Associe un article Insight existant (identifiant numérique sous forme de chaîne) à une tâche de production, sur la base des imports FR/EN observés. Décision explicite et motif requis. Ne publie rien et ne certifie pas le statut distant actuel.",
    input: { ...editorialScope, episodeKey: z.string().min(1).max(40), ...EditorialCmsLinkInputSchema.shape },
    annotations: WRITE,
    toRequest: ({ productId, seriesKey, season, episodeKey, ...body }) => ({ method: "POST", path: editorialPath({ productId, seriesKey, season }) + "/episodes/" + encodeURIComponent(episodeKey) + "/cms-link", body }),
  }),

  define({
    name: "reschedule_editorial_episode",
    description: "Reporte un épisode non lié à une tâche ni au CMS. Version actuelle de la saison et motif requis. Ne publie rien ; 409 si version obsolète ou épisode déjà lié.",
    input: { ...editorialScope, episodeKey: z.string().min(1).max(40), ...EditorialRescheduleInputSchema.shape },
    annotations: WRITE,
    toRequest: ({ productId, seriesKey, season, episodeKey, ...body }) => ({ method: "PATCH", path: editorialPath({ productId, seriesKey, season }) + "/episodes/" + encodeURIComponent(episodeKey), body }),
  }),

  define({
    name: "list_editorial_seasons",
    description: "Liste paginée des saisons éditoriales d’un produit autorisé, sans publier. Avancer offset de limit jusqu’à une page courte.",
    input: { productId: z.string().min(1).max(40), offset: z.number().int().min(0).max(100000).optional(), limit: z.number().int().min(1).max(100).optional() },
    annotations: READ,
    toRequest: ({ productId, ...query }) => ({ method: "GET", path: `/editorial-series/${encodeURIComponent(productId)}`, query }),
  }),
  define({
    name: "get_editorial_season",
    description: "Lit les épisodes, échéances et liens de production d’une saison. Les briefs sont accessibles via les tâches liées.",
    input: editorialScope,
    annotations: READ,
    toRequest: a => ({ method: "GET", path: editorialPath(a) }),
  }),
  define({
    name: "create_editorial_season",
    description: "Enregistre un plan éditorial explicite, sans publier. Un rejeu identique ne crée rien ; un plan divergent renvoie 409.",
    input: { ...editorialScope, ...EditorialSeasonInputSchema.shape },
    annotations: WRITE_IDEMPOTENT,
    toRequest: ({ productId, seriesKey, season, ...body }) => ({ method: "POST", path: editorialPath({ productId, seriesKey, season }), body }),
  }),
  define({
    name: "materialize_editorial_tasks",
    description: "Crée uniquement les tâches de production arrivées dans leur fenêtre, sans doublon et sans publication. Signale les épisodes expirés.",
    input: editorialScope,
    annotations: WRITE_IDEMPOTENT,
    toRequest: a => ({ method: "POST", path: editorialPath(a) + "/materialize" }),
  }),

  define({
    name: "dispatch_approved_workflow",
    description: "Déclenche uniquement le contrat approuvé de préparation R2 Studio staging, une seule fois. Réservé aux administrateurs globaux. Demander une intention explicite de l’utilisateur avant tout déclenchement. Aucun déploiement applicatif ni migration.",
    input: { contract: z.literal(workflowContract) },
    annotations: WRITE_IDEMPOTENT,
    toRequest: (a) => ({ method: "POST", path: "/workflows/dispatch", body: a }),
  }),
  define({
    name: "get_approved_workflow_run",
    description: "Consulte le run GitHub enregistré pour le contrat approuvé Studio staging. Administrateurs globaux seulement, sans déclenchement.",
    input: { contract: z.literal(workflowContract) },
    annotations: READ,
    toRequest: (a) => ({ method: "GET", path: "/workflows/status", query: a }),
  }),
  define({
    name: "list_roadmaps",
    description: "Roadmaps techniques synchronisées via AppFactory : phases, tâches, état GitHub, source et fraîcheur. Lecture cache seulement, admins globaux ; aucun changement de backlog.",
    input: {},
    annotations: READ,
    toRequest: () => ({ method: "GET", path: "/roadmaps" }),
  }),
  define({
    name: "list_imports",
    description: "Entrées reçues du CMS Insight et du radar Editorial OS, filtrables par origine et statut.",
    input: {
      origin: z.enum(IMPORT_ORIGINS).optional(),
      status: z.enum(IMPORT_STATUSES).optional(),
      locale: z.enum(["fr", "en"]).optional(),
      limit: z.number().int().min(1).max(200).optional(),
    },
    annotations: READ,
    toRequest: (a) => ({ method: "GET", path: "/imports", query: a }),
  }),
  define({
    name: "sync_imports",
    description: "Synchronise les entrées depuis les sources amont (CMS, radar). Requiert content.write.",
    input: {
      origin: z.enum([...IMPORT_ORIGINS, "all"]).optional(),
      limit: z.number().int().min(1).max(200).optional(),
      since: iso.optional().describe("Only items updated upstream after this instant"),
      locale: z.enum(["fr", "en"]).optional(),
    },
    annotations: WRITE_IDEMPOTENT,
    toRequest: (a) => ({ method: "POST", path: "/imports/sync", body: a }),
  }),
  define({
    name: "create_task_from_import",
    description: "Crée une tâche de production à partir d'une entrée et la marque comme liée.",
    input: {
      importId: z.string().min(1),
      productId: z.string().min(1),
      type: z.string().min(1).max(40).optional(),
      title: z.string().min(1).max(200).optional(),
      assigneeId: z.string().nullable().optional(),
      idempotencyKey,
    },
    annotations: WRITE,
    toRequest: ({ importId, idempotencyKey: key, ...body }) => ({
      method: "POST",
      path: `/imports/${encodeURIComponent(importId)}/task`,
      body,
      idempotencyKey: key,
    }),
  }),
  define({
    name: "ignore_import",
    description: "Écarte une entrée sans créer de tâche.",
    input: { importId: z.string().min(1) },
    annotations: WRITE_IDEMPOTENT,
    toRequest: ({ importId }) => ({ method: "POST", path: `/imports/${encodeURIComponent(importId)}/ignore` }),
  }),
  define({
    name: "list_products",
    description: "Produits (marques, offres) visibles par l'utilisateur : id à passer en productId.",
    input: {},
    annotations: READ,
    toRequest: () => ({ method: "GET", path: "/products" }),
  }),
  define({
    name: "list_tasks",
    description: 'Tâches de production visibles par l\'utilisateur. assigneeId="me" sélectionne ses propres tâches.',
    input: {
      productId: z.string().optional(),
      state: z.enum(TASK_STATES).optional(),
      assigneeId: z.string().optional(),
      dueBefore: iso.optional(),
    },
    annotations: READ,
    toRequest: (a) => ({ method: "GET", path: "/tasks", query: a }),
  }),
  define({
    name: "list_assignees",
    description:
      "Personnes à qui confier une tâche de ce produit (rôle sur le produit ou global) : id à passer en assigneeId.",
    input: { productId: z.string().min(1) },
    annotations: READ,
    toRequest: ({ productId }) => ({ method: "GET", path: `/products/${encodeURIComponent(productId)}/assignees` }),
  }),
  define({
    name: "create_task",
    description:
      "Crée une tâche de production (brief libre) et peut la confier directement à quelqu'un : la personne assignée reçoit une notification. Requiert content.write.",
    input: {
      productId: z.string().min(1),
      type: z.string().min(1).max(40).describe("post, article, visuel, newsletter…"),
      title: z.string().min(1).max(200),
      brief: z.string().max(20_000).optional(),
      priority: z.number().int().min(0).max(3).optional().describe("0 = normale … 3 = urgente"),
      dueAt: iso.nullable().optional(),
      assigneeId: z.string().nullable().optional().describe("id issu de list_assignees"),
      idempotencyKey,
    },
    annotations: WRITE,
    toRequest: ({ idempotencyKey: key, ...body }) => ({ method: "POST", path: "/tasks", body, idempotencyKey: key }),
  }),
  define({
    name: "assign_task",
    description:
      "Confie une tâche existante à quelqu'un (ou la désassigne avec null) ; la nouvelle personne est notifiée. version = celle lue par get_task : un conflit 409 signifie que la tâche a changé entre-temps.",
    input: {
      taskId: z.string().min(1),
      assigneeId: z.string().nullable().describe("id issu de list_assignees, null pour désassigner"),
      version: z.number().int().min(1),
    },
    annotations: WRITE_IDEMPOTENT,
    toRequest: ({ taskId, ...body }) => ({ method: "PATCH", path: `/tasks/${encodeURIComponent(taskId)}`, body }),
  }),
  define({
    name: "get_task",
    description: "Détail d'une tâche : état, version (pour update_task et assign_task), dernier texte enregistré (latestVersion), transitions autorisées.",
    input: { taskId: z.string().min(1) },
    annotations: READ,
    toRequest: ({ taskId }) => ({ method: "GET", path: `/tasks/${encodeURIComponent(taskId)}` }),
  }),
  define({
    name: "update_task",
    description:
      "Modifie le cadrage d'une tâche (titre, brief, type, priorité, échéance). version = celle lue par get_task : un conflit 409 signifie que la tâche a changé entre-temps.",
    input: {
      taskId: z.string().min(1),
      version: z.number().int().min(1),
      type: z.string().min(1).max(40).optional(),
      title: z.string().min(1).max(200).optional(),
      brief: z.string().max(20_000).optional(),
      priority: z.number().int().min(0).max(3).optional(),
      dueAt: iso.nullable().optional(),
    },
    annotations: WRITE_IDEMPOTENT,
    toRequest: ({ taskId, ...body }) => ({ method: "PATCH", path: `/tasks/${encodeURIComponent(taskId)}`, body }),
  }),
  define({
    name: "archive_unused_task",
    description: "Archive une tâche non assignée et non commencée, administrateur uniquement, avec motif et version lus au préalable. Conserve son historique et ne publie rien.",
    input: { taskId: z.uuid(), version: z.number().int().min(1), archiveReason: z.string().trim().min(1).max(2000) },
    annotations: { ...WRITE, destructiveHint: true },
    toRequest: ({ taskId, ...body }) => ({ method: "PATCH", path: `/tasks/${encodeURIComponent(taskId)}`, body }),
  }),
  define({
    name: "save_content",
    description:
      "Enregistre le texte final d'une tâche pour un canal (nouvelle version de contenu ; l'historique est conservé). Invalide une approbation en cours. Requiert content.write.",
    input: {
      taskId: z.string().min(1),
      channel: z.string().min(1).max(40).describe("linkedin, facebook, instagram, blog, newsletter…"),
      body: z.string().min(1).max(100_000),
      aiAssisted: z.boolean().optional().describe("true si le texte a été rédigé avec une IA"),
      baseVersionId: z
        .uuid()
        .nullable()
        .optional()
        .describe(
          "Id de la dernière version lue (latestVersion.id de get_task), ou null si la tâche n'avait aucun contenu. Si une autre version a été enregistrée entre-temps, l'écriture est refusée (409) au lieu d'écraser le travail d'autrui.",
        ),
      idempotencyKey,
    },
    annotations: WRITE,
    toRequest: ({ taskId, idempotencyKey: key, ...body }) => ({
      method: "POST",
      path: `/tasks/${encodeURIComponent(taskId)}/versions`,
      body,
      idempotencyKey: key,
    }),
  }),
  define({
    name: "list_visual_formats",
    description: "Formats de visuels disponibles (tailles, mises en page) : id à passer en formatId de render_visual.",
    input: {},
    annotations: READ,
    toRequest: () => ({ method: "GET", path: "/visual-formats" }),
  }),
  define({
    name: "render_visual",
    description:
      "Génère et attache un visuel à la tâche avec le kit de marque approuvé du produit. Invalide une approbation en cours. Requiert content.write.",
    input: {
      taskId: z.string().min(1),
      formatId: z.string().min(1).max(40).describe("id issu de list_visual_formats"),
      title: z.string().max(200).optional().describe("Par défaut : le titre de la tâche"),
      subtitle: z.string().max(300).optional(),
      brief: z.string().max(2_000).optional(),
      idempotencyKey,
    },
    annotations: WRITE,
    toRequest: ({ taskId, idempotencyKey: key, ...body }) => ({
      method: "POST",
      path: `/tasks/${encodeURIComponent(taskId)}/visuals`,
      body,
      idempotencyKey: key,
    }),
  }),
  define({
    name: "move_task",
    description:
      "Fait avancer une tâche dans le flux : preparing → reviewing (soumettre en relecture) → visuals → awaiting_approval (demander l'approbation). Les états permis sont dans allowedTransitions de get_task.",
    input: {
      taskId: z.string().min(1),
      to: z.enum(TASK_STATES),
      reason: z.string().max(2_000).nullable().optional(),
      idempotencyKey,
    },
    annotations: WRITE,
    toRequest: ({ taskId, idempotencyKey: key, ...body }) => ({
      method: "POST",
      path: `/tasks/${encodeURIComponent(taskId)}/transitions`,
      body,
      idempotencyKey: key,
    }),
  }),
  define({
    name: "add_comment",
    description: "Ajoute un commentaire à une tâche (consignes, retours de relecture).",
    input: { taskId: z.string().min(1), body: z.string().min(1).max(10_000), idempotencyKey },
    annotations: WRITE,
    toRequest: ({ taskId, idempotencyKey: key, ...body }) => ({
      method: "POST",
      path: `/tasks/${encodeURIComponent(taskId)}/comments`,
      body,
      idempotencyKey: key,
    }),
  }),
  define({
    name: "decide_approval",
    description:
      "Approuve ou rejette la version de contenu en attente. Requiert content.review ; l'auteur ne peut pas s'auto-approuver.",
    input: {
      taskId: z.string().min(1),
      decision: z.enum(APPROVAL_DECISIONS),
      comment: z.string().max(5_000).nullable().optional(),
      idempotencyKey,
    },
    annotations: WRITE,
    toRequest: ({ taskId, idempotencyKey: key, ...body }) => ({
      method: "POST",
      path: `/tasks/${encodeURIComponent(taskId)}/approvals`,
      body,
      idempotencyKey: key,
    }),
  }),
  define({
    name: "list_social_accounts",
    description: "Comptes sociaux configurés, filtrables par produit et canal.",
    input: { productId: z.string().optional(), channel: z.string().optional() },
    annotations: READ,
    toRequest: (a) => ({ method: "GET", path: "/social-accounts", query: a }),
  }),
  define({
    name: "create_social_account",
    description: "Associe un compte fournisseur à un produit, administrateur uniquement. Référence fournisseur et destination confirmées requises. Ne connecte pas Buffer, ne programme ni ne publie de contenu.",
    input: { ...CreateSocialAccountSchema.shape, idempotencyKey },
    annotations: WRITE_IDEMPOTENT,
    toRequest: ({ idempotencyKey: key, ...body }) => ({
      method: "POST", path: "/social-accounts", body, idempotencyKey: key,
    }),
  }),
  define({
    name: "update_social_account",
    description: "Renomme, active ou désactive une association existante, administrateur uniquement. Utilise la version lue par list_social_accounts ; ne modifie pas la référence fournisseur.",
    input: { socialAccountId: z.uuid(), ...UpdateSocialAccountSchema.shape },
    annotations: { ...WRITE, destructiveHint: true },
    toRequest: ({ socialAccountId, ...body }) => ({
      method: "PATCH", path: `/social-accounts/${encodeURIComponent(socialAccountId)}`, body,
    }),
  }),
  define({
    name: "check_publish_readiness",
    description: "Vérifie si une tâche peut être programmée : état, approbation, compte, permission, fenêtre.",
    input: { taskId: z.string().min(1), socialAccountId: z.uuid().optional(), scheduledAt: iso.optional() },
    annotations: READ,
    toRequest: ({ taskId, ...query }) => ({
      method: "GET",
      path: `/tasks/${encodeURIComponent(taskId)}/publish-readiness`,
      query,
    }),
  }),
  define({
    name: "schedule_task",
    description: "Programme la publication d'une tâche approuvée sur un compte social. Requiert content.publish.",
    input: { taskId: z.string().min(1), socialAccountId: z.uuid(), scheduledAt: iso, idempotencyKey },
    annotations: WRITE,
    toRequest: ({ taskId, idempotencyKey: key, ...body }) => ({
      method: "POST",
      path: `/tasks/${encodeURIComponent(taskId)}/deliveries`,
      body,
      idempotencyKey: key,
    }),
  }),
  define({
    name: "list_alerts",
    description: 'Alertes du cockpit. state="active" (défaut) regroupe open et acknowledged.',
    input: {
      state: z.enum(["active", ...ALERT_STATES]).optional(),
      priority: z.enum(ALERT_PRIORITIES).optional(),
      productId: z.string().min(1).optional(),
      limit: z.number().int().min(1).max(200).optional(),
    },
    annotations: READ,
    toRequest: (a) => ({ method: "GET", path: "/alerts", query: a }),
  }),
  define({
    name: "acknowledge_alert",
    description: "Marque une alerte comme prise en charge.",
    input: { alertId: z.string().min(1) },
    annotations: WRITE_IDEMPOTENT,
    toRequest: ({ alertId }) => ({ method: "POST", path: `/alerts/${encodeURIComponent(alertId)}/acknowledge` }),
  }),
  define({
    name: "get_editorial_report",
    description: "Rapport éditorial mensuel (publications, objectifs, métriques).",
    input: {
      month: z
        .string()
        .regex(/^\d{4}-(0[1-9]|1[0-2])$/, "YYYY-MM")
        .optional(),
      productId: z.string().optional(),
    },
    annotations: READ,
    toRequest: (a) => ({ method: "GET", path: "/reports/editorial", query: a }),
  }),
  define({
    name: "ingest_watch_report",
    description:
      "Dépose un rapport de veille structuré (compteurs, sections, actions prioritaires). " +
      "Idempotent par (source, reportDate) : renvoyer le même rapport ne crée aucun doublon ; " +
      "un contenu modifié remplace le rapport et conserve le statut des actions déjà traitées.",
    input: WatchReportInputSchema.shape,
    annotations: WRITE_IDEMPOTENT,
    toRequest: (a) => ({ method: "POST", path: "/watch/reports", body: a }),
  }),
  define({
    name: "list_watch_reports",
    description: "Rapports de veille, du plus récent au plus ancien.",
    input: { source: z.string().min(1).optional(), limit: z.number().int().min(1).max(200).optional() },
    annotations: READ,
    toRequest: (a) => ({ method: "GET", path: "/watch/reports", query: a }),
  }),
  define({
    name: "get_watch_report",
    description: "Un rapport de veille complet, avec ses sections et ses actions prioritaires.",
    input: { reportId: z.string().min(1) },
    annotations: READ,
    toRequest: ({ reportId }) => ({ method: "GET", path: `/watch/reports/${encodeURIComponent(reportId)}` }),
  }),
  define({
    name: "list_watch_actions",
    description: "Actions prioritaires de veille, échéance la plus proche d'abord. status=\"open\" pour celles à faire.",
    input: { status: z.enum(WATCH_ACTION_STATUSES).optional(), limit: z.number().int().min(1).max(200).optional() },
    annotations: READ,
    toRequest: (a) => ({ method: "GET", path: "/watch/actions", query: a }),
  }),
  define({
    name: "set_watch_action_status",
    description: "Marque une action prioritaire de veille comme faite (done) ou à refaire (open).",
    input: { actionId: z.string().min(1), status: z.enum(WATCH_ACTION_STATUSES) },
    annotations: WRITE_IDEMPOTENT,
    toRequest: ({ actionId, status }) => ({ method: "POST", path: `/watch/actions/${encodeURIComponent(actionId)}/status`, body: { status } }),
  }),
  define({
    name: "get_command_center",
    description: "Cockpit personnel : tâches ouvertes, en retard, à approuver, alertes, publications et activité récente sur les produits lisibles.",
    input: { since: iso.optional().describe("Activité postérieure à cet instant seulement (ex. dernière visite)") },
    annotations: READ,
    toRequest: (a) => ({ method: "GET", path: "/command-center", query: a }),
  }),
  define({
    name: "list_inbox",
    description: "Boîte de réception de l'utilisateur : alertes, approbations, assignations et commentaires qui le concernent.",
    input: { kind: z.enum(INBOX_KINDS).optional(), limit: z.number().int().min(1).max(200).optional() },
    annotations: READ,
    toRequest: (a) => ({ method: "GET", path: "/inbox", query: a }),
  }),
  define({
    name: "mark_inbox_item_read",
    description: "Marque comme lu un élément de la boîte de réception de l'utilisateur ; sans effet s'il l'est déjà.",
    input: { itemId: z.string().min(1).describe("Identifiant renvoyé par list_inbox, ex. alert:<uuid>") },
    annotations: WRITE_IDEMPOTENT,
    toRequest: ({ itemId }) => ({ method: "POST", path: `/inbox/${encodeURIComponent(itemId)}/read` }),
  }),
  define({
    name: "list_approvals",
    description: "Approbations tous produits confondus : celles que l'utilisateur peut décider (pending) ou celles déjà décidées (decided).",
    input: {
      state: z.enum(APPROVAL_QUEUE_STATES).optional().describe("pending par défaut"),
      before: iso.optional().describe("Pagination de decided : dernier `at` reçu"),
      beforeId: z.uuid().optional().describe("Avec before : `id` du dernier élément reçu"),
      limit: z.number().int().min(1).max(200).optional(),
    },
    annotations: READ,
    toRequest: (a) => ({ method: "GET", path: "/approvals", query: a }),
  }),
  define({
    name: "search",
    description: "Recherche globale (produits, tâches, commentaires, actions de veille) limitée à ce que l'utilisateur peut lire.",
    input: {
      q: z.string().trim().min(2).max(100),
      types: z.array(z.enum(SEARCH_TYPES)).min(1).optional().describe("Sous-ensemble des types ; tous par défaut"),
      limit: z.number().int().min(1).max(50).optional().describe("Par type"),
    },
    annotations: READ,
    toRequest: ({ types, ...a }) => ({ method: "GET", path: "/search", query: { ...a, types: types?.join(",") } }),
  }),
  define({
    name: "get_portfolio",
    description: "Santé du portefeuille : une ligne par produit lisible (tâches, retards, alertes, objectifs, santé).",
    input: {},
    annotations: READ,
    toRequest: () => ({ method: "GET", path: "/portfolio" }),
  }),
  define({
    name: "get_ai_operations",
    description: "Usage de l'assistant sur les produits lisibles : interactions, taux d'acceptation, jetons par modèle, action et jour.",
    input: { days: z.number().int().min(1).max(365).optional().describe("Fenêtre en jours, 30 par défaut") },
    annotations: READ,
    toRequest: (a) => ({ method: "GET", path: "/ai/operations", query: a }),
  }),
  define({
    name: "list_automations",
    description: "Tâches planifiées (administrateurs globaux) : état, mode mock ou live, dernier effet observé.",
    input: {},
    annotations: READ,
    toRequest: () => ({ method: "GET", path: "/automations" }),
  }),
  define({
    name: "list_audit_events",
    description: "Journal d'audit (administrateurs globaux), du plus récent au plus ancien. Passer nextCursor en cursor pour la page suivante.",
    input: {
      actorId: z.string().min(1).optional(),
      action: z.string().min(1).optional().describe("Action exacte, ou préfixe terminé par « . » (ex. role.)"),
      resourceType: z.string().min(1).optional(),
      resourceId: z.string().min(1).optional(),
      outcome: z.enum(AUDIT_OUTCOMES).optional(),
      from: iso.optional(),
      to: iso.optional(),
      cursor: z.string().min(1).optional(),
      limit: z.number().int().min(1).max(100).optional(),
    },
    annotations: READ,
    toRequest: (a) => ({ method: "GET", path: "/audit-events", query: a }),
  }),
  define({
    name: "list_documents",
    description: "Documents (organisation et produits lisibles) avec leur dernière version. Lecture seule : le contenu des fichiers n'est pas exposé ici.",
    input: {
      productId: z.string().min(1).optional(),
      organisation: z.boolean().optional().describe("true : documents de l'organisation seulement"),
      category: z.enum(DOCUMENT_CATEGORIES).optional(),
      q: z.string().trim().min(2).max(100).optional().describe("Titre ou nom de fichier"),
      limit: z.number().int().min(1).max(100).optional(),
    },
    annotations: READ,
    toRequest: ({ organisation, ...a }) => ({ method: "GET", path: "/documents", query: { ...a, organisation: organisation ? "true" : undefined } }),
  }),
  define({
    name: "get_document",
    description: "Fiche d'un document et historique de ses versions (nom, type, taille, empreinte).",
    input: { documentId: z.uuid() },
    annotations: READ,
    toRequest: ({ documentId }) => ({ method: "GET", path: `/documents/${documentId}` }),
  }),
];
