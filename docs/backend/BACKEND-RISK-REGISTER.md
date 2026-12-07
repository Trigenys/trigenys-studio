# Backend risk register — Trigenys Studio (BE-00)

- **Relevé** : 2026-12-07.
- **Échelles** : probabilité (P) et impact (I) notés de 1 à 3 ; criticité = P × I.
- **Mise à jour** : chaque risque est fermé par une preuve vérifiable, jamais par une déclaration.

| ID | Risque | P | I | Crit. | Preuve du constat | Traitement | Fermeture vérifiable |
|---|---|---|---|---|---|---|---|
| R-01 | Commit servi en production non traçable : `/health` renvoie `0.1.0` figé, et le dernier run de release (`f0b1fc9`) ne contient pas les routes séries, qui répondent pourtant | 3 | 2 | 6 | `BACKEND-BASELINE.md` §6 | Exposer l'identifiant de version Cloudflare et le SHA dans `/health` (BE-10.1), via le mécanisme AppFactory | `GET /health` renvoie un SHA égal au run de release |
| R-02 | Écrasement silencieux de contenu : `POST /tasks/{id}/versions` n'a pas de garde de version de base, alors que Tiffany, l'assistant et les agents MCP (`save_content`) écrivent sur la même tâche | 2 | 3 | 6 | `src/routes/tasks.ts`, `addVersion` | **BE-02.1** (#143) : `baseVersionId` optionnel, 409 en cas de conflit, rétrocompatible. Réduit le risque pour les clients qui envoient le champ ; un client qui l'omet reste exposé | Tous les producteurs de versions protégés (voir `contracts/CONTENT-VERSION-CONCURRENCY.md`) ; course PostgreSQL réelle qualifiée |
| R-03 | Publication accidentelle pendant la qualification Buffer ou séries | 1 | 3 | 3 | `INTEGRATION_PUBLISHER_MODE=mock` | Garder le mode mock ; verrou de publication partagé (#66 P0) | Test de programmation contrôlé sans envoi |
| R-04 | Journal d'audit en production : le trigger append-only (migration `0001`) est actif, mais la révocation des droits UPDATE, DELETE, TRUNCATE et TRIGGER du rôle runtime n'est **démontrée qu'en staging** | 1 | 2 | 2 | Staging : #117, GitOps [47308469787](https://github.com/Trigenys/trigenys-studio/actions/runs/47308469787), relecture indépendante du 2026-12-04 (`docs/staging-qualification.md`). Production : aucune preuve | **Staging : fermé.** Production : réconciliation d'ACL portée par le chemin de production d'AppFactory (platform-first), sur le modèle de `src/db/staging-audit-acl.ts`. **Aucune migration Studio** : une migration Drizzle ne connaît pas le rôle runtime | Relecture ACL indépendante en production sous le rôle runtime |
| R-05 | Aucune lecture du journal d'audit par l'API : les écrans 15 et 21 n'ont pas de source | 3 | 1 | 3 | Absent de l'OpenAPI | BE-09.1 : `GET /audit-events`, réservé aux admins, paginé par curseur | Tests RBAC et de pagination |
| R-06 | Deux systèmes d'identité (Better Auth et OIDC Trigenys Auth) qui divergent | 2 | 2 | 4 | `src/auth/*` | Migration progressive, sans désactiver Better Auth avant équivalence (BE-01) | Matrice d'équivalence signée |
| R-07 | Portabilité Windows : `openapi:check` signale un faux écart CRLF, et `roadmaps.test.ts` lit sa fixture via `URL.pathname` | 3 | 1 | 3 | Run local du 2026-12-07 | Normaliser les fins de ligne dans la comparaison ; utiliser `fileURLToPath` | `openapi:check` et suite complète verts sous Windows |
| R-08 | Release Please bloqué : PR #18, #20, #21 et #30 ouvertes depuis le 2026-11-05 | 3 | 1 | 3 | `gh pr list` | Décision du propriétaire : fusionner ou fermer | Version publiée alignée sur `main` |
| R-09 | Pourcentages d'avancement calculés depuis des statuts GitHub insuffisants (écrans 03 à 05) | 2 | 2 | 4 | Brief, §9 | Ne pas exposer de pourcentage sans preuve ; fournir des comptes et la fraîcheur | Contrat roadmaps sans champ `percent` dérivé |
| R-10 | Glissement de périmètre : les 28 maquettes décrivent un ERP (CRM, finance, fichiers) | 3 | 2 | 6 | Design Review V3, §1 condition 4 | Phasage P0, P1, P2 ; services externes propriétaires de leurs données | `REUSE-DECISIONS.md` respecté en revue de PR |
| R-11 | Faux backend créé pour satisfaire une maquette | 2 | 3 | 6 | Brief, §5 | Les données non branchées sont déclarées « non renseigné » par contrat, jamais simulées | Revue de contrat |
| R-12 | Co-auteur d'une tâche approbateur : la règle des quatre yeux ne compare que l'auteur de la **dernière** version | 1 | 2 | 2 | `src/routes/tasks.ts:778` | À arbitrer par le métier avant d'élargir la règle | Décision consignée |
| R-13 | Travail concurrent d'autres agents (staging AppFactory #139 à #283, PR #140) | 2 | 2 | 4 | Commentaires #66 du 2026-12-07 | Ne pas toucher aux workflows staging ni à `PASSATION` hors ajout ; branches dédiées | Aucun conflit de fusion |

## Fraîcheur des constats (revérifiés le 2026-12-07 à 14:16 UTC)

| Constat | Résultat de la revérification |
|---|---|
| R-01 : commit servi non traçable | Confirmé. `/health` renvoie `0.1.0` et `database: unchecked`. Dernier run `appfactory-infrastructure.yml` sur `f0b1fc9`. `release.yml` ne déploie pas. |
| R-04 : ACL d'audit | **Corrigé.** Le constat initial reprenait un état du staging antérieur à #117. Staging fermé ; production non démontrée. |
| R-08 : Release Please | Confirmé : #18, #20, #21 et #30 toujours ouvertes. |
| `main` | Inchangé depuis `4f1e70c` à l'heure du relevé. |
