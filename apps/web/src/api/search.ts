import { keepPreviousData, useQuery } from "@tanstack/react-query";
import type { components } from "@trigenys/studio-contracts";
import { useEffect, useState } from "react";
import { type ApiError, api, unwrap } from "./client";

// Global search behind the Ctrl K palette: products, tasks, comments and, for
// those allowed to read the watch, watch actions. The Worker matches a plain,
// case-insensitive substring and returns the hits grouped by type.

export type SearchResult = components["schemas"]["SearchResult"];
export type SearchHit = components["schemas"]["SearchHit"];
export type SearchType = SearchHit["type"];

export const SEARCH_MIN = 2;
export const SEARCH_MAX = 100;
/** Per type: the palette is a launcher, not a results page. */
export const SEARCH_LIMIT = 5;

export const SEARCH_TYPES: readonly { type: SearchType; label: string; one: string }[] = [
  { type: "task", label: "Tâches", one: "Tâche" },
  { type: "comment", label: "Commentaires", one: "Commentaire" },
  { type: "product", label: "Produits", one: "Produit" },
  { type: "watch_action", label: "Veille", one: "Action de veille" },
];

export const searchTypeMeta = (type: SearchType) => SEARCH_TYPES.find((t) => t.type === type)!;

/** Where a hit leads: its task, its product's day, or the watch. */
export function hitHref(hit: SearchHit): string {
  if (hit.taskId) return `/tasks/${hit.taskId}`;
  if (hit.type === "watch_action") return "/watch";
  if (hit.productId) return `/today?product=${encodeURIComponent(hit.productId)}`;
  return "/today";
}

export function useDebouncedValue<T>(value: T, delay = 180): T {
  const [debounced, setDebounced] = useState(value);
  useEffect(() => {
    const id = window.setTimeout(() => setDebounced(value), delay);
    return () => window.clearTimeout(id);
  }, [value, delay]);
  return debounced;
}

export const searchable = (q: string) => q.length >= SEARCH_MIN && q.length <= SEARCH_MAX;

export function useSearch(rawQuery: string, types: readonly SearchType[] | null) {
  const q = useDebouncedValue(rawQuery.trim());
  const typesParam = types && types.length ? types.join(",") : undefined;
  const query = useQuery<SearchResult, ApiError>({
    queryKey: ["search", q, typesParam ?? "all"],
    enabled: searchable(q),
    staleTime: 30_000,
    // Typing narrows the hits: keep the last ones on screen while the next arrive.
    placeholderData: keepPreviousData,
    retry: false,
    queryFn: async ({ signal }) => unwrap(await api.GET("/search", { params: { query: { q, types: typesParam, limit: SEARCH_LIMIT } }, signal })),
  });
  // The debounced term is still catching up with what the user typed.
  const settling = rawQuery.trim() !== q;
  return { ...query, term: q, settling };
}

export type SnippetPart = { text: string; match: boolean };

const lower = (s: string) => s.toLowerCase();
const fold = (s: string) =>
  s
    .normalize("NFD")
    .replace(/\p{Diacritic}/gu, "")
    .toLowerCase();

/**
 * Splits a snippet around every occurrence of the term. Case always folds; accents
 * fold only when the term has none, so « edito » marks « Édito » while « éd » does
 * not mark the « ed » of « vendredi ». Folding keeps one code unit per character
 * for Latin text, which the offsets below rely on; anything else falls back to an
 * unmarked snippet rather than a wrong mark.
 */
export function markSnippet(text: string, term: string): SnippetPart[] {
  const t = term.trim();
  const norm = fold(t) === lower(t) ? fold : lower;
  const needle = norm(t);
  const plain = [{ text, match: false }];
  if (!needle) return plain;
  const chars = Array.from(text);
  const folded = chars.map(norm);
  // A surrogate pair or a character folding to several units breaks alignment.
  if (chars.length !== text.length || folded.some((f) => f.length !== 1)) return plain;
  const haystack = folded.join("");
  const parts: SnippetPart[] = [];
  let from = 0;
  for (let at = haystack.indexOf(needle); at !== -1; at = haystack.indexOf(needle, at + needle.length)) {
    if (at > from) parts.push({ text: text.slice(from, at), match: false });
    parts.push({ text: text.slice(at, at + needle.length), match: true });
    from = at + needle.length;
  }
  if (from < text.length) parts.push({ text: text.slice(from), match: false });
  return parts.length ? parts : plain;
}
