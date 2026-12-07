# Passation — couloir backend, intégrations et contrats

Journal en **ajout seul** du couloir backend : `services/api/`, migrations, OpenAPI, `packages/contracts`, `docs/backend/`.
Le frontend (`apps/web/`) relève d'un autre agent et ne se modifie pas sans coordination.
`PASSATION.md` (racine) reste la passation canonique de Studio : il reçoit une entrée courte par jalon, qui renvoie ici.
Ce fichier n'est écrit que par ce couloir, ce qui évite les conflits avec les autres agents.

Règles : ajouter en fin avec `## AAAA-MM-JJ HH:MM — sujet` (heure réelle). Corriger par une nouvelle entrée, jamais en réécrivant.

## 2026-12-07 15:28 — BE-00/BE-01 livrés, garde R-02 qualifiée sur PostgreSQL réel

**PR ouvertes**
- **#141** (`docs/backend-baseline-be00`) : 10 documents BE-00/BE-01 dans `docs/backend/`.
  - Réserves de la contre-expertise traitées :
    - R-04 réconcilié : staging durci (#117, GitOps 47308469787, relecture indépendante) ; production non démontrée, correctif par réconciliation AppFactory, aucune migration Studio ;
    - constats revérifiés le 2026-12-07.
- **#143** (`feat/content-version-conflict-guard`) : `baseVersionId` optionnel sur `POST /tasks/{id}/versions` et sur l'outil MCP `save_content` ; 409 « Stale content version ».
  - Course réelle qualifiée : `test/content-version-race.pg.test.ts`.
    - Une transaction « portillon » tient le verrou et ne le libère qu'une fois tous les écrivains bloqués.
    - Cas couverts : 2 puis 5 écrivains, et une tâche approuvée.
    - Résultat attendu : un seul succès, aucun effet de l'écriture refusée.
  - La CI fournit PostgreSQL 17 ; `REQUIRE_REAL_POSTGRES=1` interdit que la suite soit ignorée en silence.
  - Audit `content.version` : nouveau champ `baseChecked`.
  - Contrat client : `docs/backend/contracts/CONTENT-VERSION-CONCURRENCY.md`.
- Suivi : issue #142.

**R-02 : réduit, pas fermé**
- L'éditeur web n'envoie pas encore la base (BE-02.3, Gemini).
- L'acceptation d'une proposition de l'assistant ne mémorise pas sa base : étape 2 du contrat, migration additive `ai_interaction.base_version_id`.
- Fermeture après les étapes 1 à 3 du contrat.

**Arbitrages produit confirmés**
- CRM en P2.
- Flux reste la finance personnelle.
- Documents : qualifier Trigenys Storage.
- Roadmaps : AppFactory et GitHub font foi.
- Better Auth conservé jusqu'à la qualification de Trigenys Auth.
- Pas de reconstruction des services mutualisés.

**Ordre des incréments** (après fusion de #141 et #143) : BE-10.1, puis BE-02.3 (avec #66), BE-09.1, BE-04.1, BE-04.2, BE-04.3, BE-03.1. Chaque incrément livre :
- le contrat OpenAPI et les types générés ;
- les tests et la preuve CI ;
- les limites résiduelles.

**Vigilance**
- Ne pas toucher aux workflows de staging, qu'un autre agent qualifie (#139, #140, AppFactory #280 à #283).
- Aucun déploiement en production ni passage d'une intégration en `live` sans accord explicite.
- L'arbre de travail est partagé : des modifications `apps/web` non commitées appartiennent à l'agent frontend. Ne jamais les indexer, les remiser ni les annuler ; toujours `git add` avec des chemins explicites.

## 2026-12-07 15:35 — Course R-02 prouvée en CI ; BE-10.1a ouverte

- **#143** : CI [47842277584](https://github.com/Trigenys/trigenys-studio/actions/runs/47842277584), commit 607b519.
  - Job `api` avec un service `postgres:17-alpine` (`--memory 1g --cpus 2`) : 52 fichiers, 364/364 tests, **aucun ignoré**. `content-version-race.pg.test.ts` a donc tourné sur un PostgreSQL réel.
- **#144** (`feat/health-served-version`, BE-10.1a) : `/health.build` (`versionId`, `tag`, `createdAt`) lu à l'exécution depuis `CF_VERSION_METADATA` ; `null` tant que la liaison n'est pas déclarée.
  - **BE-10.1b, sur autorisation explicite** : déclarer `version_metadata` dans `wrangler.production.jsonc`. Ce fichier déclenche `appfactory-infrastructure.yml`, donc une **mise en production** dès la fusion.
  - Le tag de version égal au SHA du commit relève d'AppFactory (platform-first).
- Suite : BE-02.3 avec #66 (éditeur web : adoption de `baseVersionId`, coordination avec Gemini), puis BE-09.1.
