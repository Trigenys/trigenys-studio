# Shared services capability matrix (BE-01)

- **Relevé** : 2026-12-07, lecture seule. Pour chaque dépôt, la branche par défaut (`main`) a été découverte, pas supposée.
- **Niveaux** : échelle de [BACKEND-BASELINE.md](BACKEND-BASELINE.md#1-échelle-de-maturité-utilisée-partout).
- **Notation** : « déduit » signale une inférence non vérifiée dans le code.

| Service | Dépôt @ commit | Capacités utiles à Studio | Niveau | Déjà intégré dans Studio | Limites |
|---|---|---|---|---|---|
| Trigenys Auth | `Trigenys/trigenys-auth` @ `c30b1de` | OIDC / OAuth 2.1 (PKCE, JWKS EdDSA, introspection, révocation), rôles applicatifs idempotents, annuaire `directory/members` en `client_credentials` | TESTED, DEPLOYED (`auth.trigenys.com/health` 200) | MCP protégé par OIDC (`auth/oidc.ts`), liaison d'identité, synchronisation de l'annuaire | Pas de SSO web Studio ; déduit : sans introspection, un jeton révoqué reste valide jusqu'à son expiration |
| Trigenys Notify | `Trigenys/trigenys-notify` @ `2fab710` | `POST /v1/dispatch/{project}/{canal}` pour e-mail, WhatsApp, Telegram ; idempotence par `id` ; reçus durables | Beta, DEPLOYED | E-mail et WhatsApp en `live` en production | Un 202 ne garantit pas la réception ; pas d'API de lecture des reçus ; le Worker de production s'appelle `…-staging-api` |
| AppFactory | `Trigenys/appfactory` @ `42e9e29` | RPC `RoadmapBroker` et `WorkflowBroker` ; provisionnement Neon, Hyperdrive, R2 ; baux de migration | QUALIFIED pour Studio (roadmaps, provisionnement) | Service bindings en production | Dispatch de workflows désactivé ; allowlist de projets ; pas de statut GitHub Project V2 |
| Engineering OS | `Trigenys/trigenys-engineering-os` @ `53d927d` | Standards, skills, cycle de vie APL v0.1 | Prototype, fichiers uniquement | — | Aucune API déployée |
| Editorial OS | `Trigenys/trigenys-editorial-os` @ `c1c9238` | `GET /api/operator/runs`, `GET /api/operator/radar/proposals` (pagination par seek, lecture exacte) | Prototype ; staging seulement | Adaptateur `radar` présent, en `mock` en production | Accès Cloudflare dédié à provisionner ; production non démontrée |
| Trigenys Insight (CMS) | `EagleFox31/Trigenys-Insight` @ `cfda986` | `POST /api/editorial-os` (33 opérations), MCP avec scopes, contrat de permis de série | DEPLOYED ; inventaire QUALIFIED | `cms` en `live` (inventaire en lecture seule) | Chemin permis/série non qualifié ; secret de permis en attente |
| SEO Monitor | `Trigenys/trigenys-seo-monitor` @ `8fe1dd8` | `/v1/studio/summary` avec un jeton limité à cette route ; collectes idempotentes | Beta, DEPLOYED | `reporting/seo-summary.ts` | Instance unique, données échantillonnées |
| Trigenys Storage | `Trigenys/trigenys-storage` @ `1672a5d` | Médias WebP, documents PDF privés idempotents (contrat candidat) | Prototype | — (Studio utilise son propre R2) | Pas de quotas, de rétention ni d'antivirus |
| Trigenys Sign | `Trigenys/trigenys-sign` @ `5b69ae7` | Signature Ed25519, horodatages OpenTimestamps et RFC 3161, vérification publique | IMPLEMENTED, DEPLOYED | — | Pas d'API de service ni d'OIDC pour un tiers |
| TholosVault | `Trigenys/tholosvault` @ `8e111f4` | Archive dédupliquée et vérifiable, CLI, API en lecture seule | TESTED, spécification non figée | — | Pas d'adaptateur Workers/TS |
| Trigenys Flux | `EagleFox31/trigenys-flux` @ `8f782b3` | Finances **personnelles**, synchro chiffrée de bout en bout, MCP en lecture (6 outils) | DEPLOYED (relais) | — | Mono-utilisateur, non organisationnel : pas une source de finance d'entreprise |

## Non vérifiable avec les accès de l'audit

- Présence des secrets Worker : directory, Notify, Insight, SEO, Access Radar, permis de série.
- Exécutions réelles des synchronisations annuaire et roadmaps en production.
- Délivrabilité réelle des e-mails et messages WhatsApp.
- Durée de vie des jetons d'accès Auth.

Ces points relèvent des critères P0 de #66 ou de BE-01.1.
