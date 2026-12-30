import { useLocation, useNavigate } from "react-router";
import { useFavorites } from "../../api/favorites";
import { useProducts } from "../../api/queries";

const GLOBAL_ONLY_PREFIXES = ["/watch", "/roadmaps"];

/** Global product scope (?product=). `className` lets a page host a second copy where the top bar is hidden (mobile). */
export function ProductScope({ className = "" }: { className?: string } = {}) {
  const products = useProducts();
  const favorites = useFavorites();
  const { pathname, search } = useLocation();
  const navigate = useNavigate();

  const list = products.data ?? [];
  if (list.length === 0) return null;

  // Favourites come first; a list that is loading or failed leaves the order flat.
  const favoriteIds = favorites.data?.productIds ?? [];
  const starred = favoriteIds.flatMap((id) => list.find((p) => p.id === id) ?? []);
  const others = list.filter((p) => !favoriteIds.includes(p.id));
  const options = (items: typeof list) => items.map((p) => <option key={p.id} value={p.id}>{p.name}</option>);

  const params = new URLSearchParams(search);
  const current = params.get("product") ?? "";
  const isDetailOrGlobal =
    GLOBAL_ONLY_PREFIXES.some((p) => pathname.startsWith(p)) ||
    (pathname.startsWith("/tasks/") && pathname !== "/tasks/new");

  const onChange = (value: string) => {
    if (isDetailOrGlobal) {
      navigate(value ? `/today?product=${encodeURIComponent(value)}` : "/today");
      return;
    }
    const next = new URLSearchParams(search);
    if (value) next.set("product", value);
    else next.delete("product");
    const qs = next.toString();
    navigate({ pathname, search: qs ? `?${qs}` : "" });
  };

  return (
    <div className={`product-scope ${className}`.trim()}>
      <select
        className="product-scope-select"
        aria-label="Périmètre actif"
        value={current}
        onChange={(e) => onChange(e.target.value)}
      >
        <option value="">Tous les produits</option>
        {starred.length === 0 ? (
          options(list)
        ) : (
          <>
            <optgroup label="Favoris">{options(starred)}</optgroup>
            {others.length ? <optgroup label="Autres produits">{options(others)}</optgroup> : null}
          </>
        )}
      </select>
    </div>
  );
}
