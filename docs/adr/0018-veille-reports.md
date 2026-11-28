# ADR 0018 — Rapports de veille structurés

Statut : accepté · Date : 2026-11-28

## Contexte

Un agent externe planifié produit chaque jour des rapports de veille (exemple : « Radar emploi
& Trigenys ») : période couverte, compteurs, sections (emplois, missions et prospects,
financements, marchés publics, partenariats, suivi Gmail) et actions prioritaires. Ces rapports
arrivaient en texte libre, sans historique ni suivi des actions. L'agent peut relancer sa tâche
et renvoyer le même rapport : l'ingestion doit l'absorber sans doublon.

Le registre des projets ne propose pas de meilleure cible : `trigenys-leads` est un pipeline
sans interface. Studio a déjà l'authentification, le MCP OAuth et l'audit. Le contenu n'est
pas éditorial : il ne crée ni tâche éditoriale ni alerte produit.

## Décision

- **Module `watch` séparé.** Tables `watch_report` et `watch_action`, routes `/watch/*`, page
  `/watch` (« Veille »). Aucune dépendance vers produits, tâches ou alertes éditoriales : la
  table `alert` exige une tâche et un produit, elle n'est pas réutilisée.
- **Contrat d'ingestion unique**, `POST /watch/reports`, exposé aussi en outil MCP
  `ingest_watch_report` (rejeu in-process de la route, mêmes contrôles). Le rapport est un JSON
  typé : `source` (slug), `reportDate` (AAAA-MM-JJ), période, `counters[]`, `sections[]` dont
  les éléments ont un `kind` fermé (`job`, `prospect`, `funding`, `event`, `tender`,
  `partnership`, `email_followup`, `other`), un statut libre court, des montants, échéances,
  dates et liens, et `actions[]` prioritaires avec échéance facultative. Les liens n'acceptent
  que `http(s)`.
- **Idempotence par (source, date).** Index unique sur `(source, report_date)`. L'empreinte
  SHA-256 du JSON canonique (clés triées) est stockée : un renvoi identique répond
  `200 unchanged` sans aucune écriture (ni ligne d'audit) ; un contenu différent remplace le
  rapport (`200 updated`, `version + 1`) ; un nouveau couple crée (`201 created`).
- **Actions réconciliées, statut conservé.** Chaque action a une clé stable (`key` fournie ou
  dérivée du titre normalisé). Au renvoi, les actions existantes sont mises à jour sans toucher
  à leur statut (`open`/`done`), les nouvelles sont ajoutées, et seules les actions encore
  ouvertes absentes du rapport sont supprimées : une action terminée reste dans l'historique.
- **Accès admin uniquement** (`watch.read`, `watch.write`) : le rapport contient des données de
  recherche d'emploi personnelles. Ingestion et changement de statut sont audités.

## Vérification et conséquences

`test/watch.test.ts` ingère deux fois le rapport d'exemple (données anonymisées) : un seul
rapport, réponse `unchanged`, aucune nouvelle ligne d'audit. Il couvre aussi la mise à jour
(version 2), la survie du statut d'une action, le refus non-admin, le refus d'un lien
`javascript:` et l'outil MCP. L'e2e `watch.spec.ts` affiche le rapport et ses actions.

L'agent externe doit envoyer un JSON au contrat ci-dessus, avec un jeton OAuth (MCP) ou une
session bearer d'un compte admin. Un rapport partiel renvoyé pour la même date remplace le
précédent : l'agent envoie toujours le rapport complet du jour.
