# Studio V3 — API livrées pour les écrans (réponse au registre d'écarts frontend)

Source de vérité : `packages/contracts/openapi.json` (types générés dans `packages/contracts/src/schema.d.ts`).
Cette note met à jour `docs/frontend-engineering/API-GAP-REGISTER.md` (état au 2026-12-07) : les écarts ci-dessous sont **livrés sur main**.

| Écart | Écran(s) | Endpoint(s) | Accès | PR |
|---|---|---|---|---|
| GAP-02 | 15 Gouvernance / audit | `GET /audit-events` (filtres acteur, action, ressource, issue, période ; pagination par curseur) | `audit.read` | #145 |
| GAP-01 | 12 Équipe, 15 | `GET /directory/members` (nom, e-mail, source `local`/`idp`, rôles) | admin | #145 |
| GAP-10 | 15 onglet Intégrations | `GET /integrations/status` (mode mock/live, configuré ; sans URL ni secret) | admin | #145 |
| — | 01 Command Center | `GET /command-center` | rôle produit, filtré par périmètre | #145 |
| — | Boîte de réception unifiée | `GET /inbox` | rôle produit, filtré | #145 |
| — | Recherche globale | `GET /search?q=` | rôle produit, filtré | #145 |
| — | Portefeuille technologique | `GET /portfolio` (santé `ok`/`watch`/`at_risk` par produit) | `product.read`, filtré | #147 |
| GAP-03 (partiel) | 10 Opérations IA | `GET /ai/operations?days=` (usage, acceptation, tokens, par modèle/action/jour) | `report.read`, filtré | #147 |
| GAP-04 (partiel) | 11 Automatisations | `GET /automations` (jobs planifiés du Worker, état, dernier effet) | admin global | #147 |
| GAP-09 | 19 Bibliothèque documentaire | `GET/POST /documents`, `GET /documents/{id}`, `POST /documents/{id}/versions`, `GET /documents/{id}/versions/{n}/content` | `document.read` / `document.write` | #149 |
| GAP-10 | 23 Paramètres personnels | `GET/PATCH /me/preferences` (fuseau IANA, devise ISO 4217 ; défauts `Africa/Douala` et `XAF` ; `null` restaure le défaut ; rejeu sans écriture, audité) | session | #175 |
| BE-03.1 | 03 à 05 Portefeuille | `type` sur `GET/POST/PATCH /products` et `GET /portfolio` : `PRODUCT`, `SHARED_SERVICE`, `INTERNAL_PLATFORM`, `MEDIA`, `R_AND_D` ; `null` = non classé (produits existants) | lecture : rôle produit ; écriture : admin | #177 |

## Points d'attention pour le frontend
- Aucun faux backend : un champ `null` (ex. `lastActivityAt` d'une automatisation non traçable) s'affiche tel quel.
- Documents : envoi en JSON `{ filename, mime, base64 }`, 5 Mio max, types PDF/PNG/JPEG/texte/CSV/Markdown/DOCX/XLSX. `productId: null` = document d'organisation (admin global). Renvoyer le même contenu en nouvelle version est un no-op (200). Rejouer une création : en-tête `Idempotency-Key`. Téléchargement : réponse `attachment`.
- Recherche documentaire : titre ou nom de fichier uniquement (le plein texte est au backlog).
- Stockage documentaire provisoire sur le port MediaStore ; contrat conçu pour survivre à la bascule vers Trigenys Storage (#148).

## Raccordement frontend restant (constat du 2026-12-08 sur `main`)

Le client web ne consomme aujourd'hui que `/command-center` et `/portfolio` parmi les API V3. Restent à raccorder, sans faux backend, avant la recette finale :

| Écran | Endpoint(s) | Point d'attention |
|---|---|---|
| 23 Paramètres personnels | `GET/PATCH /me/preferences` | Remplacer le fuseau `Africa/Douala` codé en dur (calendrier, rapports, saisie des dates éditoriales) et la devise par la préférence ; `null` remet le défaut |
| 19 Bibliothèque documentaire | `/documents` (liste, création, versions, téléchargement) | JSON `{ filename, mime, base64 }`, 5 Mio max, en-tête `Idempotency-Key` à la création |
| 03 à 05 Portefeuille | `type` sur `/products` et `/portfolio` | Filtre par typologie ; `null` s'affiche « Non classé » ; modification réservée aux admins |
| 12 Équipe | `GET /directory/members` | Admin seulement |
| 15 Gouvernance | `GET /audit-events`, `GET /integrations/status` | Pagination par curseur ; aucun secret exposé |
| Boîte de réception, ⌘K | `GET /inbox`, `GET /search?q=` | Résultats déjà filtrés par périmètre |
| 10 Opérations IA, 11 Automatisations | `GET /ai/operations?days=`, `GET /automations` | `lastActivityAt: null` s'affiche tel quel |

Recette : chaque écran raccordé est vérifié avec un compte admin et un compte limité à un produit (401 sans session, 403 hors rôle, périmètre respecté).

## Lot du 2026-12-28 : lecture de la boîte de réception, file d'approbations, historique des automatisations

| Besoin | Endpoint | À savoir |
|---|---|---|
| Lu / non lu (APL-STUDIO-INBOX-001) | `GET /inbox` : `read`, `readAt`, `unread` ; `POST /inbox/{id}/read` ; `POST /inbox/read-all?kind=` | Propre à chaque utilisateur, idempotent. Une approbation modifiée ou resoumise redevient non lue. 404 si l'élément n'est pas dans la boîte de l'appelant |
| Décisions | `GET /approvals?state=pending\|decided&before=&limit=` | `pending` : ce que l'appelant peut décider ; `decided` : produits lisibles, du plus récent au plus ancien. Décider reste `POST /tasks/{id}/approvals` |
| Historique des automatisations | `GET /automations/runs?key=&outcome=&before=&limit=` | Administrateur global. Enregistré à partir de la mise en ligne, conservé 14 jours ; une exécution désactivée par configuration n'est pas enregistrée |

Migration `0021` : tables `inbox_read` et `automation_run`, additive. Elle doit être appliquée avant le code qui la lit.
Aucun type « système » n'est ajouté à la boîte de réception : aucune source réelle n'existe.

## Lot du 2026-12-29 : livrables (écran 25)

| Besoin | Endpoint | À savoir |
|---|---|---|
| Liste et détail | `GET /deliverables?productId=&status=&before=&beforeId=&limit=`, `GET /deliverables/{id}` | Mêmes champs dans les deux. `null` = non renseigné. `productId` renvoie à `GET /products` pour le nom |
| Déclarer, prouver | `POST /deliverables`, `PATCH /deliverables/{id}` | Administrateur ou opérateur du produit. Un critère est rempli quand il porte une preuve. Toute modification ouvre une nouvelle révision (`version`) et annule les validations déjà données |
| Valider ou rejeter | `POST /deliverables/{id}/validate` | Administrateur ou relecteur du produit, jamais la dernière personne à avoir modifié les preuves (403). 409 `Evidence incomplete` si une preuve ou une CI verte manque ; 409 `Not in review` ou `Step already decided` si c'est déjà décidé |
| Relire la CI | `POST /deliverables/{id}/ci` | Toute personne qui lit le produit. Le corps est ignoré. Ne change ni la révision ni les validations |

**CI vérifiée :** l'état n'est jamais accepté depuis un client. Le serveur le lit par `RoadmapBroker.readPullRequestCi` à la déclaration, au remplacement de la liste, à la demande, et de nouveau au moment d'approuver. Toute lecture impossible donne `pending`, même après un vert.

**Limite :** AppFactory n'expose pas encore cette méthode (contrat : `SERVICE-INTEGRATION-CONTRACTS.md`). Tant qu'elle n'est pas déployée, l'état reste `pending` et un livrable qui cite une PR ne peut pas être accepté.

Migration `0022` : tables `deliverable` et `deliverable_validation`, additive. À appliquer avant le code qui les lit.

## Lot du 2026-12-29 : dossiers R&D

- `GET /rnd/dossiers`, `POST /rnd/dossiers` (Idempotency-Key), `PATCH /rnd/dossiers/{id}` (`version`, 409 si le dossier a changé).
- Réservé à l’administrateur global : les dossiers portent des budgets et des orientations. Écritures auditées.
- `scope` contient des identifiants de produits existants ; `budgetXaf` à `null` = non renseigné.
- Migration `0023` : table `rnd_dossier`, additive. À appliquer avant le code qui la lit.
- Pas de suppression. Tickets de l’écran Engineering : aucune route ajoutée, `GET /roadmaps` les renvoie déjà.

## Lot du 2026-12-29 : champs et actions demandés par l'interface

**Champs**

| Écran | Route | Ajout |
|---|---|---|
| Tâches | `GET/POST /tasks`, `PATCH /tasks/{id}` | `seriesKey`, `language`, `reviewerId`, aussi en filtres (`reviewerId=me` accepté). Série inconnue ou relecteur sans rôle : 422 |
| Organisation | `GET/PATCH /organisation` | `legalName`, `tradeName`, `legalForm`, `registrationNumber`, `taxId`, `address`, `city`, `country` (deux lettres ISO), `contactEmail`, `contactPhone`, `version` (0 = jamais remplie). Lecture : tout rôle. Écriture : administrateur global |
| Équipe | `GET /directory/members`, `PATCH /directory/members/{userId}` | `title` (administrateur global), `city` et `presence` (`available`, `busy`, `away` ; la personne ou l'administrateur global) |
| Équipe d'un produit | `GET /products/{id}/people` | `id`, `name`, `roles`, sans adresse e-mail |
| Documents | `GET/POST /documents`, `PATCH /documents/{id}` | `status` (`draft`, `in_review`, `approved`, `obsolete`, filtrable), `reference` (unique, doublon : 409) |
| Calendrier | `GET /calendar` | `assigneeId`, `assigneeName` sur `deliveries[]` et `dueTasks[]` |
| Rapports | `GET /reports/editorial/rolling?days=7\|30\|90&productId=` | `window`, `totals`, `operational`, `products`. Le rapport mensuel ne change pas |
| Favoris | `GET/PUT /me/favorites` | `{ productIds }`, liste ordonnée remplacée en entier, 100 au plus |

**Actions**

- `POST /editorial-series/{productId}/{seriesKey}/{season}/episodes` : épisode + `version` de la saison. L'épisode s'ajoute toujours en dernier ; rejouer le même ajout ne change rien.
- `POST /deliverables/{id}/request-changes` : `{ version, step?, comment }`, commentaire obligatoire. Même décision qu'un rejet : le livrable passe à `rejected`, et son auteur ne peut pas la prendre.
- `POST /automations/{key}/pause` (`{ reason? }`), `/resume`, `/run` (Idempotency-Key) : administrateur global. `GET /automations` ajoute `paused` et `runnable`.
- `GET /access/policies` : matrice des droits calculée à partir des règles appliquées par l'API.

**Exécution à la demande :** seulement `alerts.reconcile`, et `publishing.dispatch` avec le connecteur simulé. Tout le reste, dont la publication réelle, répond 422.

**Limite de la pause :** elle arrête la planification, pas `POST /deliveries/dispatch` ni la réception des événements de roadmap.

Migration `0024` : tables `organisation`, `member_profile`, `user_favorite`, `automation_pause`, colonnes sur `task` et `document`, reprise de la série des tâches déjà liées à un épisode. Additive. **À appliquer avant le code :** sans la table `automation_pause`, aucune tâche planifiée ne s'exécute.

## Lot du 2026-12-30 : dossiers R&D, responsable et critère de réussite

- `GET /rnd/dossiers/{id}` : un dossier ; 404 s’il n’existe pas. Même accès que la liste.
- `ownerId` (et `ownerName` en lecture) : responsable, obligatoirement administrateur global, sinon 422. Vérifié seulement quand il change.
- `successCriterion` : texte, 1000 caractères au plus.
- `architectureDecision` : `{ reference, url }`, `url` en `https` ou `null`. Studio n’a pas de registre des décisions : c’est une référence saisie, pas une clé étrangère.
- Les trois champs sont facultatifs à la création et à la modification ; `null` = non renseigné ou effacé.
- Migration `0025` : trois colonnes sur `rnd_dossier`, additive. À appliquer avant le code qui les lit.

## Toujours absents (hors périmètre ou service externe)
- GAP-03 registre d'agents autonomes et coupe-circuit : service transverse à qualifier (AppFactory / AI Gateway).
- GAP-04 orchestrateur multi-workflows : AppFactory WorkflowBroker.
- GAP-05 CRM (P2), GAP-06 Finance (Trigenys Flux, externe), GAP-07 observabilité cluster, GAP-08 explorateur Git/ADR : non construits, conformément aux arbitrages produit.
