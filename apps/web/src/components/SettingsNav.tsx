import type { Me } from "@trigenys/studio-contracts";
import { NavLink } from "react-router";
import { getPermissions } from "./shell/nav-config";

// One « Réglages » entry, three tabs. Each tab stays its own route so deep links and tests keep working.
export function SettingsNav({ me }: { me: Me }) {
  const admin = getPermissions(me).roadmapAdmin;
  return (
    <nav className="ds-tablist settings-nav" aria-label="Sections des réglages">
      <NavLink to="/settings" className="ds-tab">
        Profil personnel
      </NavLink>
      {admin ? (
        <>
          <NavLink to="/organisation" className="ds-tab">
            Organisation
          </NavLink>
          <NavLink to="/governance?tab=integrations" className="ds-tab">
            Intégrations & audit
          </NavLink>
        </>
      ) : null}
    </nav>
  );
}
