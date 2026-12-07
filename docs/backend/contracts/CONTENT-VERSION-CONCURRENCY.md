# Contrat — concurrence des versions de contenu (R-02)

Statut : **actif** depuis la PR #143. Risque R-02 : **réduit, pas éliminé** (voir « Risque résiduel »).
Audience : clients de `POST /tasks/{id}/versions` (éditeur web, mobile, agents MCP) et code backend qui produit des versions.

## 1. Garde côté API

`POST /tasks/{id}/versions` accepte un champ optionnel `baseVersionId` : l'identifiant de la version sur laquelle l'écriture se fonde.

| `baseVersionId` | Effet |
|---|---|
| absent | Ajout sans contrôle. C'est le comportement historique, conservé pour la compatibilité. |
| `null` | Accepté uniquement si la tâche n'a encore aucune version. |
| `<uuid>` | Accepté uniquement si c'est la dernière version (`latestVersion.id`). |

Un refus renvoie `409` en `application/problem+json`, avec `title: "Stale content version"`. Le champ `detail` cite l'identifiant et le numéro de la dernière version.

Le contrôle s'exécute dans la transaction qui écrit, sous un verrou `FOR UPDATE` sur la tâche. Deux écritures fondées sur la même version ne peuvent donc pas réussir toutes les deux.

Une écriture refusée ne laisse aucune trace : pas de version créée, pas de transition, approbation inchangée, pas d'événement d'audit `content.version`, pas de clé d'idempotence stockée.

Preuve : `services/api/test/content-version-race.pg.test.ts`, exécuté en CI sur PostgreSQL 17 réel avec des transactions simultanées. Les cas couverts :
- deux écrivains ;
- cinq écrivains ;
- une tâche approuvée, où l'on vérifie aussi l'absence d'effet secondaire.

L'outil MCP `save_content` expose le même champ et rejoue la même route.

## 2. Règles pour l'éditeur web (Gemini)

1. **Conserver la base.** À l'ouverture de l'édition, mémoriser l'identifiant de la version affichée : `task.latestVersion?.id ?? null`. C'est la *base* du brouillon.
2. **L'envoyer.** Chaque `POST /tasks/{id}/versions` porte `baseVersionId: <base>`.
3. **Ne jamais la remplacer automatiquement.** Un rafraîchissement de requête, un événement temps réel ou un refetch qui apporte une version plus récente ne met **pas** la base à jour pendant que l'utilisateur édite. Seul un choix explicite de l'utilisateur la change (règle 5).
4. **Après un succès (201)**, la nouvelle base est l'`id` renvoyé.
5. **Sur un 409 `Stale content version`** :
   - conserver le brouillon local intact, sans le vider ni l'écraser ;
   - récupérer la dernière version distante (`GET /tasks/{id}` ou `GET /tasks/{id}/versions`) ;
   - afficher les deux, brouillon local et version distante, avec une comparaison ;
   - laisser l'utilisateur choisir :
     - *garder le mien* : renvoyer le brouillon avec `baseVersionId` égal à l'id distant ;
     - *prendre la version distante* : abandonner le brouillon ;
     - *fusionner à la main* : éditer puis renvoyer sur la base distante.
6. **Ne jamais écraser silencieusement.** Aucun renvoi automatique d'un brouillon sur la nouvelle base sans action de l'utilisateur.
7. **Idempotence.** Garder la même clé `Idempotency-Key` pour réessayer *la même* requête après un échec réseau. Une nouvelle requête, y compris le renvoi qui suit un 409, prend une nouvelle clé.

Types générés : `packages/contracts/src/schema.d.ts`, schéma `CreateContentVersion`, champ `baseVersionId?: string | null`.

## 3. Inventaire des producteurs de versions

Toutes les écritures passent par `insertVersion` (`services/api/src/routes/tasks.ts`).

| Producteur | Entrée | Protection actuelle | État |
|---|---|---|---|
| Éditeur web (`apps/web` : `VersionEditor`, `useAddVersion`) | REST | `baseVersionId` disponible, pas encore envoyé | **À adopter** (BE-02.3, Gemini) |
| Agents MCP : outil `save_content` | MCP, qui rejoue le REST | `baseVersionId` disponible et documenté dans l'outil (`latestVersion.id` de `get_task`) | **Adoption par les agents** |
| Clients REST tiers ou historiques | REST | aucune s'ils omettent le champ | Risque résiduel |
| Acceptation d'une proposition de l'assistant (`POST /tasks/{id}/assistant/{interactionId}/accept`, `routes/dossier.ts`) | interne | verrou de tâche, statut de la proposition ; **la version sur laquelle la proposition a été générée n'est pas mémorisée** | **Non protégé** : une proposition générée sur v1 peut être acceptée après l'écriture de v2 |
| Préparation de la revue éditoriale (`prepare_editorial_review`, `editorial/review.ts`) | interne et MCP | `same()` compare la tâche et `latestVersion.id` entre lecture et écriture (409 « Editorial state changed ») ; le corps dérive du brouillon CMS, la source de vérité | **Protégé** par une garde équivalente |

Le mobile (`apps/mobile`) n'écrit pas de version à ce jour.

## 4. Stratégie d'adoption progressive

| Étape | Contenu | Critère de sortie |
|---|---|---|
| 0 — fait (#143) | Champ optionnel en REST et MCP, refus 409, preuve sur PostgreSQL réel. Chaque événement d'audit `content.version` porte `baseChecked: true/false`. | CI verte |
| 1 — BE-02.3 | L'éditeur web applique les règles du §2 ; les agents MCP passent `baseVersionId`. | Toutes les écritures du web portent `baseChecked: true` en staging |
| 2 — backend | Acceptation d'une proposition : migration additive `ai_interaction.base_version_id` (nullable), renseignée à la génération ; à l'acceptation, 409 si la base n'est plus la dernière version. Les propositions anciennes, à base nulle, gardent le comportement actuel. | Test de course sur PostgreSQL réel pour l'acceptation |
| 3 — mesure | Requête d'audit : part des `content.version` avec `baseChecked: false` par acteur, sur 14 jours. | 0 écriture non contrôlée hors clients identifiés |
| 4 — durcissement | Rendre la base obligatoire : nouvelle version du contrat annoncée (ou en-tête explicite d'ajout sans contrôle pour les imports), jamais une rupture silencieuse. | ADR et annonce aux consommateurs |

## 5. Risque résiduel

- Un client qui **omet** `baseVersionId` ajoute toujours sans contrôle : la dernière écriture devient la version courante.
  - Rien n'est perdu, car les versions sont en ajout seul et l'historique reste lisible.
  - Mais le travail d'un autre peut être supplanté sans que personne ne le voie.
  - L'approbation éventuelle est invalidée comme pour toute nouvelle version.
- L'acceptation d'une proposition de l'assistant reste exposée tant que l'étape 2 n'est pas livrée.
- R-02 ne sera déclaré **fermé** qu'après les étapes 1 à 3.
