import type { Alert, Me } from "@trigenys/studio-contracts";
import { useEffect, useState } from "react";
import { useLocation, useNavigate } from "react-router";
import { usePreferences } from "../../theme/preferences";
import { Drawer } from "../ui/Drawer";
import { StatusBadge } from "../ui/StatusBadge";
import { Kbd } from "../ui/Typography";
import { getAuthorizedDomains, resolveRouteContext } from "./nav-config";
import { allowedShortcuts } from "./recent-pages";

function useIsCompactInspector() {
  const [compact, setCompact] = useState(() =>
    typeof window !== "undefined" && typeof window.matchMedia === "function"
      ? window.matchMedia("(max-width: 1199px)").matches
      : false,
  );

  useEffect(() => {
    if (typeof window === "undefined" || typeof window.matchMedia !== "function") return;
    const mq = window.matchMedia("(max-width: 1199px)");
    const onChange = () => setCompact(mq.matches);
    mq.addEventListener("change", onChange);
    return () => mq.removeEventListener("change", onChange);
  }, []);

  return compact;
}

export function InspectorPanel({
  open,
  onClose,
  me,
  openAlerts,
}: {
  open: boolean;
  onClose: () => void;
  me: Me;
  openAlerts: readonly Alert[];
}) {
  const modal = useIsCompactInspector();
  const { pathname, search } = useLocation();
  const navigate = useNavigate();
  const { theme, resolvedTheme, density, setTheme, setDensity } = usePreferences();
  const ctx = resolveRouteContext(pathname);
  const activeProduct = new URLSearchParams(search).get("product");

  const [, section, recordId] = pathname.split("/");
  const openRecord = section && recordId && pathname !== "/tasks/new" ? decodeURIComponent(recordId) : null;
  const shortcuts = allowedShortcuts(getAuthorizedDomains(me));
  const roles = Array.from(new Set(me.grants.map((g) => g.role)));

  return (
    <Drawer open={open} onClose={onClose} title="Inspecteur contextuel" modal={modal}>
      <div className="inspector-section">
        <p className="ds-eyebrow">Périmètre courant</p>
        <div className="inspector-kv">
          <span>Domaine</span>
          <strong>{ctx.domainLabel}</strong>
        </div>
        <div className="inspector-kv">
          <span>Écran</span>
          <strong>{ctx.pageLabel}</strong>
        </div>
        <div className="inspector-kv">
          <span>Périmètre</span>
          <strong className="ds-mono">{activeProduct ?? "Tous les produits"}</strong>
        </div>
        {openRecord ? (
          <div className="inspector-kv">
            <span>Élément ouvert</span>
            <strong className="ds-mono inspector-record">{openRecord}</strong>
          </div>
        ) : null}
      </div>

      <div className="inspector-section">
        <p className="ds-eyebrow">Session & RBAC</p>
        <div className="inspector-kv">
          <span>Identité</span>
          <strong>{me.name || me.email}</strong>
        </div>
        <div className="inspector-kv">
          <span>Habilitations</span>
          <span className="actions">
            {roles.map((r) => (
              <StatusBadge key={r} tone={r === "admin" ? "accent" : "neutral"}>
                {r}
              </StatusBadge>
            ))}
          </span>
        </div>
      </div>

      <div className="inspector-section">
        <p className="ds-eyebrow">Préférences d'affichage</p>
        <div className="inspector-kv">
          <span>Thème ({resolvedTheme === "dark" ? "sombre" : "clair"})</span>
          <div className="actions">
            {(["system", "light", "dark"] as const).map((mode) => (
              <button
                key={mode}
                type="button"
                className="btn btn-sm"
                aria-pressed={theme === mode}
                onClick={() => setTheme(mode)}
              >
                {mode === "system" ? "Auto" : mode === "light" ? "Clair" : "Sombre"}
              </button>
            ))}
          </div>
        </div>
        <div className="inspector-kv">
          <span>Densité</span>
          <div className="actions">
            {(["comfortable", "compact"] as const).map((d) => (
              <button
                key={d}
                type="button"
                className="btn btn-sm"
                aria-pressed={density === d}
                onClick={() => setDensity(d)}
              >
                {d === "comfortable" ? "Confort" : "Compacte"}
              </button>
            ))}
          </div>
        </div>
      </div>

      <div className="inspector-section">
        <p className="ds-eyebrow">Alertes ouvertes ({openAlerts.length})</p>
        {openAlerts.length === 0 ? (
          <p className="muted" style={{ margin: 0 }}>
            Aucune alerte ouverte sur votre périmètre.
          </p>
        ) : (
          <div className="stack">
            {openAlerts.slice(0, 4).map((a) => (
              <div key={a.id} className="inspector-kv">
                <span style={{ overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>{a.title}</span>
                <StatusBadge tone={a.priority === "p1" ? "danger" : a.priority === "p2" ? "warn" : "accent"}>
                  {a.priority.toUpperCase()}
                </StatusBadge>
              </div>
            ))}
            <button
              type="button"
              className="btn btn-sm"
              onClick={() => {
                if (modal) onClose();
                navigate("/alerts");
              }}
            >
              Ouvrir le centre d'alertes
            </button>
          </div>
        )}
      </div>

      <div className="inspector-section">
        <p className="ds-eyebrow">Raccourcis clavier</p>
        <div className="inspector-kv">
          <span>Palette de commandes</span>
          <span>
            <Kbd>Ctrl</Kbd> <Kbd>K</Kbd>
          </span>
        </div>
        <div className="inspector-kv">
          <span>Panneau latéral</span>
          <Kbd>[</Kbd>
        </div>
        <div className="inspector-kv">
          <span>Inspecteur</span>
          <Kbd>]</Kbd>
        </div>
        {shortcuts.map((s) => (
          <div key={s.key} className="inspector-kv">
            <span>{s.label}</span>
            <span>
              <Kbd>G</Kbd> <Kbd>{s.key.toUpperCase()}</Kbd>
            </span>
          </div>
        ))}
      </div>
    </Drawer>
  );
}
