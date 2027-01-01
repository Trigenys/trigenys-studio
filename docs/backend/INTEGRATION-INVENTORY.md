# Integration inventory — Trigenys Studio (BE-00)

- **Relevé** : 2026-12-07.
- **Sources** :
  - `services/api/src/integrations/registry.ts` ;
  - `services/api/wrangler.production.jsonc` et `wrangler.staging.jsonc` ;
  - `GET /health` en production ;
  - issue #66.
- **Règle** : un adaptateur `live` n'est créé que si ses secrets et URL sont présents. Sinon le Worker refuse de démarrer, avec un message exploitable. Un mode `live` sans contrat qualifié reste interdit (#66).

| Intégration | Adaptateur | Prod | Staging | Secrets et config requis | Niveau atteint | Critère ouvert |
|---|---|---|---|---|---|---|
| `cms` : Trigenys Insight | `integrations/insight` | live | mock | `INSIGHT_BASE_URL`, `INSIGHT_STUDIO_INVENTORY_TOKEN` | QUALIFIED en lecture (#66, 2026-12-04) | Import des brouillons et réconciliation des export IDs |
| `radar` : Editorial OS | `integrations/editorial-os` | mock | mock | `EDITORIAL_OS_BASE_URL`, `EDITORIAL_OS_RADAR_VERTICAL`, client Access dédié | IMPLEMENTED, TESTED | URL déployée et contrat `GET /api/operator/runs` (#66 P0) |
| `publisher` : Buffer | `integrations/buffer` | mock | mock | `BUFFER_API_KEY` | TESTED ; mapping Facebook/Threads qualifié avec fournisseur simulé (#126) | Secret, inventaire des canaux, verrou de publication partagé |
| `metrics` | `http-json` | mock | mock | `METRICS_BASE_URL`, `METRICS_TOKEN` | TESTED | Contrat SEO Monitor et statistiques sociales (#66 P2) |
| `llm` : Anthropic | `integrations/anthropic` | mock | mock | `ANTHROPIC_API_KEY`, `LLM_MODEL` | TESTED | Budget, modèle, provenance (#66 P2) |
| `email` : Notify | `integrations/notify` | live | mock | `NOTIFY_EMAIL_BASE_URL`, `NOTIFY_EMAIL_INGEST_KEY` | INTEGRATED (secrets posés le 2026-11-19) | Preuve de réception, distinction staging/prod (#66 P0) |
| `whatsapp` : Notify / WAHA | `integrations/notify` | live | mock | `NOTIFY_WHATSAPP_BASE_URL`, `NOTIFY_WHATSAPP_INGEST_KEY` | INTEGRATED | Repli et réception (#66 P0) |
| `media` : R2 privé | `integrations/r2` | live (`trigenys-studio-media`) | bucket isolé `staging-trigenys-studio-media-isolated` | binding `VISUALS` | DEPLOYED | — |
| Roadmaps : AppFactory | service binding `ROADMAP_BROKER` (`RoadmapBroker`) | `ROADMAP_SYNC_ENABLED=true` | — | binding inter-Worker, sans secret | INTEGRATED | Qualification de la fraîcheur affichée |
| Workflows : AppFactory | service binding `WORKFLOW_BROKER` (`WorkflowBroker`) | `probe` | — | binding | Sondage seul | Liste blanche des workflows et approbations (BE-07) |
| Annuaire et OIDC : Trigenys Auth | `auth/oidc.ts`, `auth/directory.ts` | ? | ? | issuer, audience | TESTED | Voir `SHARED-SERVICES-CAPABILITY-MATRIX.md` |
| Base : Neon via Hyperdrive | binding `HYPERDRIVE` | ✓ | ✓ (base isolée) | géré par AppFactory | DEPLOYED, migrations qualifiées en staging | ACL d'audit : durcies et relues en staging (#117) ; production à démontrer (R-04) |

## Flux asynchrones

| Flux | Déclencheur | Garanties |
|---|---|---|
| Outbox de publication | cron `*/30` et `POST /deliveries/dispatch` | Tentatives tracées, reprise, contrôle version et approbation avant envoi, réconciliation `unknown` |
| Alertes | cron | Réconciliation idempotente par type |
| Notifications d'assignation | écriture de tâche | `notification_dispatch` avec les statuts `pending`, `sending`, `sent`, `failed`, `skipped` |
| Annuaire | cron | Synchronisation des rôles `idp` |
| Roadmaps | cron horaire et rafraîchissement sur événement | Cache R2, fraîcheur de 2 h, données périmées acceptées 24 h au plus, 12 projets au plus |
| Métriques | cron | Mode mock en production |

## Règles de non-activation

Aucune intégration ne passe en `live` dans ce chantier. Le passage d'une intégration en `live` exige trois conditions :
1. un contrat qualifié en staging ;
2. un secret posé par le mécanisme approuvé, sans valeur dans le dépôt ;
3. l'accord explicite du propriétaire.
