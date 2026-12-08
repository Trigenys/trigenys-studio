# API GAP REGISTER — Trigenys Studio V3 Frontend Engineering

**Date :** 7 décembre 2026  
**Source contractuelle vérifiée :** `packages/contracts/openapi.json` (**92 opérations REST réparties sur 74 chemins**) + Better Auth (`/api/auth/*`).  
**Règle d'ingénierie :** Aucun faux backend, aucune route fictive et aucune donnée simulée présentée comme réelle ne doivent être introduits dans `apps/web/src/`. Tout écran ou sous-module bloqué par un contrat absent est répertorié ici avec ses spécifications de contrat cible et les services mutualisés Trigenys candidats.

---

## Vue synthétique des écarts identifiés

| ID Gap | Domaine V3 | Écrans Stitch concernés | Sévérité pour le périmètre actuel | Service mutualisé Trigenys candidat | Statut |
|---|---|---|---|---|---|
| `GAP-01` | Annuaire enrichi des membres (noms/e-mails sur `/roles`) | `12_team_management`, `15_governance_audit` | Modérée (`FE-07`) | **Trigenys Auth** (`/directory/sync` déjà branché côté API) | **Livré** (#145, `GET /directory/members`) — raccordement front à venir |
| `GAP-02` | Lecture & filtrage du journal d'audit (`audit_event`) | `15_governance_audit`, `01_executive_command_center` | Haute pour `FE-07` | **Studio API** (table PostgreSQL `audit_event` déjà peuplée et append-only !) | **Livré** (#145, `GET /audit-events`) — raccordement front à venir |
| `GAP-03` | Registre & pilotage de flotte d'Agents IA autonomes | `10_ai_operations_center`, `12_team_management`, `01` | Basse (hors P0 Tiffany `#66`) | **AppFactory / Studio MCP / AI Gateway** | Contrat absent (`BLOCKED`) |
| `GAP-04` | Orchestrateur générique de Workflows multi-étapes | `11_workflow_automation_studio` | Basse (`FE-08`) | **AppFactory WorkflowBroker** (`/workflows/status|dispatch` limité à R2 staging) | Contrat partiel |
| `GAP-05` | CRM, Pipeline commercial, Appels d'offres & Devis XAF | `16_crm_pipeline_commercial`, `22_d_tail_d_opportunit_commerciale`, `01`, `09` | Hors MVP Studio (`FE-08`) | Nouveau domaine ou service **Commerce / Trigenys Sign** | Contrat absent (`BLOCKED`) |
| `GAP-06` | Finance, Trésorerie, Budgets & Coûts Infra (`Trigenys Flux`) | `17_finance_trigenys_flux`, `01`, `14` | Hors MVP Studio (`FE-08`) | **Trigenys Flux** (externe) | Contrat absent (`BLOCKED`) |
| `GAP-07` | Observabilité Cluster, Nœuds & Latences inter-services | `13_infrastructure_service_health` | Hors MVP Studio (`FE-08`) | **AppFactory / Cloudflare Telemetry** (`/health` couvre uniquement Studio) | Contrat absent (`BLOCKED`) |
| `GAP-08` | Explorateur de dépôts Git, ADR & Dossiers R&D techniques | `20_dossiers_r_d`, `27_explorateur_de_fichiers`, `04`, `25` | Basse (`FE-08`) | **AppFactory Roadmaps Broker / TholosVault** | Contrat absent (`BLOCKED`) |
| `GAP-09` | Bibliothèque documentaire transverse (hors contenus éditoriaux) | `19_biblioth_que_documentaire` | Modérée (`FE-08`) | **Trigenys Storage / TholosVault** | **Livré** (#149, `/documents` versionnés) — raccordé (écran 19, #181) |
| `GAP-10` | Préférences utilisateur serveur (fuseau, devise) & statut connecteurs | `23_param_tres_personnels_organisation`, `15` | Faible (`localStorage` suffit pour thème/densité en `FE-02`) | **Studio API (`/me`) / Trigenys Auth** | **Livré** (#145 `GET /integrations/status`, #175 `GET/PATCH /me/preferences`) — préférences raccordées (écran 23, profil personnel) |
| `GAP-11` | Fuseau des semaines du rapport éditorial et origine des préférences | `23_param_tres_personnels_organisation`, rapports | Faible | **Studio API** (`/reports/editorial`, `/me/preferences`) | **Reporté post-V3** (non bloquant, décision backend du 8 déc. 2026) |
| `GAP-12` | Nom de l’auteur d’une version de document | `19_biblioth_que_documentaire` | Faible | **Studio API** (`/documents`) | **Reporté post-V3** (non bloquant, décision backend du 8 déc. 2026) |
| `GAP-13` | Portée des droits admin : un admin de produit passait les contrôles globaux | `12_team_management`, `23_param_tres_personnels_organisation` | Haute (sécurité, Administration) | **Studio API (RBAC)** | **Résolu** (#183, en production le 8 déc. 2026) |
| `GAP-14` | Pilotage des automatisations (suspendre, reprendre, lancer maintenant) | `11_workflow_automation_studio` | Moyenne (l'écran reste en lecture seule) | **Studio API / Worker** (`/automations`) | **Reporté post-V3** (non bloquant, décision backend du 8 déc. 2026) |
| `GAP-15` | Coût des interventions de l'assistant en devise | `10_ai_operations_center` | Faible (les tokens sont affichés) | **Studio API** (`/ai/operations`) | **Reporté post-V3** (non bloquant, décision backend du 8 déc. 2026) |
| `GAP-16` | Noms des responsables lisibles par les relecteurs | `06_editorial_studio`, `08_calendrier_ditorial` | Faible (libellé neutre « Assignée ») | **Studio API** (`/products/{id}/assignees`) | **Reporté post-V3** (non bloquant, décision backend du 8 déc. 2026) |

---

## Spécification détaillée de chaque écart

### `GAP-01` — Enrichissement identité sur `GET /roles` (Annuaire d'équipe)
- **Écrans impactés :** `12_team_management`, `15_governance_audit`.
- **Existant dans `openapi.json` :**
  - `GET /roles` (`role.read`, admin) retourne `{ id, userId, role, productId, grantedBy, createdAt }` (sans `name`, `email` ni `source: "local" | "idp"` alors que la colonne `source` existe dans `role_assignment` en base).
  - `GET /products/{id}/assignees` retourne `{ userId, name, email, roles }` mais uniquement produit par produit.
  - `POST /directory/sync` synchronise déjà les membres depuis **Trigenys Auth**.
- **Besoin exact :** Étendre le schéma de réponse `RoleAssignment` de `GET /roles` (ou exposer `GET /directory/members` protégé par `role.read`) avec `{ userId, name, email, image, source: "local" | "idp", grants: RoleGrant[] }`.
- **Comportement Frontend en attendant :** Agrégation en lecture via `GET /roles` croisé avec `GET /products/{id}/assignees` des produits visibles, sans inventer de membres ni d'agents IA fictifs.

---
- **Livraison (8 déc. 2026) :** `GET /directory/members` (admin) livré par #145 ; voir `docs/backend/V3-API-DELIVERY.md`. Raccordement de l’écran 12 dans un lot front ultérieur.

### `GAP-02` — Consultation paginée et filtrable du journal d'audit (`audit_event`)
- **Écrans impactés :** `15_governance_audit` (onglet *Journal d'audit*), `01_executive_command_center` (*Que s'est-il passé depuis ma dernière connexion ?*).
- **Existant :** La table PostgreSQL `audit_event` existe, est peuplée transactionnellement par `audited()` et protégée en ajout seul par trigger + ACL Neon (`#117`), mais **aucune route HTTP `GET` ne l'expose dans `openapi.json`**.
- **Opération nécessaire :**
  - `GET /audit-events` (protégée par une politique `audit.read` réservée à `admin` global, ou filtrée par `actorId = me.userId` pour lecture propre selon `docs/discovery.md` §4).
  - Paramètres query : `actorId?`, `action?`, `resourceType?`, `outcome? ("allowed" | "denied")`, `from?`, `to?`, `cursor?`, `limit? (≤ 100)`.
  - Réponse : `{ items: AuditEvent[], nextCursor: string | null }`.
- **Comportement Frontend en attendant :** Afficher un état explicite *« Journal d'audit actif en base PostgreSQL (append-only) — route de consultation REST non exposée dans cette version de l'API »*, sans fausses lignes de log.

---
- **Livraison (8 déc. 2026) :** `GET /audit-events` (`audit.read`, filtres et curseur) livré par #145. Raccordement de l’écran 15 dans un lot front ultérieur.

### `GAP-03` — Registre, télémétrie et coupe-circuit des Agents IA autonomes
- **Écrans impactés :** `10_ai_operations_center` (`BLOCKED`), `12_team_management` (section *Agents IA*), `01_executive_command_center` (*Livrables des agents IA*).
- **Existant :**
  - `GET /tasks/{id}/assistant` et `POST /tasks/{id}/assistant` tracent les exécutions LLM contextualisées (`ai_interaction` : `model`, `tokensIn`, `tokensOut`, `status`) **à l'échelle d'une tâche éditoriale**.
  - `POST /watch/reports` permet à un agent externe (via MCP/OAuth) d'ingérer un rapport de veille.
- **Manquant :** Aucun registre central d'agents autonomes (`agent_definition`, état `active | paused`, superviseur humain, playbooks, agrégation globale de consommation de tokens, commande `POST /agents/{id}/pause`).
- **Services candidats :** **AppFactory** / **Cloudflare AI Gateway** / **Studio MCP**.

---

### `GAP-04` — Catalogue et éditeur générique de Workflows d'automatisation
- **Écrans impactés :** `11_workflow_automation_studio` (`PARTIAL`).
- **Existant :** `GET /workflows/status` et `POST /workflows/dispatch` (réservés aux administrateurs globaux) pilotent uniquement le workflow AppFactory approuvé de qualification R2 staging (`ADR / PR #104`). Le pipeline éditorial est quant à lui déclaratif dans `services/api/src/pipeline/definition.ts`.
- **Manquant :** Liste générique de workflows multi-domaines, historique d'exécutions multi-workflows et activation/pause de règles d'automatisation.
- **Service candidat :** **AppFactory WorkflowBroker** (extension contrôlée de la liste blanche OIDC).

---

### `GAP-05` — Domaine CRM, Pipeline commercial, Appels d'offres & Devis (FCFA / XAF)
- **Écrans impactés :** `16_crm_pipeline_commercial` (`BLOCKED`), `22_d_tail_d_opportunit_commerciale` (`BLOCKED`), `01` (encart *Commerce & Trésorerie*), `09` (conversion *Signal → Opportunité*), `21` (décisions Go/No-Go commerciales).
- **Existant :** Seuls les items de veille (`GET /watch/reports/{id}`, `WatchItem.kind ∈ {"prospect", "tender", "funding", "partnership"}` avec `amount: { value, currency }`) remontent des signaux de marché en lecture.
- **Manquant :** Modèle complet `opportunity`, étapes Kanban commerciales, contacts/autorités contractantes, chiffrage/devis, rattachement de pièces et workflow de décision Go/No-Go.
- **Services candidats :** Nouveau microservice métier dédié ou intégration **Trigenys Sign** (pour la contractualisation), hors périmètre éditorial P0/P1 de Studio (`docs/discovery.md` §9).

---

### `GAP-06` — Intégration financière & comptable `Trigenys Flux`
- **Écrans impactés :** `17_finance_trigenys_flux` (`BLOCKED`), `01`, `14`.
- **Existant :** Aucun endpoint financier ni budgétaire dans `openapi.json`.
- **Manquant :** Connecteur lecture seule vers **Trigenys Flux** (encaissements XAF, budgets, coûts mensuels d'infrastructure par produit). Conformément au principe de *Télémétrie honnête* des maquettes V3 elles-mêmes, aucune donnée financière simulée ne doit être affichée.

---

### `GAP-07` — Console d'observabilité multi-services & santé d'infrastructure
- **Écrans impactés :** `13_infrastructure_service_health` (`BLOCKED`).
- **Existant :** `GET /health` et `GET /health/ready` (santé du Worker Studio et ping PostgreSQL Hyperdrive).
- **Manquant :** Métriques CPU/mémoire de cluster, statut de nœuds, latences P95/P99 agrégées des services frères (`Trigenys Auth`, `Trigenys Notify`, `Trigenys Sign`, `AppFactory`, `TholosVault`, `SEO Monitor`) et journal des déploiements.
- **Services candidats :** **AppFactory** (registre d'infrastructure et reçus de déploiement) + **Cloudflare Workers Observability / Analytics API**.

---

### `GAP-08` — Dossiers R&D, Registre ADR & Explorateur de code/preuves Git
- **Écrans impactés :** `20_dossiers_r_d` (`BLOCKED`), `27_explorateur_de_fichiers` (`BLOCKED`), `04` (onglets *Registre ADR* / *Espace R&D* / *Explorateur*), `25` (*Pull Requests & Preuves CI* détaillées).
- **Existant :** `GET /roadmaps` et `GET /roadmaps/reconciliation` (admin global) exposent déjà les phases, jalons, snapshots de planification empirique, issues GitHub synchronisées et URLs sources des dépôts via **AppFactory**.
- **Manquant :** Lecture de l'arborescence de fichiers Git, lecture du contenu d'un fichier/ADR à un SHA donné, registre structuré des dossiers R&D et critères d'acceptation détaillés par livrable technique.
- **Services candidats :** **AppFactory Roadmaps/Repo Broker** (lecture seule scopée) et **TholosVault** (archives de preuves CI vérifiables, mentionné dans `README.md` l.166).

---

### `GAP-09` — Bibliothèque documentaire d'entreprise multi-domaines
- **Écrans impactés :** `19_biblioth_que_documentaire` (`PARTIAL`).
- **Existant :** La vue `/library` (`DashboardPage` + `GET /tasks`) et `/imports` (`GET /imports`) couvrent la **bibliothèque de contenus éditoriaux par produit** (exigence P1 d'Issue `#66`).
- **Manquant :** Gestion documentaire générale (stockage, versionnement et recherche plein texte de fiches produits PDF, cahiers des charges, documents financiers).
- **Services candidats :** **Trigenys Storage** et **TholosVault** (`README.md` l.164–166).

---
- **Livraison (8 déc. 2026) :** `/documents` et versions livrés par #149 (JSON base64, 5 Mio, `Idempotency-Key`, `productId: null` = organisation). Raccordement de l’écran 19 au lot front suivant.

### `GAP-10` — Profil étendu (fuseau/devise serveur) & état de santé des intégrations
- **Écrans impactés :** `23_param_tres_personnels_organisation` (`PARTIAL`), `15_governance_audit` (onglet *Intégrations*).
- **Existant :**
  - `GET /me` (identité + `grants`), `GET/PATCH /me/notification-preferences` (préférences e-mail par type d'alerte).
  - Les modes d'intégration (`INTEGRATION_<X>_MODE = mock | live`) sont configurés dans `wrangler*.jsonc`, mais **aucune route `GET /integrations/status`** n'expose à l'interface admin quels connecteurs (CMS Insight, Radar, Buffer, Notify, SEO Monitor, Anthropic, R2) sont actuellement en `live` vs `mock`.
- **Besoin exact :** Route lecture seule `GET /integrations/status` (admin) retournant `{ connector, mode: "mock" | "live", configured: boolean }` sans jamais exposer d'URL interne sensible ni de secret.
- **Livraison (8 déc. 2026) :** `GET /integrations/status` (#145) et `GET/PATCH /me/preferences` (#175). Le front lit et modifie les préférences sur `/settings` (profil personnel de l’écran 23) ; les dates d’EditorialSeries, d’EditorialDateInput et du rapport hebdomadaire n’ont plus de fuseau codé en dur.

### `GAP-11` — Fuseau des semaines du rapport et origine des préférences
- **Constat (8 déc. 2026) :** `weeklyEvidence` découpe les semaines dans le fuseau de l’organisation, via un décalage fixe UTC+01:00 codé en dur (`services/api/src/reporting/weekly.ts`, `OFFSET = 3_600_000`) et non dérivé de `PREFERENCE_DEFAULTS`, et la réponse ne dit pas dans quel fuseau elle a été calculée. Le front affiche donc les libellés dans `defaults.timeZone` de `/me/preferences`, en supposant que les deux restent alignés.
- **Second point :** `GET /me/preferences` renvoie la valeur effective sans dire si elle vient d’un choix du membre ou du défaut. Un membre qui choisit explicitement le fuseau de l’organisation ne peut pas être distingué ; le front ne propose « Revenir au défaut » que si la valeur diffère.
- **Besoin :** ajouter `timeZone` à `weeklyEvidence` (calculé depuis `PREFERENCE_DEFAULTS`) et, optionnellement, `source: { timeZone: "user" | "default", currency: "user" | "default" }` à `UserPreferences`. Changements additifs, sans rupture.
- **Décision (8 déc. 2026, backend) : reporté après V3.** Le décalage fixe de `weekly.ts` correspond à Africa/Douala (UTC+1, sans heure d’été), qui est aussi `PREFERENCE_DEFAULTS.timeZone` : les semaines sont cohérentes avec le défaut. Pour V3, le front libelle les semaines avec `defaults.timeZone` et compare chaque préférence à `defaults` pour savoir si elle diffère du défaut. Les champs `weeklyEvidence.timeZone` et `source` viendront après V3.

### `GAP-12` — Nom de l’auteur d’une version de document
- **Constat (8 déc. 2026) :** `DocumentVersion.uploadedBy` ne porte qu’un `userId`. Le nom n’est lisible que par `GET /directory/members`, réservé aux administrateurs globaux.
- **Comportement front :** l’écran 19 affiche « Vous » pour ses propres dépôts, le nom issu de l’annuaire pour un administrateur global, « Compte supprimé » si `uploadedBy` est nul, et « Un membre de l’équipe » sinon.
- **Besoin :** ajouter `uploadedByName: string | null` à `DocumentVersion` (nom, à défaut e-mail, au moment de la lecture). Changement additif, sans rupture ; le front le préférera à l’annuaire dès qu’il existe.
- **Décision (8 déc. 2026, backend) : reporté après V3**, comme GAP-11. Le repli décrit ci-dessus suffit pour V3.

---

### `GAP-13` — Portée des droits admin (RBAC)
- **Écrans impactés :** `23_param_tres_personnels_organisation` (Produits), `12_team_management` (Équipe & rôles).
- **Constat :** `hasRole(…, "admin")` sans `productId` acceptait tout admin d'un produit : un admin produit pouvait créer un produit, attribuer un rôle global ou synchroniser l'annuaire.
- **Correctif backend :** PR #183. Sans `productId`, seul un admin global passe (`POST /products`, `GET/POST /roles` global, `DELETE` d'un droit global, `GET /directory/members`, `POST /directory/sync`, `PUT /visual-formats/{id}`). Avec un `productId`, il faut être admin de ce produit (`POST/DELETE /roles` sur ce produit, `PATCH /products/{id}`). Contrat OpenAPI inchangé ; les cas indûment acceptés répondent désormais `403`.
- **Côté interface :** l'Administration est réservée à l'admin global (`getPermissions(me).roadmapAdmin`) ; un `403` reste affiché en clair si le serveur refuse.
- **Statut :** **Résolu** — #183 fusionnée et déployée le 8 déc. 2026 (Workers Build vert, `GET /roles` sans session → 401).

### `GAP-14` — Pilotage des automatisations
- **Constat (8 déc. 2026) :** `GET /automations` décrit les sept tâches du Worker (planification, état `active | probe | disabled`, mode `live | mock`, dernier effet), mais leur état découle uniquement de la configuration du déploiement. Aucune route ne permet de suspendre, reprendre ou lancer une tâche.
- **Comportement front :** l'écran 11 est en lecture seule (badge « Lecture seule »). Il n'affiche aucun interrupteur, et l'inspecteur dit que l'état se règle dans la configuration du Worker. `lastActivityAt: null` s'affiche « Non traçable ».
- **Besoin :** `POST /automations/{key}/pause`, `POST /automations/{key}/resume` et `POST /automations/{key}/run`, réservées à l'admin global, idempotentes et journalisées dans l'audit, avec un état `paused` en plus des trois existants. Changement additif ; le front ajoutera les commandes dans l'inspecteur dès qu'elles existent.
- **Décision (8 déc. 2026, backend) : reporté après V3**, comme GAP-11 et GAP-12. Aucune commande de pilotage ne s'affiche tant que GAP-14 n'est pas livré.

### `GAP-15` — Coût des interventions de l'assistant
- **Constat (8 déc. 2026) :** `GET /ai/operations` donne les tokens d'entrée et de sortie par modèle et par jour, sans coût. La maquette 10 montre une dépense.
- **Comportement front :** l'écran 10 affiche les volumes de tokens, sans estimer de coût côté client : les tarifs changent et ne doivent pas être codés en dur dans l'interface.
- **Besoin :** `costEstimate: { amount: number, currency: string } | null` dans `totals` et `byModel`, calculé côté serveur à partir d'une grille tarifaire configurée (devise de l'organisation). Changement additif.
- **Décision (8 déc. 2026, backend) : reporté après V3**, comme GAP-11 et GAP-12. Le front reste sur les volumes de tokens.

---

### `GAP-16` — Noms des responsables lisibles par les relecteurs
- **Écrans impactés :** `06_editorial_studio` (cartes de la file de production, panneau *Brief actif*), `08_calendrier_ditorial`.
- **Existant :** `GET /products/{id}/assignees` renvoie `{ id, name, email, roles }`, mais exige `content.write` sur le produit. Un relecteur sans droit d'écriture reçoit `403` et ne peut pas afficher le nom de la personne qui tient une tâche (`Task.assigneeId` seul).
- **Besoin exact :** Lecture des noms des responsables (`{ id, name }`, sans e-mail) ouverte à `content.read` sur le produit, ou `assigneeName` dénormalisé sur `Task`.
- **Comportement Frontend en attendant :** Les noms sont chargés seulement pour les produits où l'utilisateur peut écrire. Sinon, la carte affiche « Vous », « Assignée » ou « Non assignée », sans inventer de nom.
- **Décision (8 déc. 2026, backend) : reporté après V3.** Le libellé neutre « Assignée » sans nom est retenu pour V3.
