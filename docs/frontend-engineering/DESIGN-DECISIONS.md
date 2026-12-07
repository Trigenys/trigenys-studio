# DESIGN DECISIONS — Trigenys Studio V3 Frontend Engineering

**Date :** 7 décembre 2026  
**Branche :** `feat/fe-v3-design-system-shell`  
**Phase :** `FE-00` (Audit & Préparation) → `FE-01` (Design System) → `FE-02` (Application Shell)  
**Références :** `AGENTS.md`, ADR 0001–0019, Issue `#66`, `DESIGN-REVIEW-V3.md`, `DESIGN-SYSTEM-AUDIT.md`, `UX-IMPROVEMENT-BACKLOG.md`, 28 maquettes Google Stitch V3.

---

## 1. Arbitrage chromatique et identité de marque (DD-01)

### Contexte
Les 28 maquettes Google Stitch V3 utilisaient une palette générique `Bleu Nuit (#101828)` + `Bleu Électrique Tailwind (#2563EB)`, effaçant l'identité visuelle historique de Trigenys V4 déjà qualifiée en production (PR `#41`, `apps/web/src/styles.css`).

### Décision
Conformément au mandat Frontend Engineering §5, nous **conservons l'architecture spatiale et géométrique *Precision Enterprise* de Stitch V3** (filets structurels `1px`, hiérarchie par surfaces tonales sans ombres portées lourdes sur les cartes statiques, discipline typographique `Geist` + `Geist Mono` `tabular-nums`, rail global sombre + sidebar contextuelle `224px` + topbar `48px`), tout en **réintroduisant les tokens identitaires officiels Trigenys** :

| Rôle sémantique | Token CSS | Mode Clair (`light`) | Mode Sombre (`dark`) | Contraste mesuré (WCAG 2.1) |
|---|---|---|---|---|
| **Fond canevas (`bg`)** | `--bg` | **Crème** `#FCFAFB` | **Encre profonde** `#140F18` | — |
| **Surface élevée (`surface`)** | `--surface` | `#FFFFFF` | **Encre** `#1E1623` | — |
| **Surface secondaire / Sidebar L2** | `--surface-2` | `#F5F0F3` | `#271D2D` | — |
| **Surface tertiaire / Survol** | `--surface-3` | `#EDE4E9` | `#322639` | — |
| **Rail global Niveau 1 (`56px`)** | `--rail-bg` | **Encre** `#251C2A` | **Encre nuit** `#0E0A11` | Séparation nette avec L2 en Clair **et** en Sombre (`UX-P1-02`) |
| **Texte principal (`text`)** | `--text` | **Encre** `#251C2A` | `#F6EEF2` | `15,8:1` (Clair) / `15,4:1` (Sombre) — **AAA** |
| **Texte secondaire (`muted`)** | `--muted` | `#63535D` | `#B9A8B2` | `6,8:1` (Clair) / `7,4:1` (Sombre) — **AA/AAA** |
| **Filet structurel `1px` (`line`)** | `--line` | `#E6DCE1` | `#382C3E` | Filet architectural `1px` |
| **Bordure de contrôle (`line-strong`)** | `--line-strong` | `#C8B7C0` | `#54445B` | `≥ 3,1:1` (WCAG 1.4.11) |
| **Primaire marque (`accent-strong`)** | `--accent-strong` | **Bordeaux** `#7F2044` | **Bordeaux lumineux** `#A8335E` | Texte `#FFFFFF` : `8,3:1` (Clair) / `5,1:1` (Sombre) — **AA/AAA** |
| **Survol primaire (`accent-hover`)** | `--accent-hover` | **Prune** `#55162F` | `#C03E6E` | Texte `#FFFFFF` : `12,1:1` (Clair) |
| **Accent texte / lien (`accent`)** | `--accent` | **Bordeaux** `#7F2044` | **Rose marque** `#E9A6BA` | `8,1:1` (Clair) / `8,6:1` (Sombre) — **AAA** |
| **Succès / Validé (`success`)** | `--success` | **Turquoise AA** `#0F6F6D` *(dérivé de `#138F8D` pour contraste texte AA)* | **Turquoise clair** `#5FD3CF` | `5,8:1` (Clair) / `9,8:1` (Sombre) — **AA/AAA** |
| **Avertissement (`warn`)** | `--warn` | `#854D0E` | `#FBBF24` | `6,5:1` (Clair) / `10,4:1` (Sombre) — **AA/AAA** |
| **Danger / Bloquant (`danger`)** | `--danger` | `#B83232` | `#F58787` | `5,6:1` (Clair) / `7,2:1` (Sombre) — **AA/AAA** |

> **Note sur le Turquoise `#138F8D` :** Le token `--brand-turquoise: #138F8D` est exposé pour les jauges graphiques, indicateurs visuels et bordures (`3,9:1` sur blanc, conforme WCAG 1.4.11 `≥ 3:1` pour éléments graphiques), tandis que le texte sémantique de succès utilise `--success: #0F6F6D` en thème clair afin de garantir le seuil WCAG 1.4.3 (`≥ 4,5:1`, déjà éprouvé dans `LESSON-STUDIO-2026-009`).

---

## 2. Géométrie, densité et suppression du stroboscope de thème (DD-02)

1. **Échelle de rayons Precision Enterprise :**
   - `--r-xs: 4px` (badges, tags inline, pastilles numériques, indicateurs de code).
   - `--r-sm: 6px` (swatches, petits contrôles, boutons compacts).
   - `--r-md: 8px` (boutons standards, champs de saisie, cartes structurelles).
   - `--r-lg: 10px` (modales `<dialog>`, tiroirs inspecteurs, menus flottants).
   - *Rétrocompatibilité CSS :* Les classes existantes (`.card`, `.btn`, `.chip`, `.task-list`, `.kit-card`) sont conservées et réalignées sur ces tokens sans casser aucun sélecteur des 22 fichiers de tests Playwright existants.
2. **Gouvernance unique du thème (`Système | Clair | Sombre`) :**
   - Résolution de `UX-P1-02` : **aucune route ne force le mode sombre**.
   - Le thème suit `prefers-color-scheme` par défaut, avec surcharge utilisateur facultative persistée dans `localStorage` (`studio:theme` ∈ `system | light | dark`) appliquée sur `document.documentElement.dataset.theme` et `<meta name="color-scheme">` dès le chargement pour éliminer tout flash (FOUC).
3. **Densité d'affichage (`Confortable | Compact`) :**
   - Persistée dans `localStorage` (`studio:density` ∈ `comfortable | compact`) et reflétée par `data-density` sur `<html>`, ajustant les espacements de listes, tables et cartes tout en préservant des cibles tactiles `≥ 44px` sur mobile (`pointer: coarse` / `< 768px`).

---

## 3. Authentification, RBAC et règles métier serveur (DD-03)

Conformément aux règles strictes du mandat (§3, §4, §6, §7) :
1. **Maintien intégral de Better Auth (`UX-P0-03`) :** L'écran `/login` conserve le flux réel sans mot de passe (**Magic Link + Passkey** via `authClient`) ainsi que le lien de vérification Visual QA `a[href='/today']`. Aucun champ mot de passe fictif de la maquette `24` n'est introduit, et le thème sombre/clair est intégralement supporté sur `/login`.
2. **Autorité absolue du backend sur le RBAC et le pipeline (`UX-P0-01`) :**
   - `GET /me` demeure l'unique source de vérité de session et de `grants`.
   - Aucune recommandation UX n'est transformée en règle métier client contournant l'API : les transitions de tâche continuent de lire exclusivement `task.allowedTransitions`, la concurrence optimiste (`version` → `409`) est préservée, et la règle des **quatre yeux** (`isAuthor` désactivant `Approuver` et `Rejeter` avec message explicatif + présence systématique du couple `Approuver` / `Rejeter` sur `TaskPage`) reste intacte.
3. **Visibilité conditionnée par les permissions réelles dans le Shell :**
   - Les entrées réservées aux administrateurs (`Veille /watch`, `Kits de marque` en édition, `Comptes sociaux /social-accounts`, `Rôles`) et aux administrateurs globaux (`Roadmaps /roadmaps`, `productId === null`) ne sont exposées en navigation principale/secondaire que si `me.grants` le permet.
   - Les écrans Stitch V3 relevant de contrats backend inexistants (`BLOCKED` : CRM, Finance Flux, Infra Cluster, AI Control Plane global, Dossiers R&D, Explorateur Git) **ne sont pas exposés comme de fausses pages peuplées de mocks en production** : ils sont consignés dans `API-GAP-REGISTER.md` pour les phases `FE-07` / `FE-08`.

---

## 4. Architecture de l'Application Shell V3 & Compatibilité Non-Régressive (DD-04)

Afin d'implémenter l'architecture à deux niveaux de Stitch V3 (`FE-02`) **sans aucune régression sur les 238 tests E2E Playwright existants** (clavier, `Skip link → #main`, sélecteurs ARIA `Navigation principale`, `Compte` / `Réglages` mobile, bottom `tab-bar` mobile `< 768px`) :

1. **Ordre DOM et Navigation Clavier :**
   - Le lien d'évitement `Aller au contenu` (`href="#main"`) reste le **premier arrêt `Tab`** de la page et déplace le focus sur `<main id="main" tabIndex={-1}>`.
   - Toute la chrome du Shell (Rail global `56px`, Sidebar contextuelle Niveau 2 `224px` repliable, Topbar `48px` avec Fil d'Ariane, Sélecteur de produit, Command Palette `⌘K`, Alertes, Préférences d'affichage et Menu Utilisateur) est placée **avant `<main id="main">`** (et le tiroir Inspecteur latéral `<aside>` / `<dialog>` après `<main>`), garantissant que la séquence `Tab → Enter (Aller au contenu) → Tab` atterrit immédiatement sur la première action métier de la page courante (test `dashboard.spec.ts` ligne 87).
2. **Paliers Responsive à 3 niveaux (`UX-P0-02`) :**
   - **Desktop (`≥ 1024px`) :** Rail global `56px` (`aria-label="Domaines"`) + Sidebar contextuelle `224px` repliable (`Navigation principale` avec les sections métier autorisées) + Topbar `48px` + zone principale fluide + Inspecteur latéral contextuel (`360px`, ouvrable à la demande).
   - **Tablette (`768px – 1023px`) :** Rail global `56px` maintenu visible + Sidebar contextuelle repliable en panneau/tiroir + **une seule** Topbar `48px` (zéro double header).
   - **Mobile (`< 768px`) :** **Une seule** barre supérieure compacte (marque + accès rapide + menu `Compte` `<details class="account-menu">` exposant `nav[aria-label="Réglages"]` et `Se déconnecter`) + **Bottom Tab Bar fixe (`56px`, `.tab-bar`, `nav[aria-label="Navigation principale"]`)** à 5 entrées principales avec badge d'alertes ouvertes.
3. **Primitives Modern Web (`modern-web-guidance`) :**
   - **Modales (`Dialog`) & Palette de commandes (`⌘K`) :** Élément natif `<dialog>` ouvert par `showModal()` (sans `role="dialog"` ni `aria-modal` redondants), `overscroll-behavior: contain` sur `dialog:modal` et `dialog::backdrop` (sans `overflow: hidden` sur `body`), fermeture native `Esc` et clic extérieur géométrique (`getBoundingClientRect`).
   - **Tiroirs (`Drawer` / Inspecteur latéral) :** `<dialog>` modal sur mobile/tablette et panneau latéral non-bloquant avec bouton de fermeture explicite sur desktop.
   - **Onglets (`Tabs`) :** Attributs `role="tablist"` / `role="tab"` / `role="tabpanel"`, navigation clavier par flèches Gauche/Droite/Début/Fin, indicateur visuel souligné (`border-block-end` compatible `forced-colors`), et règle CSS globale `[hidden] { display: none !important; }` éliminant définitivement le bogue d'empilement relevé sur les maquettes Stitch `08`, `12` et `16`.
   - **Tableaux (`DataTable`) :** Conteneur `.table-wrap` focalisable (`tabIndex={0}`, `role="region"`, `aria-label`) avec en-têtes `thead` `position: sticky` et tri progressif accessible.

---

## 5. Traduction des 25 recommandations de la Design Review en tâches d'ingénierie vérifiables

| ID Backlog Review | Sévérité | Traduction en tâche d'ingénierie Frontend (sans invention de règle métier) | Phase cible | Vérification (Proof of Done) |
|---|---|---|---|---|
| `UX-P0-01` | P0 | Conserver l'interdiction client/serveur d'auto-approbation (`isAuthor`), afficher systématiquement `Approuver` + `Rejeter` avec motif sur `TaskPage`, et ne jamais exposer d'approbation 1-clic aveugle en liste. | FE-02 / FE-03 | Tests Playwright approbation/rejet (`dashboard.spec.ts`, `editorial.spec.ts`) verts. |
| `UX-P0-02` | P0 | Implémenter le Shell responsive 3 paliers (Desktop Rail+L2 / Tablette Rail+Topbar unique / Mobile Topbar unique + Bottom Tab Bar `56px`). | FE-02 | `responsive.spec.ts` (375px + 1280px) + test tablette 820px sans double header ni overflow. |
| `UX-P0-03` | P0 | Conserver `/login` Better Auth sans mot de passe (Magic Link + Passkey), stylé en Design System V3 bithème Clair/Sombre. | FE-01 / FE-02 | `accessibility.spec.ts` `/login` + conformité `.github/appfactory-visual-qa.json`. |
| `UX-P1-01` | P1 | Construire `<AppShell />` unique : Rail `56px` stable, Sidebar L2 `224px` repliable à taxonomie stable par domaine, Topbar `48px` constante (Fil d'Ariane, Produit, `⌘K`, Alertes, Affichage, Profil). | FE-02 | Tests E2E du Shell V3 (repli L2, `⌘K`, fil d'Ariane, cloche alertes, sélecteur produit). |
| `UX-P1-02` | P1 | Gouverner le thème (`system / light / dark`) globalement via `localStorage` + `<meta name="color-scheme">` + token `--rail-bg` distinct en Dark Mode. | FE-01 | Test E2E bascule thème Clair/Sombre/Système + audit contraste `axe-core` en mode sombre. |
| `UX-P1-03` | P1 | Réintroduire la palette Trigenys (`#7F2044`, `#55162F`, `#138F8D`/`#0F6F6D`, `#251C2A`, `#FCFAFB`) et bannir toute scorie `V2` ou texte de prompt. | FE-01 | Vérification CSS tokens + 0 occurrence `V2` / prompt leak dans `apps/web/src`. |
| `UX-P1-04` | P1 | Créer la primitive `<Tabs />` accessible (clavier flèches, soulignement `forced-colors`, `[hidden] { display: none !important }`). | FE-01 | Test composant/E2E navigation clavier onglets et masquage strict des panneaux inactifs. |
| `UX-P1-05` | P1 | Enrichir `/calendar` (FE-03) avec bascule vue Liste accessible / Grille 7 jours complète (`Lun–Dim`) + navigation mois/semaine connectée à `GET /calendar`. | FE-03 | `publishing.spec.ts` + test vue grille 7 jours sans jour manquant. |
| `UX-P1-06` | P1 | Exposer en FE-07 la gestion des rôles (`GET/POST/DELETE /roles`, `POST /directory/sync`) et documenter l'écart `GET /audit-events` dans `API-GAP-REGISTER.md`. | FE-07 | Page Rôles admin connectée aux 4 routes existantes ; gap `GAP-02` enregistré. |
| `UX-P1-07` | P1 | Intégrer les préférences d'affichage (Thème, Densité) dans le Shell (FE-02) et relier les préférences e-mail (`GET/PATCH /me/notification-preferences`) sans inputs libres non sauvegardés. | FE-02 / FE-07 | Persistance `localStorage` Thème/Densité + `alerts.spec.ts` préférences e-mail vert. |
| `UX-P1-08` | P1 | Créer `<DataTable />` responsive (`.table-wrap` scrollable clavier `tabIndex={0}` + adaptation mobile) et garantir des cibles tactiles confortables sur mobile. | FE-01 | 0 débordement horizontal sur `375px` (`responsive.spec.ts`) + `axe-core` vert. |
| `UX-P1-09` | P1 | Fournir les primitives d'états `Skeleton`, `EmptyState`, `ErrorState` (RFC 9457 `Problem` + `Réessayer`), et respecter la Télémétrie honnête (aucun faux chiffre). | FE-01 | `States.tsx` enrichi et rétrocompatible ; `reporting.spec.ts` (aucune mesure simulée) vert. |
| `UX-P2-01` | P2 | Fournir `<FilterBar />` réutilisable (recherche + filtres à facettes + compteur + slot CTA). | FE-01 / FE-03 | Utilisable dès FE-01 et branché progressivement sur les vues éditoriales en FE-03. |
| `UX-P2-02` | P2 | Améliorer l'ergonomie de `VersionEditor` / `TaskPage` par canal avec garde explicite d'invalidation d'approbation existante. | FE-03 | `editorial.spec.ts` vert + indication claire du canal et de l'état gelé. |
| `UX-P2-03` | P2 | Valoriser `/watch` (`WatchPage`) dans l'espace Intelligence avec filtres par type/statut d'action sans carte SVG trompeuse non alimentée. | FE-06 | `watch.spec.ts` vert + filtrage local des sections/actions de veille. |
| `UX-P2-04` | P2 | Conserver et polir les visualisations graduées existantes (`PlanningVisuals`, `EmpiricalVisuals`, `RiskForecast`) avec légendes et axes explicites. | FE-05 | `project-planning.spec.ts`, `empirical-visuals.spec.ts`, `planning-risk.spec.ts` verts. |
| `UX-P2-05` | P2 | Documenter les besoins CRM/Opportunités dans `API-GAP-REGISTER.md` (`GAP-05`) sans créer de faux écran CRM en production. | FE-00 / FE-08 | Entrée complète dans `API-GAP-REGISTER.md`. |
| `UX-P2-06` | P2 | Garantir un contraste WCAG 2.1 AA (`≥ 4,5:1`) sur tous les textes et séparateurs en Clair **et** en Sombre, et supprimer les ombres lourdes sur cartes statiques. | FE-01 | Suite `accessibility.spec.ts` (`axe-core` WCAG 2.1 A/AA) verte en Clair et en Sombre. |
| `UX-P2-07` | P2 | Fournir `<TreeView />` accessible (WAI-ARIA tree / disclosure clavier) et garder toutes les listes/séries interactives. | FE-01 / FE-03 | Composant `<TreeView />` livré en FE-01 ; `editorial-series.spec.ts` vert. |
| `UX-P2-08` | P2 | Distinguer clairement dans `Assistant.tsx` et `<ActivityTimeline />` les propositions IA (`aiAssisted`) des validations humaines. | FE-01 / FE-03 | `assistant.spec.ts` vert + badge `assistée` explicite. |
| `UX-P2-09` | P2 | Isoler strictement les fixtures de test dans `apps/web/e2e/api-mock.ts` ; zéro donnée fictive dans `apps/web/src/`. | FE-00..09 | `grep` de vérification : aucune fixture mockée dans `apps/web/src/`. |
| `UX-P3-01` | P3 | Structurer l'espace de rédaction `TaskPage` pour garder les actions d'édition alignées avec la zone de saisie. | FE-03 | Vérification visuelle desktop/mobile sur `/tasks/:id`. |
| `UX-P3-02` | P3 | Documenter le contrat manquant d'explorateur de preuves Git (`GAP-08`) pour `FE-08`. | FE-00 / FE-08 | Entrée complète dans `API-GAP-REGISTER.md`. |
| `UX-P3-03` | P3 | Intégrer le raccourci clavier global `Ctrl+K` / `⌘K` (ouverture de la palette de navigation rapide du Shell) et `[` (repli sidebar hors champs de saisie). | FE-02 | Test Playwright ouverture/navigation/fermeture `Ctrl+K` au clavier. |
| `UX-P3-04` | P3 | Généraliser `<Breadcrumb />` sémantique (`<nav aria-label="Fil d'Ariane">`) dans la Topbar du Shell V3. | FE-02 | Vérification ARIA et navigation fil d'Ariane sur toutes les routes actives. |
