import { useEffect } from "react";
import { useUpdateProduct } from "../api/queries";
import { PRODUCT_TYPES, type ProductType, UNCLASSIFIED } from "../api/v3-queries";

/**
 * Inline product classification (PATCH /products/{id} {type}); the empty option
 * clears it to null, read « Non classé ». Callers render it for product.manage
 * holders only: the server still enforces the permission.
 */
export function ProductTypeSelect({ product }: { product: { id: string; name: string; type: ProductType | null } }) {
  const update = useUpdateProduct();
  const { isSuccess, reset } = update;
  // Once the refetched list carries the new type, the server value takes over again.
  useEffect(() => {
    if (isSuccess) reset();
  }, [product.type]);
  // Hold the chosen value until the refetch confirms it, so the select never flickers back.
  const shown = update.isPending ? update.variables.type : update.isSuccess ? update.data.type : product.type;
  const value = shown ?? "";
  return (
    <span className="pt-cell">
      <select
        className="ds-select pt-select"
        aria-label={`Typologie de ${product.name}`}
        data-unset={value === "" || undefined}
        value={value}
        disabled={update.isPending}
        onChange={(e) => update.mutate({ id: product.id, type: (e.target.value || null) as ProductType | null })}
      >
        <option value="">{UNCLASSIFIED}</option>
        {PRODUCT_TYPES.map((t) => (
          <option key={t.id} value={t.id}>
            {t.short}
          </option>
        ))}
      </select>
      {update.isError ? (
        <span role="alert" className="pt-error">
          Non enregistré : {update.error.message}
        </span>
      ) : null}
    </span>
  );
}
