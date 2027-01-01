# Plan de livraison Studio V3 — staging puis production

Statut : **plan**, aucune action exécutée. Source : `docs/staging-qualification.md`, workflows `.github/workflows/*`, `services/api/wrangler.{staging,production}.jsonc`, `.appfactory/*`. Aucune recherche externe n'a été nécessaire : les mécanismes (AppFactory GitOps, reçus de qualification, Worker réservé) sont déjà documentés dans le dépôt.

## 1. État de départ (constaté dans le dépôt)

- Staging : Worker `trigenys-studio-staging-api` **réservé et vide** (2026-12-06), Neon, Hyperdrive et R2 isolés qualifiés, 15 migrations vérifiées. Pas d'ingress public, pas d'origine d'authentification staging, pas de cron, intégrations en mock.
- Hors staging : migrations `0016`, `0017` et `0018` (documents) ne sont pas encore qualifiées sur la base staging.
- Production : Worker `trigenys-studio-api` existant, cron toutes les 30 minutes, Better Auth conservé. L'état réel de son journal de migrations n'est pas relu ici : à constater en P0.
- Livré côté code (main) : API V3 des lots 1 à 4 (#144, #145, #147, #149). Frontend V3 : PR #150 en cours, hors de ce plan.
- Contrat de déploiement : `release.yml` ne fait que Release Please (versions et notes), il ne déploie pas.

## 2. Principes

1. Un seul chemin : GitOps AppFactory (migrations, ACL, reçus). Pas de `wrangler deploy` manuel, pas de second environnement concurrent.
2. Migrations **additives uniquement** (0016 à 0018 : `CREATE`, aucun `DROP`). Retour arrière = redéploiement de la version précédente du Worker ; les tables ajoutées restent inertes.
3. Données de test synthétiques. Aucune donnée de Tiffany pour un test destructif ou de publication.
4. Intégrations externes (CMS, Radar, Buffer, Notify) : mock en staging. En production, les modes ne changent pas dans cette livraison.
5. Un reçu de qualification valide (fenêtre de 15 minutes) sur la révision exacte de main précède chaque étape.

## 3. Staging

| Étape | Contenu | Preuve de sortie | Accord |
|---|---|---|---|
| S0 Figer la révision | Choisir le SHA de main (frontend inclus s'il est fusionné). Build offline `staging-build-evidence` + reçu `studio-build-qualification` sur ce SHA. | Reçus verts, empreintes archivées | non |
| S1 Migrations | Run GitOps de migration staging pour `0016`–`0018`, puis vérificateur lecture seule `verify-staging-db.ts`. | 18 migrations, tables attendues, ACL runtime (SELECT/INSERT seulement sur `audit_event`), trigger append-only | non (périmètre staging déjà approuvé) |
| S2 Ingress et auth staging | Qualifier un accès protégé et une origine d'authentification **propres au staging** (aujourd'hui absents). | Requête authentifiée possible sans aucun secret de production | **oui** (nouvelle exposition) |
| S3 Déploiement du Worker staging | Upload de version sur le Worker réservé via le mécanisme revu, après confrontation à `.appfactory/staging-worker-identity.json`. | `/health` renvoie le SHA et la version servis ; bindings relus | **oui** |
| S4 Recette runtime | Voir §5. Jeu de données synthétique. | Rapport de recette archivé dans l'issue #66 | non |
| S5 Décision | Revue RAIDER, liste des écarts, go ou no-go pour la production. | Compte rendu signé dans #66 | **oui** |

Blocage connu : S2 et S3 dépendent de décisions hors Studio (ingress protégé, origine d'authentification staging). Tant qu'elles manquent, la recette runtime est impossible et la CI ne la remplace pas (déjà indiqué dans `docs/staging-qualification.md`).

## 4. Production

**Correctif du 2026-12-08 (voir LESSON-STUDIO-2026-021).** La première version de ce plan supposait que la migration et le déploiement de production étaient des étapes séparées, chacune soumise à accord. C'est faux. **Fusionner sur `main`, c'est déployer en production.**

Deux mécanismes automatiques agissent à chaque fusion :

- **Workers Builds.** L'intégration Git Cloudflare construit puis déploie le Worker `trigenys-studio-api` à chaque push sur `main` (commande de build `npm run check`). Un échec de build conserve la version précédente.
- **`appfactory-infrastructure.yml`.** Ce workflow applique les migrations (`drizzle-kit migrate`, idempotent) dès qu'un push sur `main` touche `services/api/drizzle/**`. Il redéclenche ensuite un Workers Build via la release AppFactory.

L'accord de production porte donc sur **la fusion elle-même**.

Depuis le garde de schéma :

- `npm run check` refuse le build de production quand `/health/ready` montre une base en retard sur le journal du commit. La version précédente reste alors en ligne jusqu'à la migration, puis le build relancé par la release passe.
- `/health/ready` expose `migrations.state`, `applied` et `latestAppliedAt`, ce qui donne la preuve directe de l'état de la base.

| Étape | Contenu | Preuve de sortie | Accord |
|---|---|---|---|
| P0 Constat | Avant de fusionner une PR qui ajoute des migrations, relire `/health/ready` (`migrations`) et la version servie. | Écart connu, sans surprise | non |
| P1 Sauvegarde | Point de restauration Neon (PITR, heure notée) **avant la fusion** d'une PR qui ajoute des migrations. | Heure de restauration notée | **oui** (avec la fusion) |
| P2 Fusion = migration + déploiement | La fusion déclenche `appfactory-infrastructure.yml` (migration puis release du Worker) et Workers Builds (bloqué par le garde tant que la base est en retard). Pour rejouer une migration manquante : `workflow_dispatch` du même workflow. | `/health/ready` : `migrations.state = current`, run d'infrastructure vert | **oui explicite** (la fusion) |
| P3 Identité servie | Ajouter le SHA servi à `/health` (BE-10.1b) : modifie `wrangler.production.jsonc`, ce qui déclenche aussi le workflow d'infrastructure. | `/health` égal au run de release | **oui explicite, séparé** |
| P4 Vérification | Smoke tests en lecture seule puis un cycle d'écriture sur données dédiées (§5, colonne production). | Tous verts, aucune erreur 5xx dans l'observabilité Workers sur 30 minutes | non |
| P5 Clôture | Notes de version Release Please, entrée de passation, issue #66 mise à jour. | Traçabilité complète | non |

Rollback : redéployer la version Worker précédente (immédiat, sans toucher aux données). Restauration Neon uniquement en cas de corruption, jamais pour une simple régression applicative. Critères d'arrêt : 5xx persistants, échec de `/health/ready`, écart de journal de migrations, tentative d'écriture refusée de façon inattendue sur `audit_event`.

## 5. Tests et recette

| Niveau | Staging | Production |
|---|---|---|
| Existant (CI) | Vitest API (397), `openapi:check`, contrats, e2e web, accessibilité, Lighthouse, build staging | identique, sur le SHA déployé |
| Santé | `/health`, `/health/ready` (SHA servi, base) | idem |
| Authentification et RBAC | 401 sans session ; 403 audité pour un rôle insuffisant ; périmètre produit respecté sur `/portfolio`, `/search`, `/inbox`, `/documents` | lecture seule avec un compte réel autorisé |
| Audit | une écriture produit une ligne `audit_event` ; UPDATE et DELETE refusés | lecture de `/audit-events` seulement |
| Documents | création, nouvelle version, no-op sur contenu identique, téléchargement (en-têtes `attachment` et `nosniff`), refus d'un fichier dont le type ment, refus de plus de 5 Mio | un document d'essai créé puis conservé, nom explicite, aucune donnée client |
| Idempotence | rejouer une création avec `Idempotency-Key` renvoie le même document | non rejoué |
| Automatisations | `/automations` reflète le mode mock | `/automations` : états conformes à la configuration |
| Non-régression | parcours éditorial existant (tâches, contenu, approbation) en mock | lecture seule |
| Publication | **interdite** : aucune publication, aucun envoi Notify | **interdite** |

Skills à mobiliser : `quality-engineering` et `automated-test-strategy` (stratégie), `webapp-testing` et `playwright-cli` (parcours e2e), `database-migration-data-integrity` (relecture des migrations), `verification-before-completion` (preuves avant tout « terminé »).

## 6. Risques

- R1 Ingress et auth staging non qualifiés : bloque S2 à S4. Mitigation : décision à porter dans #66.
- R2 Reçu de qualification expiré (15 minutes) : le renouveler juste avant chaque étape.
- R3 Dérive entre le journal de production et le dépôt : P0 obligatoire avant toute migration.
- R4 Stockage documentaire provisoire (MediaStore, #148) : les clés sont adressées par contenu, donc la bascule vers Trigenys Storage est réversible ; aucune donnée sensible attendue au démarrage.
- R5 Quota Neon ou R2 : vérifier le coût avant S1 (principe d'AppFactory #66).

## 7. Décisions attendues de toi

1. Feu vert pour S0 et S1 (aucune exposition, périmètre staging déjà approuvé).
2. Décision sur l'ingress protégé et l'origine d'authentification staging (S2).
3. Accord explicite pour toute fusion sur `main` qui touche la production (P1 + P2 vont ensemble). Accord séparé pour P3 (BE-10.1b).
