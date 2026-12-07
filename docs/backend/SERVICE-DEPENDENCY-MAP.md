# Service dependency map (BE-01)

Relevé du 2026-12-07. Les traits pleins sont actifs en production ; les traits pointillés sont présents dans le code mais en `mock` ou non qualifiés.

```mermaid
flowchart LR
  Studio["Trigenys Studio API<br/>(Worker)"]
  Web["apps/web (V3)"] --> Studio
  Agents["Clients MCP"] -->|OIDC JWT| Studio

  Studio -->|JWKS, annuaire| Auth["Trigenys Auth"]
  Studio -->|e-mail, WhatsApp| Notify["Trigenys Notify"]
  Studio -->|RPC RoadmapBroker| AF["AppFactory"]
  Studio -.->|RPC WorkflowBroker probe| AF
  Studio -->|inventaire lecture| Insight["Trigenys Insight CMS"]
  Studio -.->|permis de série| Insight
  Studio -.->|Radar lecture| EOS["Editorial OS"]
  Studio -->|/v1/studio/summary| SEO["SEO Monitor"]
  Studio -.->|publisher mock| Buffer["Buffer"]
  Studio -.->|llm mock| LLM["Anthropic"]
  Studio -->|Hyperdrive| Neon[("Neon PostgreSQL")]
  Studio -->|binding| R2[("R2 media")]
  AF -->|provisionne| Neon
  AF -->|provisionne| R2
```

## Services sans dépendance aujourd'hui

- **Storage**, **Sign**, **TholosVault** : candidats pour BE-06 (documents et preuves), après qualification.
- **Flux** : finances personnelles, hors périmètre de Studio.
- **Engineering OS** : standard documentaire, sans API.

## Points de défaillance

| Dépendance | Effet si indisponible | Comportement attendu |
|---|---|---|
| Neon / Hyperdrive | API indisponible | `/health/ready` passe en échec ; aucune écriture partielle |
| Auth | Les clients MCP ne peuvent plus obtenir de jeton ; la session web reste disponible (Better Auth local) | 401 explicite |
| Notify | Notifications en attente | Statut `failed` ou `pending` tracé, sans rejeu aveugle |
| AppFactory | Roadmaps périmées | Cache servi 24 h au plus, fraîcheur affichée |
| Insight | Imports suspendus | Erreur exploitable ; pas de publication |
| SEO Monitor | Bloc SEO indisponible | Bloc marqué `unavailable`, jamais simulé |
