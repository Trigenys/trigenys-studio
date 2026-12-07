# Domain capability matrix — Trigenys Studio (BE-00)

- **Relevé** : 2026-12-07, `main` au commit `4f1e70c`. Niveaux définis dans [BACKEND-BASELINE.md](BACKEND-BASELINE.md#1-échelle-de-maturité-utilisée-partout).
- **Abréviations** : D = DOCUMENTED, I = IMPLEMENTED, T = TESTED, Int = INTEGRATED, Q = QUALIFIED, Dep = DEPLOYED en production.
- **Valeurs** : « ✓ » = prouvé ; « — » = absent ; « ? » = non démontré à cette date.
- **Preuve T** : suite API locale verte le 2026-12-07, 340 tests sur 51 fichiers. Seul `roadmaps.test.ts` échoue au chargement, et seulement sous Windows (R-07).
- **Preuve Dep** : route qui répond en production, ou run de release. Le commit servi reste non traçable (R-01).

## 1. Capacités existantes

| Domaine | Capacité | D | I | T | Int | Q | Dep | Preuve principale |
|---|---|---|---|---|---|---|---|---|
| Identité | Session web/mobile (magic link, passkey) | ✓ | ✓ | ✓ | ✓ | ? | ✓ | `auth.test.ts` ; connexion en production |
| Identité | Jeton OIDC Trigenys Auth pour MCP distant | ✓ ADR 0012 | ✓ | ✓ `oidc.test.ts` | ? | ? | ? | `src/auth/oidc.ts` |
| Gouvernance | RBAC 3 rôles × produit, audit append-only | ✓ | ✓ | ✓ `rbac.test.ts` | — | ? | ✓ | Trigger actif dans les deux environnements ; ACL durcies et relues en staging (#117) ; non démontré en production (R-04) |
| Éditorial | Produits, tâches, assignations, transitions | ✓ | ✓ | ✓ `pipeline.test.ts` | — | ? | ✓ | Recette Tiffany à venir (#66) |
| Éditorial | Versions, commentaires, approbation à quatre yeux, invalidation | ✓ | ✓ | ✓ | — | ? | ✓ | `src/routes/tasks.ts:778` |
| Éditorial | Garde de conflit sur l'enregistrement d'une version | — | — | — | — | — | — | **Lacune sur `main`** : l'écrasement est silencieux (R-02). Garde optionnelle dans #143 ; adoption progressive par tous les producteurs |
| Éditorial | Sources, assistant IA (mock) | ✓ ADR 0006 | ✓ | ✓ `dossier.test.ts`, `assistant.test.ts` | — | — | ✓ (mock) | LLM en `mock` en production |
| Éditorial | Imports CMS Insight | ✓ ADR 0007 | ✓ | ✓ | ✓ | ✓ partiel | ✓ | #66 : critère P0 CMS coché le 2026-12-04 |
| Éditorial | Imports Radar Editorial OS | ✓ | ✓ | ✓ | ? | — | ✓ (mock) | `docs/editorial-radar-access.md` ; critère P0 Radar ouvert |
| Éditorial | Séries, saisons, épisodes, baux de production, permis de publication | ✓ `docs/architecture/editorial-series-*` | ✓ | ✓ 4 fichiers | ? | — | ✓ | `list_editorial_seasons` répond en production (#132) |
| Visuels | Formats, brand kits, visuels R2 privés | ✓ ADR 0008, 0017 | ✓ | ✓ | ✓ R2 | ? | ✓ | `media` en `live` |
| Publication | Comptes sociaux, readiness, livraisons, outbox, calendrier | ✓ ADR 0009 | ✓ | ✓ `publishing.test.ts` | — Buffer en mock | ✓ partiel (mapping Facebook/Threads, #126) | ✓ (mock) | Aucune publication réelle autorisée |
| Reporting | Rapport éditorial, objectifs, métriques | ✓ ADR 0010 | ✓ | ✓ | — metrics en mock | — | ✓ | Objectifs contractuels à valider (#66 P1) |
| Alertes | Alertes, préférences, réconciliation | ✓ ADR 0011 | ✓ | ✓ | — | ? | ✓ | — |
| Notifications | Assignation par e-mail et WhatsApp via Notify | ✓ ADR 0013, 0014 | ✓ | ✓ `assignment.test.ts`, `whatsapp.test.ts` | ✓ secrets en live | ? | ✓ | Critère P0 Notify ouvert (#66) |
| Veille | Rapports et actions (idempotents) | ✓ ADR 0018 | ✓ | ✓ `watch.test.ts` | ✓ ingestion MCP ChatGPT | ? | ✓ | — |
| Ingénierie | Roadmaps et réconciliation via le broker AppFactory | ✓ ADR 0019 | ✓ | ✓ sous Linux | ✓ `ROADMAP_SYNC_ENABLED=true` | ? | ✓ | Cache R2, service binding `RoadmapBroker` |
| Agents IA | Dispatch de workflows approuvés | ✓ | ✓ | ✓ `workflows.test.ts` | — mode `probe` | — | ✓ (sondage seul) | `WORKFLOW_DISPATCH_ENABLED=probe` |

## 2. Confrontation aux 28 maquettes V3 (côté backend)

Les quatre statuts :
- **Couvert** : les contrats existent.
- **Partiel** : des contrats existent mais des besoins de l'écran manquent.
- **Absent** : aucun contrat.
- **Externe** : la donnée appartient à un service mutualisé, voir `REUSE-DECISIONS.md`.

| # | Écran | Statut | Contrats réutilisables | Besoins réellement absents |
|---|---|---|---|---|
| 01 | Executive Command Center | Partiel | `/tasks`, `/alerts`, `/reports/editorial`, `/roadmaps`, `/watch/actions` | Agrégat de briefing avec provenance et fraîcheur par bloc (BE-04) |
| 02 | Ma journée | Partiel | `/tasks?assignee=…`, `/alerts`, `/calendar` | Tri par priorité et échéance côté serveur ; décisions en attente pour l'utilisateur (BE-04) |
| 03 | Product Portfolio | Partiel | `/products`, `/roadmaps` | Typologie (commercial, service, plateforme, éditorial), dépendances entre produits (BE-03) |
| 04 | Project & Engineering Mgmt | Partiel | `/roadmaps`, `/roadmaps/reconciliation` | Recherche, filtres, détail d'issue, fraîcheur exposée (BE-03) |
| 05 | Détail projet / roadmap | Partiel | `/roadmaps` (phases, jalons, issues) | Vue détaillée par projet, historique (BE-03) |
| 06 | Editorial Studio | Couvert | `/tasks`, `/imports`, `/calendar` | Recherche plein texte (P1 #66) |
| 07 | Éditeur de contenu | Partiel | `/tasks/{id}`, `/versions`, `/sources`, `/assistant`, `/comments` | Garde de conflit de version (**BE-02.1**), aperçu par réseau |
| 08 | Calendrier éditorial | Couvert | `/calendar`, `/deliveries`, séries | Navigation sur 7 jours et sur un mois : relève du client |
| 09 | Strategic Intelligence | Partiel | `/watch/reports`, `/watch/actions` | Modèle de provenance des signaux, du collecté jusqu'à la décision (BE-05) |
| 10 | AI Operations Center | Absent | `/workflows/status` | Registre d'agents, exécutions, coûts (BE-07) |
| 11 | Workflow Automation Studio | Absent | `/workflows/dispatch` (probe) | Pas d'orchestrateur avant cadrage (BE-07) |
| 12 | Team Management | Partiel | `/roles`, `/products/{id}/assignees`, `/directory/sync` | Annuaire, équipes, charge (BE-09) |
| 13 | Infrastructure & Service Health | Externe | `/health` | Registre des services via AppFactory (BE-10) |
| 14 | Analytics & Reporting | Partiel | `/reports/editorial`, objectifs | Statistiques sociales réelles (metrics en mock), SEO Monitor (#66 P2) |
| 15 | Governance & Audit | Partiel | `/roles` | **Lecture du journal d'audit absente de l'API** (BE-09) |
| 16 | CRM & Pipeline | Absent | — | Hors P0 ; cadrage distinct (BE-08) |
| 17 | Finance & Flux | Externe | — | Données de Trigenys Flux, sans comptabilité parallèle (BE-08) |
| 18 | Boîte de réception & Notifications | Partiel | `/alerts`, `/me/notification-preferences` | Flux unifié alertes, assignations et approbations, marquage lu (BE-04) |
| 19 | Bibliothèque documentaire | Absent | visuels et brand kits R2 | BE-06, après qualification de Storage, GitHub et TholosVault |
| 20 | Dossiers R&D | Absent | — | BE-05 et BE-06 |
| 21 | Décisions & Approbations | Partiel | `/tasks/{id}/approvals` (approuver **et rejeter**, quatre yeux côté serveur) | Liste transverse « en attente de ma décision » (BE-04) |
| 22 | Détail d'opportunité | Absent | — | BE-08 |
| 23 | Paramètres | Partiel | `/me`, `/me/notification-preferences` | Préférences d'affichage (thème) côté serveur, si requises |
| 24 | Connexion Trigenys Auth | Partiel | Better Auth (magic link, passkey), OIDC MCP | SSO Trigenys Auth pour le web (BE-01, migration progressive) |
| 25 | Détail de livrable | Absent | — | Livrables et preuves (BE-03, BE-06) |
| 26 | Séries éditoriales | Couvert | `/editorial-series/*` (14 opérations) | — |
| 27 | Explorateur de fichiers & preuves | Absent | — | BE-06 |
| 28 | Application Shell | Partiel | `/me`, `/alerts` (badge) | Recherche globale ⌘K : pas d'endpoint transverse (BE-04) |

**Lecture.**
- Les trois correctifs P0 de la revue de design ont une base serveur.
  - Quatre yeux et rejet : la garde serveur existe déjà ; seule l'interface doit l'exposer.
  - Connexion sans mot de passe : magic link et passkey existent déjà.
  - Navigation mobile : relève du client.
- Aucun nouveau backend n'est nécessaire pour lever ces réserves.
