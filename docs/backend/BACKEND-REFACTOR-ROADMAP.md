# Backend refactor roadmap — Trigenys Studio

- **Relevé** : 2026-12-07.
- **Source de vérité** : les issues GitHub (`Trigenys/trigenys-studio`). Ce document trace le découpage ; l'avancement se lit dans les issues et les PR, pas ici.
- **Règles transverses** :
  - toute évolution de contrat est additive ;
  - toute migration est non destructive et qualifiée d'abord en staging ;
  - tout nouvel outil MCP relaie une route REST (`dispatcherFor`) ;
  - aucune intégration ne passe en `live` sans accord explicite (voir `INTEGRATION-INVENTORY.md`).

## Jalons

| Jalon | Contenu | Critère de sortie | Échéance cible |
|---|---|---|---|
| M0 — Base | BE-00, BE-01 publiés ; R-07 fermé ; R-02 réduit | PR de docs fusionnée ; BE-02.1 fusionné avec la course PostgreSQL qualifiée | 2026-12-11 |
| M1 — Éditorial prêt pour Tiffany | BE-02 (#66 P0) | Cases P0 de #66 cochées avec preuves | 2026-12-23 |
| M2 — Cockpit | BE-04, BE-09.1, BE-10.1 | Contrats publiés, consommés par la refonte V3 | 2027-01-20 |
| M3 — Portfolio et veille | BE-03, BE-05 | Contrats publiés, provenance exposée | 2027-02-17 |
| M4 — Hors P0 | BE-06, BE-07, BE-08 | Cadrage validé par le propriétaire avant tout code | après M3 |

> **Arbitrage du 2026-12-08 (propriétaire).** Typologie des produits (BE-03.1) décidée : `PRODUCT`, `SHARED_SERVICE`, `INTERNAL_PLATFORM`, `MEDIA`, `R_AND_D`, indépendante de la maturité et du modèle économique (#176). Le SSO web (BE-01.1) et la traçabilité mutualisée du SHA servi (BE-10.1b) sont **reportés après la livraison V3**. Aucun nouveau chantier non bloquant avant la livraison.

## P0

| ID | Tâche | Dépend de | Critères d'acceptation | Preuve attendue |
|---|---|---|---|---|
| BE-00 | Audit backend (6 documents) | — | Chaque statut renvoie à une preuve | PR de docs |
| BE-01 | Qualification des 11 services mutualisés | — | Décision Adopt / Adapt / Learn / Build-not pour chaque service | `REUSE-DECISIONS.md` |
| BE-02.1 | Garde de conflit à l'enregistrement d'une version (R-02) | — | `baseVersionId` optionnel. Absent : comportement inchangé. `null` sur une tâche qui a déjà une version : 409. Id différent de la dernière version : 409 « Stale content version ». Disponible aussi via MCP `save_content`. Contrat additif. | Tests REST et MCP, `openapi:check` vert, client régénéré |
| BE-02.2 | Portabilité Windows de la chaîne de contrôle (R-07) | — | `openapi:check` insensible aux fins de ligne ; fixture roadmaps lue via `fileURLToPath` | Suite complète et `openapi:check` verts sous Windows et Linux |
| BE-02.3 | Critères P0 restants de #66 : Radar, Notify, verrou de publication ; adoption de `baseVersionId` par l'éditeur web | Accès Cloudflare dédié (Radar), accord du propriétaire, coordination avec la refonte V3 | Voir #66 et `contracts/CONTENT-VERSION-CONCURRENCY.md` | Cases cochées avec preuves datées |
| BE-10.1 | Traçabilité du déploiement (R-01) | Mécanisme de version d'AppFactory | `/health` expose le SHA et l'identifiant de version servis ; champ additif | Réponse de production égale au run de release |

## P1

| ID | Tâche | Dépend de | Critères d'acceptation | Preuve attendue |
|---|---|---|---|---|
| BE-04.1 | Agrégat de briefing (écrans 01 et 02) | BE-02 | Chaque bloc porte une source, un horodatage et un état `fresh`, `stale` ou `unavailable` ; aucune valeur simulée | Tests de contrat, y compris une source indisponible |
| BE-04.2 | Boîte de réception unifiée : alertes, assignations, approbations en attente (écrans 18 et 21) | BE-04.1 | Pagination par curseur, marquage lu idempotent, filtrage RBAC | Tests RBAC |
| BE-04.3 | Recherche globale ⌘K (écran 28) | — | Réservée aux objets autorisés pour l'appelant ; limite et temps de réponse bornés | Tests d'autorisation négatifs |
| BE-09.1 | Lecture du journal d'audit (R-05, écrans 15 et 21) | — | `GET /audit-events` réservé aux admins, filtré et paginé par curseur, sans données secrètes | Tests RBAC et de pagination |
| BE-09.2 | ACL d'audit en production (R-04 ; le staging est déjà fait par #117) | Chemin de production d'AppFactory | Réconciliation d'ACL portée par AppFactory, sur le modèle de `src/db/staging-audit-acl.ts` ; aucune migration Studio | Relecture ACL indépendante en production |
| BE-03.1 | Typologie de produit et dépendances (écrans 03 à 05) | Décision métier | Champs additifs, sans pourcentage dérivé (R-09) | Migration qualifiée en staging |
| BE-01.1 | SSO web via Trigenys Auth (écran 24) | Matrice d'équivalence | Better Auth reste actif jusqu'à l'équivalence démontrée | Plan de migration validé (R-06) |

## P2 (cadrage avant code)

| ID | Sujet | Condition préalable |
|---|---|---|
| BE-05 | Provenance des signaux de veille (écran 09) | Radar qualifié en lecture |
| BE-06 | Documents et preuves (écrans 19, 25, 27) | Contrat Storage qualifié ; décision Sign |
| BE-07 | Registre d'agents et exécutions (écrans 10 et 11) | Dispatch de workflows sorti du mode `probe` côté AppFactory |
| BE-08 | CRM et finance (écrans 16, 17, 22) | Décision du propriétaire ; aucune comptabilité parallèle ; XAF comme devise principale |

## Preuves du relevé (2026-12-07, `main` au commit `4f1e70c`, Windows 11)

| Contrôle | Résultat |
|---|---|
| `tsc --noEmit` (services/api) | 0 erreur |
| Vitest (`--no-file-parallelism`) | 340 tests verts sur 51 fichiers ; `roadmaps.test.ts` échoue au chargement sous Windows seulement (R-07) |
| `openapi:check` | Écart signalé, mais sans différence de contenu après régénération : faux positif dû aux fins de ligne (R-07) |
| Inventaire des contrats | 92 opérations, 48 outils MCP, 0 outil sans route REST |
