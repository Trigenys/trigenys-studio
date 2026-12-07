# FRONTEND BASELINE — Trigenys Studio (État avant refonte V3)

**Date de mesure :** 7 décembre 2026  
**Révision Git de référence (`main`) :** `4f1e70c` (*PR `#139`*)  
**Branche de travail créée :** `feat/fe-v3-design-system-shell`

---

## 1. Inventaire technique de `apps/web` à la baseline

- **Framework & Runtime :** React `19.1.1`, TypeScript `~5.8.3`, Vite `7.x`, React Router `8.5.1`, TanStack React Query `5.106.1`.
- **Contrats & Auth :** `@trigenys/studio-contracts` (`openapi-fetch` sur `packages/contracts/openapi.json` : **92 opérations REST / 74 chemins**), `better-auth` + `@better-auth/passkey` (`1.7.18`, Magic Link + Passkey WebAuthn).
- **Typographie embarquée :** `@fontsource-variable/geist` (`^5.3.0`, auto-hébergée sans requête Google Fonts externe — conforme `requireNoExternalImages` / CSP).
- **Routes actives (`13` routes déclarées dans `App.tsx`) :**
  - Public : `/login` (`LoginPage.tsx`)
  - Authentifiées sous `<Shell>` (`GET /me`) :
    - `/` → redirection `/today`
    - `/:view` (`DashboardPage.tsx` : `/today`, `/mine`, `/review`, `/scheduled`, `/library`, `/late`)
    - `/tasks/new` (`NewTaskPage.tsx`)
    - `/tasks/:id` (`TaskPage.tsx` : brief, versions, dossier/sources, visuels R2/SVG, publication Buffer, assistant IA, commentaires, transitions, approbation 4 yeux, archivage admin)
    - `/imports` (`ImportsPage.tsx` : CMS Insight FR/EN + Radar Editorial OS)
    - `/calendar` (`CalendarPage.tsx` : livraisons planifiées + échéances par mois)
    - `/series` (`EditorialSeriesPage.tsx` : saisons, épisodes, matérialisation, replanification versionnée, liaison CMS)
    - `/reports` (`ReportingPage.tsx` : comptages Studio, hebdo Douala, objectifs, inventaire social Insight, résumé SEO Monitor, mesures vérifiées)
    - `/alerts` (`AlertsPage.tsx` : inbox d'alertes dérivées + préférences e-mail)
    - `/brand-kits` (`BrandKitsPage.tsx`)
    - `/social-accounts` (`SocialAccountsPage.tsx` : admin)
    - `/roadmaps` (`RoadmapsPage.tsx` : admin global — PERT/CPM, Gantt ressources & empirique, Monte-Carlo, réconciliation GitHub)
    - `/watch` (`WatchPage.tsx` : admin — rapports de veille structurés et actions prioritaires)

---

## 2. Mesures de build et de poids du bundle (avant refonte)

Commande exécutée : `npm run build -w apps/web` (`tsc --noEmit && vite build`)

| Artefact généré | Taille brute | Taille Gzip | Observations |
|---|---|---|---|
| `dist/index.html` | `0,71 kB` | `0,39 kB` | Document HTML racine |
| `dist/assets/index-*.css` | `25,45 kB` | `6,17 kB` | `styles.css` + `project-planning.css` |
| `dist/assets/index-*.js` | `548,74 kB` | `164,77 kB` | Bundle principal (inclut React, Router, Query, Better Auth, Planning) |
| `dist/assets/risk.worker-*.js` | `12,03 kB` | — | Web Worker simulation Monte-Carlo (`PP-04`) |
| `dist/assets/geist-*-wght-normal-*.woff2` | `76,41 kB` (5 sous-jeux) | — | Sous-jeu Latin principal : `29,40 kB` |

---

## 3. Qualification E2E & Accessibilité de référence (avant refonte)

- **Suite Playwright (`22` fichiers `apps/web/e2e/*.spec.ts`) :**
  - **Résultat :** **`238 / 238` tests réussis** (`119` scénarios × `2` profils : `Desktop Chrome 1280×720` et `Pixel 7 412×915`, + tests explicites `375×812`) en `47,4 s`.
  - **Accessibilité (`accessibility.spec.ts` — `@axe-core/playwright` WCAG 2.1 A/AA) :** **0 violation** `serious` ou `critical` sur `/login`, `/today`, `/tasks/:id` (standard, visuel rendu, publication), `/brand-kits`, `/calendar`, `/alerts` (et préférences), `/social-accounts`, `/reports`.
  - **Responsive (`responsive.spec.ts`) :** **0 débordement horizontal** (`scrollWidth - clientWidth <= 0`) sur `375×812` pour les 10 écrans principaux ; bascule vérifiée entre `.global-nav` desktop et `.tab-bar` + `.account-menu` mobile (`< 768px`).
  - **Gate Visual QA (`.github/appfactory-visual-qa.json`) :** Route publique `/login` exigeant `a[href='/today']`, `LCP ≤ 2500 ms`, `CLS ≤ 0,1`, `TBT ≤ 200 ms`, support `prefers-reduced-motion`, zéro overflow `1440×900` & `390×844` et zéro image externe.

---

## 4. Limites UI/UX constatées sur la baseline (justifiant `FE-01` & `FE-02`)

1. **Shell à un seul niveau (`232px`) sans Topbar ni Fil d'Ariane :** Toutes les entrées s'accumulent verticalement dans une unique colonne latérale sans regroupement par domaine métier V3, sans bouton de repli, sans barre supérieure contextuelle, sans sélecteur rapide de produit global et sans palette de navigation rapide (`Ctrl+K` / `⌘K`).
2. **Thème passif uniquement système :** Le mode sombre suit uniquement `@media (prefers-color-scheme: dark)` sans possibilité de bascule utilisateur (`Clair / Sombre / Système`) ni réglage de densité (`Confortable / Compact`).
3. **Palier intermédiaire tablette (`768px–900px`) dégradé :** La sidebar se transforme en ruban horizontal défilant sans hiérarchie de domaine ni inspecteur latéral.
4. **Absence de bibliothèque de primitives UI dédiées :** Seulement 3 composants d'état dans `States.tsx` (`Loading`, `Empty`, `ErrorState`) et 5 icônes dans `icons.tsx` ; pas de primitives standardisées `Dialog`, `Drawer`, `Tabs`, `DataTable`, `TreeView`, `Tooltip`, `StatusBadge`, `Skeleton`, `Pagination`, `FilterBar`, `ActivityTimeline`.

---

## 5. Captures de référence « Avant refonte » (`evidence/before/`)

Les captures témoins générées sur la révision `4f1e70c` sont archivées dans [evidence/before/](./evidence/before/) :
- `01-login-desktop-light.png` (`/login` — `1440×900`)
- `02-today-desktop-light.png` (`/today` — `1440×900` Clair)
- `03-today-desktop-dark.png` (`/today` — `1440×900` Sombre)
- `04-task-desktop-light.png` (`/tasks/:id` — `1440×900`)
- `05-alerts-desktop-light.png` (`/alerts` — `1440×900`)
- `06-today-tablet-820.png` (`/today` — `820×1180` Tablette)
- `07-today-mobile-375.png` (`/today` — `375×812` Mobile)


---

## 6. Mesures comparatives après implémentation `FE-01` & `FE-02`

| Indicateur | Baseline (`4f1e70c`) | Après `FE-01` + `FE-02` | Écart / Conformité |
|---|---|---|---|
| `npm run typecheck` (3 workspaces) | Vert (`0` erreur) | Vert (`0` erreur) | Conforme |
| `dist/assets/index-*.css` | `25,45 kB` (`6,17 kB` gzip) | `44,56 kB` (`9,31 kB` gzip) | `+3,14 kB` gzip (Design System V3 complet + Shell 2 niveaux + Dark/Compact) |
| `dist/assets/index-*.js` | `548,74 kB` (`164,77 kB` gzip) | `573,13 kB` (`171,87 kB` gzip) | `+7,10 kB` gzip (16 primitives UI + Shell V3 + Palette `Ctrl+K` + Inspecteur, **0 dépendance npm ajoutée**) |
| Suite Playwright E2E complète | `238 / 238` verts (`47,4 s`) | **`248 / 248` verts (`37,6 s`)** | **0 régression** + 10 nouveaux scénarios V3 (Desktop + Mobile) |
| Audit `axe-core` WCAG 2.1 A/AA | Clair uniquement | **Clair + Sombre + Modale + Inspecteur** | `0` violation `serious` ou `critical` |

### Captures comparatives « Après refonte » (`evidence/after/`)

Archivées dans [evidence/after/](./evidence/after/) :
- `01-login-desktop-light.png` (`/login` V3 Precision Enterprise + Better Auth — `1440×900`)
- `02-today-desktop-light.png` (`/today` AppShell V3 à 2 niveaux, Rail Encre `56px` + Sidebar `224px` + Topbar `48px` — `1440×900` Clair)
- `03-today-desktop-dark.png` (`/today` Thème Sombre V3 — `1440×900`)
- `04-task-desktop-light.png` (`/tasks/:id` Dossier éditorial sous Shell V3 — `1440×900`)
- `05-alerts-desktop-light.png` (`/alerts` Centre d'alertes sous Shell V3 — `1440×900`)
- `06-today-tablet-820.png` (`/today` Tablette `820×1180` — Rail `56px` + Topbar unique sans double header, 0 overflow)
- `07-today-mobile-375.png` (`/today` Mobile `375×812` — Topbar compacte `Compte` + Bottom Tab Bar `56px`, 0 overflow)
- `08-today-inspector-open.png` (`/today?product=insight` avec Inspecteur contextuel latéral `320px` docké)
- `09-command-palette-open.png` (`/today?product=insight` avec Palette de commandes `Ctrl+K` `<dialog>` ouverte)
