import { useEffect, useRef, useState, type FormEvent } from "react";
import { Link, useNavigate } from "react-router";
import { authClient } from "../api/client";
import { demoAvailable, startDemo } from "../demo/flag";
import { BrandLockup } from "../components/Brand";
import { HelixMark } from "../components/HelixMark";
import { DocumentIcon, EditorialIcon, EngineeringIcon, MoonIcon, RadarIcon, ShieldIcon, SunIcon } from "../components/icons";
import { usePreferences } from "../theme/preferences";

/** The four workspaces of the shell (see nav-config). */
const SPACES = [
  { name: "Opérations éditoriales", hint: "Calendrier, séries et publication", Icon: EditorialIcon },
  { name: "Savoirs & documents", hint: "Bibliothèque versionnée", Icon: DocumentIcon },
  { name: "Veille & intelligence", hint: "Rapports et actions prioritaires", Icon: RadarIcon },
  { name: "Ingénierie & roadmaps", hint: "Jalons, backlog et portefeuille", Icon: EngineeringIcon },
];

type Status = { kind: "idle" } | { kind: "busy" } | { kind: "sent"; email: string } | { kind: "error"; message: string };

export function LoginPage() {
  const [email, setEmail] = useState("");
  const [status, setStatus] = useState<Status>({ kind: "idle" });
  const navigate = useNavigate();
  const { resolvedTheme, toggleTheme } = usePreferences();

  // Passkey autofill (conditional mediation): once the e-mail field is focused the browser offers saved
  // passkeys. Started on focus, not on load, so the page itself makes no API call (visual-qa console gate).
  // A failure or an abort (e.g. the explicit passkey button takes over) is silent by design.
  const mounted = useRef(true);
  const autofillStarted = useRef(false);
  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
    };
  }, []);
  const startAutofill = () => {
    if (autofillStarted.current) return;
    autofillStarted.current = true;
    void (async () => {
      if (typeof PublicKeyCredential === "undefined" || !(await PublicKeyCredential.isConditionalMediationAvailable?.())) return;
      const result = await authClient.signIn.passkey({ autoFill: true });
      if (mounted.current && result && !result.error) navigate("/today", { replace: true });
    })().catch(() => undefined);
  };

  const sendLink = async (e: FormEvent) => {
    e.preventDefault();
    setStatus({ kind: "busy" });
    const { error } = await authClient.signIn.magicLink({
      email,
      callbackURL: `${window.location.origin}/today`,
      errorCallbackURL: `${window.location.origin}/login?error=link`,
    });
    setStatus(error ? { kind: "error", message: error.message ?? "Envoi impossible" } : { kind: "sent", email });
  };

  const usePasskey = async () => {
    setStatus({ kind: "busy" });
    const result = await authClient.signIn.passkey();
    if (result?.error) {
      setStatus({ kind: "error", message: result.error.message ?? "Passkey refusée" });
      return;
    }
    navigate("/today", { replace: true });
  };

  const busy = status.kind === "busy";
  // An operator with a live session never sees the login form.
  return (
    <div className="login">
      <header className="login-topbar">
        <div className="login-bar-inner">
          <span className="login-brand">
            <HelixMark size="sm" columns={8} animated={false} />
            <BrandLockup />
          </span>
          <button
            type="button"
            className="login-theme-btn"
            onClick={toggleTheme}
            aria-label={resolvedTheme === "dark" ? "Activer le thème clair" : "Activer le thème sombre"}
          >
            {resolvedTheme === "dark" ? <SunIcon size={16} /> : <MoonIcon size={16} />}
          </button>
        </div>
      </header>
      <main className="login-center" id="main">
        <div className="login-hero">
          <HelixMark />
          <p className="login-hero-badge">
            <span className="login-hero-dot" aria-hidden="true" />
            Trigenys Enterprise OS
          </p>
          <p className="login-hero-title">
            Un seul poste pour piloter ce que Trigenys <em>publie, construit et surveille.</em>
          </p>
          <ul className="login-spaces">
            {SPACES.map(({ name, hint, Icon }) => (
              <li key={name}>
                <span className="login-space-icon">
                  <Icon size={18} />
                </span>
                <span className="login-space-text">
                  <strong>{name}</strong>
                  <span>{hint}</span>
                </span>
              </li>
            ))}
          </ul>
        </div>
        <section className="card login-card" aria-labelledby="login-title">
          <h1 id="login-title">Connexion</h1>
          <p className="lede">Pas de mot de passe : un lien par e-mail, ou votre passkey.</p>
          <form onSubmit={sendLink} className="stack">
            <label htmlFor="email">Adresse e-mail</label>
            <input
              onPointerDown={startAutofill}
              id="email"
              type="email"
              name="email"
              autoComplete="email webauthn"
              required
              value={email}
              onChange={(e) => {
                startAutofill();
                setEmail(e.target.value);
              }}
              disabled={busy}
            />
            <button type="submit" className="btn btn-primary" disabled={busy}>
              Recevoir un lien de connexion
            </button>
          </form>
          <button type="button" className="btn" onClick={usePasskey} disabled={busy}>
            Utiliser une passkey
          </button>
          <p className="login-help">Pas encore d’accès ? Adressez-vous à un administrateur Trigenys.</p>
          <p className="login-help">
            Déjà connecté ? <Link to="/today">Ouvrir Ma journée</Link>
          </p>
          {demoAvailable() && (
            <button type="button" className="login-demo" onClick={startDemo}>
              Explorer avec un compte de démonstration
            </button>
          )}
          <p role="status" aria-live="polite" className="login-status">
            {status.kind === "sent" ? `Lien envoyé à ${status.email}. Il est valable 15 minutes.` : null}
            {status.kind === "error" ? status.message : null}
          </p>
        </section>
      </main>
      <footer className="login-foot">
        <div className="login-bar-inner">
          <span className="login-foot-secure">
            <ShieldIcon size={13} />
            Connexion sans mot de passe, sur liaison chiffrée
          </span>
          <span>Accès réservé aux opérateurs autorisés Trigenys</span>
        </div>
      </footer>
    </div>
  );
}
