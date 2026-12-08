/** "Trigenys" over a letter-spaced product name, as in the group logo. */
export function BrandLockup({ product = "Studio", size = "md" }: { product?: string; size?: "md" | "lg" }) {
  return (
    <span className={`brand-lockup brand-lockup-${size}`}>
      <span className="brand-word">Trigenys</span>{" "}
      <span className="brand-product">{product}</span>
    </span>
  );
}
