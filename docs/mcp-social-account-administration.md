# Social account administration over MCP

Expose the existing audited REST create and update operations through MCP. No new role, database migration, direct database write, provider credential, publisher activation or scheduling behavior. Schema reuse ensures the same fields and constraints apply to both entry points. The existing RBAC, product scope, idempotency and optimistic version checks are enforced by the same routes.

Insight confirmed destination references (recovered November 3 decision and current Buffer catalog, issue #66 comment 7374719630):
- LinkedIn AgenStudio: 6ad26527778b240e2f2c8743
- Facebook Trigenys Group: 6ab2f731ea19ca0bdebbb53a
- Threads trigenysgroup: 6ab306e5ea19ca0bdebce770 (destination only; real publication still unqualified)
- Do not map LinkedIn Trigenys Group or historical failed references to Insight. Do not infer destinations for Atelier or Précis.

After exact CI and deployment, use the administrator identity and read existing mappings first; use stable idempotency keys for each exact mapping. Do not claim live provider verification from a mapping. Keep publishing disabled until duplicate prevention and real provider acceptance are complete. No automatic publication or task creation. Connector tool discovery may lag the deployed MCP schema; never bypass the audited API if the client has not refreshed.
