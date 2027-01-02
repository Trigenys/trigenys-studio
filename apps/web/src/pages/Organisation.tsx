import type { Me, Product } from "@trigenys/studio-contracts";
import { useId, useState, type FormEvent } from "react";
import { Navigate } from "react-router";
import type { ApiError } from "../api/client";
import { useCreateProduct, useProducts } from "../api/queries";
import { PRODUCT_TYPES, type ProductType, UNCLASSIFIED } from "../api/v3-queries";
import { KpiGrid } from "../components/DemoKit";
import { OrganisationIdentity } from "../components/OrganisationIdentity";
import { ProductTypeSelect } from "../components/ProductTypeSelect";
import { dayFmt } from "../components/dates";
import { SettingsNav } from "../components/SettingsNav";
import { getPermissions } from "../components/shell/nav-config";
import { DataTable, Dialog, EmptyState, ErrorState, MonoText, PageHeader, SkeletonStack, type DataColumn } from "../components/ui";

// Screen 23 « Organisation »: the product catalogue an owner manages without
// code. Creation is idempotent on the slug (POST /products); the typology is
// edited inline. Global administrators only: the API enforces product.manage.

const SLUG = /^[a-z0-9][a-z0-9-]{1,62}$/;

/** "Précis Translator" → "precis-translator": the id the API expects. */
export function slugify(name: string) {
  return name
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 63)
    .replace(/-+$/, "");
}

const columns: DataColumn<Product>[] = [
  {
    id: "name",
    header: "Produit",
    sortValue: (p) => p.name,
    render: (p) => (
      <span className="org-name">
        <strong>{p.name}</strong>
        <MonoText>{p.id}</MonoText>
      </span>
    ),
  },
  {
    id: "type",
    header: "Typologie",
    sortValue: (p) => (p.type === null ? PRODUCT_TYPES.length : PRODUCT_TYPES.findIndex((t) => t.id === p.type)),
    render: (p) => <ProductTypeSelect product={p} />,
  },
  {
    id: "seo",
    header: "SEO Monitor",
    render: (p) =>
      p.seoMonitorUrl ? (
        <a href={p.seoMonitorUrl} target="_blank" rel="noreferrer noopener">
          Ouvrir
        </a>
      ) : (
        <span className="muted">Non relié</span>
      ),
  },
  { id: "created", header: "Créé le", sortValue: (p) => p.createdAt, render: (p) => dayFmt.format(new Date(p.createdAt)) },
];

function Strata({ products }: { products: Product[] }) {
  const strata = [
    ...PRODUCT_TYPES.map((t) => ({ id: t.id as ProductType | null, label: t.label, items: products.filter((p) => p.type === t.id) })),
    { id: null, label: "Non classés", items: products.filter((p) => p.type === null) },
  ].filter((s) => s.items.length > 0 || s.id !== null);
  return (
    <ul className="org-strata" aria-label="Strates du portefeuille">
      {strata.map((s) => (
        <li key={s.id ?? "none"} className="org-stratum" data-empty={s.items.length === 0 || undefined} data-unset={s.id === null || undefined}>
          <span className="org-stratum-count">{s.items.length}</span>
          <span className="org-stratum-label">{s.label}</span>
          <span className="org-stratum-names">{s.items.length ? s.items.map((p) => p.name).join(" · ") : "Aucun produit"}</span>
        </li>
      ))}
    </ul>
  );
}

const createProblem = (e: ApiError) =>
  e.status === 409
    ? "Cet identifiant est déjà pris par un autre produit. Choisissez-en un autre."
    : e.status === 403
      ? "Seule l'administration globale peut créer un produit."
      : e.message;

function CreateProductDialog({ onClose, onCreated }: { onClose: () => void; onCreated: (message: string) => void }) {
  const create = useCreateProduct();
  const ids = { name: useId(), slug: useId(), type: useId() };
  const [name, setName] = useState("");
  const [slug, setSlug] = useState("");
  const [slugEdited, setSlugEdited] = useState(false);
  const [type, setType] = useState<ProductType | "">("");
  const id = slugEdited ? slug : slugify(name);
  const slugInvalid = id.length > 0 && !SLUG.test(id);
  const ready = name.trim().length > 0 && SLUG.test(id);

  const onSubmit = (e: FormEvent) => {
    e.preventDefault();
    if (!ready) return;
    create.mutate(
      { id, name: name.trim(), ...(type ? { type } : {}) },
      {
        onSuccess: ({ product, created }) =>
          onCreated(created ? `Produit « ${product.name} » créé.` : `« ${product.name} » existait déjà sous cet identifiant : rien n'a changé.`),
      },
    );
  };

  return (
    <Dialog open onClose={onClose} title="Nouveau produit" className="org-dialog">
      <form className="org-form" onSubmit={onSubmit} noValidate>
        <div className="stack">
          <label htmlFor={ids.name}>Nom</label>
          <input id={ids.name} value={name} maxLength={120} autoComplete="off" onChange={(e) => setName(e.target.value)} placeholder="Trigenys Recette V3" />
        </div>
        <div className="stack">
          <label htmlFor={ids.slug}>Identifiant</label>
          <input
            id={ids.slug}
            className="ds-mono"
            value={id}
            maxLength={63}
            autoComplete="off"
            spellCheck={false}
            aria-invalid={slugInvalid || undefined}
            aria-describedby={`${ids.slug}-hint`}
            onChange={(e) => {
              setSlugEdited(true);
              setSlug(e.target.value.toLowerCase());
            }}
          />
          <p id={`${ids.slug}-hint`} className={slugInvalid ? "org-error" : "org-hint"}>
            {slugInvalid
              ? "2 à 63 caractères : minuscules, chiffres et tirets, sans tiret au début."
              : "Définitif : il identifie le produit dans les URL, l'API et les intégrations."}
          </p>
        </div>
        <div className="stack">
          <label htmlFor={ids.type}>Typologie</label>
          <select id={ids.type} value={type} onChange={(e) => setType(e.target.value as ProductType | "")}>
            <option value="">{UNCLASSIFIED}</option>
            {PRODUCT_TYPES.map((t) => (
              <option key={t.id} value={t.id}>
                {t.label}
              </option>
            ))}
          </select>
        </div>
        {create.isError ? (
          <p className="org-error" role="alert">
            {createProblem(create.error)}
          </p>
        ) : null}
        <div className="actions org-form-actions">
          <button type="button" className="btn" onClick={onClose}>
            Annuler
          </button>
          <button type="submit" className="btn btn-primary" disabled={!ready || create.isPending}>
            {create.isPending ? "Création…" : "Créer le produit"}
          </button>
        </div>
      </form>
    </Dialog>
  );
}

function PortfolioSummary({ products }: { products: Product[] }) {
  const classified = products.filter((p) => p.type !== null).length;
  const linked = products.filter((p) => p.seoMonitorUrl).length;
  const latest = products.reduce((a, b) => (a.createdAt > b.createdAt ? a : b));
  return (
    <KpiGrid
      label="Synthèse de l'organisation"
      items={[
        { label: "Produits", value: products.length, sub: "Au portefeuille" },
        { label: "Classés", value: `${classified} / ${products.length}`, sub: "Typologie choisie" },
        { label: "Reliés à SEO Monitor", value: `${linked} / ${products.length}`, sub: "Adresse enregistrée" },
        { label: "Dernier ajout", value: dayFmt.format(new Date(latest.createdAt)), sub: latest.name },
      ]}
    />
  );
}

export function OrganisationPage({ me }: { me: Me }) {
  const products = useProducts();
  const [creating, setCreating] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);
  if (!getPermissions(me).roadmapAdmin) return <Navigate to="/today" replace />;
  const list = products.data ?? [];

  return (
    <>
      <SettingsNav me={me} />
      <PageHeader
        eyebrow="Réglages · Organisation"
        title="Produits du portefeuille"
        actions={
          <button type="button" className="btn btn-primary" onClick={() => setCreating(true)}>
            Nouveau produit
          </button>
        }
      />
      <p className="muted org-intro">
        Chaque produit porte ses tâches, publications, documents et rôles. La typologie le range dans une strate du portefeuille, indépendamment de sa
        maturité.
      </p>
      {notice ? (
        <p className="org-notice" role="status">
          {notice}
        </p>
      ) : null}
      {products.isPending ? <SkeletonStack rows={4} label="Chargement des produits" /> : null}
      {products.isError ? <ErrorState error={products.error} retry={() => void products.refetch()} /> : null}
      {products.data ? (
        list.length === 0 ? (
          <EmptyState title="Aucun produit" description="Créez le premier produit pour y rattacher tâches, documents et rôles." />
        ) : (
          <div className="stack">
            <PortfolioSummary products={list} />
            <Strata products={list} />
            <DataTable ariaLabel="Produits" columns={columns} rows={list} rowKey={(p) => p.id} stackable />
          </div>
        )
      ) : null}
      <OrganisationIdentity />
      {creating ? (
        <CreateProductDialog
          onClose={() => setCreating(false)}
          onCreated={(message) => {
            setCreating(false);
            setNotice(message);
          }}
        />
      ) : null}
    </>
  );
}
