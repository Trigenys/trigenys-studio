# API inventory — Trigenys Studio (BE-00)

- **Relevé** : 2026-12-07, `main` au commit `4f1e70c`.
- **Source** : `packages/contracts/openapi.json`, généré depuis le code par `services/api/scripts/export-openapi.ts`.
- **Lecteurs** : équipes backend et frontend. Ce tableau sert de matrice commune des contrats, à confronter au `SCREEN-API-MAPPING.md` du chantier frontend.

## Comptages vérifiés

| Élément | Valeur | Méthode |
|---|---|---|
| Chemins OpenAPI | 74 | Clés de `paths` |
| Opérations REST | 92 | Méthodes GET, POST, PUT, PATCH et DELETE |
| Outils MCP | 48 | `TOOLS` de `services/api/src/mcp/tools.ts` |
| Outils MCP sans route REST | 0 | Chaque `toRequest()` est rapproché d'une opération OpenAPI |
| Opérations appelées par le client web ou mobile | 68 | Appels typés `GET/POST/…("/chemin")` dans `apps/web/src` et `apps/mobile` |
| Opérations couvertes par au moins un outil MCP | 46 | Rapprochement `toRequest()` × OpenAPI |
| Opérations sans consommateur web ni MCP | 13 | Voir plus bas |

**Code, OpenAPI et client TypeScript.**
- `openapi:check` compare le contrat versionné au document que le code génère. Le contrôle est vert une fois les fins de ligne normalisées.
- Sous Windows avec `core.autocrlf=true`, il signale un faux écart (risque R-07).
- Le client `@trigenys/studio-contracts` est typé depuis ce même fichier (`packages/contracts/src/schema.d.ts`). Toute route ajoutée doit donc passer par `openapi:export`, puis par la régénération du client.

**Surfaces hors OpenAPI.** Ces surfaces existent bien, mais leur contrat n'est pas publié dans l'OpenAPI :
- `/api/auth/*` (Better Auth) ;
- `/mcp` ;
- `/.well-known/oauth-protected-resource*` ;
- les assets de la SPA.

## Opérations sans consommateur web ni MCP (13)

Ce sont des routes d'exploitation ou d'administration, ou des binaires chargés par balise `<img>`. Aucune n'est inutilisée par construction.

| Opération | Lecture |
|---|---|
| `GET /health`, `GET /health/ready` | Sondes AppFactory et supervision |
| `GET/POST /roles`, `DELETE /roles/{id}`, `POST /directory/sync` | Administration RBAC sans écran (maquettes 12, 15, 23) |
| `POST /products`, `PUT /visual-formats/{id}` | Administration du catalogue sans écran (maquette 03) |
| `GET /tasks/{id}/approvals`, `GET /imports/{id}` | Détails non affichés aujourd'hui (maquettes 21, 06) |
| `GET /brand-kits/{id}/logo`, `GET /visuals/{id}/file` | Binaires privés R2 servis par `<img src>` |
| `POST /deliveries/dispatch` | Outbox de publication déclenchée à la main (admin), sinon par le cron |

## Détail par opération

Colonne « Tests » : fichiers `services/api/test/*.test.ts` qui appellent le chemin. Le repérage est heuristique (par préfixe et dernier segment). Il indique une couverture probable, pas la couverture d'un cas précis.

| Méthode | Chemin | Domaine | Web | Outils MCP | Tests API (fichiers) |
|---|---|---|---|---|---|
| GET | `/health/ready` | system | — | — | health, web-spa |
| GET | `/health` | system | — | — | health, web-spa |
| GET | `/me` | identity | oui | — | alerts, assistant, auth, directory … |
| GET | `/roles` | identity | — | — | oidc, rbac |
| POST | `/roles` | identity | — | — | oidc, rbac |
| DELETE | `/roles/{id}` | identity | — | — | oidc, rbac |
| POST | `/directory/sync` | identity | — | — | directory |
| GET | `/products` | pipeline | oui | `list_products` | assignment, bootstrap-admin, bootstrap-local, brand-kits … |
| POST | `/products` | pipeline | — | — | assignment, bootstrap-admin, bootstrap-local, brand-kits … |
| GET | `/products/{id}/assignees` | pipeline | — | `list_assignees` | assignment |
| PATCH | `/products/{id}` | pipeline | oui | — | assignment, bootstrap-admin, bootstrap-local, brand-kits … |
| GET | `/tasks` | pipeline | oui | `list_tasks` | alerts, assignment, dossier, editorial-review … |
| POST | `/tasks` | pipeline | oui | `create_task` | alerts, assignment, dossier, editorial-review … |
| GET | `/tasks/{id}` | pipeline | oui | `get_task` | alerts, assignment, dossier, editorial-review … |
| PATCH | `/tasks/{id}` | pipeline | oui | `assign_task`, `update_task`, `archive_unused_task` | alerts, assignment, dossier, editorial-review … |
| GET | `/tasks/{id}/versions` | pipeline | oui | — | alerts, dossier, mcp, pipeline … |
| POST | `/tasks/{id}/versions` | pipeline | oui | `save_content` | alerts, dossier, mcp, pipeline … |
| GET | `/tasks/{id}/comments` | pipeline | oui | — | pipeline |
| POST | `/tasks/{id}/comments` | pipeline | oui | `add_comment` | pipeline |
| GET | `/tasks/{id}/transitions` | pipeline | oui | — | alerts, dossier, editorial-review, mcp … |
| POST | `/tasks/{id}/transitions` | pipeline | oui | `move_task` | alerts, dossier, editorial-review, mcp … |
| GET | `/tasks/{id}/approvals` | pipeline | — | — | dossier, editorial-review, mcp, pipeline … |
| POST | `/tasks/{id}/approvals` | pipeline | oui | `decide_approval` | dossier, editorial-review, mcp, pipeline … |
| GET | `/tasks/{id}/sources` | dossier | oui | — | dossier |
| POST | `/tasks/{id}/sources` | dossier | oui | — | dossier |
| DELETE | `/tasks/{id}/sources/{sourceId}` | dossier | oui | — | dossier |
| GET | `/tasks/{id}/assistant` | dossier | oui | — | dossier |
| POST | `/tasks/{id}/assistant` | dossier | oui | — | dossier |
| POST | `/tasks/{id}/assistant/{interactionId}/accept` | dossier | oui | — | dossier |
| POST | `/tasks/{id}/assistant/{interactionId}/dismiss` | dossier | oui | — | dossier |
| GET | `/imports` | imports | oui | `list_imports` | imports |
| POST | `/imports/sync` | imports | oui | `sync_imports` | imports |
| GET | `/imports/{id}` | imports | — | — | imports |
| POST | `/imports/{id}/task` | imports | oui | `create_task_from_import` | imports |
| POST | `/imports/{id}/ignore` | imports | oui | `ignore_import` | imports |
| POST | `/watch/reports` | watch | — | `ingest_watch_report` | watch |
| GET | `/watch/reports` | watch | oui | `list_watch_reports` | watch |
| GET | `/watch/reports/{id}` | watch | oui | `get_watch_report` | watch |
| GET | `/watch/actions` | watch | — | `list_watch_actions` | watch |
| POST | `/watch/actions/{id}/status` | watch | oui | `set_watch_action_status` | watch |
| GET | `/visual-formats` | visuals | oui | `list_visual_formats` | brand-kits |
| PUT | `/visual-formats/{id}` | visuals | — | — | brand-kits |
| GET | `/products/{productId}/brand-kits` | visuals | oui | — | brand-kits, media-persistence, visuals |
| POST | `/products/{productId}/brand-kits` | visuals | oui | — | brand-kits, media-persistence, visuals |
| POST | `/brand-kits/{id}/approve` | visuals | oui | — | brand-kits, media-persistence, visuals |
| GET | `/brand-kits/{id}/logo` | visuals | — | — | brand-kits, media-persistence |
| GET | `/tasks/{id}/visuals` | visuals | oui | — | media-persistence, visuals |
| POST | `/tasks/{id}/visuals` | visuals | oui | `render_visual` | media-persistence, visuals |
| DELETE | `/tasks/{id}/visuals/{visualId}` | visuals | oui | — | media-persistence, visuals |
| GET | `/visuals/{id}/file` | visuals | — | — | media-persistence, visuals |
| GET | `/social-accounts` | publishing | oui | `list_social_accounts` | mcp, publishing |
| POST | `/social-accounts` | publishing | oui | `create_social_account` | mcp, publishing |
| GET | `/social-accounts/provider-channels` | publishing | oui | — | publishing |
| PATCH | `/social-accounts/{id}` | publishing | oui | `update_social_account` | mcp, publishing |
| GET | `/tasks/{id}/publish-readiness` | publishing | oui | `check_publish_readiness` | publishing |
| GET | `/tasks/{id}/deliveries` | publishing | oui | — | publishing |
| POST | `/tasks/{id}/deliveries` | publishing | oui | `schedule_task` | publishing |
| POST | `/deliveries/{id}/schedule` | publishing | oui | — | publishing |
| POST | `/deliveries/{id}/cancel` | publishing | oui | — | publishing |
| POST | `/deliveries/{id}/retry` | publishing | oui | — | publishing |
| PUT | `/deliveries/{id}/permalink` | publishing | oui | — | publishing |
| GET | `/deliveries/{id}/attempts` | publishing | oui | — | publishing |
| POST | `/deliveries/dispatch` | publishing | — | — | publishing |
| GET | `/calendar` | publishing | oui | — | publishing, web-spa |
| GET | `/reports/editorial` | reporting | oui | `get_editorial_report` | reporting |
| POST | `/reports/metrics/refresh` | reporting | oui | — | reporting |
| GET | `/products/{id}/objectives` | reporting | oui | — | reporting |
| POST | `/products/{id}/objectives` | reporting | oui | — | reporting |
| PATCH | `/objectives/{id}` | reporting | oui | — | reporting |
| GET | `/alerts` | alerts | oui | `list_alerts` | alerts, assignment, mcp, whatsapp |
| POST | `/alerts/{id}/acknowledge` | alerts | oui | `acknowledge_alert` | alerts |
| POST | `/alerts/reconcile` | alerts | oui | — | alerts, mcp |
| GET | `/me/notification-preferences` | alerts | oui | — | alerts |
| PATCH | `/me/notification-preferences` | alerts | oui | — | alerts |
| GET | `/roadmaps` | roadmaps | oui | `list_roadmaps` | reconciliation-cache, roadmaps |
| GET | `/roadmaps/reconciliation` | roadmaps | oui | — | reconciliation-cache, roadmaps |
| POST | `/workflows/dispatch` | workflows | — | `dispatch_approved_workflow` | workflows |
| GET | `/workflows/status` | workflows | — | `get_approved_workflow_run` | workflows |
| GET | `/editorial-series/{productId}` | editorial-series | oui | `list_editorial_seasons` | editorial-review, editorial-series-api |
| GET | `/editorial-series/{productId}/{seriesKey}/{season}` | editorial-series | oui | `get_editorial_season` | editorial-review, editorial-series-api |
| POST | `/editorial-series/{productId}/{seriesKey}/{season}` | editorial-series | oui | `create_editorial_season` | editorial-review, editorial-series-api |
| POST | `/editorial-series/{productId}/{seriesKey}/{season}/materialize` | editorial-series | oui | `materialize_editorial_tasks` | editorial-review, editorial-series-api |
| PATCH | `/editorial-series/{productId}/{seriesKey}/{season}/episodes/{episodeKey}` | editorial-series | oui | `reschedule_editorial_episode` | editorial-review, editorial-series-api |
| POST | `/editorial-series/{productId}/{seriesKey}/{season}/episodes/{episodeKey}/cancel` | editorial-series | oui | `cancel_editorial_episode` | editorial-series-api |
| POST | `/editorial-series/{productId}/{seriesKey}/{season}/episodes/{episodeKey}/cms-link` | editorial-series | oui | `link_editorial_cms` | editorial-review, editorial-series-api |
| GET | `/editorial-series/{productId}/{seriesKey}/{season}/reconciliation` | editorial-series | — | `observe_editorial_season` | editorial-series-api |
| POST | `/editorial-series/{productId}/{seriesKey}/{season}/episodes/{episodeKey}/production/claim` | editorial-series | — | `claim_editorial_production` | editorial-series-api |
| POST | `/editorial-series/{productId}/{seriesKey}/{season}/episodes/{episodeKey}/production/renew` | editorial-series | — | `renew_editorial_production` | editorial-series-api |
| POST | `/editorial-series/{productId}/{seriesKey}/{season}/episodes/{episodeKey}/production/release` | editorial-series | — | `release_editorial_production` | editorial-series-api |
| POST | `/editorial-series/{productId}/{seriesKey}/{season}/episodes/{episodeKey}/production/complete` | editorial-series | — | `complete_editorial_production` | editorial-series-api |
| POST | `/editorial-series/{productId}/{seriesKey}/{season}/episodes/{episodeKey}/review` | editorial-series | oui | `prepare_editorial_review` | editorial-review |
| POST | `/editorial-series/{productId}/{seriesKey}/{season}/episodes/{episodeKey}/publication-permit` | editorial-series | — | `issue_editorial_publication_permit` | editorial-review |
