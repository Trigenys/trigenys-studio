import { useLocation, useNavigate } from "react-router";
import { useProducts } from "../../api/queries";

const GLOBAL_ONLY_PREFIXES = ["/watch", "/roadmaps"];

/** Global product scope (?product=). `className` lets a page host a second copy where the top bar is hidden (mobile). */
export function ProductScope({ className = "" }: { className?: string } = {}) {
  const products = useProducts();
  const { pathname, search } = useLocation();
  const navigate = useNavigate();

  const list = products.data ?? [];
  if (list.length === 0) return null;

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
        {list.map((p) => (
          <option key={p.id} value={p.id}>
            {p.name}
          </option>
        ))}
      </select>
    </div>
  );
}
