import type { Me } from "@trigenys/studio-contracts";
import { useEffect, useMemo, useRef, useState, type KeyboardEvent } from "react";
import { useNavigate } from "react-router";
import { useProducts } from "../../api/queries";
import { usePreferences } from "../../theme/preferences";
import { SearchIcon } from "../icons";
import { Dialog } from "../ui/Dialog";
import { Kbd } from "../ui/Typography";
import { getAuthorizedDomains, getPermissions } from "./nav-config";

type PaletteAction = {
  id: string;
  group: string;
  label: string;
  meta: string;
  keywords: string;
  run: () => void;
};

function normalize(text: string) {
  return text
    .normalize("NFD")
    .replace(/\p{Diacritic}/gu, "")
    .toLowerCase();
}

export function CommandPalette({
  open,
  onClose,
  me,
}: {
  open: boolean;
  onClose: () => void;
  me: Me;
}) {
  const [query, setQuery] = useState("");
  const [activeIndex, setActiveIndex] = useState(0);
  const inputRef = useRef<HTMLInputElement>(null);
  const navigate = useNavigate();
  const products = useProducts();
  const { resolvedTheme, density, toggleTheme, toggleDensity } = usePreferences();

  useEffect(() => {
    if (open) {
      setQuery("");
      setActiveIndex(0);
      requestAnimationFrame(() => inputRef.current?.focus());
    }
  }, [open]);

  const actions = useMemo<PaletteAction[]>(() => {
    const domains = getAuthorizedDomains(me);
    const { writer } = getPermissions(me);
    const list: PaletteAction[] = [];

    for (const domain of domains) {
      for (const item of domain.items) {
        list.push({
          id: `route:${item.to}`,
          group: domain.label,
          label: item.label,
          meta: item.to,
          keywords: `${domain.label} ${item.label} ${item.to}`,
          run: () => navigate(item.to),
        });
      }
    }

    const extraViews = [
      { to: "/mine", label: "Vue : Mes tâches" },
      { to: "/review", label: "Vue : À valider" },
      { to: "/scheduled", label: "Vue : Programmées" },
      { to: "/library", label: "Vue : Bibliothèque de contenus" },
      { to: "/late", label: "Vue : En retard" },
    ];
    for (const v of extraViews) {
      list.push({
        id: `view:${v.to}`,
        group: "Vues éditoriales",
        label: v.label,
        meta: v.to,
        keywords: `editorial vue ${v.label}`,
        run: () => navigate(v.to),
      });
    }

    if (writer) {
      list.push({
        id: "action:new-task",
        group: "Actions rapides",
        label: "Créer une tâche éditoriale",
        meta: "/tasks/new",
        keywords: "nouvelle tache creer editorial",
        run: () => navigate("/tasks/new"),
      });
    }

    for (const p of products.data ?? []) {
      list.push({
        id: `product:${p.id}`,
        group: "Périmètre produit",
        label: `Filtrer sur ${p.name}`,
        meta: p.id,
        keywords: `produit ${p.name} ${p.id}`,
        run: () => navigate(`/today?product=${encodeURIComponent(p.id)}`),
      });
    }

    list.push(
      {
        id: "pref:theme",
        group: "Préférences d'affichage",
        label: resolvedTheme === "dark" ? "Passer au thème clair" : "Passer au thème sombre",
        meta: resolvedTheme === "dark" ? "Clair" : "Sombre",
        keywords: "theme clair sombre apparence dark light",
        run: toggleTheme,
      },
      {
        id: "pref:density",
        group: "Préférences d'affichage",
        label: density === "compact" ? "Passer en densité confortable" : "Passer en densité compacte",
        meta: density === "compact" ? "Confortable" : "Compacte",
        keywords: "densite compact confortable espacement",
        run: toggleDensity,
      },
    );

    return list;
  }, [me, navigate, products.data, resolvedTheme, density, toggleTheme, toggleDensity]);

  const filtered = useMemo(() => {
    const q = normalize(query.trim());
    if (!q) return actions;
    return actions.filter((a) => normalize(`${a.label} ${a.keywords}`).includes(q));
  }, [actions, query]);

  const clampedIndex = filtered.length === 0 ? 0 : Math.min(activeIndex, filtered.length - 1);

  const execute = (action: PaletteAction | undefined) => {
    if (!action) return;
    onClose();
    action.run();
  };

  const onKeyDown = (e: KeyboardEvent<HTMLInputElement>) => {
    if (e.key === "ArrowDown") {
      e.preventDefault();
      if (filtered.length > 0) setActiveIndex((clampedIndex + 1) % filtered.length);
    } else if (e.key === "ArrowUp") {
      e.preventDefault();
      if (filtered.length > 0) setActiveIndex((clampedIndex - 1 + filtered.length) % filtered.length);
    } else if (e.key === "Enter") {
      e.preventDefault();
      execute(filtered[clampedIndex]);
    }
  };

  let lastGroup = "";

  return (
    <Dialog open={open} onClose={onClose} ariaLabel="Palette de commandes" className="cmd-dialog">
      <div className="cmd-search-bar" style={{ margin: "-16px -16px 8px" }}>
        <SearchIcon />
        <input
          ref={inputRef}
          type="text"
          className="cmd-search-input"
          aria-label="Rechercher une commande ou un espace"
          placeholder="Aller à un espace, filtrer un produit, changer le thème…"
          value={query}
          onChange={(e) => {
            setQuery(e.target.value);
            setActiveIndex(0);
          }}
          onKeyDown={onKeyDown}
        />
        <Kbd>Esc</Kbd>
      </div>
      <div className="cmd-list" style={{ margin: "0 -10px -10px" }}>
        {filtered.length === 0 ? (
          <p className="muted" style={{ padding: "12px 10px", margin: 0, textAlign: "center" }}>
            Aucune commande autorisée ne correspond à « {query} ».
          </p>
        ) : (
          filtered.map((item, idx) => {
            const showGroup = item.group !== lastGroup;
            lastGroup = item.group;
            return (
              <div key={item.id}>
                {showGroup ? <p className="cmd-group-label">{item.group}</p> : null}
                <button
                  type="button"
                  className="cmd-item"
                  data-active={idx === clampedIndex || undefined}
                  onMouseEnter={() => setActiveIndex(idx)}
                  onClick={() => execute(item)}
                >
                  <span>{item.label}</span>
                  <span className="cmd-item-meta ds-mono">{item.meta}</span>
                </button>
              </div>
            );
          })
        )}
      </div>
    </Dialog>
  );
}
