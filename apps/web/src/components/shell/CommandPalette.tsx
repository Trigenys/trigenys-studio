import type { Me } from "@trigenys/studio-contracts";
import { useEffect, useId, useMemo, useRef, useState, type KeyboardEvent } from "react";
import { useNavigate } from "react-router";
import { useProducts } from "../../api/queries";
import {
  SEARCH_MAX,
  SEARCH_MIN,
  SEARCH_TYPES,
  hitHref,
  markSnippet,
  searchable,
  useSearch,
  type SearchHit,
  type SearchType,
} from "../../api/search";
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

/** One row of the listbox: a local command, or a hit from GET /search. */
type Entry = { id: string; group: string; remote: boolean; meta: string; run: () => void } & (
  | { label: string; hit?: undefined }
  | { label?: undefined; hit: SearchHit }
);

function normalize(text: string) {
  return text
    .normalize("NFD")
    .replace(/\p{Diacritic}/gu, "")
    .toLowerCase();
}

function Snippet({ text, term }: { text: string; term: string }) {
  return (
    <>
      {markSnippet(text, term).map((part, i) =>
        part.match ? (
          <mark key={i} className="cmd-mark">
            {part.text}
          </mark>
        ) : (
          part.text
        ),
      )}
    </>
  );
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
  const [scope, setScope] = useState<SearchType | null>(null);
  const [activeIndex, setActiveIndex] = useState(0);
  const inputRef = useRef<HTMLInputElement>(null);
  const navigate = useNavigate();
  const products = useProducts();
  const { resolvedTheme, density, toggleTheme, toggleDensity } = usePreferences();
  const { admin } = getPermissions(me);
  const baseId = useId();
  const listId = `${baseId}-list`;
  const optionId = (i: number) => `${baseId}-opt-${i}`;

  const search = useSearch(open ? query : "", scope ? [scope] : null);
  const trimmed = query.trim();

  useEffect(() => {
    if (open) {
      setQuery("");
      setScope(null);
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

  const hits = search.data?.hits;
  // The hits on screen may belong to the previous term while the next one loads:
  // mark them with the term they actually matched.
  const hitTerm = search.data?.query ?? trimmed;

  const entries = useMemo<Entry[]>(() => {
    const q = normalize(trimmed);
    // A scope means « search only there »: the commands step aside.
    const local = scope ? [] : q ? actions.filter((a) => normalize(`${a.label} ${a.keywords}`).includes(q)) : actions;
    const list: Entry[] = local.map((a) => ({ id: a.id, group: a.group, remote: false, label: a.label, meta: a.meta, run: a.run }));
    if (!searchable(trimmed) || !hits) return list;
    const shown = new Set(local.map((a) => a.id));
    for (const { type, label } of SEARCH_TYPES) {
      for (const hit of hits) {
        if (hit.type !== type) continue;
        // « Filtrer sur Insight » already leads where the product hit would.
        if (type === "product" && shown.has(`product:${hit.id}`)) continue;
        list.push({
          id: `hit:${type}:${hit.id}`,
          group: label,
          remote: true,
          hit,
          meta: hit.type === "product" ? "" : (hit.productId ?? ""),
          run: () => navigate(hitHref(hit)),
        });
      }
    }
    return list;
  }, [actions, trimmed, scope, hits, navigate]);

  const clampedIndex = entries.length === 0 ? 0 : Math.min(activeIndex, entries.length - 1);
  const activeId = entries.length ? optionId(clampedIndex) : undefined;

  useEffect(() => {
    if (activeId) document.getElementById(activeId)?.scrollIntoView({ block: "nearest" });
  }, [activeId]);

  const execute = (entry: Entry | undefined) => {
    if (!entry) return;
    onClose();
    entry.run();
  };

  const onKeyDown = (e: KeyboardEvent<HTMLInputElement>) => {
    if (e.key === "ArrowDown") {
      e.preventDefault();
      if (entries.length > 0) setActiveIndex((clampedIndex + 1) % entries.length);
    } else if (e.key === "ArrowUp") {
      e.preventDefault();
      if (entries.length > 0) setActiveIndex((clampedIndex - 1 + entries.length) % entries.length);
    } else if (e.key === "Home" && entries.length > 0) {
      e.preventDefault();
      setActiveIndex(0);
    } else if (e.key === "End" && entries.length > 0) {
      e.preventDefault();
      setActiveIndex(entries.length - 1);
    } else if (e.key === "Enter") {
      e.preventDefault();
      execute(entries[clampedIndex]);
    }
  };

  const pickScope = (next: SearchType | null) => {
    setScope(next);
    setActiveIndex(0);
    inputRef.current?.focus();
  };

  const remoteCount = entries.filter((e) => e.remote).length;
  const waiting = searchable(trimmed) && (search.settling || search.isFetching);
  let status: string | null = null;
  if (trimmed.length > 0 && trimmed.length < SEARCH_MIN) status = "Encore un caractère pour chercher aussi dans Studio.";
  else if (trimmed.length > SEARCH_MAX) status = `La recherche Studio s'arrête à ${SEARCH_MAX} caractères.`;
  else if (searchable(trimmed) && search.isError) status = "Recherche Studio indisponible : seules les commandes s'affichent.";
  else if (waiting && !hits) status = "Recherche dans Studio…";
  else if (searchable(trimmed) && hits && !waiting)
    status = remoteCount ? `${remoteCount} résultat${remoteCount > 1 ? "s" : ""} dans Studio` : `Aucun résultat dans Studio pour « ${trimmed} ».`;

  const scopes = SEARCH_TYPES.filter((t) => t.type !== "watch_action" || admin);

  // Group consecutive entries; the first remote group opens the « Dans Studio » band.
  const groups: { key: string; label: string; remote: boolean; first: number; items: Entry[] }[] = [];
  entries.forEach((entry, i) => {
    const last = groups[groups.length - 1];
    if (last && last.label === entry.group && last.remote === entry.remote) last.items.push(entry);
    else groups.push({ key: `${entry.remote ? "r" : "l"}:${entry.group}:${i}`, label: entry.group, remote: entry.remote, first: i, items: [entry] });
  });
  const firstRemote = groups.findIndex((g) => g.remote);

  return (
    <Dialog open={open} onClose={onClose} ariaLabel="Palette de commandes" className="cmd-dialog">
      <div className="cmd-search-bar" data-busy={waiting || undefined} style={{ margin: "-16px -16px 0" }}>
        <SearchIcon />
        <input
          ref={inputRef}
          type="text"
          role="combobox"
          aria-expanded="true"
          aria-controls={listId}
          aria-autocomplete="list"
          aria-activedescendant={activeId}
          className="cmd-search-input"
          aria-label="Rechercher une commande ou un espace"
          placeholder="Aller à un espace, chercher une tâche, un commentaire…"
          autoComplete="off"
          spellCheck={false}
          value={query}
          onChange={(e) => {
            setQuery(e.target.value);
            setActiveIndex(0);
          }}
          onKeyDown={onKeyDown}
        />
        <Kbd>Esc</Kbd>
      </div>

      <div className="cmd-context">
        {searchable(trimmed) ? (
          <div className="cmd-scopes" role="group" aria-label="Chercher dans">
            <button type="button" className="cmd-scope" aria-pressed={scope === null} onClick={() => pickScope(null)}>
              Tout
            </button>
            {scopes.map((t) => (
              <button key={t.type} type="button" className="cmd-scope" aria-pressed={scope === t.type} onClick={() => pickScope(scope === t.type ? null : t.type)}>
                {t.label}
              </button>
            ))}
          </div>
        ) : null}
        <p className="cmd-status" role="status" data-tone={searchable(trimmed) && search.isError ? "error" : undefined}>
          {status}
          {searchable(trimmed) && search.isError ? (
            <button type="button" className="cmd-retry" onClick={() => void search.refetch()}>
              Réessayer
            </button>
          ) : null}
        </p>
      </div>

      {entries.length === 0 && !waiting ? (
        <p className="cmd-empty">
          {scope ? `Rien dans cette catégorie pour « ${trimmed} ».` : `Aucune commande autorisée ne correspond à « ${query} ».`}
        </p>
      ) : null}
      <div id={listId} role="listbox" aria-label="Commandes et résultats" className="cmd-list" style={{ margin: "0 -10px" }}>
        {groups.map((g, gi) => {
            const labelId = `${baseId}-g-${gi}`;
            return (
              <div key={g.key} role="group" aria-labelledby={labelId} className="cmd-group" data-remote={g.remote || undefined} data-band={gi === firstRemote || undefined}>
                {gi === firstRemote ? (
                  <p className="cmd-band" aria-hidden="true">
                    Dans Studio
                  </p>
                ) : null}
                <p id={labelId} className="cmd-group-label">
                  {g.label}
                </p>
                {g.items.map((item, k) => {
                  const idx = g.first + k;
                  const active = idx === clampedIndex;
                  return (
                    <div
                      key={item.id}
                      id={optionId(idx)}
                      role="option"
                      aria-selected={active}
                      className="cmd-item"
                      data-active={active || undefined}
                      data-remote={item.remote || undefined}
                      onMouseMove={() => {
                        if (!active) setActiveIndex(idx);
                      }}
                      onMouseDown={(e) => e.preventDefault()}
                      onClick={() => execute(item)}
                    >
                      {item.hit ? (
                        <span className="cmd-hit">
                          <span className="cmd-hit-title">
                            {item.hit.type === "product" ? <Snippet text={item.hit.title} term={hitTerm} /> : item.hit.title}
                          </span>
                          {item.hit.type !== "product" && item.hit.snippet ? (
                            <span className="cmd-hit-snippet">
                              <Snippet text={item.hit.snippet} term={hitTerm} />
                            </span>
                          ) : null}
                        </span>
                      ) : (
                        <span>{item.label}</span>
                      )}
                      {item.meta ? <span className="cmd-item-meta ds-mono">{item.meta}</span> : null}
                    </div>
                  );
                })}
              </div>
            );
          })}
      </div>

      <div className="cmd-foot" aria-hidden="true">
        <span>
          <Kbd>↑</Kbd>
          <Kbd>↓</Kbd> parcourir
        </span>
        <span>
          <Kbd>↵</Kbd> ouvrir
        </span>
        <span>
          <Kbd>Esc</Kbd> fermer
        </span>
      </div>
    </Dialog>
  );
}
