# PASSATION — Trigenys Studio

Journal de passation en ajout seul. Chaque session ajoute une entrée datée à la fin ; une info devenue fausse est corrigée par une nouvelle entrée.

## 2026-11-05 15:23 — Conception architecture + démarrage incréments 0–1

**État**
- Repo cloné dans `Documents\Projets\trigenys-studio`, branche `feat/foundation-architecture` créée depuis `main` (e302933).
- Architecture cible conçue et consignée dans `docs/architecture/target-architecture-draft.md` : web React/Vite (existant) + Compose Multiplatform Android/iOS ; Worker Cloudflare `trigenys-studio-api` (Hono + Drizzle) → Neon via Hyperdrive (provisionnement AppFactory `POST /infrastructure/neon`, bail OIDC CI) ; monorepo `apps/web`, `apps/mobile`, `services/api`, `packages/contracts` ; Better Auth, RBAC déclaratif, audit append-only, OpenAPI → clients TS/Kotlin.
- Backlog : issues #1–#12 + #15 ouvertes, aucune PR. Plan de livraison en 13 incréments dans le brouillon d'architecture.
- Projects GitHub doublons : #24 (13 items, canonique) et #25 (7 items dont #13 Done absent de #24).

**Décisions / verrous**
- Pas de PWA ni Expo : natif via Compose Multiplatform (stable iOS depuis 1.8).
- Neon plutôt que Supabase (choix du commanditaire).
- Contributions amont à ouvrir (U1–U8, voir brouillon) ; `reusable-release.yml` supporte déjà le mode manifest (U7 non nécessaire).
- Prérequis externes non bloquants avant l'incrément 2 : Neon project id, compte Cloudflare ; inc. 7 : Apple Developer ; vérifier l'accès API Buffer tôt.

**Prochaine étape**
1. #15 : ajouter #13 au Project #24 (Done), fermer #25 (pas de suppression), vérifier le lien repo.
2. #1 : `docs/discovery.md`.
3. #2a : ADR 0001–0004 dans `docs/adr/`, `git mv` du web vers `apps/web` (CI verte), `.github/appfactory-impact.json` + workflow impact-aware, Release Please manifest.
4. PR sur `main`, puis issues amont U1/U2.

## 2026-11-05 15:34 — PR fondation ouverte, issues amont U1/U2

- PR #17 `feat/foundation-architecture` → `main` ouverte avec section RAIDER review ; CI verte (impact / analyze, web, release-config, ci-summary ; project automation OK).
- Issues amont ouvertes dans `Trigenys/appfactory` : #185 (U1, cible Neon `APPFACTORY_NEON_TARGETS`, bloquante incrément 2) et #186 (U2, `targetPath` monorepo, non bloquante).
- Reste côté propriétaire : merger #17 ; fermer le Project doublon #25 (`gh auth refresh -s project` ou UI) → clôture #15 ; traiter #185 côté serveur (projectId/branchId Neon à renseigner).
- Prochain incrément (2) : `services/api` Worker Hono + Drizzle, contrat OpenAPI dans `packages/contracts`, spike connexion Hyperdrive/Better Auth. Pré-requis : #185 appliqué, compte Cloudflare.

## 2026-11-05 15:47 — Incrément 2 : socle API Worker + contrat OpenAPI (PR #19)

- PR #17 (fondation) mergée en squash sur `main`. Branche `feat/api-foundation` → PR #19.
- `services/api` : Hono + zod-openapi, `/health` (`deep=true` ping DB via Hyperdrive), `/openapi.json`, problem documents RFC 9457, client Drizzle/postgres.js par requête, contrats d'intégration (publisher/cms/metrics/llm) + mocks déterministes, `INTEGRATION_<X>_MODE` (live sans adaptateur = erreur explicite). 8 tests vitest.
- `packages/contracts` : `openapi.json` commité, `schema.d.ts` généré, client openapi-fetch ; scripts `openapi:check` (api) et `check` (contracts) vérifient la dérive dans les deux sens.
- CI : surfaces `api`, `contracts`, `workspace` ; gates typecheck/test/drift/dry-run. Release Please : composants `api` (bump `src/version.ts`) et `contracts`.
- Décisions : vitest en runtime Node (pas vitest-pool-workers) tant que les routes n'exigent pas de bindings ; `postgres` 3.x (drizzle 0.45 peer >=3) ; types workers v5 (plus d'entrée datée).
- Bloqué pour déployer : appfactory#185 (cible Neon, id Hyperdrive), compte Cloudflare, domaine API. Première migration sous bail OIDC à faire dès que #185 est appliqué.
- Suite (incrément 3, #3) : Better Auth (passkeys + magic link, bearer mobile) sur tables Neon, RBAC `role_assignment`, `audit_event` append-only, tests 401/403 par route. Spike compat Better Auth / postgres.js / Workers à faire en premier.

## 2026-11-05 16:09 — Incrément 3 : Better Auth, RBAC, audit (PR #22)

- Branche `feat/auth-rbac`, commit `5791e01`, PR #22 → `main` (Closes #3). Non mergée.
- Livré : Better Auth (magic link, passkey, bearer) sous `/api/auth/*`, migrations Drizzle 0000/0001
  (trigger append-only sur `audit_event`), RBAC admin/operator/reviewer + `authorize()`, routes `/me`
  et `/roles`, contrat OpenAPI + client régénérés, harnais PGlite (24 tests verts), `erasableSyntaxOnly`,
  LESSON-STUDIO-2026-002.
- Prochaine étape : vérifier la CI de #22, merger, puis incrément 4 (schéma pipeline de contenu,
  machine à états, routes `content` branchées sur `content.publish`).
- Toujours côté propriétaire : appfactory#185 (cible Neon), compte Cloudflare, Project #25 en double.

## 2026-11-05 16:36 — Incrément 4 : pipeline de contenu (PR #23)

- Branche `feat/pipeline`, PR #23 (Closes #5), en attente de CI/merge.
- Migration 0002 : product, task, content_version, comment, approval, task_transition, idempotency_key.
- `src/pipeline/definition.ts` (états/transitions/gardes déclaratifs) + `engine.ts` (snapshot, gardes, applyTransition sous FOR UPDATE).
- Approbation liée à content_hash + asset_set_hash (placeholder sha256('[]') jusqu'aux visuels) ; quatre yeux ; nouvelle version → `preparing`.
- `src/idempotency.ts` : Idempotency-Key par acteur, 422 si réutilisée avec un autre payload.
- Preuve : vitest 38/38, typechecks, openapi:check, contracts check, wrangler dry-run.
- Prochain : incrément 5 (shell web « Ma journée ») après merge. Blocages owner inchangés : appfactory#185 (Neon), compte Cloudflare, Project #25 doublon.
- Piège harness : les heredocs bash avec certaines quotes échouent (« unexpected EOF ») → écrire les fichiers via Write/Edit ou python.

## 2026-11-05 17:00 — Incrément 5 : shell web « Ma journée » (PR #24)

- **État** : PR #24 (`feat/web-shell` → `main`, Closes #4) ouverte, en attente de « ok » pour merge. Typecheck, build web, API 38/38, Playwright 14/14 (desktop + Pixel 7).
- **Livré** : react-router (URL = vue/produit/q), React Query, `views.ts` pur (Aujourd'hui / À valider / Programmées / En retard, recherche sans accents), Login magic link + passkey, page tâche (transitions, approbation), états vide/chargement/erreur, a11y clavier, Vite proxy API → :8787 (bypass HTML), CI gate `web` installe Chromium. ADR 0005.
- **Leçons** : (1) port 5173 occupé par un autre projet sur cette machine → Playwright/Vite sur 5190 strict ; (2) un `page.route` Playwright intercepte aussi la navigation de document (`/tasks/<id>` recevait le JSON) → `route.continue()` si `resourceType === "document"` ; (3) better-auth doit être à la même version dans api et web (1.7.18) sinon copies imbriquées.
- **Verrous inchangés** : appfactory#185 (cible Neon), compte Cloudflare, Project #25 doublon (issue #15).
- **Prochaine étape** : après merge, incrément 6 = prochaine issue P0 du backlog (`gh issue list --label P0`), probablement le flux éditorial côté web (création de tâche, versions, commentaires) ou le mobile Compose Multiplatform.

## 2026-11-05 17:24 — Incrément 6 : flux éditorial web (PR #26)

- Issue #25 livrée sur `feat/web-editorial` : `/tasks/new`, édition des métadonnées (version optimiste, 409 + « Recharger »), versions de contenu avec historique replié, commentaires, motif sur « À corriger » / « Échec », historique des transitions.
- Contrat : `ContentVersion` et `Approval` ne sont plus nullables (`z.union([Schema, z.null()])` dans `TaskDetail`) ; OpenAPI et `schema.d.ts` régénérés.
- Preuve : typecheck OK, build web OK, API 38/38, Playwright 28/28 (desktop + Pixel 7).
- Leçons : (1) `.nullable()` sur un schéma `.openapi("Nom")` rend le composant lui-même nullable → union explicite à l'usage ; (2) un `<details>` replié rend ses enfants (locators stricts en doublon, requêtes inutiles) → rendu paresseux à l'ouverture ; (3) les routes Playwright interceptent aussi les navigations document → `route.continue()` quand `resourceType() === "document"`.
- Suite : merge de #26 puis incrément 7 (client mobile Compose Multiplatform ou #12 release). Bloqueurs côté propriétaire inchangés : Neon (appfactory#185), compte Cloudflare, Project en doublon (#15).

## 2026-11-05 17:53 — Incrément 7 en cours : socle mobile KMP (issue #27)

- État : `apps/mobile/` écrit (Gradle 9.6.0 sans wrapper, AGP 9.4.0, Kotlin 2.4.20, CMP 1.12.2, material3 1.9.0, ktor 3.6.1, compileSdk/targetSdk 36, minSdk 26) : `shared` (DTO miroir du contrat, client ktor + Idempotency-Key, TokenStore, MagicLink, vues/tri identiques à `apps/web/src/views.ts`, AppModel StateFlow, écrans SignIn/Day/Task) + `androidApp` (MainActivity, App Link sur `/api/auth/magic-link/verify`, jeton en SharedPreferences, test Roborazzi `DayScreenScreenshotTest`). CI : surface `mobile` → gates `mobile-android` (ubuntu) et `mobile-ios` (macOS, link framework) ; `ci-summary` étendu.
- Vérification locale : image Docker `ghcr.io/cirruslabs/android-sdk:36` (JDK 21, licences acceptées ; `platforms;android-37` n'existe pas en tant que tel → compileSdk 36), distribution Gradle montée depuis `~/.gradle/dist/gradle-9.6.0`, cache dans le volume `studio-gradle-cache`. Premier run en cours : `:shared:testAndroidHostTest :androidApp:testDebugUnitTest :androidApp:assembleDebug`.
- Suite : corriger ce que le build remonte, branche `feat/mobile-foundation`, commit technique (sans mention d'IA, sans trailer), PR avec section RAIDER review, CI (y compris job macOS), puis nouvelle entrée ici avec le numéro de PR.

## 2026-11-05 18:46 — Incrément 7 livré : PR #28 (socle mobile KMP, issue #27)

- PR https://github.com/Trigenys/trigenys-studio/pull/28 sur `feat/mobile-foundation`, CI verte : `mobile-android` (tests communs 13/13 + Roborazzi 1/1 + APK, 4m36) et `mobile-ios` (link framework simulateur, 5m59) ; surfaces web/api/contracts inchangées et vertes.
- Correctifs du premier build : compileSdk 37.2 via `compileSdk { version = release(37) { minorApiLevel = 2 } }` (AndroidX récent exige ≥ 37 ; seules versions mineures 37.x publiées) ; bloc `android {}` du plugin KMP (Gradle 9.6 traite les dépréciations de script en erreurs) ; artefacts Compose explicites au catalogue ; `Month.ordinal + 1` (kotlinx-datetime 0.8) ; `PrimaryTabRow` ; `headersOf(pairs)` ; `createComposeRule` v2 ; kotlinx-datetime au classpath de test d'`androidApp`.
- Vérification locale : image dérivée `studio-android-sdk:37.2` (Dockerfile dans le scratchpad : `FROM ghcr.io/cirruslabs/android-sdk:36` + `sdkmanager --install "platforms;android-37.2"`), Gradle monté depuis `~/.gradle/dist/gradle-9.6.0`, volume `studio-gradle-cache` ; run ≈ 6–7 min à cache chaud.
- Suite : à l'« ok » du propriétaire, squash-merge #28 puis incrément suivant (#12 release / projet Xcode selon disponibilité macOS). Bloqueurs côté propriétaire inchangés : Neon (appfactory#185), compte Cloudflare, Project en doublon (#15).

## 2026-11-05 19:10 — Incrément 8 livré : PR #29 (release readiness, issue #12)

- Branche `feat/release-readiness` → PR #29 (Closes #12). Vérifié en local : tsc web, `vite build`, Playwright 36/36 (18 scénarios × desktop + Pixel 7), contrôle Release Please (4 packages), YAML/JSON parsés. CI de la PR en cours au moment de l'écriture (gates `web`, `visual-qa`, `release-config`, `mobile-android`, `mobile-ios`).
- Contenu : gate `visual-qa` (registry `reusable-visual-qa.yml@8847e4888fc4021060f06ba29f0cf94677ed2d7d`, config `.github/appfactory-visual-qa.json`, route `/login`, CTA lien interne `/today` ajouté à la page de connexion) ; axe dans Playwright (`apps/web/e2e/accessibility.spec.ts`) qui a révélé un défaut de contraste sur `.btn-primary` → `--accent-strong: #4f46e5` ; scénario e2e « rejeter » ; composant Release Please `mobile` (`versionName` annoté) ; `docs/operations.md` ; `services/api/.dev.vars.example` + `.dev.vars` ignoré ; LESSON-STUDIO-2026-003/-004 ; favicon SVG (évite un 404 console sur la gate Visual QA).
- Verrous inchangés (propriétaire) : appfactory#185 (Neon/Hyperdrive), compte Cloudflare, Project doublon #15, `APPFACTORY_RELEASE_TOKEN`. Aucun déploiement activé.
- Écart documenté : Visual QA épinglé sur `8847e48…`, impact/release toujours sur `0523510a…` (le runner n'existe pas à l'ancien SHA) ; aligner à la prochaine revue du registry.
- Suite : si la gate `visual-qa` échoue en CI (console, Lighthouse), corriger sur la même branche ; à l'« ok » du propriétaire, squash-merge #29 puis incrément suivant (projet Xcode / composant release iOS, ou intégrations réelles selon disponibilité des prérequis).

## 2026-11-05 19:57 — Incrément 9 livré : PR #31 (dossier éditorial et assistant)

- Branche `feat/editorial-assistant`, commit 363e2e6, PR https://github.com/Trigenys/trigenys-studio/pull/31 (Closes #6). CI en cours à l'écriture de cette entrée.
- Livré : `task_source` + `ai_interaction` (migration 0003), routes `dossier.ts` (sources, assistant, accept, dismiss), adaptateur `integrations/anthropic/llm.ts` (mock par défaut, `live` = secret Worker `ANTHROPIC_API_KEY`, `LLM_MODEL` facultatif), web `Dossier.tsx` / `Assistant.tsx` / `diff.ts`, ADR 0006.
- Preuves : API 51/51, dry-run ok, contracts/openapi check ok, web typecheck+build ok, Playwright 44/44.
- Leçon : Playwright `getByLabel` matche par sous-chaîne et compte les sections `aria-labelledby` ("Action" ↔ section "Actions", "Titre" ↔ "Titre de la source"). Les libellés de formulaire doivent rester uniques sur une page : assistant → "Intervention" / "Destination", source → "Nom de la source". Le message « Contenu gelé » est affiché à tous les rôles.
- Reste : après merge, incrément suivant du backlog (vérifier les issues ouvertes) ; suivi noté : aligner impact/release sur le SHA registry 8847e488 après relecture du diff.

## 2026-11-05 20:22 — Incrément 10 démarré : #7 imports CMS Insight + radar Editorial OS

- PR #31 mergée (0b45755). Branche `feat/imports-cms-radar`.
- Discovery (lecture gh) : Insight = `POST {INSIGHT_BASE_URL}/api/editorial-os` body `{operation:"list-posts", locale, status, publishedAfter, sort:"-updatedAt", page, limit≤100}`, Bearer `INSIGHT_PUBLISHING_TOKEN`, docs `PostSummary{id,slug,title,excerpt,status,heroImage,updatedAt,publishedAt,translationPresent}` ; pas de webhook. Editorial OS = `GET {EDITORIAL_OS_BASE_URL}/api/operator/runs?topic_decision=PROPOSE&updated_after=&limit≤100`, Bearer `EDITORIAL_OS_TOKEN`, `OperatorRunSummary{id,topic_title,topic_proposed_angle,topic_proposed_format,topic_sources[],topic_composite_score,vertical_key,created_at,updated_at}`.
- Design : table `import_item(origin cms|radar, external_ref UNIQUE par origine, title, url, summary, payload jsonb, observed_at, status new|linked|ignored, task_id)` ; `POST /imports/sync` (upsert, jamais de reset du statut), `GET /imports`, `POST /imports/{id}/task` (tâche + sources origin cms/radar), `POST /imports/{id}/ignore` ; adaptateurs `Radar`/`Cms` live derrière secrets, mock par défaut ; web page « Entrées ». Lecture seule côté CMS (droits respectés).

## 2026-11-05 20:37 — Incrément 10 livré : PR imports CMS Insight + radar Editorial OS

- API : `import_item` (migration `0004_imports`), routes `/imports` (list, sync, get, task, ignore), adaptateurs `InsightCms` et `EditorialOsRadar` (`fetch` injectable, `UpstreamError` → 502), `MockRadar`, mode `INTEGRATION_RADAR_MODE`. Tests : 64 API verts, adaptateurs testés sans réseau.
- Web : page « Entrées » (`/imports`), lien depuis Ma journée, hooks `useImports/useSyncImports/useLinkImport/useIgnoreImport`, mock e2e étendu, 48 Playwright verts.
- ADR 0007. Leçon : un `ul` imbriqué dans une carte fait compter ses `li` par `getByRole("listitem")` → cibler `list.locator("> li")`.
- Reste : locale EN du CMS et synchronisation planifiée (hors périmètre #7).

## 2026-11-05 20:44 — PR #32 : CI web rouge, locators e2e corrigés

- Cause : `getByRole("status")` ambigu sur mobile (rapport de synchro + état vide encore monté) et `getByLabel("Produit")` qui attrape la nav du tableau de bord pendant la transition. Correction : `filter({ hasText })` et `getByRole("combobox", { name })`. Leçon : viser le rôle précis dès qu'un libellé est partagé entre une nav et un champ.
- Dépôt GitHub = `Trigenys/trigenys-studio` (pas EagleFox31) : les logs de job se lisent via `gh api --allow-escape-sequences repos/Trigenys/trigenys-studio/actions/jobs/<id>/logs`.
- Suite : merge #32 dès CI verte, puis incrément 11 = #8 (pipeline visuel et brand kits).

## 2026-11-05 20:51 — Incrément 11 (#8) : plan architecte reçu, implémentation démarre

- PR #32 : fix e2e poussé (commit test(web)), CI en cours ; merge squash dès verte. Branche de travail `feat/visuals-brand-kits` créée depuis le tip de #32 (à rebaser sur main après le squash : `git rebase --onto origin/main feat/imports-cms-radar`).
- Plan retenu : moteur SVG déterministe `svg@1` (Adapt de la route OG satori de Trigenys-Insight, sans wasm), interface `VisualRenderer` ; `MediaStore` (R2 `VISUALS` en live, mémoire en test, `INTEGRATION_MEDIA_MODE`) ; tables `visual_format` (seed 4 formats, migration custom), `brand_kit` (versionné, un seul approved par produit, logo hashé, kit_hash), `visual_asset` (dédup content_hash actif, variantes, discard logique) ; `assetSetHashOf` réel (jeu vide = sha256("[]") conservé) ; routes `/visual-formats`, `/products/{id}/brand-kits`, `/brand-kits/{id}/approve|logo`, `/tasks/{id}/visuals`, `/visuals/{id}/file` ; web : page BrandKits (admin) + section Visuels sur TaskPage ; ADR 0008.
- Ordre : schéma/migrations → renderer+canonical → MediaStore/registry/harness → engine → routes+tests → contrats → web+e2e → ADR/PR.

## 2026-11-05 22:25 — Incrément 11 (#8) implémenté : visuels et kits de marque, vérification en cours

- API : migrations `0005_visuals` (visual_format, brand_kit, visual_asset) + `0006_seed_visual_formats` (article, linkedin, instagram, story) ; `visuals/canonical.ts`, `visuals/svg-renderer.ts` (`svg@1` déterministe), `visuals/brand-kit.ts` (logo ≤ 256 Ko, signature SVG/PNG, `kit_hash`) ; `MediaStore` (`MemoryMediaStore` en mock/tests, `R2MediaStore` sur binding `VISUALS`, `INTEGRATION_MEDIA_MODE`) ; routes `brand-kits.ts` (formats, kits, approve, logo) et `visuals.ts` (render, list, discard, file) ; `assetSetHashOf` réel (jeu vide = sha256("[]")). Tests API 91/91.
- Pièges rencontrés : jsonb réordonne les clés → comparer via `stableStringify` pour l'idempotence des formats ; la variante alimente le schéma de couleurs → la dédup rerend à la variante de chaque actif actif du format.
- Web : hooks `useVisualFormats/useBrandKits/useCreateBrandKit/useApproveBrandKit/useTaskVisuals/useRenderVisual/useDiscardVisual/useBlobUrl` (images derrière la session via object URL + `credentials: include`), `VisualsSection.tsx` dans TaskPage (après Dossier), page `/brand-kits` admin + lien depuis Ma journée. Mock e2e : options `admin`, `approvedKit` ; specs `visuals.spec.ts`, `brand-kits.spec.ts`, 2 contrôles axe. Rappel : `ul` imbriqué (palette) → `list.locator(":scope > li")`.
- Docs : ADR 0008, table secrets `docs/operations.md` (binding `VISUALS`).
- Reste : pass de vérification complète (agent), commit, PR « Closes #8 » avec RAIDER review, CI, puis merge sur « ok ». Suivi hors périmètre : renderer PNG, alignement impact/release sur le SHA registry 8847e488.

## 2026-11-05 22:34 — Incrément 11 : vérification complète verte, commit et PR

- Preuves : API tsc + vitest 91/91, dry-run ok, openapi:check + contrats ok, web tsc + build ok, Playwright 68/68 (desktop + Pixel 7, axe inclus).
- Leçon (même famille que LESSON « getByLabel sous-chaîne ») : « Sous-titre » matche `getByLabel("Titre")` → libellé renommé « Accroche (facultatif) ». Tout nouveau champ sur TaskPage doit éviter de contenir un libellé existant.
- Suite : commit sur `feat/visuals-brand-kits`, PR « Closes #8 » avec RAIDER review, CI, merge squash sur « ok » du propriétaire, puis incrément suivant du backlog.

## 2026-11-05 22:34 — Incrément 12 démarré : #9 calendrier, Buffer, comptes sociaux

- PR #33 (#8 visuels) mergée en squash (`579f2eb`), branche distante supprimée. Branche de travail `feat/calendar-buffer` créée depuis `origin/main`.
- Découverte : Buffer = API GraphQL bêta `https://api.buffer.com` (Bearer, `createPost{text, channelId, schedulingType: automatic, mode: customScheduled, dueAt}` → `PostActionSuccess|MutationError`, pas de clé d'idempotence, 429 + Retry-After, permalink non documenté) ; l'ancienne REST ferme le 2027-02-01.
- Plan architecte retenu (copie complète : scratchpad de session `plan-inc12.md`) : outbox transactionnelle 3 phases (réserver `sending` → appel hors tx → enregistrer), tables `social_account` / `delivery` / `delivery_attempt` (migration 0007), adaptateur `integrations/buffer` derrière `Publisher` (`BUFFER_API_KEY` secret), moteur `src/publishing/{readiness,settle,dispatch}.ts`, cron Worker `*/5` + `POST /deliveries/dispatch`, routes comptes sociaux / livraisons / calendrier, web `/calendar`, section Publication sur la tâche, `/social-accounts` admin. Arbitrages pour l'ADR 0009 : canal strict (compte = canal de la version, zéro cross-post implicite) ; transition `scheduled→approved` quand toutes les livraisons sont annulées.
- Ordre : A schéma → B intégrations → C moteur → D RBAC/routes/contrats → cron → E web/e2e → ADR/PR. Rien d'implémenté encore.

## 2026-11-05 23:30 — Incrément 12 (#9) : calendrier, Buffer, comptes sociaux — prêt pour PR

- Branche `feat/calendar-buffer`. API : migration `0007_publishing.sql` (social_account, delivery, delivery_attempt), port `Publisher` + adaptateurs `mock`/`buffer`, outbox `publishing/dispatch.ts` (claim tx → appel hors tx → record tx, bail, réconciliation `lookup`, repli exponentiel ≤ 60 min, 5 tentatives), readiness 5 vérifications, routes `social-accounts`/`deliveries`/`calendar`, cron `*/5`, RBAC `social.*`/`delivery.dispatch`, transition `scheduled→approved`.
- Web : hooks `publishKeys`, `PublicationSection` sur la page tâche, `/calendar` (liste par jour, mois, filtre produit), `/social-accounts` (admin), liens tableau de bord. Mock e2e : option `publishable`, comptes et livraison seedés, routes publication, hook `/__test/fail-delivery`.
- Preuves : API tsc 0, vitest 113/113, wrangler dry-run OK, openapi:check et contracts check à jour ; web tsc 0, vite build OK, Playwright 86/86 (desktop + Pixel 7) après ajout d'un Tab pour « Calendrier » dans le test clavier.
- ADR 0009, `docs/operations.md` (BUFFER_API_KEY secret, vars Buffer/lead/cron). Reste : commit, push, PR « Closes #9 », CI, merge sur accord.
- À confirmer en passage `live` : contrat bêta Buffer (`shareNow`, deletePost, permalien) ; pas d'idempotence côté Buffer (doute → `failed` « vérification manuelle »).

## 2026-11-06 07:59 — PR #34 mergée, incrément 13 (#10 reporting) démarré

- PR #34 (#9 publication) mergée en squash (`39034c4`), branche distante supprimée, `main` à jour en local.
- Issues ouvertes restantes : #10 (reporting éditorial et SEO Monitor), #11 (notifications et exceptions), #15 (Project GitHub doublon, verrou propriétaire), #1/#2 (cadrage, à clôturer par le propriétaire).
- Incrément 13 = #10 : plan architecte demandé (scratchpad `plan-inc13.md`), puis API → contrats → web/e2e → ADR 0010 → PR « Closes #10 ». Enchaîner ensuite sur #11.
- Verrous inchangés : Neon/Hyperdrive (appfactory#185), compte Cloudflare, `APPFACTORY_RELEASE_TOKEN`, alignement SHA impact/release, rendu PNG.

## 2026-11-06 08:53 — Incrément 13 (#10 reporting) prêt à livrer

- Branche `feat/reporting`. API : migration `0008_reporting.sql` (contract_objective, metric_snapshot, index sent_at / transitions), `reporting/` (period, report, verified, refresh), port `MetricsProvider.verified`, adaptateur `http-json-metrics` (contrat `GET /v1/metrics?kind&ref`, bearer `METRICS_TOKEN`), routes `/reports/editorial`, `/reports/metrics/refresh` (409 `metrics-not-connected` en mock), `/products/{id}/objectives`, `/objectives/{id}`, `PATCH /products/{id}` (seoMonitorUrl), RBAC `report.read` / `objective.manage` / `metrics.refresh`.
- Web : hooks `reportKeys`, page `/reports` (mois UTC, filtre produit, comptages, objectifs admin, campagnes, articles, mesures vérifiées avec provenance, lien SEO Monitor, rafraîchissement admin), lien « Rapports » sur le tableau de bord. Mock e2e : option `metricsConnected`, routes reporting/objectifs/produits.
- Correctif mobile : `.stack > * { min-width: 0 }` + `.table-wrap` (overflow-x, focusable, région nommée) + `.kit-card { overflow-wrap: anywhere }` — les tableaux élargissaient la page à 668 px sur Pixel 7 et le tap sur « Rafraîchir » tombait sur une carte voisine.
- Preuves : API tsc 0, vitest 129/129, openapi:check et contracts check à jour, wrangler dry-run OK ; web tsc 0, vite build OK, Playwright 100/100 (desktop + Pixel 7).
- Docs : ADR 0010, `docs/operations.md` (METRICS_*), lessons-learned 004 (mock ≠ mesure) et 005 (tx PGlite). Reste : commit, push, PR « Closes #10 », CI, merge sur accord, puis #11.


## 2026-11-06 09:36 — PR #35 mergée, incrément 14 (#11 notifications) démarré

- PR #35 (#10 reporting) mergée en squash (`dcd9482`), branche distante supprimée, `main` à jour. Branche `feat/notifications` créée.
- Incrément 14 = #11 : plan architecte demandé (alertes dédupliquées dérivées des faits : tâches en retard / à corriger, approbation requise, publication échouée, import en erreur ; préférences par utilisateur ; envois via port Mailer avec retries audités ; page `/alerts` + badge tableau de bord). Puis API → contrats → web/e2e → ADR 0011 → PR « Closes #11 ».
- Verrous inchangés : Neon/Hyperdrive (appfactory#185), compte Cloudflare, `APPFACTORY_RELEASE_TOKEN`, alignement SHA impact/release, rendu PNG, contrat `http-json-metrics` à valider contre le SEO Monitor.

## 2026-11-06 09:42 — Plan #11 reçu (scratchpad plan-inc14.md)

- Décision : alertes = état dérivé, un seul écrivain `alerts/reconcile.ts` (inspecter → désiré → diff ; second passage = 0 écriture), kinds `task_blocked|content_fix|approval_required|publication_failed`, priorités p1/p2/p3 par `alerts/rules.ts` (seuils `ALERT_APPROVAL_HOURS` 24, `ALERT_STALL_HOURS` 72, `ALERT_DUE_SOON_HOURS` 24), une alerte tâche par tâche (précédence content_fix > approval_required > overdue > stalled), `publication_failed` par livraison failed, dédup par index partiel sur `dedup_key` (state <> resolved). Pas de résolution manuelle ; acquittement ; escalade rouvre et renvoie.
- E-mails : outbox at-most-once `notification_dispatch` (`alerts/notify.ts`, phases comme `publishing/dispatch.ts`, bail 5 min, backoff, 3 tentatives, audit `notification.send` sans adresse), port `Mailer` template `alert`, `WEB_APP_URL`. Préférences `notification_preference` (user, kind, email off|immediate ; défauts dans le code). Bootstrap silencieux (pas d e-mail au premier passage).
- Routes : `GET /alerts`, `POST /alerts/{id}/acknowledge`, `POST /alerts/reconcile` (admin), `GET/PATCH /me/notification-preferences` ; RBAC `alert.read|acknowledge|reconcile` ; cron : dispatch → alertes ; réconciliation ciblée best-effort après transitions/approbations/retry/cancel. Web : `/alerts` (filtres, acquitter, préférences, admin « Vérifier maintenant »), badge « Alertes » tableau de bord. Imports hors périmètre (pas de fait d erreur). ADR 0011, LESSON-006.

## 2026-11-06 10:10 — Incrément 14 (#11 alertes et notifications) prêt à livrer

- Branche `feat/notifications`. API : migration `0009_alerts_notifications.sql` (alert, notification_preference, notification_dispatch, index partiel dedup), `alerts/rules.ts` (4 kinds, précédence, priorités, seuils `ALERT_*`), `alerts/reconcile.ts` (seul écrivain, diff convergent, bootstrap silencieux, hooks ciblés dans tasks/deliveries), `alerts/notify.ts` (outbox at-most-once, bail, backoff, audit sans adresse), routes `/alerts`, `/alerts/{id}/acknowledge`, `/alerts/reconcile` (admin), `/me/notification-preferences` (GET/PATCH, `requireSession`), RBAC `alert.read|acknowledge|reconcile`, cron outbox → réconciliation → notifications, `WEB_APP_URL`.
- Web : `src/alerts.ts` (libellés), hooks `alertKeys`/`useAlerts`/`useAcknowledgeAlert`/`useReconcileAlerts`/préférences, page `/alerts` (filtres URL état/priorité/produit, lien tâche + `#publication`, Acquitter, « E-mail non remis », préférences repliables, admin « Vérifier maintenant »), lien « Alertes (n) » sur le tableau de bord (+1 Tab dans le test clavier), mock e2e (`seedAlerts`, routes alerts/preferences), `alerts.spec.ts` 7 scénarios + axe.
- Preuves : API tsc 0, vitest 146/146, openapi/contracts à jour, wrangler dry-run OK ; web tsc 0, vite build OK, Playwright 116/116 (desktop + Pixel 7).
- Docs : ADR 0011, lessons 006 (rien dérivé de « maintenant » dans un réconciliateur) et 007 (drizzle retire le qualificatif en sous-requête corrélée), `docs/operations.md` (ALERT_*, WEB_APP_URL, gates). Reste : commit, push, PR « Closes #11 », CI, merge sur accord. Issues restantes ensuite : #15 (verrou propriétaire), #1/#2 (cadrage).

## 2026-11-06 10:18 — Incrément 14 livré, clôture du backlog produit

- PR #36 (#11 alertes et notifications) mergée en squash sur `main` : `4db19b2`. CI verte (impact, contracts, api, web, visual-qa, mobile-android, mobile-ios).
- Issues #1 (Discovery) et #2 (Foundation) fermées avec commentaire de renvoi vers `docs/discovery.md`, ADR 0001–0011, `docs/architecture/target-architecture-draft.md`, `docs/operations.md`.
- #15 (Project doublon) : vérifié en lecture seule, #25 ⊂ #24 (7 items, tous Done, tous présents dans #24). Suppression laissée au propriétaire ; commentaire posté sur l'issue. Seule issue encore ouverte.
- Verrous propriétaire inchangés : Neon/Hyperdrive (appfactory#185), compte Cloudflare, `APPFACTORY_RELEASE_TOKEN`, suppression Project #25.
- Suites hors backlog : renderer PNG (ADR 0008), aligner impact/release sur le SHA du registry, confirmer le contrat Buffer beta et `http-json-metrics` au premier run réel.
- Prochaine étape : aucune issue produit en attente ; premier déploiement staging dès levée des verrous (`docs/operations.md` §6).

## 2026-11-06 10:27 — Test local sans déploiement

- Branche `fix/local-dev`. Le proxy Vite ne couvrait que 5 préfixes : les routes alerts, calendar, reports, brand-kits, deliveries, imports, objectives, social-accounts, visuals, visual-formats recevaient `index.html` en dev. Désormais dérivé de `packages/contracts/openapi.json` (plus de liste à maintenir).
- `services/api/scripts/bootstrap-local.sql` : premier admin + 3 produits, idempotent, couvert par `test/bootstrap-local.test.ts` (PGlite, rejoué deux fois).
- README « Tester l'application en local » : Neon dev branch → `.dev.vars` → `db:migrate` → `wrangler dev` + Vite → lien magique dans la console (`[mock-mailer]`) → bootstrap SQL.
- Reste : l'utilisateur crée la branche Neon et renseigne `.dev.vars` lui-même (jamais commis).

## 2026-11-06 10:31 — PR #38 en attente de CI (facturation Actions)

- PR #38 (`fix/local-dev`, tête `cfa8967`) : proxy Vite dérivé d'openapi.json, bootstrap SQL testé, README test local. Vérifications locales vertes (tsc web/api, vite build, test PGlite).
- CI bloquée : GitHub Actions refuse de démarrer les jobs (« recent account payments have failed or your spending limit needs to be increased »). Verrou propriétaire : Billing & plans de l'organisation Trigenys.
- Décision utilisateur : attendre la CI, ne pas merger sans. Prochaine étape : une fois la facturation réglée, relancer les checks (`gh pr checks 38 --watch`) puis merger en squash sur accord.

## 2026-11-06 13:02 — Dépôt public, exécution locale de l'app, correction des variables Hyperdrive

- Dépôt `Trigenys/trigenys-studio` passé en public pour débloquer GitHub Actions ; PR #37 et #38 fusionnées, CI verte.
- Application lancée en local et vérifiée dans le navigateur : connexion par magic link (lien lu dans la console du Worker, `[mock-mailer]`), rôle admin via `services/api/scripts/bootstrap-local.sql`, tableau de bord avec les trois produits.
- Base locale : conteneur Docker `trigenys-studio-pg` (postgres:16-alpine, port hôte `127.0.0.1:5434`, base `studio`), migrations appliquées avec psql car `drizzle-kit migrate` reste muet.
- Pièges rencontrés : wrangler 4 attend `CLOUDFLARE_HYPERDRIVE_LOCAL_CONNECTION_STRING_HYPERDRIVE` **dans l'environnement du processus** (ignoré dans `.dev.vars`) ; `localhost` et un conteneur créé sans port publié actif font pendre la connexion → `127.0.0.1` + `?sslmode=disable` ; Vite tombé sur 5175 → origine ajoutée à `AUTH_TRUSTED_ORIGINS` dans `.dev.vars`.
- Branche `fix/local-dev-hyperdrive` : README et `.dev.vars.example` corrigés (variable, Docker, psql de secours). Config de lancement locale dans `.claude/launch.json` (non versionné).
- Verrous propriétaire inchangés : Neon/Hyperdrive de staging, compte Cloudflare, `APPFACTORY_RELEASE_TOKEN`, suppression du Project #25 (#15).

## 2026-11-06 13:31 — PR #39 fusionnée, app locale opérationnelle

- PR #39 fusionnée (squash, a2f28a9) : doc de lancement local corrigée (`CLOUDFLARE_HYPERDRIVE_LOCAL_CONNECTION_STRING_HYPERDRIVE` en variable d'environnement, Docker Postgres, repli psql) et test alertes ancré sur l'horloge réelle (LESSON-STUDIO-2026-008). Aucune PR ouverte, main à jour, CI verte.
- App locale : Docker `trigenys-studio-pg` (127.0.0.1:5434), Worker 8787, web 5175 (`.claude/launch.json`, non versionné) ; compte admin = adresse de l'utilisateur ; les variables locales sont dans `services/api/.dev.vars` (non commis).
- Suite API complète instable en parallèle localement (« PGlite is closed ») quand les serveurs dev tournent ; passe en série (`--no-file-parallelism`, 147/147).
- Prochaine étape : à la demande de l'utilisateur (tester l'app dans le navigateur, ou déploiement staging qui dépend des verrous propriétaire Neon/Cloudflare).

## 2026-11-06 14:00 — Retour utilisateur : interface jugée laide

- L'utilisateur juge l'UI web laide. Constat : aucun skill design (frontend-design, design-taste-frontend, high-end-visual-design, ux-ui-cx-excellence) n'a été invoqué lors des incréments web ; `apps/web/src/styles.css` (274 lignes) est un thème sombre générique (Inter, accent indigo, dégradés radiaux) sur 10 pages.
- Prochaine étape proposée : incrément « refonte visuelle » — audit UX/UI d'abord, direction de design assumée, refonte du système de styles et des pages, preuve Playwright, une PR. En attente du go de l'utilisateur.

## 2026-11-06 14:13 — Refonte visuelle web en cours (branche feat/web-visual-redesign)

- Direction retenue (skills design-taste-frontend + ux-ui-cx-excellence) : UI produit calme type Linear, police Geist (`@fontsource-variable/geist`), base neutre, un seul accent bleu, thème clair/sombre via `prefers-color-scheme`, rayons 6/8/12, navigation globale en barre latérale (≥ 900 px) et en-tête collant avec nav défilante (≤ 900 px).
- Fichiers : `apps/web/src/styles.css` réécrit ; `Shell.tsx` porte la navigation (compteur d'alertes, section Réglages admin) ; `Dashboard.tsx` n'a plus de liens de navigation ; tirets cadratins retirés des textes ; `index.html`, `favicon.svg`, deux specs e2e ajustées (ordre de tabulation, texte du lien Alertes).
- Piège : sur mobile, `.shell` (grille, min-height 100vh) répartissait l'espace libre entre l'en-tête et le contenu → en-tête de 197 px ; corrigé avec `grid-template-rows: auto 1fr` dans le bloc ≤ 900 px.
- État : build et e2e verts avant le correctif mobile, relance en cours ; reste à committer (sans `.claude/`), ouvrir la PR avec revue RAIDER et captures, attendre la CI, puis demander le go de fusion.

## 2026-11-06 14:25 — PR #40 ouverte : refonte visuelle du cockpit

- PR #40 (`feat/web-visual-redesign`, commit 1cadbcc) : refonte visuelle complète, preuves dans la PR (build, 98 e2e Playwright, captures). CI verte (contracts, visual-qa, impact, sync-project).
- En attente du go utilisateur pour fusion (`gh pr merge 40 --repo Trigenys/trigenys-studio --squash --delete-branch`).
- Serveurs locaux toujours lancés : Worker 8787, web 5175, Docker `trigenys-studio-pg`.

## 2026-11-06 14:50 — PR #40 : correctif accessibilité après CI rouge

- Le job `web` de la CI échouait (18 tests axe) : contraste des pastilles `warn`/`success` en clair et `aria-label` du lien Alertes différent du texte visible. Le vert local précédent venait d'un serveur Vite réutilisé sur le port 5190 (LESSON-STUDIO-2026-009).
- Correctifs : tokens `--warn` #854d0e / `--success` #166534 (clair), suffixe `visually-hidden` « à traiter » à la place de l'`aria-label`, helper axe qui affiche fg/bg/ratio. Suite complète : 116 tests verts, build vert.
- Prochaine étape : CI verte sur le nouveau commit, puis go utilisateur pour fusion en squash.

## 2026-11-06 16:17 — PR #40 : barre de filtres des alertes

- Retour utilisateur : les filtres État / Priorité / Produit de /alerts étaient empilés sans libellé.
- Correctif 64e19ec : wrapper `.filters` (flex, bordures haut/bas), `.filter-group` avec libellé visible `.filter-label` (aria-label conservé).
- Preuves : 116 e2e passés (port 5190 libre), `npm run build` vert, rendu vérifié dans le navigateur.
- En attente : CI sur 64e19ec puis accord utilisateur pour le squash merge de la PR #40.

## 2026-11-06 16:23 — Fusion de la PR #40 (refonte visuelle)

- PR #40 fusionnée en squash sur main (05a06e9), branche feat/web-visual-redesign supprimée. Local sur main à jour.
- Palette actuelle : neutre + accent bleu #2457d6 ; aucune charte Trigenys dans le dépôt (favicon placeholder).
- Prochaine étape : l'utilisateur fournit codes hex ou logo Trigenys → nouvelle branche `feat/web-brand-palette`, aligner accent/boutons/pastilles/favicon, vérifier contrastes AA clair + sombre, 116 e2e, PR distincte.

## 2026-11-06 16:29 — PR #41 palette Trigenys ouverte

- Branche `feat/web-brand-palette` (depuis main 6310a30), PR #41 : tokens clair/sombre alignés sur le design system V4 du Drive (bordeaux #7F2044, prune #55162F, turquoise #138F8D assombri en #0f6f6d pour AA, rose #E7A2B6, encre #251C2A, crème #FCFAFB), favicon + theme-color, « Studio » en accent.
- Preuves : 116 e2e verts (axe AA inclus), build OK, visuel clair/sombre vérifié.
- Prochaine étape : CI verte → attendre le « ok » de l'utilisateur pour squash-merge, puis entrée passation.

## 2026-11-06 16:50 — Fusion de la PR #41 (palette Trigenys)

- PR #41 fusionnée en squash sur main (0677cbf), branche feat/web-brand-palette supprimée. Local sur main à jour.
- Le web utilise désormais la palette du design system V4 (Drive) ; le bleu générique a disparu.
- Prochaine étape : attendre la prochaine consigne de l'utilisateur (pistes possibles : logo officiel SVG du pack V4 à la place du « T » du favicon, polices Urbanist / Plus Jakarta Sans du brand book à la place de Geist).

## 2026-11-07 04:11 — Serveur MCP (PR #42)

- Branche `feat/api-mcp-server`, PR #42 ouverte sur `main`, en attente de l'accord de merge (squash).
- `POST /mcp` : Streamable HTTP sans état (`@hono/mcp` 0.3.5 + SDK 1.32.2), 13 outils déclarés dans `services/api/src/mcp/tools.ts`, rejoués via `app.fetch` avec les en-têtes de l'appelant (parité RBAC/audit/idempotence). Hors contrat OpenAPI (`app.all`). ADR 0012.
- Preuves : typecheck 0, build dry-run OK, openapi:check identique à `main` (CRLF local seulement), `test/mcp.test.ts` 11/11 (dont client officiel du SDK).
- Point d'attention : la suite complète `npm test -w services/api` échoue localement par timeouts `beforeAll` PGlite sous charge parallèle, à l'identique sur `main` (préexistant). Piste : `hookTimeout` ou `fileParallelism` dans `vitest.config.ts`.

## 2026-11-07 04:20 — Fusion de la PR #42

- PR #42 (serveur MCP) fusionnée en squash sur `main` (83c60f1), branche supprimée. CI verte (api, contracts, web).
- Plan SEO reçu de la session expert-seo-geo : non applicable ici (insight.trigenys.com absent de ce dépôt), renvoyé à cette session.
- Prochaine étape : aucune en cours ; piste ouverte = fiabiliser la suite API locale (timeouts PGlite en parallèle, préexistants).

## 2026-11-09 08:31 — Assignation de tâches notifiée (PR #43)

- Branche `feat/assignation-notify`, PR #43 ouverte (CI en cours), non fusionnée : attend l'accord du commanditaire.
- Contenu : `GET /products/{id}/assignees`, notification `task_assigned` via l'outbox, `NotifyMailer` (route e-mail générique Trigenys Notify), outils MCP `list_assignees` / `create_task` / `assign_task`, vue web « Mes tâches », ADR 0013.
- Preuves locales : tsc API/web, lint, 168 tests (séquentiel), openapi/contracts à jour, dry-run wrangler, build web.
- Mise en service (après déploiement) : Studio `INTEGRATION_EMAIL_MODE=live`, `NOTIFY_EMAIL_BASE_URL`, secret `NOTIFY_EMAIL_INGEST_KEY` ; Notify `EMAIL_TRIGENYS_STUDIO_INGEST_KEY` + entrée `EMAIL_PROJECTS_JSON` ; rôle operator pour la prestataire sur ses produits.
- Suites : route WhatsApp générique côté trigenys-notify (session à part) ; OAuth 2.1 MCP pour les connecteurs distants ChatGPT / claude.ai ; verrous de déploiement inchangés (appfactory#185, compte Cloudflare, APPFACTORY_RELEASE_TOKEN).

## 2026-11-09 08:42 — Fusion de la PR #43

- PR #43 (assignation notifiée via Trigenys Notify) fusionnée en squash sur `main` (8510ca6), branche supprimée. CI verte après relance de mobile-ios (504 réseau sur setup-java, sans lien avec le code).
- Session liée en cours : route WhatsApp générique dans `Trigenys/trigenys-notify` (local_91df471b). Ensuite, ajouter le canal WhatsApp côté Studio dans une PR séparée.
- Verrous de déploiement inchangés : appfactory#185, compte Cloudflare, APPFACTORY_RELEASE_TOKEN. Suite possible : OAuth 2.1 sur le serveur MCP pour les connecteurs ChatGPT / claude.ai.

## 2026-11-19 08:39 — Fusion Notify #61 demandée, bloquée par un conflit

- Accord du commanditaire pour fusionner Trigenys/trigenys-notify#61 (route WhatsApp générique). CI verte, mais GitHub refuse : conflit avec main de Notify.
- Résolution confiée à la session Notify (local_91df471b) : mise à jour de la branche, tests, puis fusion en squash. Message en attente de prise en charge.
- Ensuite : canal WhatsApp côté Studio (PR séparée). Déploiement toujours bloqué par Trigenys/appfactory#185, le compte Cloudflare et APPFACTORY_RELEASE_TOKEN.

## 2026-11-19 08:44 — Notify #61 fusionnée

- Trigenys/trigenys-notify#61 (route WhatsApp générique par projet) fusionnée en squash (f794c02) après résolution du conflit par la session Notify ; CI verte.
- Prochaine étape : canal WhatsApp côté Studio (PR séparée), groupe « Studio Comm » à créer et déclarer côté Notify. Déploiement toujours bloqué par Trigenys/appfactory#185, le compte Cloudflare et APPFACTORY_RELEASE_TOKEN.

## 2026-11-19 09:01 — PR #44 canal WhatsApp Studio

- Trigenys/trigenys-studio#44 ouverte (branche feat/notify-whatsapp) : canal WhatsApp de groupe via la route générique Notify, opt-in `WHATSAPP_NOTIFY_EVENTS=task_assigned` + `INTEGRATION_WHATSAPP_MODE=live` + secret `NOTIFY_WHATSAPP_INGEST_KEY`. ADR 0014.
- Preuves : typecheck OK, 176 tests verts, build dry-run OK.
- Activation restante (sur accord) : groupe « Studio Comm » + id @g.us, clé partagée Notify/Studio, PR Notify activant trigenys-studio dans WHATSAPP_PROJECTS_JSON, vars Studio.

## 2026-11-19 09:02 — PR #44 fusionnée

- Trigenys/trigenys-studio#44 (canal WhatsApp de groupe, ADR 0014) fusionnée en squash (c7504f5), branche distante supprimée.
- Prochaine étape, sur accord : groupe « Studio Comm » + id @g.us, clé partagée Notify/Studio, PR Notify activant trigenys-studio dans WHATSAPP_PROJECTS_JSON, vars Studio (INTEGRATION_WHATSAPP_MODE=live, WHATSAPP_NOTIFY_EVENTS=task_assigned). Déploiement toujours bloqué par Trigenys/appfactory#185.

## 2026-11-19 09:06 — Activation WhatsApp : en attente du groupe

- Session WAHA de Notify sur le VPS : `trigenys-test` (conteneur trigenys-waha, port 3000), compte « Trigenys Group », WORKING. Aucun groupe « Studio Comm » n'existe encore.
- Bloquant : le propriétaire crée le groupe « Studio Comm » sur son téléphone et y ajoute le compte « Trigenys Group » et Tiffany. Ensuite : relever l'id @g.us (lecture WAHA), PR Notify (wrangler.production.jsonc, entrée trigenys-studio enabled + groupe).
- Limites : le Studio n'a pas encore d'origine HTTPS publique (AUTH_TRUSTED_ORIGINS = localhost), donc allowedLinkOrigins reste vide et aucun lien ne part ; secret Studio et test réel impossibles avant déploiement (Trigenys/appfactory#185).

## 2026-11-19 09:16 — Groupe WhatsApp créé, PR Notify #73

- Groupe réel : « Trigenys Comm » (120363414787082587@g.us, session trigenys-test, 3 membres, créé 2026-11-19 08:08 UTC).
- Trigenys/trigenys-notify#73 ouverte (worktree ../trigenys-notify-wa-studio, branche feat/whatsapp-studio-group) : entrée trigenys-studio activée, allowedLinkOrigins vide. Tests Notify 146/146, check backend OK.
- Restant : merge #73 ; clé partagée (WHATSAPP_TRIGENYS_STUDIO_INGEST_KEY côté Notify = NOTIFY_WHATSAPP_INGEST_KEY côté Studio) à poser par le propriétaire au déploiement du Studio ; vars Studio INTEGRATION_WHATSAPP_MODE=live, WHATSAPP_NOTIFY_EVENTS=task_assigned ; origine HTTPS du Studio à ajouter dans allowedLinkOrigins.

## 2026-11-19 09:22 — Clé WhatsApp partagée (en cours, côté propriétaire)

- Le secret Notify se pose depuis ../trigenys-notify-wa-studio : `npx wrangler secret put WHATSAPP_TRIGENYS_STUDIO_INGEST_KEY --config backend/wrangler.production.jsonc` (depuis le Studio : « Worker name missing »).
- Génération sous Windows PowerShell 5.1 : `RandomNumberGenerator::Fill` n'existe pas, utiliser `[Security.Cryptography.RandomNumberGenerator]::Create().GetBytes($b)`.
- Inchangé : merge Trigenys/trigenys-notify#73 en attente d'accord ; main du Studio (c4685ed, 5b5bbad) à pousser par le propriétaire ; vars Studio et allowedLinkOrigins au déploiement.

## 2026-11-19 09:27 — Clé WhatsApp posée côté Notify

- Secret WHATSAPP_TRIGENYS_STUDIO_INGEST_KEY posé sur le Worker trigenys-notify-staging-api (64 car., base64url, généré par script, jamais affiché ; présent dans `wrangler secret list`). Copie remise au propriétaire via le presse-papiers pour son gestionnaire de mots de passe.
- Reste : merge Trigenys/trigenys-notify#73 (accord du propriétaire) ; push de main du Studio ; au déploiement du Studio, même valeur en NOTIFY_WHATSAPP_INGEST_KEY + INTEGRATION_WHATSAPP_MODE=live + WHATSAPP_NOTIFY_EVENTS=task_assigned, origine HTTPS dans allowedLinkOrigins, test d'envoi.

## 2026-11-19 09:30 — PR Notify #73 fusionnée, déploiement Notify à faire

- Trigenys/trigenys-notify#73 fusionnée (3e7d09d). Le Worker n'est pas déployé automatiquement : dernier déploiement de code 2026-11-19 07:45 UTC (= #61), donc seul #73 manque.
- Déploiement refusé à l'agent (garde-fou prod) : le propriétaire lance depuis ../trigenys-notify-wa-studio, après `git fetch origin && git checkout --detach origin/main`, puis dans backend/ : `npx wrangler deploy --config wrangler.production.jsonc`.
- Ensuite : push de main du Studio ; au déploiement du Studio, NOTIFY_WHATSAPP_INGEST_KEY (même valeur), INTEGRATION_WHATSAPP_MODE=live, WHATSAPP_NOTIFY_EVENTS=task_assigned, origine HTTPS dans allowedLinkOrigins, test d'envoi.

## 2026-11-19 09:33 — Notify déployé avec le groupe Studio

- Worker trigenys-notify-staging-api déployé par le propriétaire depuis origin/main 3e7d09d (version c8eb1228-aa92-4b3d-b5e3-536f5dca8f38) ; WHATSAPP_PROJECTS_JSON contient trigenys-studio. Route /v1/dispatch/trigenys-studio/whatsapp sans clé → 401 UNAUTHORIZED.
- Côté Notify, tout est prêt. Le worktree ../trigenys-notify-wa-studio est en HEAD détachée sur origin/main (branche feat supprimée) : peut être retiré.
- Reste (Studio) : push de main ; au déploiement (bloqué par Trigenys/appfactory#185), NOTIFY_WHATSAPP_INGEST_KEY = valeur gardée par le propriétaire, INTEGRATION_WHATSAPP_MODE=live, WHATSAPP_NOTIFY_EVENTS=task_assigned, puis PR Notify pour l'origine HTTPS du Studio dans allowedLinkOrigins, et test d'une assignation.

## 2026-11-19 09:39 — Point d'étape après activation Notify

- Tout ce qui reste pour la prestataire (e-mail + WhatsApp réels) dépend du déploiement du Studio. Verrous : Trigenys/appfactory#185 (projectId/branchId Neon à fournir par le propriétaire), APPFACTORY_RELEASE_TOKEN. Le compte Cloudflare existe déjà (celui de Notify, account 28007ba3…) : à confirmer comme cible du Worker trigenys-studio-api.
- Autre chantier disponible sans déploiement : OAuth 2.1 sur le serveur MCP (connecteurs distants ChatGPT / claude.ai, ADR 0012).
- Choix demandé au propriétaire : débloquer le déploiement ou lancer l'OAuth MCP.

## 2026-11-19 10:06 — Base Neon de production via AppFactory (#185)

- Correction de l'entrée 09:39 : aucun identifiant Neon n'est à fournir. Le Studio suit le schéma Editorial OS : cible Neon **scellée** dans AppFactory (projet partagé `little-frog-93793324`, branche `br-twilight-star-b2orr8hw`, base `trigenys_studio`, rôle `trigenys_studio_owner`, créés au premier run), URL gardée en secret `HYPERDRIVE_DATABASE_URL__TRIGENYS_STUDIO_PRODUCTION` du Worker `appfactory-api`.
- AppFactory : PR Trigenys/appfactory#192 (branche `feat/neon-studio-target`, worktree `../appfactory-neon-studio`). tsc OK ; 231/236 tests, les 5 échecs existent déjà sur `origin/main`.
- Studio : workflow `.github/workflows/appfactory-infrastructure.yml` (OIDC → `/infrastructure/neon` → bail `/infrastructure/database-lease` → `drizzle-kit migrate`), `drizzle.config.ts` impose TLS `verify-full` (le bail retire `sslmode`). Tests API : 180/180 en série (en parallèle sous Windows, 6 fichiers tombent en timeout PGlite, déjà le cas avant).
- Ordre d'activation (propriétaire) : fusionner appfactory#192 et redéployer AppFactory ; fusionner la PR Studio ; `gh workflow run appfactory-infrastructure.yml -R Trigenys/trigenys-studio --ref main` ; attendre `PROVISIONED`, puis `ALREADY_CONFIGURED` au second run.
- Ensuite (phase B) : PR AppFactory U3 (rootDirectory `/services/api`, injection Hyperdrive dans `wrangler*.jsonc`), puis release du Worker, puis secrets e-mail/WhatsApp et test d'assignation.

## 2026-11-19 10:29 — Base de production provisionnée

- Fusionnées : Trigenys/appfactory#192 (Workers Builds appfactory-api vert) puis Trigenys/trigenys-studio#45.
- Workflow `appfactory-infrastructure.yml` : run push 44496548344 vert (base `trigenys_studio` + rôle créés, bail OIDC, `drizzle-kit migrate` : migrations appliquées) ; rerun dispatch 44496712033 vert (idempotent).
- Verrou suivant : phase B, PR AppFactory U3 (rootDirectory `/services/api` autorisé, injection de l'id Hyperdrive dans `wrangler*.jsonc`), puis release du Worker `trigenys-studio-api` ; ensuite secrets e-mail/WhatsApp et test d'assignation. Alternative sans déploiement : OAuth 2.1 MCP.
- Nettoyage possible : worktrees `../appfactory-neon-studio` et `../trigenys-notify-wa-studio`.

## 2026-11-19 10:58 — Phase B : release du Worker de production

- AppFactory U3 : Trigenys/appfactory#193 (racine `/services/api`, injection Hyperdrive JSONC), en attente de fusion.
- Branche `feat/production-worker-release` : job `worker` dans `appfactory-infrastructure.yml`, `.appfactory/worker.json`, `wrangler.production.jsonc` (id `appfactory-managed-hyperdrive`), secret généré `TRIGENYS_STUDIO_AUTH_SECRET`, script `check`, ADR 0015.
- Preuves locales : YAML + scripts `node --check` OK, `npm run check` OK, `test/auth-config.test.ts` 3/3, dry-run Wrangler avec injection Hyperdrive OK.
- Ordre : fusionner #193 (build appfactory-api vert) → fusionner la PR Studio → le workflow publie le Worker → vérifier `/health`. Ensuite secrets e-mail/WhatsApp + modes `live` + test d'assignation.

## 2026-11-19 13:08 — Release Worker : sonde de disponibilité

- Fusionnées : Trigenys/appfactory#193 (build appfactory-api vert) puis Trigenys/trigenys-studio#46.
- Run 44520132859 : job base vert ; job Worker déployé avec Hyperdrive mais bloqué `WORKER_DATABASE_NOT_READY` : la sonde AppFactory attend `database_configured` sur `/health`, sinon `GET /health/ready` avec `status: ready`. Studio n'avait pas cette route.
- Correctif : branche `fix/health-ready-probe` (`/health/ready` : ping base réel, 200 ready / 503 not_ready), contrat OpenAPI + client régénérés. Après fusion, le push relance le workflow (marqueurs présents → pas de ré-amorçage).
- Local `main` diverge d'origin (commit de passation e776437 jamais poussé) : à réaligner par l'utilisateur.

## 2026-11-19 13:36 — Worker de production prêt + état de la couverture

- Correction de l'entrée 13:08 : le push de #47 ne relance PAS le workflow (filtres `paths` limités aux migrations/infra) ; relance manuelle `gh workflow run appfactory-infrastructure.yml --ref main`.
- Run 44524985008 : jobs base + Worker verts. `GET /health/ready` en prod → 200 `{"status":"ready","database":"ok"}`. Intégrations toutes en `mock`.
- Couverture : API (47 chemins OpenAPI) et web (10 pages) couvrent les parcours discovery ; mobile = jour + tâche + connexion ; pas d'UI admin (rôles, règles/SLA, audit) ; web non déployée ; pas de R2 ; MCP sans OAuth.
- Prochaine étape (chemin Tiffany) : secrets Notify e-mail/WhatsApp sur le Worker, `INTEGRATION_EMAIL_MODE`/`INTEGRATION_WHATSAPP_MODE=live`, `WHATSAPP_NOTIFY_EVENTS=task_assigned`, allowedLinkOrigins côté Notify, assignation test.
- Toujours à faire par l'utilisateur : réaligner `main` local (e776437 non poussé), supprimer `feat/neon-production-database`.

## 2026-11-19 13:52 — Notifications en direct + web servie par le Worker

- Clés produit Notify posées en secrets (jamais affichées) : côté Notify `EMAIL_TRIGENYS_STUDIO_INGEST_KEY`, `WHATSAPP_TRIGENYS_STUDIO_INGEST_KEY` (régénérée) ; côté Studio `NOTIFY_EMAIL_INGEST_KEY`, `NOTIFY_WHATSAPP_INGEST_KEY`. Health 200 des deux Workers après pose.
- Trigenys/trigenys-notify#74 : `allowedLinkOrigins` Studio = origine du Worker Studio + projet e-mail `trigenys-studio`.
- Branche `feat/notifications-live` (ADR 0016) : web app servie par le Worker (binding `ASSETS`, aiguillage navigation/fetch dans `src/web/spa.ts`), `npm run check` construit la web, modes e-mail/WhatsApp `live`, `WEB_APP_URL`/`AUTH_TRUSTED_ORIGINS` = origine du Worker.
- Piège : le repli SPA natif Cloudflare renvoie `index.html` à un `fetch('/tasks/…')` (chemins partagés web/API) → aiguillage dans le Worker.
- Après merge des deux PR : `gh workflow run appfactory-infrastructure.yml --ref main`, puis assignation test (1 WhatsApp groupe « Trigenys Comm » + 1 e-mail).

## 2026-11-20 12:43 — Web app : barre de navigation basse sur mobile

- Branche `feat/web-mobile-bottom-nav` : sous 768 px, la barre latérale/bande supérieure laisse place à une barre basse fixe (5 sections : Ma journée, Entrées, Calendrier, Rapports, Alertes avec badge), `env(safe-area-inset-*)` + `viewport-fit=cover`, onglet actif en pastille. Compte, réglages admin et déconnexion passent dans un menu « Compte » de l'en-tête. 768–900 px et bureau inchangés.
- Icônes : 5 tracés Lucide (ISC) inlinés dans `apps/web/src/components/icons.tsx`, aucune dépendance ajoutée (le projet n'avait pas de bibliothèque d'icônes).
- Non-régression : `e2e/responsive.spec.ts` (10 écrans sans défilement horizontal à 375 px, barre basse, menu Compte, bureau intact) ; les 2 tests mobiles qui cliquaient les réglages ouvrent le menu via `e2e/nav.ts`. Suite e2e : 140/140 sur desktop + mobile.
- Pièges locaux : disque C: saturé (≈0 Mo libre, rempli par un autre processus) → `npm install` impossible, `npm run check` vérifié étape par étape ; worktree Windows fraîche (`core.autocrlf=true`) → `openapi:check` signale un faux écart CRLF, régénérer le fichier en LF avant le check.

## 2026-11-28 17:10 — Rapports de veille structurés (branche `feat/veille-reports`)

- Le module `watch` est séparé de l'éditorial (ADR 0018) :
  - tables `watch_report` (unique sur `(source, report_date)`) et `watch_action`, migration 0012 ;
  - routes `POST/GET /watch/reports`, `GET /watch/reports/{id}`, `GET /watch/actions`, `POST /watch/actions/{id}/status` ;
  - 5 outils MCP, dont `ingest_watch_report` ; RBAC `watch.read` / `watch.write` réservé aux admins.
- Idempotence : l'empreinte est le sha256 du corps canonique. Un envoi identique répond `unchanged`, sans écriture ni audit. Un envoi modifié répond `updated` et incrémente la version. Les actions sont réconciliées par clé (fournie, ou dérivée du titre normalisé) : le statut `done` est conservé et une action ouverte qui disparaît est supprimée.
- Web : page `/watch`, « Veille », visible des admins dans la barre latérale et le menu Compte ; compteurs, sections, actions à cocher.
- Preuves :
  - API 243/243 (`--no-file-parallelism`), dont `test/watch.test.ts` (10 tests) ;
  - typecheck API et web ; `openapi:check` ; build web ;
  - e2e 148/148 (desktop + mobile), dont `e2e/watch.spec.ts` avec axe.
- Pièges de worktree : LESSON-STUDIO-2026-017. Recopier `packages/contracts` dans `node_modules/@trigenys/studio-contracts` après chaque `openapi` régénéré. Les e2e sont lancés avec une config locale non versionnée qui pointe vers `chromium_headless_shell-1254`.
- Reste à faire : merger, puis appliquer la migration 0012 au déploiement ; brancher la tâche planifiée externe sur `ingest_watch_report` (MCP) ou sur `POST /watch/reports` (session admin).

## 2026-11-28 17:16 — Veille : ingestion depuis un client MCP hébergé

- Le rapport vient d'une session de travail ChatGPT qui appelle les outils MCP. L'outil `ingest_watch_report` du serveur MCP Studio existant couvre ce besoin : il est idempotent par `(source, reportDate)`, un renvoi identique répond `unchanged` et un renvoi modifié répond `updated` sur la même ligne.
- Nouveau test dans `services/api/test/oidc.test.ts` (commit `22181d7`) : un jeton OAuth admin venant de l'origine `https://chatgpt.com` ingère le rapport deux fois et n'obtient qu'une seule ligne ; un jeton opérateur est refusé.
- Preuves : API 244/244 (`--no-file-parallelism`), `tsc` exit 0.
- Prérequis à l'usage : le compte ChatGPT doit avoir le rôle `admin` dans Trigenys Auth, car `watch.write` est réservé aux admins.
- Bloqué : le push échoue (identifiants GitHub absents, compte `EagleFox31` suspendu) et la PR n'est pas ouverte. Ni merge ni déploiement.

## 2026-11-28 19:02 — Veille : push/PR en attente — GitHub suspendu

- Branche `feat/veille-reports` : le commit `16223d0` est poussé ; `22181d7`, `641faeb` et le commit de cette note sont uniquement en local.
- État : terminé et vérifié en local. API 244/244 (`--no-file-parallelism`), `tsc` OK. Web : `tsc` et build OK, e2e 148/148.
- Verrou : le compte GitHub EagleFox31 est suspendu depuis le 2026-11-28. Ne pas relancer `gh auth` et ne rien contourner.
- Prochaine étape, une fois le compte rétabli :
  1. `git push` de la branche ;
  2. ouvrir la PR avec la description de `veille-reports.md` (notes partagées de la session parente) ;
  3. au déploiement, appliquer la migration 0012.

## 2026-11-30 13:18 — Veille : branche poussée, PR à ouvrir

- Le compte GitHub est rétabli et `feat/veille-reports` est poussée, à jour avec `origin`.
- La PR n'est pas ouverte : `gh pr create` renvoie `401 Bad credentials` tant que l'utilisateur ne s'est pas reconnecté avec `gh auth login`.
- Prochaine étape :
  1. `gh pr create --base main --head feat/veille-reports`, avec la description de `veille-reports.md` (notes partagées de la session parente) ;
  2. ni merge ni déploiement sans accord ;
  3. au déploiement, appliquer la migration 0012.

## 2026-11-30 13:23 — Veille : PR ouverte

- PR : https://github.com/Trigenys/trigenys-studio/pull/65 (branche `feat/veille-reports`).
- Ni merge ni déploiement sans accord ; au déploiement, appliquer la migration 0012.


## 2026-12-04 — Reprise AppFactory / Studio et documentation transverse

- Lecture du registre AppFactory (#246), de Studio #66, AppFactory #211, Studio #114, du plan de qualification staging et des contrats Editorial OS/Insight/SEO.
- README Studio : point d'entrée pour roadmap, contrats réutilisables et limites de qualification. Runbook et inventaire staging réconciliés ; pas de changement runtime.
- Priorité : terminer le jalon migrations/permissions/Worker staging avant la recette Radar ; garder les automatismes de publication inchangés. Consulter les preuves exactes dans GitHub avant de déclarer un jalon terminé.
- Services candidats : Auth, Storage, Engineering OS, TholosVault. Ne pas assimiler leur disponibilité à une intégration autorisée ou qualifiée.

## 2026-12-04 — Qualification réelle des migrations staging

- #114 et #115 fusionnées. Workflow [47304506026](https://github.com/Trigenys/trigenys-studio/actions/runs/47304506026) réussi ; 15 migrations et 30 tables confirmées indépendamment via Neon. Rôle runtime connecté et lecture réussie ; création de base/schéma et accès au schéma Drizzle refusés selon les métadonnées. Audit append-only : trigger actif ; ACL UPDATE/DELETE encore accordées, à durcir/qualifier séparément.
- Next : raccordement du qualificateur AppFactory #245 au déploiement staging isolé, preuve Hyperdrive et smoke tests sans ingress public. Aucun changement de production ni activation Radar.

## 2026-12-06 — Studio staging réservé

#131 CI verte et fusionnée (`5addb327764e156b3d1fbc940c0d1f55957fae06`). AppFactory #268 déployée (`d467552`). Worker staging réservé, identifiant `12cc1954c77c42a6abba85783de7922a`, aucune version déployée ; subdomain/previews false. Marqueur dédié et documentation actualisés. Prochain gate : contrôle d'identité/isolement, preuve de release fraîche, chargement de version sans exposition et recette des bindings. Pas de modification des intégrations de production.

## 2026-12-07 15:28 — Backend : BE-00/BE-01 et garde de concurrence R-02

PR #141 (audit backend, services mutualisés, risques ; R-04 réconcilié staging/production) et PR #143 (`baseVersionId`, course qualifiée sur PostgreSQL réel en CI). R-02 réduit, pas fermé. Contrat pour le frontend : `docs/backend/contracts/CONTENT-VERSION-CONCURRENCY.md`. Suite et détail du couloir backend : `docs/backend/HANDOFF.md`, en ajout seul. Prochain incrément : BE-10.1.
