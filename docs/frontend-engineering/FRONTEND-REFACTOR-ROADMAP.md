# FRONTEND REFACTOR ROADMAP — Trigenys Studio V3

**Date :** 7 décembre 2026  
**Branche de démarrage :** `feat/fe-v3-design-system-shell`  
**Principe directeur (RAIDER — *Retroactive & Durable*) :** Migration brownfield **incrémentale, sans rupture et zéro régression** à partir de l'application React 19 / TypeScript / Vite en production (`238/238` tests E2E Playwright verts à la baseline). Aucune réécriture big-bang, aucune duplication du client `@trigenys/studio-contracts`, aucun contournement des gardes backend, et priorité opérationnelle absolue aux parcours éditoriaux de **Tiffany** (Issue `#66`).

---

## Architecture cible de `apps/web/src/`

```text
apps/web/src/
├── api/                     # Client typé @trigenys/studio-contracts & hooks React Query (préservés)
│   ├── client.ts            # createStudioClient + Better Auth (Magic Link + Passkey)
│   ├── queries.ts           # Cache & mutations idempotentes
│   └── editorial-series.ts  # Hooks domaine Séries éditoriales
├── theme/                   # [FE-01] Préférences d'affichage persistées (Thème & Densité)
│   └── preferences.tsx      # Contexte léger : light/dark/system + comfortable/compact
├── components/
│   ├── ui/                  # [FE-01] Primitives Design System V3 réutilisables et accessibles
│   │   ├── Button.tsx
│   │   ├── Input.tsx
│   │   ├── Select.tsx
│   │   ├── Dialog.tsx       # <dialog> natif top-layer (showModal, Esc, overscroll-behavior)
│   │   ├── Drawer.tsx       # Panneau latéral / tiroir mobile accessible
│   │   ├── Tooltip.tsx      # Infobulle clavier/pointeur accessible
│   │   ├── DataTable.tsx    # Table responsive avec région scrollable clavier & tri optionnel
│   │   ├── TreeView.tsx     # Arborescence navigable au clavier (WAI-ARIA disclosure/tree)
│   │   ├── Tabs.tsx         # Onglets accessibles (flèches, soulignement forced-colors, [hidden])
│   │   ├── StatusBadge.tsx  # Badges sémantiques 4px (états pipeline, priorités, rôles)
│   │   ├── Skeleton.tsx     # Squelettes de chargement respectant prefers-reduced-motion
│   │   ├── Pagination.tsx   # Pagination accessible avec annonce aria-live
│   │   ├── FilterBar.tsx    # Barre unifiée : recherche + facettes + compteur + actions
│   │   ├── ActivityTimeline.tsx # Journal chronologique typé (transitions, commentaires, IA)
│   │   ├── Typography.tsx   # PageHeader, SectionHeading, Eyebrow, MonoText, Kbd
│   │   └── index.ts
│   ├── shell/               # [FE-02] Composants modulaires de l'Application Shell V3
│   │   ├── nav-config.ts    # Taxonomie stable par domaine filtrée par permissions réelles (Me)
│   │   ├── Breadcrumb.tsx   # Fil d'Ariane sémantique dynamique
│   │   ├── CommandPalette.tsx # Recherche & navigation rapide Ctrl+K / ⌘K sur routes autorisées
│   │   ├── InspectorPanel.tsx # Tiroir d'inspection latéral contextuel (docké desktop / modal compact)
│   │   └── ProductScope.tsx # Sélecteur de périmètre actif synchronisé avec ?product= dans l'URL
│   ├── Shell.tsx            # [FE-02] Orchestrateur du Shell à 2 niveaux + Topbar + Mobile TabBar
│   ├── States.tsx           # [FE-01] Loading / Skeleton / EmptyState / ErrorState (rétrocompatible)
│   └── ...                  # Composants métier existants (TaskList, Dossier, Assistant, Planning…)
├── pages/                   # Pages routées (Editorial, Alerts, Roadmaps, Watch, Login…)
├── styles/
│   └── design-system.css    # [FE-01] Tokens V3 + identité Trigenys + primitives UI & Shell
└── styles.css               # Point d'entrée CSS global (importe les tokens et préserve la compatibilité)
```

---

## Découpage séquentiel des phases (`FE-00` → `FE-09`)

```mermaid
flowchart TD
  FE00["FE-00 · Audit, Mapping 92 API & Baseline (238 tests verts)"] --> FE01["FE-01 · Design System V3 + Identité Trigenys + 16 Primitives UI"]
  FE01 --> FE02["FE-02 · Application Shell V3 (Rail 56px, L2 224px, Topbar, ⌘K, Inspecteur, Mobile)"]
  FE02 --> FE03["FE-03 · Editorial Workspace (Priorité Tiffany #66 : Ma journée, Tâches, Éditeur, Séries, Calendrier, Reporting)"]
  FE03 --> FE04["FE-04 · Executive Command Center (Synthèse multi-sources disponibles + Télémétrie honnête)"]
  FE04 --> FE05["FE-05 · Engineering Workspace & Roadmaps (Portefeuille, PERT/CPM, Gantt empirique, Monte-Carlo)"]
  FE05 --> FE06["FE-06 · Intelligence Workspace (Rapports de veille & actions prioritaires + entrées Radar)"]
  FE06 --> FE07["FE-07 · Organisation, Gouvernance & Administration (Rôles RBAC, Synchro annuaire, Préférences)"]
  FE07 --> FE08["FE-08 · Extensions Enterprise sous réserve de levée des gaps backend (Audit GET, Workflows, CRM, Flux, Infra)"]
  FE08 --> FE09["FE-09 · Qualification globale, accessibilité WCAG AA, budgets Lighthouse & Recette"]
```

---

## Détail des incréments, prérequis et critères d'acceptation

### Phase `FE-00` — Audit, Cartographie OpenAPI & Baseline *(Terminée & qualifiée)*
- **Livrables :** `FRONTEND-REFACTOR-ROADMAP.md`, `SCREEN-API-MAPPING.md`, `API-GAP-REGISTER.md`, `DESIGN-DECISIONS.md`, `FRONTEND-BASELINE.md` + captures `evidence/before/`.
- **Critères d'acceptation :** 28 maquettes qualifiées (`10 READY`, `11 PARTIAL`, `7 BLOCKED`) face aux 92 opérations OpenAPI ; 25 recommandations Design Review traduites en tâches vérifiables ; suite E2E baseline exécutée (`238/238`).

### Phase `FE-01` — Design System Engineering *(Terminée & qualifiée)*
- **Périmètre :**
  - Tokens CSS unifiés combinant la géométrie *Precision Enterprise* V3 (filets `1px`, rayons `4/6/8/10px`, typographie `Geist` + `Geist Mono` `tabular-nums`, zéro ombre lourde sur cartes statiques) et la palette officielle Trigenys (`#7F2044` Bordeaux, `#55162F` Prune, `#138F8D`/`#0F6F6D` Turquoise, `#251C2A` Encre, `#FCFAFB` Crème).
  - Gestionnaire de préférences d'affichage (`Thème : Système / Clair / Sombre` sans FOUC, `Densité : Confortable / Compact`).
  - Livraison des primitives typées et accessibles dans `apps/web/src/components/ui/` : `Button`, `Input`, `Select`, `Dialog`, `Drawer`, `Tooltip`, `DataTable`, `TreeView`, `Tabs`, `StatusBadge`, `Skeleton`, `EmptyState`, `ErrorState`, `Pagination`, `FilterBar`, `ActivityTimeline`.
- **Critères d'acceptation :** `tsc --noEmit` 0 erreur ; `vite build` vert ; zéro dépendance externe superflue ajoutée (`AGENTS.md`) ; contrastes WCAG 2.1 AA qualifiés par `axe-core` en thème clair et en thème sombre ; page `/login` conforme à `.github/appfactory-visual-qa.json`.

### Phase `FE-02` — Application Shell V3 *(Terminée & qualifiée — `248/248` tests Playwright verts)*
- **Périmètre :**
  - Rail global Niveau 1 (`56px`, `--rail-bg` distinct en Clair et en Sombre) filtré selon les permissions réelles de `GET /me`.
  - Sidebar contextuelle Niveau 2 (`224px`, repliable avec persistance `localStorage` et raccourci `[`) à taxonomie fixe par domaine.
  - Barre supérieure universelle (`48px`) : Fil d'Ariane dynamique (`<nav aria-label="Fil d'Ariane">`), Sélecteur de produit synchronisé à `?product=`, déclencheur de navigation rapide (`Ctrl+K` / `⌘K`), cloche Alertes avec compteur `open` réel vers `/alerts`, préférences d'affichage (Thème & Densité), bouton Inspecteur latéral, et Menu utilisateur (`Déconnexion` avec nettoyage `sessionStorage`).
  - Responsive 3 paliers sans double header : Desktop (`≥ 1024px` Rail + L2), Tablette (`768px–1023px` Rail + tiroir L2 + Topbar unique), Mobile (`< 768px` Topbar compacte avec menu `Compte` + Bottom Tab Bar `56px` `.tab-bar`).
  - Maintien intégral de **Better Auth** (Magic Link + Passkey).
- **Critères d'acceptation :** **100 % des 238 tests Playwright existants restent verts** + nouveaux tests Playwright dédiés qualifiant les primitives `FE-01` et le Shell `FE-02` (thème sombre/clair + `axe-core`, densité, repli sidebar, palette `Ctrl+K`, fil d'Ariane, inspecteur latéral, sélecteur de produit, tablette `820px` et mobile `375px`) + captures `evidence/after/`.

### Phase `FE-03` — Editorial Workspace *(Priorité n°1 suite à FE-02 — Besoins opérationnels Tiffany `#66`)*
- **Périmètre :** Refonte ergonomique progressive sur les composants `FE-01` de :
  1. `Ma journée` & `File / Bibliothèque de production` (`/today`, `/mine`, `/review`, `/scheduled`, `/late`, `/library`, `/imports`) avec `FilterBar` et aperçu rapide dans l'Inspecteur latéral du Shell.
  2. `Éditeur de tâche & Atelier de contenu` (`/tasks/:id`, `/tasks/new`) : navigation structurée en modes (*Rédaction*, *Sources*, *Visuels*, *Assistant IA*, *Commentaires*, *Versions*, *Publication & Validation*) via `<Tabs />` tout en préservant 100 % des formulaires, du brouillon `sessionStorage`, de la concurrence optimiste `version` (`409`), des hashes d'approbation et de la règle des 4 yeux.
  3. `Calendrier éditorial` (`/calendar`) : double vue *Liste mensuelle accessible* + *Grille hebdomadaire complète 7 jours (`Lun–Dim`)* & *Grille mensuelle* (`UX-P1-05`).
  4. `Séries éditoriales` (`/series`), `Kits de marque` (`/brand-kits`), `Comptes sociaux` (`/social-accounts`) et `Rapport éditorial` (`/reports`).

### Phase `FE-04` — Executive Command Center
- **Périmètre :** Vue synthèse `/briefing` alimentée uniquement par les contrats réels (`GET /tasks`, `GET /alerts`, `GET /reports/editorial`, `GET /watch/actions` si admin, `GET /roadmaps` si admin global) avec *Télémétrie honnête* explicite sur les domaines non connectés.

### Phase `FE-05` — Engineering Workspace & Roadmaps
- **Périmètre :** Intégration de `RoadmapsPage` (`PortfolioPlanning`, `EmpiricalPlanning`, `ProjectPlanning` PERT/CPM/Gantt, `RiskForecast`, `ReconciliationPanel`) dans la structure d'onglets et d'inspecteur V3 + vue catalogue produits (`GET /products`).

### Phase `FE-06` — Intelligence Workspace & Rapports de veille
- **Périmètre :** Enrichissement de `WatchPage` (`/watch`) avec `FilterBar` (filtrage par type d'item `tender / prospect / funding…` et statut d'action), `DataTable` responsive empilée sur mobile (`UX-P1-08`) et inspecteur latéral.

### Phase `FE-07` — Organisation, Gouvernance & Administration
- **Périmètre :** Nouvelles vues connectées aux routes admin déjà présentes mais non exposées en UI :
  - `/admin/roles` : table RBAC (`GET /roles`), attribution (`POST /roles`), révocation (`DELETE /roles/{id}`), bouton `Synchroniser l'annuaire Trigenys Auth` (`POST /directory/sync`) et croisement `GET /products/{id}/assignees`.
  - État honnête documenté pour le journal d'audit tant que `GAP-02` (`GET /audit-events`) n'est pas livré côté API.
  - Vue consolidée `/settings` rassemblant Thème/Densité, Préférences d'e-mail (`GET/PATCH /me/notification-preferences`) et raccourcis vers Brand Kits / Comptes sociaux.

### Phase `FE-08` — Extensions Enterprise (conditionnées aux contrats backend)
- Déblocage progressif au fur et à mesure de la livraison et qualification backend des entrées `GAP-02` à `GAP-10` (Journal d'audit `GET /audit-events`, console Workflow staging `/workflows/status|dispatch`, puis éventuels connecteurs externes qualifiés).

### Phase `FE-09` — Qualification globale & Recette
- Audit complet `axe-core` Clair + Sombre sur toutes les routes, revue clavier de bout en bout, validation Visual QA Lighthouse (`LCP ≤ 2,5s`, `CLS ≤ 0,1`, `TBT ≤ 200ms`), recette mobile (`375px`, `390px`) & tablette (`820px`), et validation humaine avant toute promotion vers staging/production.
