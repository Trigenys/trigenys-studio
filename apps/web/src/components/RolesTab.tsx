import { useId } from "react";
import { Link } from "react-router";
import { initials, roleLabel, ROLES, scopeName, useDirectoryMembers } from "../api/directory";
import { useProducts } from "../api/queries";
import { ACCESS_LABEL, ROLE_MATRIX } from "../api/role-matrix";
import { ErrorState, SkeletonStack } from "./ui";

/** Governance « Rôles & Permissions »: who holds which role, and what each role may do. */
export function RolesTab() {
  const members = useDirectoryMembers();
  const products = useProducts();
  const uid = useId();

  return (
    <section className="gov-roles">
      <section aria-labelledby={`${uid}-members`}>
        <h2 id={`${uid}-members`} className="gov-roles-title">
          Qui détient quel rôle
        </h2>
        {members.isPending ? <SkeletonStack rows={3} label="Chargement des membres" /> : null}
        {members.isError ? <ErrorState error={members.error} retry={() => void members.refetch()} /> : null}
        {members.data?.length === 0 ? <p className="muted">Aucun membre dans l'annuaire.</p> : null}
        {members.data?.length ? (
          <ul className="gov-members">
            {members.data.map((m) => (
              <li key={m.userId}>
                <span className="gov-avatar" aria-hidden="true">
                  {initials(m.name)}
                </span>
                <div>
                  <h3>{m.name}</h3>
                  <p className="muted">{m.email}</p>
                  {m.grants.length ? (
                    <ul className="gov-grants">
                      {m.grants.map((g) => (
                        <li key={g.id}>
                          {roleLabel(g.role)} · {scopeName(g.productId, products.data ?? [])}
                        </li>
                      ))}
                    </ul>
                  ) : (
                    <p className="muted">Aucun rôle</p>
                  )}
                </div>
              </li>
            ))}
          </ul>
        ) : null}
        <p className="muted">
          Les agents IA sont listés à part, dans <Link to="/team?tab=agents">l'onglet Agents IA</Link>.
        </p>
      </section>

      <section aria-labelledby={`${uid}-matrix`}>
        <h2 id={`${uid}-matrix`} className="gov-roles-title">
          Droits par rôle
        </h2>
        <p className="muted">
          Copie des règles de l'API, non lue en direct. « Oui » vaut dans la portée de l'attribution (un produit ou tous).
        </p>
        <div className="ds-table-region" role="region" tabIndex={0} aria-labelledby={`${uid}-matrix`}>
          <table className="ds-table gov-matrix">
            <thead>
              <tr>
                <th scope="col">Action</th>
                {ROLES.map((r) => (
                  <th key={r.id} scope="col">
                    {r.label}
                  </th>
                ))}
              </tr>
            </thead>
            {ROLE_MATRIX.map((group) => (
              <tbody key={group.domain}>
                <tr className="gov-matrix-domain">
                  <th scope="rowgroup" colSpan={ROLES.length + 1}>
                    {group.domain}
                  </th>
                </tr>
                {group.actions.map((a) => (
                  <tr key={a.id}>
                    <th scope="row">
                      {a.label}
                      {a.note ? <span className="gov-matrix-note">{a.note}</span> : null}
                    </th>
                    {ROLES.map((r) => (
                      <td key={r.id} className={`gov-access gov-access-${a.access[r.id]}`}>
                        {ACCESS_LABEL[a.access[r.id]]}
                      </td>
                    ))}
                  </tr>
                ))}
              </tbody>
            ))}
          </table>
        </div>
      </section>
    </section>
  );
}
