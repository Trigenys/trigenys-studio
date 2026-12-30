import type { Me, Product } from "@trigenys/studio-contracts";
import { AI_AGENTS } from "../api/demo";
import { UrlTabs } from "../components/DemoKit";
import { AgentsTab } from "./AiOpsDemoTabs";
import { useId, useMemo, useState, type FormEvent } from "react";
import { Navigate } from "react-router";
import type { ApiError } from "../api/client";
import {
  ROLES,
  roleLabel,
  useDirectoryMembers,
  useDirectorySync,
  useGrantRole,
  useRevokeRole,
  type DirectoryGrant,
  type DirectoryMember,
  type DirectoryReport,
  type Role,
  initials,
  scopeName,
  PRESENCES,
} from "../api/directory";
import { useProducts } from "../api/queries";
import { dayFmt } from "../components/dates";
import { MemberProfileDialog } from "../components/MemberProfileDialog";
import { getPermissions } from "../components/shell/nav-config";
import { Dialog, EmptyState, ErrorState, PageHeader, SkeletonStack, StatusBadge, type BadgeTone } from "../components/ui";

// Screen 12 « Équipe & rôles »: who works in Studio, with which role on which
// product. Grants from Trigenys Auth are shown but never withdrawn here; local
// grants are added and withdrawn by a global administrator.

type Filter = Role | "none" | "all";

const ROLE_TONE: Record<Role, BadgeTone> = { admin: "accent", operator: "success", reviewer: "neutral" };


const grantLabel = (g: Pick<DirectoryGrant, "role" | "productId">, products: Product[]) => `${roleLabel(g.role)} · ${scopeName(g.productId, products)}`;

/** « relecteur sur Atelier Maître » / « administrateur sur tous les produits » */
const grantPhrase = (g: Pick<DirectoryGrant, "role" | "productId">, products: Product[]) =>
  `${roleLabel(g.role).toLowerCase()} sur ${g.productId === null ? "tous les produits" : scopeName(g.productId, products)}`;

const SYNC_PROBLEMS: Record<number, string> = {
  502: "Trigenys Auth n'a pas pu fournir l'annuaire. Réessayez dans quelques minutes.",
  503: "La synchronisation de l'annuaire n'est pas configurée sur cet environnement.",
  403: "Seule l'administration globale peut synchroniser l'annuaire.",
};

function SyncReport({ report, onClose }: { report: DirectoryReport; onClose: () => void }) {
  const figures: [string, number][] = [
    ["Créés", report.created],
    ["Reliés", report.linked],
    ["Renommés", report.renamed],
    ["Rôles modifiés", report.rolesChanged],
    ["Retirés", report.withdrawn],
  ];
  const changed = figures.some(([, n]) => n > 0);
  return (
    <section className="team-report" aria-labelledby="team-report-title">
      <div className="team-report-head">
        <h2 id="team-report-title" className="team-report-title">
          Annuaire synchronisé · {report.members} membre{report.members > 1 ? "s" : ""}
        </h2>
        <button type="button" className="btn btn-ghost btn-sm" onClick={onClose}>
          Masquer
        </button>
      </div>
      <p role="status" className="muted">
        {changed ? "Studio est aligné sur Trigenys Auth." : "Aucun écart : Studio était déjà aligné sur Trigenys Auth."}
      </p>
      <dl className="team-report-figures">
        {figures.map(([label, n]) => (
          <div key={label} data-zero={n === 0 || undefined}>
            <dt>{label}</dt>
            <dd>{n}</dd>
          </div>
        ))}
      </dl>
      {report.skipped.length ? (
        <details className="team-report-skipped">
          <summary>
            {report.skipped.length} identité{report.skipped.length > 1 ? "s" : ""} ignorée{report.skipped.length > 1 ? "s" : ""}
          </summary>
          <ul>
            {report.skipped.map((s) => (
              <li key={s.sub}>
                <code className="ds-mono">{s.sub}</code> — {s.reason}
              </li>
            ))}
          </ul>
        </details>
      ) : null}
    </section>
  );
}

const grantProblem = (e: ApiError) =>
  e.status === 403
    ? "Seule l'administration globale (ou celle du produit) peut attribuer ce rôle."
    : e.status === 404
      ? "Ce membre n'existe plus dans l'annuaire. Synchronisez puis réessayez."
      : e.message;

function GrantDialog({
  members,
  products,
  initialUserId,
  onClose,
  onDone,
}: {
  members: DirectoryMember[];
  products: Product[];
  initialUserId: string | null;
  onClose: () => void;
  onDone: (message: string) => void;
}) {
  const grant = useGrantRole();
  const ids = { member: useId(), scope: useId() };
  const [userId, setUserId] = useState(initialUserId ?? "");
  const [role, setRole] = useState<Role>("operator");
  const [productId, setProductId] = useState<string>(products[0]?.id ?? "");
  const member = members.find((m) => m.userId === userId);
  const scope = productId || null;
  const held = member?.grants.some((g) => g.role === role && g.productId === scope);

  const onSubmit = (e: FormEvent) => {
    e.preventDefault();
    if (!member) return;
    grant.mutate(
      { userId: member.userId, role, productId: scope },
      {
        onSuccess: ({ created }) =>
          onDone(
            created
              ? `${member.name} est désormais ${grantPhrase({ role, productId: scope }, products)}.`
              : `${member.name} avait déjà ce rôle : rien n'a changé.`,
          ),
      },
    );
  };

  return (
    <Dialog open onClose={onClose} title="Attribuer un rôle" className="team-dialog">
      <form className="org-form" onSubmit={onSubmit} noValidate>
        <div className="stack">
          <label htmlFor={ids.member}>Membre</label>
          <select id={ids.member} value={userId} onChange={(e) => setUserId(e.target.value)}>
            <option value="" disabled>
              Choisir un membre
            </option>
            {members.map((m) => (
              <option key={m.userId} value={m.userId}>
                {m.name} — {m.email}
              </option>
            ))}
          </select>
        </div>
        <fieldset className="team-roles">
          <legend>Rôle</legend>
          {ROLES.map((r) => (
            <label key={r.id} className="team-role-option" data-checked={role === r.id || undefined}>
              <input type="radio" name="role" value={r.id} checked={role === r.id} onChange={() => setRole(r.id)} />
              <span>
                <strong>{r.label}</strong>
                <span className="muted">{r.scope}</span>
              </span>
            </label>
          ))}
        </fieldset>
        <div className="stack">
          <label htmlFor={ids.scope}>Portée</label>
          <select id={ids.scope} value={productId} onChange={(e) => setProductId(e.target.value)} aria-describedby={`${ids.scope}-hint`}>
            {products.map((p) => (
              <option key={p.id} value={p.id}>
                {p.name}
              </option>
            ))}
            <option value="">Tous les produits (rôle global)</option>
          </select>
          <p id={`${ids.scope}-hint`} className={scope === null && role === "admin" ? "org-error" : "org-hint"}>
            {scope === null && role === "admin"
              ? "Administrateur global : gère tous les produits, les rôles et l'annuaire."
              : scope === null
                ? "S'applique à tous les produits, y compris ceux créés plus tard."
                : "Limité à ce produit."}
          </p>
        </div>
        {held ? <p className="org-hint">{member?.name} détient déjà ce rôle sur cette portée.</p> : null}
        {grant.isError ? (
          <p className="org-error" role="alert">
            {grantProblem(grant.error)}
          </p>
        ) : null}
        <div className="actions org-form-actions">
          <button type="button" className="btn" onClick={onClose}>
            Annuler
          </button>
          <button type="submit" className="btn btn-primary" disabled={!member || grant.isPending}>
            {grant.isPending ? "Attribution…" : "Attribuer"}
          </button>
        </div>
      </form>
    </Dialog>
  );
}

const revokeProblem = (e: ApiError) =>
  e.status === 409
    ? "Ce rôle est géré par Trigenys Auth : modifiez-le dans l'annuaire de l'organisation."
    : e.status === 403
      ? "Seule l'administration globale (ou celle du produit) peut retirer ce rôle."
      : e.message;

function RevokeDialog({
  member,
  grant: target,
  products,
  self,
  onClose,
  onDone,
}: {
  member: DirectoryMember;
  grant: DirectoryGrant;
  products: Product[];
  self: boolean;
  onClose: () => void;
  onDone: (message: string) => void;
}) {
  const revoke = useRevokeRole();
  const label = grantLabel(target, products);
  const ownGlobalAdmin = self && target.role === "admin" && target.productId === null;
  const onConfirm = () =>
    revoke.mutate(target.id, {
      onSuccess: () => onDone(`${member.name} n'est plus ${grantPhrase(target, products)}.`),
      onError: (e) => {
        if (e.status === 404) onDone(`Ce rôle de ${member.name} avait déjà été retiré.`);
      },
    });

  return (
    <Dialog open onClose={onClose} title="Retirer le rôle ?" className="team-dialog">
      <div className="org-form">
        <p>
          <strong>{member.name}</strong> perdra le rôle <strong>{label}</strong>.
        </p>
        {ownGlobalAdmin ? (
          <p className="org-error">Vous retirez votre propre administration globale : vous perdrez l'accès à cet écran.</p>
        ) : null}
        {revoke.isError && revoke.error.status !== 404 ? (
          <p className="org-error" role="alert">
            {revokeProblem(revoke.error)}
          </p>
        ) : null}
        <div className="actions org-form-actions">
          <button type="button" className="btn" onClick={onClose}>
            Annuler
          </button>
          <button type="button" className="btn btn-danger" onClick={onConfirm} disabled={revoke.isPending}>
            {revoke.isPending ? "Retrait…" : "Retirer"}
          </button>
        </div>
      </div>
    </Dialog>
  );
}

function MemberCard({
  member,
  products,
  onGrant,
  onRevoke,
  onProfile,
}: {
  member: DirectoryMember;
  products: Product[];
  onProfile: () => void;
  onGrant: () => void;
  onRevoke: (g: DirectoryGrant) => void;
}) {
  const grants = [...member.grants].sort((a, b) => ROLES.findIndex((r) => r.id === a.role) - ROLES.findIndex((r) => r.id === b.role));
  const role = [member.title, member.city].filter(Boolean).join(" · ");
  const presence = PRESENCES.find((p) => p.id === member.presence);
  return (
    <li className="team-card" data-noaccess={grants.length === 0 || undefined}>
      <div className="team-card-head">
        {member.image ? (
          <img className="team-avatar" src={member.image} alt="" width={40} height={40} />
        ) : (
          <span className="team-avatar" aria-hidden="true">
            {initials(member.name)}
          </span>
        )}
        <div className="team-id">
          <h3 className="team-name">{member.name}</h3>
          <span className="ds-mono team-email">{member.email}</span>
        </div>
      </div>
      {role || presence ? (
        <p className="team-profile">
          {role ? <span>{role}</span> : null}
          {presence ? <StatusBadge tone={presence.tone}>{presence.label}</StatusBadge> : null}
        </p>
      ) : null}
      {grants.length ? (
        <ul className="team-grants" aria-label={`Rôles de ${member.name}`}>
          {grants.map((g) => (
            <li key={g.id} className="team-grant">
              <StatusBadge tone={ROLE_TONE[g.role]}>{roleLabel(g.role)}</StatusBadge>
              <span className="team-scope">{scopeName(g.productId, products)}</span>
              {g.source === "idp" ? (
                <span className="team-idp" title="Attribué dans Trigenys Auth : modifiable seulement là-bas">
                  Trigenys Auth
                </span>
              ) : (
                <button
                  type="button"
                  className="btn btn-ghost btn-sm team-revoke"
                  aria-label={`Retirer ${grantLabel(g, products)} à ${member.name}`}
                  onClick={() => onRevoke(g)}
                >
                  Retirer
                </button>
              )}
            </li>
          ))}
        </ul>
      ) : (
        <p className="team-noaccess">Aucun rôle : n'accède à aucun produit.</p>
      )}
      <div className="team-card-foot">
        <span className="muted">Arrivé le {dayFmt.format(new Date(member.createdAt))}</span>
        <div className="actions">
          <button type="button" className="btn btn-ghost btn-sm" aria-label={`Modifier le profil de ${member.name}`} onClick={onProfile}>
            Profil
          </button>
          <button type="button" className="btn btn-sm" aria-label={`Attribuer un rôle à ${member.name}`} onClick={onGrant}>
            Attribuer
          </button>
        </div>
      </div>
    </li>
  );
}

export function TeamPage({ me }: { me: Me }) {
  const allowed = getPermissions(me).roadmapAdmin;
  const members = useDirectoryMembers(allowed);
  const products = useProducts();
  const sync = useDirectorySync();
  const [filter, setFilter] = useState<Filter>("all");
  const [query, setQuery] = useState("");
  const [granting, setGranting] = useState<{ userId: string | null } | null>(null);
  const [revoking, setRevoking] = useState<{ member: DirectoryMember; grant: DirectoryGrant } | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [profiling, setProfiling] = useState<DirectoryMember | null>(null);
  const [report, setReport] = useState<DirectoryReport | null>(null);
  const searchId = useId();

  const list = members.data ?? [];
  const productList = products.data ?? [];
  const counts = useMemo(() => {
    const byRole = Object.fromEntries(ROLES.map((r) => [r.id, list.filter((m) => m.grants.some((g) => g.role === r.id)).length])) as Record<Role, number>;
    return { ...byRole, none: list.filter((m) => m.grants.length === 0).length, all: list.length };
  }, [list]);
  const visible = list.filter((m) => {
    const q = query.trim().toLowerCase();
    if (q && ![m.name, m.email, m.title, m.city].some((v) => v?.toLowerCase().includes(q))) return false;
    if (filter === "all") return true;
    if (filter === "none") return m.grants.length === 0;
    return m.grants.some((g) => g.role === filter);
  });

  if (!allowed) return <Navigate to="/today" replace />;

  const chips: { id: Filter; label: string }[] = [
    { id: "all", label: "Tous" },
    ...ROLES.map((r) => ({ id: r.id as Filter, label: r.plural })),
    ...(counts.none ? [{ id: "none" as Filter, label: "Sans rôle" }] : []),
  ];

  const runSync = () => {
    setNotice(null);
    sync.mutate(undefined, { onSuccess: (r) => setReport(r) });
  };

  return (
    <>
      <PageHeader
        eyebrow="Réglages · Gouvernance"
        title="Équipe & rôles"
        actions={
          <>
            <button type="button" className="btn" onClick={runSync} disabled={sync.isPending}>
              {sync.isPending ? "Synchronisation…" : "Synchroniser l'annuaire"}
            </button>
            <button type="button" className="btn btn-primary" onClick={() => setGranting({ userId: null })} disabled={!list.length}>
              Attribuer un rôle
            </button>
          </>
        }
      />
      <p className="muted org-intro">
        Les membres viennent de Trigenys Auth. Les rôles attribués là-bas s'affichent ici en lecture seule ; ceux ajoutés dans Studio se retirent
        d'un clic.
      </p>
      {sync.isError ? (
        <p className="org-error team-sync-error" role="alert">
          {SYNC_PROBLEMS[sync.error.status] ?? sync.error.message}
        </p>
      ) : null}
      {report ? <SyncReport report={report} onClose={() => setReport(null)} /> : null}
      {notice ? (
        <p className="org-notice" role="status">
          {notice}
        </p>
      ) : null}
      <UrlTabs
        ariaLabel="Type de membre"
        tabs={[
          {
            id: "people",
            label: "Collaborateurs",
            badge: members.data ? list.length : undefined,
            content: (
              <>
            {members.isPending ? <SkeletonStack rows={4} label="Chargement de l'équipe" /> : null}
            {members.isError ? <ErrorState error={members.error} retry={() => void members.refetch()} /> : null}
            {members.data ? (
              list.length === 0 ? (
                <EmptyState title="Annuaire vide" description="Synchronisez l'annuaire pour importer les membres de Trigenys Auth." />
              ) : (
                <div className="stack">
                  <div className="team-toolbar">
                    <div className="product-filter team-filter" role="group" aria-label="Filtrer par rôle">
                      {chips.map((c) => (
                        <button
                          key={c.id}
                          type="button"
                          className="chip-btn"
                          aria-pressed={filter === c.id}
                          data-warn={c.id === "none" || undefined}
                          onClick={() => setFilter(c.id)}
                        >
                          {c.label} ({counts[c.id]})
                        </button>
                      ))}
                    </div>
                    <label htmlFor={searchId} className="visually-hidden">
                      Rechercher un membre
                    </label>
                    <input
                      id={searchId}
                      type="search"
                      className="team-search"
                      placeholder="Nom, e-mail, poste ou ville"
                      value={query}
                      onChange={(e) => setQuery(e.target.value)}
                    />
                  </div>
                  {visible.length ? (
                    <ul className="team-grid" aria-label="Membres">
                      {visible.map((m) => (
                        <MemberCard
                          key={m.userId}
                          member={m}
                          products={productList}
                          onGrant={() => setGranting({ userId: m.userId })}
                          onProfile={() => setProfiling(m)}
                          onRevoke={(g) => setRevoking({ member: m, grant: g })}
                        />
                      ))}
                    </ul>
                  ) : (
                    <EmptyState title="Aucun membre" description="Aucun membre ne correspond à ce filtre." />
                  )}
                </div>
              )
            ) : null}
              </>
            ),
          },
          { id: "agents", label: "Agents IA", badge: AI_AGENTS.length, content: <AgentsTab /> },
        ]}
      />
      {profiling ? (
        <MemberProfileDialog
          member={profiling}
          onClose={() => setProfiling(null)}
          onDone={(message) => {
            setProfiling(null);
            setNotice(message);
          }}
        />
      ) : null}
      {granting ? (
        <GrantDialog
          members={list}
          products={productList}
          initialUserId={granting.userId}
          onClose={() => setGranting(null)}
          onDone={(message) => {
            setGranting(null);
            setNotice(message);
          }}
        />
      ) : null}
      {revoking ? (
        <RevokeDialog
          member={revoking.member}
          grant={revoking.grant}
          products={productList}
          self={revoking.member.userId === me.userId}
          onClose={() => setRevoking(null)}
          onDone={(message) => {
            setRevoking(null);
            setNotice(message);
          }}
        />
      ) : null}
    </>
  );
}
