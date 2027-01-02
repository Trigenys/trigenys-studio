# Backend baseline — Trigenys Studio (BE-00)

- **Relevé** : 2026-12-07, branche `main` au commit `4f1e70c`.
- **Lecteurs** : ingénieurs backend et frontend (dont la refonte V3 dans `apps/web/`), propriétaire produit.
- **Règle de lecture** : chaque affirmation renvoie à un fichier, une commande ou une preuve GitHub. Une documentation ancienne ne prouve rien sur l'état réel.

## 1. Échelle de maturité utilisée partout

| Niveau | Signification | Preuve exigée |
|---|---|---|
| DOCUMENTED | Le contrat est publié | `packages/contracts/openapi.json`, ADR ou doc d'architecture |
| IMPLEMENTED | Le code existe sur `main` | Fichier source |
| TESTED | Des tests pertinents passent | Suite Vitest/PGlite verte, nom du fichier de test |
| INTEGRATED | Une connexion réelle à un système externe est démontrée | Run, journal ou réponse réelle datés |
| QUALIFIED | Les critères d'acceptation métier sont satisfaits, preuves à l'appui | Case cochée dans une issue, avec un lien vers la preuve |
| DEPLOYED | La version tourne dans un environnement nommé | Réponse de l'environnement, run de release |

Ces niveaux ne s'impliquent pas les uns les autres. Une route peut être DEPLOYED sans être QUALIFIED.

## 2. Pile vérifiée (`services/api/package.json`)

| Brique | Version | Rôle |
|---|---|---|
| Hono + `@hono/zod-openapi` | 4.13 / 1.6 | Routage, validation Zod, génération OpenAPI 3.1 |
| Drizzle ORM / drizzle-kit | 0.45 / 0.31 | Schéma, migrations SQL versionnées |
| `postgres` + Hyperdrive | 3.4 | Pilote PostgreSQL (Neon) via Cloudflare Hyperdrive |
| Better Auth (+ passkey, magic link) | 1.7 | Sessions web et mobile |
| `jose` | 6.2 | Vérification des jetons OIDC Trigenys Auth (MCP distant) |
| `@modelcontextprotocol/sdk` + `@hono/mcp` | 1.32.2 / 0.3.5 | Serveur MCP Streamable HTTP |
| `@anthropic-ai/sdk` | 1.5 | Adaptateur LLM de l'assistant (mode `live` inactif) |
| Vitest + PGlite | — | Tests d'intégration sur un vrai PostgreSQL embarqué |

## 3. Surfaces exposées par le Worker

| Surface | Chemin | Contrat | Source |
|---|---|---|---|
| API REST métier | 74 chemins, 92 opérations, 13 tags | OpenAPI 3.1 généré depuis le code | `src/app.ts`, `src/routes/*` |
| Authentification | `/api/auth/*` | Better Auth (hors OpenAPI) | `src/app.ts:165` |
| Ressource protégée OAuth | `/.well-known/oauth-protected-resource*` | RFC 9728 (hors OpenAPI) | `src/auth/protected-resource.ts` |
| MCP | `/mcp` | 48 outils, chacun relayé vers une route REST | `src/mcp/tools.ts`, `src/mcp/dispatch.ts` |
| Web app | `/*` (assets) | SPA servie par le Worker (ADR 0016) | `src/web/spa.ts` |
| Tâches planifiées | cron `*/30 * * * *` | Outbox publication, alertes, annuaire, métriques, roadmaps (horaire), réconciliation | `src/index.ts`, `src/publishing/scheduled.ts` |

**Écarts par rapport à la photographie initiale du brief.** L'OpenAPI confirme 92 opérations sur 74 chemins. Le serveur MCP expose **48 outils sur `main`**, et non 32 : les outils séries éditoriales, veille, archivage et comptes sociaux ont été ajoutés depuis. Les 48 outils pointent tous vers une route REST existante (contrôle par script, voir `API-INVENTORY.md`).

**Garantie de sécurité MCP.** `dispatcherFor` (`src/mcp/dispatch.ts`) rejoue la route REST dans le même processus, avec les identifiants de l'appelant. La requête traverse donc la même chaîne de middlewares : CORS, session, RBAC, audit et idempotence. Aucun outil ne peut faire plus que la route REST qu'il appelle. Cette règle s'impose à tout nouvel outil.

## 4. Données

- **18 migrations** SQL (`services/api/drizzle/0000` à `0017`), toutes additives à ce jour. La migration `0001_audit_append_only` installe un trigger qui interdit UPDATE et DELETE sur `audit_event`.
- **Droits du journal d'audit**, en complément du trigger :
  - staging : UPDATE, DELETE, TRUNCATE et TRIGGER sont révoqués pour le rôle runtime (#117, GitOps 47308469787), ce que confirme une relecture indépendante du 2026-12-04 ;
  - production : aucune preuve équivalente (R-04).
- **34 tables** (`src/db/schema.ts`) :
  - identité : `user`, `session`, `account`, `verification`, `passkey`, `role_assignment`, `audit_event` ;
  - pipeline éditorial : `product`, `task`, `content_version`, `comment`, `approval`, `task_transition`, `idempotency_key` ;
  - dossier : `task_source`, `ai_interaction`, `import_item` ;
  - visuels : `visual_format`, `brand_kit`, `visual_asset` ;
  - publication : `social_account`, `delivery`, `delivery_attempt` ;
  - reporting : `contract_objective`, `metric_snapshot` ;
  - alertes : `alert`, `notification_preference`, `notification_dispatch` ;
  - veille : `watch_report`, `watch_action` ;
  - séries : `editorial_series`, `editorial_season`, `editorial_episode`, `editorial_production_lease`.
- **Machine d'états des tâches** (`src/pipeline/definition.ts`) : 12 états, de `qualifying` à `measured`.
  - Gardes : `has_content`, `approval_valid`.
  - L'approbation est liée au `contentHash` de la dernière version et au `assetSetHash` des visuels.
  - Un changement de contenu ou de visuel pendant `awaiting_approval` ou `approved` renvoie la tâche en `preparing`.
  - Les états `scheduled`, `published` et `measured` sont figés.
  - L'auto-approbation est interdite et la tentative est auditée (`src/routes/tasks.ts:778-791`).
- **Machine d'états des livraisons** : `draft → scheduled → sending → handed_off → sent | failed | cancelled`.
  - Chaque tentative est tracée dans `delivery_attempt`.
  - L'outbox est relancée par le cron.
  - Une livraison n'est envoyée que si la version et l'approbation n'ont pas changé depuis la programmation (`src/publishing/dispatch.ts:190`).

## 5. Garanties transverses présentes

| Garantie | Mécanisme | Où |
|---|---|---|
| Idempotence des écritures | En-tête `Idempotency-Key`, table `idempotency_key`, empreinte de la requête | `src/idempotency.ts`, 10 fichiers de routes |
| Concurrence optimiste (tâche) | Champ `version` dans `PATCH /tasks/{id}`, 409 « Stale version » | `src/routes/tasks.ts:583-618` |
| Concurrence (séries) | Révisions et baux de production avec jeton de fencing | `src/editorial/*`, `docs/architecture/editorial-production-leases.md` |
| Erreurs | RFC 9457 `application/problem+json` | `src/problem.ts` |
| Audit | `audited()` dans la même transaction que l'écriture ; décisions `allowed` et `denied` | `src/auth/audit.ts` |
| RBAC | 3 rôles (`admin`, `operator`, `reviewer`), attribution globale ou par produit, source `local` ou `idp`, 24 permissions | `src/auth/rbac.ts` |
| Adaptateurs d'intégration | Mode `mock` ou `live` par intégration ; un mode `live` sans secret échoue au démarrage avec un message exploitable | `src/integrations/registry.ts` |

## 6. Environnements (constat du 2026-12-07)

| Environnement | Worker | État observé | Intégrations |
|---|---|---|---|
| Production | `trigenys-studio-api` (workers.dev) | `GET /health` 200, `GET /health/ready` 200 `database: ok` | `cms`, `email`, `whatsapp`, `media` en `live` ; `publisher`, `radar`, `metrics`, `llm` en `mock` |
| Staging | `trigenys-studio-staging-api` | Worker réservé ; base isolée migrée puis renouvelée pour le schéma séries (#136, #137) ; ACL d'audit durcies (#117) ; qualification runtime en cours (#139, AppFactory #280/#282/#283) | Toutes en `mock` |

**Traçabilité du déploiement : lacune.**
- `/health` renvoie `version: 0.1.0`, figée depuis le bootstrap. Les PR Release Please #18, #20, #21 et #30 sont ouvertes depuis le 2026-11-05.
- Le dernier run `appfactory-infrastructure.yml` réussi date du 2026-12-06, sur `f0b1fc9`. Le workflow `release.yml` qui tourne à chaque push n'exécute que Release Please : il ne déploie pas.
- Pourtant, les routes séries éditoriales arrivées après ce commit répondent en production : l'outil MCP `list_editorial_seasons` a renvoyé `{"items":[]}` le 2026-12-07.
- Le commit réellement servi n'est donc **pas démontrable** depuis l'extérieur. Voir le risque R-01.
- Revérifié le 2026-12-07 à 14:16 UTC : `/health` renvoie toujours `0.1.0`, avec `database: unchecked`. Aucun nouveau run de déploiement n'a eu lieu depuis `f0b1fc9`.

## 7. Résultat des contrôles locaux

Voir la section « Preuves » de `BACKEND-REFACTOR-ROADMAP.md` : typecheck, `openapi:check` et suite Vitest exécutés sur ce commit.

## 8. Documents liés

- [API-INVENTORY.md](API-INVENTORY.md) : chaque opération, son consommateur web, son outil MCP, ses tests.
- [DOMAIN-CAPABILITY-MATRIX.md](DOMAIN-CAPABILITY-MATRIX.md) : capacités par domaine et confrontation aux 28 maquettes V3.
- [INTEGRATION-INVENTORY.md](INTEGRATION-INVENTORY.md) : intégrations externes et leur niveau réel.
- [BACKEND-RISK-REGISTER.md](BACKEND-RISK-REGISTER.md) : risques classés.
- [BACKEND-REFACTOR-ROADMAP.md](BACKEND-REFACTOR-ROADMAP.md) : phases, critères d'acceptation, preuves attendues.
- [SHARED-SERVICES-CAPABILITY-MATRIX.md](SHARED-SERVICES-CAPABILITY-MATRIX.md) et documents BE-01.
