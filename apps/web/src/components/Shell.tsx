import type { Me } from "@trigenys/studio-contracts";
import { useQueryClient } from "@tanstack/react-query";
import { Fragment, memo, useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Link, NavLink, useLocation, useNavigate } from "react-router";
import { BrandLockup } from "./Brand";
import { HelixMark } from "./HelixMark";
import { authClient } from "../api/client";
import { useAlerts } from "../api/queries";
import { usePreferences, type DensityPreference, type ResolvedTheme } from "../theme/preferences";
import {
  AlertsIcon,
  DensityIcon,
  InspectorIcon,
  MoonIcon,
  PanelLeftIcon,
  SearchIcon,
  SunIcon,
} from "./icons";
import { Breadcrumb } from "./shell/Breadcrumb";
import { CommandPalette } from "./shell/CommandPalette";
import { InboxBell, InboxLink } from "./shell/InboxBell";
import { InspectorPanel } from "./shell/InspectorPanel";
import {
  getAuthorizedDomains,
  MOBILE_TABS,
  resolveRouteContext,
  SETTINGS_ITEMS,
  type DomainId,
  type NavDomain,
} from "./shell/nav-config";
import { ProductScope } from "./shell/ProductScope";
import { allowedShortcuts, clearRecent, menuItems, pushRecent, readRecent } from "./shell/recent-pages";
import { initialsOf } from "./ui/Avatar";
import { Kbd } from "./ui/Typography";

const SIDEBAR_STORAGE_KEY = "studio:sidebar-collapsed";
const GO_SEQUENCE_MS = 1500;
const MAX_RECENT_SHOWN = 4;

function readSidebarCollapsed(): boolean {
  try {
    return localStorage.getItem(SIDEBAR_STORAGE_KEY) === "true";
  } catch {
    return false;
  }
}

function AlertCount({ n }: { n: number }) {
  if (!n) return null;
  return (
    <>
      <span className="count">{n}</span>
      <span className="visually-hidden"> à traiter</span>
    </>
  );
}

const GlobalRail = memo(function GlobalRail({
  domains,
  activeDomainId,
  openAlerts,
  onSelectDomain,
}: {
  domains: readonly NavDomain[];
  activeDomainId: DomainId;
  openAlerts: number;
  onSelectDomain: (domain: NavDomain) => void;
}) {
  return (
    <aside className="global-rail" aria-label="Domaines">
      <div className="rail-top">
        <span className="rail-brand" aria-hidden="true">
          <HelixMark size="xs" columns={8} animated={false} />
        </span>
        {domains.map((d) => {
          const Icon = d.Icon;
          const active = activeDomainId === d.id;
          return (
            <button
              key={d.id}
              type="button"
              className="rail-btn"
              aria-pressed={active}
              aria-label={d.railLabel}
              title={d.label}
              onClick={() => onSelectDomain(d)}
            >
              <Icon />
              {d.id === "editorial" && openAlerts > 0 ? <span className="rail-badge" aria-hidden="true" /> : null}
            </button>
          );
        })}
      </div>
    </aside>
  );
});

const SidebarChrome = memo(function SidebarChrome({
  me,
  pathname,
  domains,
  activeDomainId,
  domainLabel,
  openAlerts,
  recent,
  resolvedTheme,
  density,
  toggleTheme,
  toggleDensity,
  onSignOut,
}: {
  me: Me;
  pathname: string;
  domains: readonly NavDomain[];
  activeDomainId: DomainId;
  domainLabel: string;
  openAlerts: number;
  recent: readonly string[];
  resolvedTheme: ResolvedTheme;
  density: DensityPreference;
  toggleTheme: () => void;
  toggleDensity: () => void;
  onSignOut: () => void;
}) {
  // Pages of the displayed domain are already in the menu above: only the others are worth a shortcut.
  const shown = new Set((domains.find((d) => d.id === activeDomainId) ?? domains[0])?.items.map((i) => i.to));
  const items = menuItems(domains);
  const recentItems = recent
    .filter((to) => !shown.has(to))
    .flatMap((to) => items.find((i) => i.to === to) ?? [])
    .slice(0, MAX_RECENT_SHOWN);
  return (
    <header className="sidebar">
      <div className="sidebar-head">
        <Link to="/today" className="brand">
          <BrandLockup />
        </Link>
        <span className="sidebar-domain-tag">{domainLabel}</span>
      </div>

      <nav className="global-nav" aria-label="Navigation principale">
        {(domains.find((d) => d.id === activeDomainId) ?? domains[0])?.items.map((item, i, all) => {
          const ItemIcon = item.Icon;
          const opensSection = item.section && item.section !== all[i - 1]?.section;
          return (
            <Fragment key={item.to}>
              {opensSection ? <p className="nav-group-label">{item.section}</p> : null}
              <NavLink to={item.to} className="nav-link">
                <span className="nav-link-label">
                  {ItemIcon ? <ItemIcon size={15} /> : null}
                  <span>{item.label}</span>
                </span>
                {item.alerts ? <AlertCount n={openAlerts} /> : null}
              </NavLink>
            </Fragment>
          );
        })}
      </nav>

      {recentItems.length > 0 ? (
        <nav className="recent-nav" aria-labelledby="recent-nav-title">
          <p className="nav-group-label" id="recent-nav-title">Récemment consultés</p>
          {recentItems.map(({ to, label, Icon: ItemIcon }) => (
            <NavLink key={to} to={to} className="nav-link">
              <span className="nav-link-label">
                {ItemIcon ? <ItemIcon size={15} /> : null}
                <span>{label}</span>
              </span>
            </NavLink>
          ))}
        </nav>
      ) : null}

      {/* Phones (< 768px): the inbox beside the account menu, since the topbar bell is hidden */}
      <InboxLink fallbackCount={openAlerts} />

      {/* Phones (< 768px): account, preferences, settings and sign-out in a single top menu */}
      <details className="account-menu" key={pathname}>
        <summary className="btn btn-ghost">Compte</summary>
        <div className="account-menu-panel">
          <p className="account-menu-name" title={me.email}>
            {me.name || me.email}
          </p>
          <div className="actions">
            <button type="button" className="btn btn-sm" onClick={toggleTheme}>
              {resolvedTheme === "dark" ? "Thème clair" : "Thème sombre"}
            </button>
            <button type="button" className="btn btn-sm" onClick={toggleDensity}>
              {density === "compact" ? "Confort" : "Compact"}
            </button>
            <NavLink to="/settings" className="btn btn-sm">
              Paramètres
            </NavLink>
          </div>
          {domains.length > 1 ? (
            <nav aria-label="Réglages">
              {/* Phones have no domain rail: every domain beyond the tab bar is listed here. */}
              {domains
                .filter((d) => d.id !== "editorial")
                .flatMap((d) => d.items)
                .map((item) => (
                  <NavLink key={item.to} to={item.to} className="nav-link">
                    {item.label}
                  </NavLink>
                ))}
            </nav>
          ) : null}
          <button type="button" className="btn" onClick={onSignOut}>
            Se déconnecter
          </button>
        </div>
      </details>

      {/* Desktop account & sign-out footer */}
      <div className="account">
        <div className="account-meta">
          <span className="account-avatar" aria-hidden="true">
            {initialsOf(me.name || me.email)}
          </span>
          <span className="account-name" title={me.email}>
            {me.name || me.email}
          </span>
        </div>
        <div className="account-actions">
          <NavLink to="/settings" className="btn btn-ghost btn-sm">
            Paramètres
          </NavLink>
          <button type="button" className="btn btn-ghost btn-sm" onClick={onSignOut}>
            Se déconnecter
          </button>
        </div>
      </div>
    </header>
  );
});

const MobileTabBar = memo(function MobileTabBar({ openAlerts }: { openAlerts: number }) {
  return (
    <nav className="tab-bar" aria-label="Navigation principale">
      {MOBILE_TABS.map(({ to, label, Icon, ...s }) => (
        <NavLink key={to} to={to} className="tab-link">
          <span className="tab-icon">
            <Icon />
          </span>
          <span className="tab-label">{label}</span>
          {"alerts" in s ? <AlertCount n={openAlerts} /> : null}
        </NavLink>
      ))}
    </nav>
  );
});

export function Shell({ me, children }: { me: Me; children: React.ReactNode }) {
  const navigate = useNavigate();
  const { pathname } = useLocation();
  const qc = useQueryClient();
  const alerts = useAlerts({ state: "open" });
  const openAlertsList = alerts.data ?? [];
  const openAlerts = openAlertsList.length;

  const { resolvedTheme, density, toggleTheme, toggleDensity } = usePreferences();
  const [sidebarCollapsed, setSidebarCollapsed] = useState<boolean>(readSidebarCollapsed);
  const [tabletNavOpen, setTabletNavOpen] = useState(false);
  const [inspectorOpen, setInspectorOpen] = useState(false);
  const [paletteOpen, setPaletteOpen] = useState(false);

  const domains = useMemo(() => getAuthorizedDomains(me), [me]);
  const routeCtx = useMemo(() => resolveRouteContext(pathname), [pathname]);

  const shortcuts = useMemo(() => allowedShortcuts(domains), [domains]);
  const [recent, setRecent] = useState<string[]>(() => readRecent(me.userId));
  const goPressedAt = useRef(0);

  useEffect(() => {
    setTabletNavOpen(false);
  }, [pathname]);

  useEffect(() => {
    if (menuItems(domains).some((i) => i.to === pathname)) setRecent(pushRecent(me.userId, pathname));
  }, [domains, me.userId, pathname]);

  const toggleSidebar = useCallback(() => {
    if (typeof window !== "undefined" && window.matchMedia("(max-width: 1023px) and (min-width: 768px)").matches) {
      setTabletNavOpen((v) => !v);
      return;
    }
    setSidebarCollapsed((prev) => {
      const next = !prev;
      try {
        if (next) localStorage.setItem(SIDEBAR_STORAGE_KEY, "true");
        else localStorage.removeItem(SIDEBAR_STORAGE_KEY);
      } catch {
        /* storage unavailable */
      }
      return next;
    });
  }, []);

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "k") {
        e.preventDefault();
        setPaletteOpen((v) => !v);
        return;
      }
      if (e.ctrlKey || e.metaKey || e.altKey) return;
      const target = e.target as HTMLElement | null;
      if (
        !target ||
        target.tagName === "INPUT" ||
        target.tagName === "TEXTAREA" ||
        target.tagName === "SELECT" ||
        target.isContentEditable
      ) {
        return;
      }
      const armed = e.timeStamp - goPressedAt.current < GO_SEQUENCE_MS && goPressedAt.current > 0;
      goPressedAt.current = 0;
      const key = e.key.toLowerCase();
      const go = armed ? shortcuts.find((s) => s.key === key) : undefined;
      if (go) {
        e.preventDefault();
        navigate(go.to);
        return;
      }
      if (key === "g") {
        goPressedAt.current = e.timeStamp;
        return;
      }
      if (e.key === "[") {
        e.preventDefault();
        toggleSidebar();
      } else if (e.key === "]") {
        e.preventDefault();
        setInspectorOpen((v) => !v);
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [navigate, shortcuts, toggleSidebar]);

  const onSelectDomain = useCallback(
    (domain: NavDomain) => {
      setSidebarCollapsed((prev) => {
        if (prev) {
          try {
            localStorage.removeItem(SIDEBAR_STORAGE_KEY);
          } catch {
            /* storage unavailable */
          }
        }
        return false;
      });
      setTabletNavOpen(true);
      if (routeCtx.domainId !== domain.id) {
        navigate(domain.defaultTo);
      }
    },
    [navigate, routeCtx.domainId],
  );

  const signOut = useCallback(async () => {
    await authClient.signOut();
    try {
      const prefix = `studio:working-draft:${me.userId}:`;
      for (let i = sessionStorage.length - 1; i >= 0; i--) {
        const key = sessionStorage.key(i);
        if (key?.startsWith(prefix)) sessionStorage.removeItem(key);
      }
    } catch {
      /* storage may be unavailable */
    }
    clearRecent(me.userId);
    qc.clear();
    navigate("/login", { replace: true });
  }, [me.userId, navigate, qc]);

  return (
    <div
      className="shell"
      data-sidebar-collapsed={sidebarCollapsed ? "true" : "false"}
      data-tablet-nav-open={tabletNavOpen ? "true" : "false"}
    >
      <a
        className="skip-link"
        href="#main"
        onClick={(e) => {
          e.preventDefault();
          document.getElementById("main")?.focus();
        }}
      >
        Aller au contenu
      </a>

      <GlobalRail
        domains={domains}
        activeDomainId={routeCtx.domainId}
        openAlerts={openAlerts}
        onSelectDomain={onSelectDomain}
      />

      <SidebarChrome
        me={me}
        pathname={pathname}
        domains={domains}
        activeDomainId={routeCtx.domainId}
        domainLabel={routeCtx.domainLabel}
        openAlerts={openAlerts}
        recent={recent}
        resolvedTheme={resolvedTheme}
        density={density}
        toggleTheme={toggleTheme}
        toggleDensity={toggleDensity}
        onSignOut={signOut}
      />

      <div className="shell-workspace">
        <div className="topbar">
          <div className="topbar-start">
            <button
              type="button"
              className="topbar-icon-btn"
              onClick={toggleSidebar}
              aria-expanded={!sidebarCollapsed}
              aria-label={sidebarCollapsed ? "Afficher la navigation secondaire" : "Replier la navigation secondaire"}
            >
              <PanelLeftIcon />
            </button>
            <Breadcrumb pathname={pathname} />
          </div>

          <div className="topbar-end">
            <ProductScope />

            <button type="button" className="cmd-trigger" onClick={() => setPaletteOpen(true)}>
              <SearchIcon />
              <span className="cmd-trigger-label">Commandes</span>
              <Kbd aria-hidden="true">Ctrl K</Kbd>
            </button>

            <InboxBell fallbackCount={openAlerts} />

            <button
              type="button"
              className="topbar-icon-btn"
              onClick={toggleTheme}
              aria-label={resolvedTheme === "dark" ? "Activer le thème clair" : "Activer le thème sombre"}
            >
              {resolvedTheme === "dark" ? <SunIcon /> : <MoonIcon />}
            </button>

            <button
              type="button"
              className="topbar-icon-btn"
              onClick={toggleDensity}
              aria-pressed={density === "compact"}
              aria-label="Densité compacte"
            >
              <DensityIcon />
            </button>

            <button
              type="button"
              className="topbar-icon-btn"
              onClick={() => setInspectorOpen((v) => !v)}
              aria-pressed={inspectorOpen}
              aria-label="Inspecteur contextuel"
            >
              <InspectorIcon />
            </button>
          </div>
        </div>

        <main id="main" className="main" tabIndex={-1}>
          {children}
        </main>
      </div>

      {inspectorOpen ? (
        <InspectorPanel
          open={inspectorOpen}
          onClose={() => setInspectorOpen(false)}
          me={me}
          openAlerts={openAlertsList}
        />
      ) : null}

      {paletteOpen ? <CommandPalette open={paletteOpen} onClose={() => setPaletteOpen(false)} me={me} /> : null}

      <MobileTabBar openAlerts={openAlerts} />
    </div>
  );
}
