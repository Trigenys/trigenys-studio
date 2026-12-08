import type { Me } from "@trigenys/studio-contracts";
import type { ComponentType } from "react";
import {
  AlertsIcon,
  CalendarIcon,
  EditorialIcon,
  EngineeringIcon,
  InboxIcon,
  RadarIcon,
  ReportsIcon,
  SeriesIcon,
  SettingsIcon,
  TodayIcon,
  type IconProps,
} from "../icons";

export type DomainId = "editorial" | "watch" | "engineering" | "settings";

export type NavEntry = {
  to: string;
  label: string;
  Icon?: ComponentType<IconProps>;
  alerts?: boolean;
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
  { to: "/brand-kits", label: "Kits de marque" },
  { to: "/social-accounts", label: "Comptes sociaux" },
];

export function getPermissions(me: Me) {
  const admin = me.grants.some((g) => g.role === "admin");
  const roadmapAdmin = me.grants.some((g) => g.role === "admin" && g.productId === null);
  const writer = me.grants.some((g) => g.role === "admin" || g.role === "operator");
  return { admin, roadmapAdmin, writer };
}

export function getAuthorizedDomains(me: Me): NavDomain[] {
  const { admin, roadmapAdmin } = getPermissions(me);

  const domains: NavDomain[] = [
    {
      id: "editorial",
      label: "Opérations",
      railLabel: "Espace Opérations éditoriales",
      defaultTo: "/today",
      Icon: EditorialIcon,
      items: [
        { to: "/briefing", label: "Synthèse", Icon: ReportsIcon },
        ...MOBILE_TABS,
        { to: "/series", label: "Séries éditoriales", Icon: SeriesIcon },
      ],
    },
  ];

  if (admin) {
    domains.push({
      id: "watch",
      label: "Intelligence",
      railLabel: "Espace Veille & Intelligence",
      defaultTo: "/watch",
      Icon: RadarIcon,
      items: [{ to: "/watch", label: "Veille", Icon: RadarIcon }],
    });
  }

  if (roadmapAdmin) {
    domains.push({
      id: "engineering",
      label: "Ingénierie",
      railLabel: "Espace Ingénierie & Roadmaps",
      defaultTo: "/roadmaps",
      Icon: EngineeringIcon,
      items: [{ to: "/roadmaps", label: "Roadmaps", Icon: EngineeringIcon }],
    });
  }

  if (admin) {
    domains.push({
      id: "settings",
      label: "Réglages",
      railLabel: "Espace Réglages & Gouvernance",
      defaultTo: "/brand-kits",
      Icon: SettingsIcon,
      items: SETTINGS_ITEMS,
    });
  }

  return domains;
}

const VIEW_TITLES: Record<string, string> = {
  "/today": "Ma journée",
  "/mine": "Mes tâches",
  "/review": "À valider",
  "/scheduled": "Programmées",
  "/library": "Bibliothèque de contenus",
  "/late": "En retard",
  "/imports": "Entrées",
  "/series": "Séries éditoriales",
  "/calendar": "Calendrier",
  "/briefing": "Synthèse exécutive",
  "/reports": "Rapports",
  "/alerts": "Alertes",
  "/tasks/new": "Nouvelle tâche",
  "/watch": "Veille",
  "/roadmaps": "Roadmaps",
  "/brand-kits": "Kits de marque",
  "/social-accounts": "Comptes sociaux",
};

export function resolveRouteContext(pathname: string): {
  domainId: DomainId;
  domainLabel: string;
  pageLabel: string;
} {
  if (pathname.startsWith("/watch")) {
    return { domainId: "watch", domainLabel: "Intelligence", pageLabel: "Veille" };
  }
  if (pathname.startsWith("/roadmaps")) {
    return { domainId: "engineering", domainLabel: "Ingénierie", pageLabel: "Roadmaps" };
  }
  if (pathname.startsWith("/brand-kits") || pathname.startsWith("/social-accounts")) {
    return {
      domainId: "settings",
      domainLabel: "Réglages",
      pageLabel: VIEW_TITLES[pathname] ?? "Réglages",
    };
  }
  if (pathname.startsWith("/tasks/") && pathname !== "/tasks/new") {
    return {
      domainId: "editorial",
      domainLabel: "Opérations",
      pageLabel: "Dossier éditorial",
    };
  }
  return {
    domainId: "editorial",
    domainLabel: "Opérations",
    pageLabel: VIEW_TITLES[pathname] ?? "Ma journée",
  };
}
