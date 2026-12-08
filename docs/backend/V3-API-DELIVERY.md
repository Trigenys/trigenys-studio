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
| GAP-10 | 23 Paramètres personnels | `GET/PATCH /me/preferences` (fuseau IANA, devise ISO 4217 ; défauts `Africa/Douala` et `XAF` ; `null` restaure le défaut ; rejeu sans écriture, audité) | session | #173 |

## Points d'attention pour le frontend
- Aucun faux backend : un champ `null` (ex. `lastActivityAt` d'une automatisation non traçable) s'affiche tel quel.
- Documents : envoi en JSON `{ filename, mime, base64 }`, 5 Mio max, types PDF/PNG/JPEG/texte/CSV/Markdown/DOCX/XLSX. `productId: null` = document d'organisation (admin global). Renvoyer le même contenu en nouvelle version est un no-op (200). Rejouer une création : en-tête `Idempotency-Key`. Téléchargement : réponse `attachment`.
- Recherche documentaire : titre ou nom de fichier uniquement (le plein texte est au backlog).
- Stockage documentaire provisoire sur le port MediaStore ; contrat conçu pour survivre à la bascule vers Trigenys Storage (#148).

## Toujours absents (hors périmètre ou service externe)
- GAP-03 registre d'agents autonomes et coupe-circuit : service transverse à qualifier (AppFactory / AI Gateway).
- GAP-04 orchestrateur multi-workflows : AppFactory WorkflowBroker.
- GAP-05 CRM (P2), GAP-06 Finance (Trigenys Flux, externe), GAP-07 observabilité cluster, GAP-08 explorateur Git/ADR : non construits, conformément aux arbitrages produit.
