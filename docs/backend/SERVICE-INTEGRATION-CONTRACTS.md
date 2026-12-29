# Service integration contracts (BE-01)

Contrats que Studio consomme ou consommera, tels que lus dans les dépôts des services le 2026-12-07.

**Règle commune.** Studio n'appelle un service que par un adaptateur de `services/api/src/integrations/*`, sélectionné par le mode `mock` ou `live`. Un mode `live` exige :
- des secrets posés hors du dépôt ;
- un démarrage qui échoue explicitement si un secret manque.

| Service | Contrat | Direction | Authentification | Idempotence | Erreurs et reprise | Côté Studio |
|---|---|---|---|---|---|---|
| Auth : MCP | OIDC Discovery + JWKS ; ressource protégée RFC 9728 | Client → Auth → Studio | Jeton JWT, audience `…/mcp`, vérifié localement | — | 401 avec `WWW-Authenticate` | `auth/oidc.ts`, `auth/protected-resource.ts` |
| Auth : annuaire | `GET /api/auth/directory/members?org=` | Studio → Auth | `client_credentials`, scope `directory` | Synchronisation par réconciliation | Synchronisation rejouée au cron suivant | `auth/directory.ts` |
| Notify | `POST /v1/dispatch/{project}/{email\|whatsapp}` (v1) | Studio → Notify | `x-notify-auth`, une clé par canal | `id` d'événement stable | Un envoi incertain n'est jamais rejoué ; statuts tracés dans `notification_dispatch` | `integrations/notify/*` |
| AppFactory : roadmaps | RPC `RoadmapBroker` | Studio → AppFactory | Service binding (aucun secret) | Lecture seule ; cache R2 | Données périmées servies 24 h au plus | `roadmaps/sync.ts` |
| AppFactory : CI d'une PR | RPC `RoadmapBroker.readPullRequestCi(repository, number)` — **à livrer côté AppFactory** | Studio → AppFactory | Service binding (aucun secret) | Lecture seule | Toute réponse non vérifiable vaut `pending` ; 15 s au plus | `deliverables/ci.ts` |
| AppFactory : workflows | RPC `WorkflowBroker` | Studio → AppFactory | Service binding | Clé de dispatch | Mode `probe` uniquement | `routes/workflows.ts` |
| Insight : inventaire | `POST /api/editorial-os` (`list-posts`, `get-revision-manifest`, `buffer-list-posts`) | Studio → Insight | Bearer inventaire limité à la lecture | Lecture seule | Import réconcilié par identifiant d'export | `integrations/insight/cms.ts` |
| Insight : permis de série | `docs/editorial/studio-revision-contract.md` | Studio signe → Insight publie | Permis HMAC court (`INSIGHT_SERIES_PERMIT_SECRET`) | Révision et jeton de fencing | Insight publie en transaction SERIALIZABLE | `editorial/*` — **non qualifié** |
| Editorial OS : Radar | `GET /api/operator/radar/proposals` (pagination par seek, `X-Radar-Has-More`) | Studio → Editorial OS | Cloudflare Access, client dédié | Lecture seule | Lecture exacte par `proposal_id` | `integrations/editorial-os/radar.ts` — `mock` |
| SEO Monitor | `GET /v1/studio/summary` | Studio → SEO Monitor | Bearer limité à cette route | Lecture seule | Bloc indisponible signalé comme tel | `reporting/seo-summary.ts` |
| Metrics | `GET /v1/metrics` (ADR 0010) | Studio → fournisseur | Bearer | Lecture seule | — | `http-json` — `mock` |

## Contrats publiés par Studio (pour la refonte V3 et les agents)

- REST : `packages/contracts/openapi.json`, généré depuis le code ; tout écart est détecté par `openapi:check`.
- MCP : 48 outils, chacun adossé à une route REST.
- Évolution : additive uniquement. Un champ ne disparaît ni ne change de type sans version majeure documentée.

## Contrat attendu : `readPullRequestCi`

- Réponse : `{ status: "ok", repository, number, headSha, ci }`, ou `{ status: "denied" | "unavailable" | "invalid" }`.
- `headSha` : commit de tête actuel de la PR (40 caractères), dont `ci` donne l'état.
- `ci` : `success` si au moins un contrôle du commit (check runs et statuts) a réussi et qu'aucun n'a échoué ni n'est en cours, les contrôles ignorés ou neutres ne comptant pas ; `failure` si l'un a échoué ou a été annulé ; sinon `pending`, y compris sans aucun contrôle ou si la liste est tronquée.
- AppFactory décide des dépôts lisibles (liste fixe) et utilise un jeton limité au dépôt, en lecture seule. Studio ne reçoit ni jeton ni réponse GitHub brute.
