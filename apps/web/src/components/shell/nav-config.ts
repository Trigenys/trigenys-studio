import type { Me } from "@trigenys/studio-contracts";
import type { ComponentType } from "react";
import {
  AlertsIcon,
  BotIcon,
  CalendarIcon,
  DocumentIcon,
  EditorialIcon,
  EngineeringIcon,
  InboxIcon,
  MailIcon,
  ProductsIcon,
  RadarIcon,
  ReportsIcon,
  SeriesIcon,
  SettingsIcon,
  ShieldIcon,
  TeamIcon,
  TodayIcon,
  WorkflowIcon,
  type IconProps,
} from "../icons";

export type DomainId = "editorial" | "knowledge" | "watch" | "engineering" | "commerce" | "ai" | "settings";

export type NavEntry = {
  to: string;
  label: string;
  Icon?: ComponentType<IconProps>;
  alerts?: boolean;
  /** Permission this entry needs on top of its domain's (null/absent = the domain's). */
  requires?: Requirement;
  /** Sidebar group label; consecutive entries sharing it are listed under one heading. */
  section?: string;
};

export type NavDomain = {
  id: DomainId;
  label: string;
  railLabel: string;
  defaultTo: string;
  Icon: ComponentType<IconProps>;
  items: readonly NavEntry[];
};

export const MOBILE_TABS = [
  { to: "/today", label: "Ma journée", Icon: TodayIcon },
  { to: "/imports", label: "Entrées", Icon: InboxIcon },
  { to: "/calendar", label: "Calendrier", Icon: CalendarIcon },
  { to: "/reports", label: "Rapports", Icon: ReportsIcon },
  { to: "/alerts", label: "Alertes", Icon: AlertsIcon, alerts: true },
] as const;

export const SETTINGS_ITEMS: readonly NavEntry[] = [
  { to: "/brand-kits", label: "Kits de marque", section: "Identité & canaux" },
  { to: "/social-accounts", label: "Comptes sociaux", section: "Identité & canaux" },
  { to: "/organisation", label: "Produits", Icon: ProductsIcon, requires: "roadmapAdmin", section: "Administration" },
  { to: "/team", label: "Équipe & rôles", Icon: TeamIcon, requires: "roadmapAdmin", section: "Administration" },
  { to: "/governance", label: "Audit & intégrations", Icon: ShieldIcon, requires: "roadmapAdmin", section: "Administration" },
];

export function getPermissions(me: Me) {
  const admin = me.grants.some((g) => g.role === "admin");
  const roadmapAdmin = me.grants.some((g) => g.role === "admin" && g.productId === null);
  const writer = me.grants.some((g) => g.role === "admin" || g.role === "operator");
  // The Worker's report.read: who may read reports, AI usage included.
  const reporter = me.grants.some((g) => g.role === "admin" || g.role === "operator" || g.role === "reviewer");
  return { admin, roadmapAdmin, writer, reporter };
}

type Requirement = keyof ReturnType<typeof getPermissions> | null;

/**
 * Single source of truth for the navigation: the domain rail, the contextual
 * sidebar, the phone account menu and the breadcrumb all derive from it.
 * `requires` names the permission a domain needs (null = every member).
 */
const DOMAINS: readonly (NavDomain & { requires: Requirement })[] = [
  {
    id: "editorial",
    label: "Opérations",
    railLabel: "Espace Opérations éditoriales",
    defaultTo: "/today",
    Icon: EditorialIcon,
    requires: null,
    items: [
      { to: "/briefing", label: "Synthèse", Icon: ReportsIcon, section: "Pilotage" },
      { to: "/today", label: "Ma journée", Icon: TodayIcon, section: "Pilotage" },
      { to: "/inbox", label: "Boîte de réception", Icon: MailIcon, section: "Pilotage" },
      { to: "/decisions", label: "Décisions", Icon: ShieldIcon, section: "Pilotage" },
      { to: "/imports", label: "Entrées", Icon: InboxIcon, section: "Production" },
      { to: "/calendar", label: "Calendrier", Icon: CalendarIcon, section: "Production" },
      { to: "/series", label: "Séries éditoriales", Icon: SeriesIcon, section: "Production" },
      { to: "/reports", label: "Rapports", Icon: ReportsIcon, section: "Suivi" },
      { to: "/alerts", label: "Alertes", Icon: AlertsIcon, alerts: true, section: "Suivi" },
    ],
  },
  {
    id: "knowledge",
    label: "Savoirs",
    railLabel: "Espace Savoirs & Documents",
    defaultTo: "/documents",
    Icon: DocumentIcon,
    requires: null,
    items: [{ to: "/documents", label: "Documents", Icon: DocumentIcon }],
  },
  {
    id: "watch",
    label: "Intelligence",
    railLabel: "Espace Veille & Intelligence",
    defaultTo: "/watch",
    Icon: RadarIcon,
    requires: "admin",
    items: [{ to: "/watch", label: "Veille", Icon: RadarIcon, section: "Intelligence" }],
  },
  {
    id: "engineering",
    label: "Ingénierie",
    railLabel: "Espace Ingénierie & Roadmaps",
    defaultTo: "/roadmaps",
    Icon: EngineeringIcon,
    requires: "roadmapAdmin",
    items: [
      { to: "/roadmaps", label: "Roadmaps", Icon: EngineeringIcon, section: "Vue projet" },
      { to: "/engineering", label: "Console d'ingénierie", Icon: WorkflowIcon, section: "Réalisation" },
      { to: "/evidence", label: "Explorateur de preuves", Icon: DocumentIcon, section: "Réalisation" },
      { to: "/rnd", label: "Dossiers R&D", Icon: RadarIcon, section: "Réalisation" },
      { to: "/infrastructure", label: "Infrastructure", Icon: ShieldIcon, section: "Exploitation" },
    ],
  },
  {
    id: "commerce",
    label: "Commerce",
    railLabel: "Espace Commerce & Flux",
    defaultTo: "/crm",
    Icon: ProductsIcon,
    requires: "roadmapAdmin",
    items: [
      { to: "/crm", label: "CRM & Pipeline", Icon: ProductsIcon },
      { to: "/finance", label: "Finance & Flux", Icon: ReportsIcon },
    ],
  },
  {
    id: "ai",
    label: "Agents IA",
    railLabel: "Espace Agents IA & automatisations",
    defaultTo: "/ai-ops",
    Icon: BotIcon,
    requires: "reporter",
    items: [
      { to: "/ai-ops", label: "Centre d'opérations IA", Icon: BotIcon },
      { to: "/automations", label: "Automatisations", Icon: WorkflowIcon, requires: "roadmapAdmin" },
    ],
  },
  {
    id: "settings",
    label: "Réglages",
    railLabel: "Espace Réglages & Gouvernance",
    defaultTo: "/brand-kits",
    Icon: SettingsIcon,
    requires: "admin",
    items: SETTINGS_ITEMS,
  },
];

export function getAuthorizedDomains(me: Me): NavDomain[] {
  const permissions = getPermissions(me);
  const allowed = (r: Requirement | undefined) => r == null || permissions[r];
  return DOMAINS.filter((d) => allowed(d.requires)).map(({ requires: _requires, ...d }) => ({ ...d, items: d.items.filter((i) => allowed(i.requires)) }));
}

const VIEW_TITLES: Record<string, string> = {
  "/today": "Ma journée",
  "/mine": "Mes tâches",
  "/review": "À valider",
  "/scheduled": "Programmées",
  "/library": "Bibliothèque de contenus",
  "/late": "En retard",
  "/imports": "Entrées",
  "/inbox": "Boîte de réception",
  "/series": "Séries éditoriales",
  "/calendar": "Calendrier",
  "/briefing": "Synthèse exécutive",
  "/reports": "Rapports",
  "/alerts": "Alertes",
  "/tasks/new": "Nouvelle tâche",
  "/watch": "Veille",
  "/documents": "Bibliothèque documentaire",
  "/roadmaps": "Roadmaps",
  "/ai-ops": "Centre d'opérations IA",
  "/automations": "Automatisations",
  "/brand-kits": "Kits de marque",
  "/social-accounts": "Comptes sociaux",
  "/organisation": "Produits du portefeuille",
  "/team": "Équipe & rôles",
  "/decisions": "Décisions & approbations",
  "/engineering": "Console d'ingénierie",
  "/evidence": "Explorateur de preuves",
  "/rnd": "Dossiers R&D",
  "/infrastructure": "Infrastructure & santé des services",
  "/crm": "Pipeline commercial",
  "/finance": "Finance & Trigenys Flux",
  "/governance": "Audit & intégrations",
  "/settings": "Paramètres",
};

const matches = (pathname: string, to: string) => pathname === to || pathname.startsWith(to + "/");

export function resolveRouteContext(pathname: string): {
  domainId: DomainId;
  domainLabel: string;
  pageLabel: string;
} {
  const editorial = DOMAINS[0]!;
  if (pathname.startsWith("/tasks/") && pathname !== "/tasks/new") {
    return { domainId: editorial.id, domainLabel: editorial.label, pageLabel: "Dossier éditorial" };
  }
  if (pathname.startsWith("/deliverables/")) {
    const engineering = DOMAINS.find((d) => d.id === "engineering")!;
    return { domainId: engineering.id, domainLabel: engineering.label, pageLabel: "Livrable" };
  }
  // Pages outside every menu (/late, /mine, /review…) belong to the editorial domain.
  const domain = DOMAINS.find((d) => d.items.some((i) => matches(pathname, i.to))) ?? editorial;
  const item = domain.items.find((i) => matches(pathname, i.to));
  return {
    domainId: domain.id,
    domainLabel: domain.label,
    pageLabel: VIEW_TITLES[pathname] ?? (pathname.startsWith("/crm/") ? "Opportunité" : pathname.startsWith("/rnd/") ? "Dossier R&D" : undefined) ?? item?.label ?? (domain === editorial ? "Ma journée" : domain.label),
  };
}
