import type { Me } from "@trigenys/studio-contracts";
import { useEffect, useId, useMemo, useState, type FormEvent } from "react";
import { Link } from "react-router";
import { useFavorites, useReplaceFavorites } from "../api/favorites";
import { useMyPreferences, useUpdateMyPreferences, type UpdateUserPreferences, type UserPreferences } from "../api/me-preferences";
import { useProducts } from "../api/queries";
import { SettingsNav } from "../components/SettingsNav";
import { ErrorState, Loading } from "../components/States";

const ROLE_LABELS: Record<Me["grants"][number]["role"], string> = {
  admin: "Administration",
  operator: "Production",
  reviewer: "Relecture",
};

function initialsOf(me: Me): string {
  const source = (me.name || me.email || "TS").trim();
  const parts = source.split(/[\s.@_-]+/).filter(Boolean);
  if (parts.length >= 2) return `${parts[0]![0] ?? ""}${parts[1]![0] ?? ""}`.toUpperCase();
  return source.slice(0, 2).toUpperCase();
}

// Canonical IANA name, or null. Mirrors the server rule so a typo is caught
// before the round trip; the server stays the authority.
function canonicalZone(value: string): string | null {
  const v = value.trim();
  if (!v || /^[+-]/.test(v)) return null;
  try {
    return new Intl.DateTimeFormat("en", { timeZone: v }).resolvedOptions().timeZone;
  } catch {
    return null;
  }
}

function offsetLabel(zone: string, at: Date): string {
  try {
    const name = new Intl.DateTimeFormat("en", { timeZone: zone, timeZoneName: "longOffset" })
      .formatToParts(at).find((p) => p.type === "timeZoneName")?.value;
    return name === "GMT" ? "UTC" : (name ?? "").replace(/^GMT/, "UTC");
  } catch {
    return "";
  }
}

const ZONES: readonly string[] = typeof Intl.supportedValuesOf === "function" ? Intl.supportedValuesOf("timeZone") : [];
const CURRENCIES: readonly string[] = typeof Intl.supportedValuesOf === "function" ? Intl.supportedValuesOf("currency") : [];

function currencyName(code: string): string {
  try {
    return new Intl.DisplayNames("fr", { type: "currency" }).of(code) ?? code;
  } catch {
    return code;
  }
}

function useMinuteClock(): Date {
  const [now, setNow] = useState(() => new Date());
  useEffect(() => {
    const id = window.setInterval(() => setNow(new Date()), 30_000);
    return () => window.clearInterval(id);
  }, []);
  return now;
}

export function SettingsPage({ me }: { me: Me }) {
  const prefs = useMyPreferences();
  const products = useProducts();
  const productNames = useMemo(() => new Map((products.data ?? []).map((p) => [p.id, p.name])), [products.data]);

  const scope = me.grants.map((g) => `${ROLE_LABELS[g.role]} · ${g.productId === null ? "toute l’organisation" : (productNames.get(g.productId) ?? "un produit")}`);

  return (
    <>
      <SettingsNav me={me} />
      <div className="page-head">
        <div className="stack" style={{ gap: 4 }}>
          <h1 className="page-title">Paramètres</h1>
          <p className="muted" style={{ margin: 0 }}>Vos préférences d’affichage. Elles ne changent rien pour les autres membres.</p>
        </div>
      </div>

      <section className="card set-identity" aria-labelledby="set-identity-name">
        <span className="set-avatar" aria-hidden="true">{initialsOf(me)}</span>
        <div className="set-identity-text">
          <h2 id="set-identity-name">{me.name || me.email}</h2>
          {me.name ? <p className="muted">{me.email}</p> : null}
          <ul className="set-scope" aria-label="Vos accès">
            {scope.length ? scope.map((s) => <li key={s} className="chip">{s}</li>) : <li className="muted">Aucun accès attribué</li>}
          </ul>
        </div>
      </section>

      <RoleGuide me={me} productNames={productNames} />

      {prefs.isPending ? <Loading label="Chargement de vos préférences…" /> : null}
      {prefs.isError ? <ErrorState error={prefs.error} retry={() => void prefs.refetch()} /> : null}
      {prefs.data ? <DisplayPreferences current={prefs.data} /> : null}

      <FavoriteProducts me={me} />

      <section className="card set-aside" aria-labelledby="set-notify-title">
        <h2 id="set-notify-title">Notifications par e-mail</h2>
        <p className="muted">Choisissez quelles alertes vous recevez par e-mail depuis la page Alertes.</p>
        <Link className="btn btn-sm" to="/alerts">Gérer mes notifications</Link>
      </section>
    </>
  );
}

function scopedRoute(path: string, productId: string | null): string {
  return productId === null ? path : path + "?" + new URLSearchParams({ product: productId }).toString();
}

// Guidance only: grants determine the journeys shown; the API still decides
// which operations are permitted for a particular resource and pipeline state.
function RoleGuide({ me, productNames }: { me: Me; productNames: ReadonlyMap<string, string> }) {
  const grants = [...new Map(me.grants.map((g) => [JSON.stringify([g.role, g.productId]), g])).values()];
  return (
    <section className="card stack" aria-labelledby="set-role-guide">
      <h2 id="set-role-guide">Bien démarrer selon vos rôles</h2>
      {!grants.length ? (
        <p className="muted">Aucun rôle attribué. Contactez un administrateur pour obtenir les accès nécessaires à votre mission.</p>
      ) : (
        <>
          <p className="muted">Les parcours ci-dessous correspondent à vos accès actuels. Les droits et l’état de chaque contenu restent vérifiés par le serveur.</p>
          {grants.map((g) => {
            const scope = g.productId === null ? "toute l’organisation" : (productNames.get(g.productId) ?? "votre produit attribué");
            const canProduce = g.role === "operator" || g.role === "admin";
            const canApprove = g.role === "reviewer" || g.role === "admin";
            const globalAdmin = g.role === "admin" && g.productId === null;
            return (
              <div className="stack" key={JSON.stringify([g.role, g.productId])}>
                <h3>{ROLE_LABELS[g.role]} · {scope}</h3>
                {canProduce ? <p>Consultez vos tâches assignées, préparez le contenu et ses sources, puis soumettez-le à la relecture.</p> : null}
                {canApprove ? <p>Relisez la version soumise et prenez une décision motivée. Ne validez jamais un contenu dont vous êtes l’auteur.</p> : null}
                {globalAdmin ? <p>Gérez les produits et les attributions de rôles selon les besoins de l’équipe, en conservant le moindre privilège.</p> : null}
                {g.role === "admin" && !globalAdmin ? <p>Votre rôle d’administration est limité à ce produit. L’administration de l’organisation n’est pas incluse.</p> : null}
                <div className="actions">
                  {canProduce ? <Link className="btn btn-sm" to={scopedRoute("/mine", g.productId)}>Mes tâches de production</Link> : null}
                  {canApprove ? <Link className="btn btn-sm" to={scopedRoute("/review", g.productId)}>File de validation</Link> : null}
                  {globalAdmin ? <Link className="btn btn-sm" to="/team">Gérer l’équipe et les rôles</Link> : null}
                  {globalAdmin ? <Link className="btn btn-sm" to="/organisation">Gérer les produits</Link> : null}
                </div>
              </div>
            );
          })}
          <p className="muted">Règle des quatre yeux : la validation doit venir d’une personne distincte de l’auteur. La publication suit les contrôles et les autorisations du circuit éditorial.</p>
        </>
      )}
    </section>
  );
}

// The list is saved on each change: there is nothing to lose by leaving the page.
function FavoriteProducts({ me }: { me: Me }) {
  const products = useProducts();
  const favorites = useFavorites();
  const replace = useReplaceFavorites();
  const [saved, setSaved] = useState(false);

  // /products lists every product; only those covered by a grant can be kept.
  const global = me.grants.some((g) => g.productId === null);
  const readable = (products.data ?? []).filter((p) => global || me.grants.some((g) => g.productId === p.id));
  const pending = replace.isPending;
  // The list being saved is shown at once; a refusal brings back the server's.
  const ids = (pending ? replace.variables : favorites.data?.productIds) ?? [];
  const starred = ids.flatMap((id) => readable.find((p) => p.id === id) ?? []);
  const rows = [...starred, ...readable.filter((p) => !ids.includes(p.id))];

  const send = (next: string[]) => {
    // Buttons stay focusable while a save runs, so the keyboard user keeps their place.
    if (pending) return;
    setSaved(false);
    replace.mutate(next, { onSuccess: () => setSaved(true) });
  };
  const move = (index: number, step: -1 | 1) => {
    const next = starred.map((p) => p.id);
    [next[index], next[index + step]] = [next[index + step]!, next[index]!];
    send(next);
  };

  const failed = products.isError ? products : favorites.isError ? favorites : null;

  return (
    <section className="card set-favorites" aria-labelledby="set-favorites-title">
      <h2 id="set-favorites-title">Produits favoris</h2>
      <p className="muted">Ils apparaissent en tête du sélecteur de périmètre, sur tous vos appareils.</p>
      {products.isPending || favorites.isPending ? <Loading label="Chargement de vos favoris…" /> : null}
      {failed ? <ErrorState error={failed.error} retry={() => void failed.refetch()} /> : null}
      {products.data && favorites.data ? (
        rows.length === 0 ? (
          <p className="muted">Aucun produit accessible avec vos droits actuels.</p>
        ) : (
          <ul className="set-fav-list">
            {rows.map((p, index) => {
              const checked = index < starred.length;
              return (
                <li key={p.id} className="set-fav-row">
                  <label className="set-fav-name">
                    <input
                      type="checkbox"
                      checked={checked}
                      aria-disabled={pending || undefined}
                      onChange={() => send(checked ? starred.filter((s) => s.id !== p.id).map((s) => s.id) : [...starred.map((s) => s.id), p.id])}
                    />
                    <span>{p.name}</span>
                  </label>
                  {checked && starred.length > 1 ? (
                    <span className="set-fav-order">
                      <button type="button" className="btn btn-ghost btn-sm" aria-label={`Monter ${p.name}`} disabled={index === 0} aria-disabled={pending || undefined} onClick={() => move(index, -1)}>
                        <span aria-hidden="true">↑</span>
                      </button>
                      <button type="button" className="btn btn-ghost btn-sm" aria-label={`Descendre ${p.name}`} disabled={index === starred.length - 1} aria-disabled={pending || undefined} onClick={() => move(index, 1)}>
                        <span aria-hidden="true">↓</span>
                      </button>
                    </span>
                  ) : null}
                </li>
              );
            })}
          </ul>
        )
      ) : null}
      <p className="set-status" role="status">{saved ? "Favoris enregistrés." : null}</p>
      {replace.isError ? (
        <p className="set-error" role="alert">
          {replace.error.status === 422
            ? "Le serveur a refusé un de ces produits : vos accès ont peut-être changé."
            : replace.error.status === 401
              ? "Votre session a expiré. Reconnectez-vous puis recommencez."
              : `Enregistrement impossible (${replace.error.message}). Réessayez dans un instant.`}
        </p>
      ) : null}
    </section>
  );
}

function DisplayPreferences({ current }: { current: UserPreferences }) {
  const update = useUpdateMyPreferences();
  const now = useMinuteClock();
  const ids = { zone: useId(), zoneHint: useId(), zoneError: useId(), currency: useId(), currencyHint: useId(), zones: useId() };
  const [zone, setZone] = useState(current.timeZone);
  const [currency, setCurrency] = useState(current.currency);
  const [saved, setSaved] = useState<string | null>(null);

  // A save or a reset elsewhere refreshes the form with what the server kept.
  useEffect(() => {
    setZone(current.timeZone);
    setCurrency(current.currency);
  }, [current.timeZone, current.currency]);

  const zoneValid = canonicalZone(zone);
  const changes: UpdateUserPreferences = {};
  if (zoneValid && zoneValid !== current.timeZone) changes.timeZone = zoneValid;
  if (currency !== current.currency) changes.currency = currency;
  const dirty = Object.keys(changes).length > 0;

  const send = (body: UpdateUserPreferences, message: string) => {
    setSaved(null);
    update.mutate(body, { onSuccess: () => setSaved(message) });
  };
  const onSubmit = (e: FormEvent) => {
    e.preventDefault();
    if (!zoneValid || !dirty) return;
    send(changes, "Préférences enregistrées.");
  };

  const previewZone = zoneValid ?? current.timeZone;
  const clock = new Intl.DateTimeFormat("fr-FR", { timeZone: previewZone, weekday: "long", day: "numeric", month: "long", hour: "2-digit", minute: "2-digit" }).format(now);
  const amount = new Intl.NumberFormat("fr-FR", { style: "currency", currency, maximumFractionDigits: 0 }).format(1_250_000);
  const currencyOptions = CURRENCIES.includes(currency) ? CURRENCIES : [currency, ...CURRENCIES];

  return (
    <section className="card" aria-labelledby="set-display-title">
      <div className="ds-section-heading">
        <h2 id="set-display-title">Affichage des dates et des montants</h2>
      </div>
      <form className="set-form" onSubmit={onSubmit} noValidate>
        <div className="set-field">
          <label htmlFor={ids.zone}>Fuseau horaire</label>
          <input
            id={ids.zone}
            list={ids.zones}
            value={zone}
            onChange={(e) => setZone(e.target.value)}
            maxLength={64}
            autoComplete="off"
            spellCheck={false}
            aria-invalid={zoneValid ? undefined : true}
            aria-describedby={`${ids.zoneHint}${zoneValid ? "" : ` ${ids.zoneError}`}`}
            disabled={update.isPending}
          />
          <datalist id={ids.zones}>{ZONES.map((z) => <option key={z} value={z} />)}</datalist>
          {zoneValid ? null : <p id={ids.zoneError} className="set-error">Fuseau inconnu. Saisissez un nom IANA, par exemple Africa/Douala ou Europe/Paris.</p>}
          <p id={ids.zoneHint} className="set-hint">Organisation : {current.defaults.timeZone} ({offsetLabel(current.defaults.timeZone, now)})</p>
          <p className="set-preview" aria-live="polite">
            <span className="set-preview-label">Aperçu</span>
            <span>{clock}</span>
            <span className="muted">{previewZone} · {offsetLabel(previewZone, now)}</span>
          </p>
          {current.timeZone !== current.defaults.timeZone ? (
            <button type="button" className="btn btn-ghost btn-sm" disabled={update.isPending} onClick={() => send({ timeZone: null }, "Fuseau de l’organisation rétabli.")}>
              Revenir au fuseau de l’organisation
            </button>
          ) : null}
        </div>

        <div className="set-field">
          <label htmlFor={ids.currency}>Devise</label>
          <select id={ids.currency} value={currency} onChange={(e) => setCurrency(e.target.value)} aria-describedby={ids.currencyHint} disabled={update.isPending}>
            {currencyOptions.map((c) => <option key={c} value={c}>{c} · {currencyName(c)}</option>)}
          </select>
          <p id={ids.currencyHint} className="set-hint">Organisation : {current.defaults.currency} · {currencyName(current.defaults.currency)}</p>
          <p className="set-preview" aria-live="polite">
            <span className="set-preview-label">Aperçu</span>
            <span className="set-amount">{amount}</span>
          </p>
          {current.currency !== current.defaults.currency ? (
            <button type="button" className="btn btn-ghost btn-sm" disabled={update.isPending} onClick={() => send({ currency: null }, "Devise de l’organisation rétablie.")}>
              Revenir à la devise de l’organisation
            </button>
          ) : null}
        </div>

        <div className="set-actions">
          <button type="submit" className="btn btn-primary" disabled={!dirty || !zoneValid || update.isPending}>
            {update.isPending ? "Enregistrement…" : "Enregistrer"}
          </button>
          <p className="set-status" role="status">{saved}</p>
        </div>
      </form>
      {update.isError ? (
        <p className="set-error" role="alert">
          {update.error.status === 400
            ? "Le serveur a refusé ce fuseau ou cette devise. Vérifiez la saisie."
            : update.error.status === 401
              ? "Votre session a expiré. Reconnectez-vous puis recommencez."
              : `Enregistrement impossible (${update.error.message}). Réessayez dans un instant.`}
        </p>
      ) : null}
    </section>
  );
}
