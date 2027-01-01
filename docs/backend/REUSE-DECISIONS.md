# Reuse decisions (BE-01)

- **Règle** : *platform-first*. Quand Studio bute sur la limite d'un service mutualisé, on enrichit le service (issue ou PR sur son dépôt), jamais une copie locale dans Studio. Un contournement local reste temporaire, documenté et suivi.
- **Décisions** :
  - **Adopt** : utiliser tel quel.
  - **Adapt** : utiliser après une évolution du service.
  - **Learn** : s'en inspirer sans en dépendre.
  - **Build-not** : ne pas reconstruire dans Studio.

| Besoin Studio | Service | Décision | Justification | Évolution à porter par le service |
|---|---|---|---|---|
| Identité des agents MCP, rôles `idp`, annuaire | Trigenys Auth | **Adopt** | Déjà intégré et déployé | — |
| SSO web (écran 24) | Trigenys Auth | **Adapt** (BE-01.1) | Better Auth reste actif jusqu'à l'équivalence démontrée | Passkeys côté Auth ; décision sur la révocation (TTL court ou introspection) |
| E-mail et WhatsApp | Trigenys Notify | **Adopt** | Contrat v1 idempotent, déjà en `live` | Endpoint de statut des reçus (pour la boîte de réception, BE-04) |
| Roadmaps, issues, jalons | AppFactory `RoadmapBroker` | **Adopt** | Qualifié en production ; ne pas recréer de lecteur GitHub | Statut GitHub Project V2 si besoin (écrans 04 et 05) |
| CI des PR d'un livrable | AppFactory `RoadmapBroker` | **Adapt** | Même identité GitHub, même liaison ; un lecteur ou un jeton propre à Studio est écarté | Méthode `readPullRequestCi` à livrer côté AppFactory |
| Agents et workflows | AppFactory `WorkflowBroker` | **Adapt** (BE-07) | Dispatch désactivé côté service | Liste blanche et approbations |
| Publication CMS, inventaire | Trigenys Insight | **Adopt** | Déjà intégré ; **Build-not** pour un CMS | Qualification du permis de série |
| Statistiques d'articles | Insight `article-views`, `top-articles` | **Adapt** | Exposer via le contrat `/v1/metrics` (ADR 0010) | Endpoint `/v1/metrics` |
| Radar éditorial | Editorial OS | **Adopt en lecture** | **Build-not** pour un radar dans Studio | Client Cloudflare Access dédié, déploiement en production |
| SEO | SEO Monitor | **Adopt** | Jeton limité déjà consommé | — |
| Documents générés, preuves | Trigenys Storage | **Learn**, puis **Adopt** | Contrat PDF encore candidat | Quotas, rétention, qualification |
| Signature | Trigenys Sign | **Adapt** | Aucune signature dans Studio | API de service ou lien profond avec OIDC |
| Archives de preuves | TholosVault | **Learn** | Format non figé | Gel de la spécification v1 |
| Finance d'entreprise (écran 17) | Trigenys Flux | **Build-not / Learn** | Flux gère des finances personnelles, mono-utilisateur | Décision du propriétaire : domaine dédié ou nouveau service ; XAF par défaut ; aucune comptabilité parallèle |
| Standards d'ingénierie | Engineering OS | **Adopt comme standard** | **Build-not** pour une « API TEOS » | — |

## Contournements locaux en vigueur

Aucun à cette date.
