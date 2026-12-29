# ADR 0009 — Calendrier, publication via Buffer et comptes sociaux

Statut : accepté · Date : 2026-11-05 · Issue : #9

## Contexte

Une tâche approuvée doit partir sur un réseau social à une date choisie, sans que l'opérateur
ait à se reconnecter à chaque plateforme. Le Studio ne possède pas les intégrations réseaux
(LinkedIn, X, Instagram…) : un intermédiaire de publication s'en charge. Il faut aussi savoir,
pour un produit donné, sur quel compte on publie, et voir le mois d'un coup d'œil (publications
planifiées, échéances). Le moteur de pipeline savait déjà passer `approved → scheduled →
published | failed`, mais rien ne déclenchait ces transitions.

## Décision

- **Un intermédiaire, derrière un port.** Le port `Publisher` (`integrations/types.ts`) expose
  `listChannels`, `createPost`, `deletePost`, `lookup`. Deux adaptateurs : `mock` (horloge
  simulée, pannes scriptées pour les tests) et `buffer` (API GraphQL de Buffer, `createPost`
  avec `schedulingType: automatic`, Bearer `BUFFER_API_KEY`). Le choix se fait par
  `INTEGRATION_PUBLISHER_MODE`, comme les autres intégrations. Rien dans le domaine ne connaît
  Buffer.
- **Comptes sociaux explicites.** `social_account` relie un produit et un canal à la référence
  que le fournisseur connaît (`external_ref`). Un compte n'est jamais supprimé : les livraisons
  le référencent ; un administrateur le désactive. Unicité `(product, provider, external_ref)`.
- **Canal strict, pas de cross-post implicite.** Une livraison n'est acceptée que si le canal du
  compte égale le canal de la dernière version du contenu. Publier le même texte sur un autre
  réseau est une autre version, donc une autre approbation.
- **Outbox transactionnelle en trois temps.** `delivery` est la file : `draft | scheduled |
  sending | handed_off | sent | failed | cancelled`. Le cron (toutes les 30 minutes) ou l'appel
  manuel `POST /deliveries/dispatch` (1) **réclame** en transaction les livraisons dues (date −
  `PUBLISH_LEAD_MINUTES`) avec un bail (`claimed_until`), (2) appelle le fournisseur **hors
  transaction**, (3) **enregistre** l'issue et la tentative (`delivery_attempt`) en transaction.
  Aucune requête réseau sous verrou ; une livraison trouvée `sending` au-delà de son bail est
  réconciliée par `lookup` avant tout renvoi, pour ne jamais publier deux fois.
- **Reprise bornée.** Erreur réexécutable → nouvel essai avec repli exponentiel plafonné à
  60 minutes (ou `Retry-After`), jusqu'à `max_attempts` (5) ; au-delà ou sur erreur fatale →
  `failed`, et la tâche passe en `failed`. « Réessayer » rouvre trois tentatives.
- **La tâche suit ses livraisons.** Première livraison programmée → `scheduled` ; toutes
  annulées sans envoi → **nouvelle transition `scheduled → approved`** (action `content.publish`,
  garde `approval_valid`) ; publiée → `published` ; abandonnée → `failed`.
- **Préparation vérifiée côté serveur.** `GET /tasks/{id}/publish-readiness` renvoie cinq
  vérifications nommées (état, approbation, compte, droits, créneau entre maintenant et 90 jours)
  avec une raison ; le web ne fait que refléter ce verdict.
- **Calendrier en liste.** `GET /calendar?from&to` agrège livraisons et échéances ; l'écran
  les groupe par jour, un mois à la fois, filtrable par produit. Une liste se lit sur mobile et
  au lecteur d'écran, là où une grille de sept colonnes ne se lit pas.
- **Droits.** `social.read` (tous les rôles), `social.manage` (admin), `delivery.dispatch`
  (admin, cron hors RBAC). Planifier, décaler, annuler, réessayer passent par `content.publish`
  sur le produit.

## Conséquences

- Les secrets du fournisseur ne vivent que comme *Worker secrets* ; ils ne sont jamais
  journalisés ni renvoyés par l'API. En mode `mock`, aucun réseau.
- L'API de Buffer étant en bêta, le contrat réel (`shareNow`, suppression, permalien) est à
  confirmer lors du premier passage en `live` ; l'adaptateur est isolé pour ça.
- Buffer n'offre pas d'idempotence : deux `createPost` identiques créeraient deux posts. La
  réconciliation par `lookup` couvre le cas du bail expiré ; un doute restant finit en `failed`
  avec motif « vérification manuelle », jamais en renvoi aveugle.
- Les heures sont stockées en UTC et affichées en heure locale ; le calendrier groupe par jour
  local.
- Métriques de publication (#10) et autres fournisseurs se brancheront sur le même port.


## Ownership before shared publication — 2026-12-08

Source audit: Insight `src/integrations/buffer/service.ts` at cfda986b uses PostgreSQL advisory transaction lock (946321,2) for the outbox and update/schedule/cancel. Draft creation uses a unique idempotency key, not a shared article/locale/channel ownership key. Studio has a separate PostgreSQL database and row-lock outbox, and existing series tasks are refused by generic delivery readiness. Neither lock coordinates separate producers across databases. A successful inventory read, a matching account or an enabled environment flag is NOT a shared publication reservation.

Interim single-producer policy: Insight's existing Buffer outbox is authoritative for Insight; existing automations continue to call it without changes. Studio may read/reconcile and simulate with a mock but does not create direct live Buffer deliveries for Insight. The legacy enable flag cannot override this until a reviewed cutover. The same refusal applies to readiness, creation, schedule, retry and actual dispatch; uncertain previous sends remain eligible for read-only observation and existing cancellation behavior is unchanged. Other products and the series-specific guard retain their policies. No runtime configuration change, external publication or new automation.

Target contract (not implemented): reuse Insight as the authoritative producer; Studio submits an approved, immutable logical intent to that producer after a separate reviewed scope and contract qualification. Identity must bind article, locale, target provider account, and a distinct reviewed campaign/occurrence key (not text similarity and not an arbitrary caller UUID). Durable unique claim and idempotent replay live in the authoritative producer's database, not in two independent locks. A different payload under the same intent conflicts; ambiguous remote effects retain the claim and require observation/manual recovery; no lease expiry may automatically authorize a duplicate provider create. Existing historical exports must be reconciled before adoption, not silently assigned or rescheduled. All external automation paths and manual Buffer actions need inventory/ownership verification; this guard does not coordinate writes outside Studio. No claim of exactly-once provider execution. Actual dual-producer contention and loss-of-response tests with disposable databases and simulated provider, actual scoped live read, human approval and cutover are required before enabling a second producer or changing publication ownership.


### Reviewed social intent candidate — 2026-12-08

Insight #179 passed PostgreSQL atomic binding qualification, but its blocked placeholder is not authorization. The existing series permit is for the CMS article and must not be reused to approve social content. Studio adds an internal initial-occurrence evidence projection from an explicitly structured social content version, approved via the existing content and asset approval. It binds exact article/locale/target account/channel/document digest/text, current version ID, approval ID and visual set hash. The fixed occurrence campaign:initial deliberately supports only one initial intent per article/locale/channel, not recurring campaigns or arbitrary UUIDs. Reject archived or nonapproved tasks, article tasks, changed body, wrong approval version, unmapped/inactive account, missing explicit public observation or unauthorized principal. The source observation can be stale and is not public digest proof; a matching hash does not verify actual provider payload/media bytes. No new UI, route, permit, secret, table or mutation; not connected to the Insight reservation primitive. Future review UX must display the structured fields before approval, verify exact public CMS revision and media, and bind the actual reviewed provider request with a cross-service contract. Historical producer coverage and activation remain separate. No automatic dispatch or production changes.

### Published revision observation — 2026-12-08
Reuse the existing inventory-only get-revision-manifest operation with version:published, not latest. Source inspected at Insight cfda986b: both locales read twice without fallback, published state required, digest computed from the canonical locale hashes. Studio checks exact post/version/algorithm/status and recomputes aggregate digest; compares with the reviewed digest and rederives local approval/account/source after the network observation. No lock held across network; 20-second observation bound. Matching evidence is non-atomic and cannot authorize provider work. Media/source bytes and runtime availability with the actual restricted token remain to qualify. Existing latest reader retained unchanged for article review. No new endpoint, credential, migration or producer activation.

### Cross-runtime social review contract v2 — 2026-12-08
The internal, not yet exposed review format now requires the selected CMS media ID, exact image SHA-256, URL, alt text and MIME in addition to the v1 fields. Supported channels match Insight (LinkedIn/Facebook/Threads). The Studio review hash uses insight-social-intent-v2-sha256 and binds the actual content-version body hash, approval/asset-set IDs and hashes, server-derived campaign:initial, complete reviewed document and providerPayloadSha256. The latter is insight-buffer-draft-v1-sha256 over exact createDraft variables plus post/locale/media/hash. Same golden Unicode fixture in both repositories. Version 1 is rejected by this internal candidate; no persisted v1 social review task is assumed or migrated. The media hash is an explicit reviewed claim, not proof of actual media until Insight reads bytes; no credential, endpoint, permit, provider action or global cutover. The actual human review UX and immutable media delivery are still required.

### Authenticated reservation-only handoff candidate
Reuse the existing series HMAC implementation via a shared internal signer with a distinct domain `studio-social-reservation-v1.` and explicit audience/purpose, 120-second expiry, exact two digests. The caller cannot supply an arbitrary envelope: rederive it from the locked current approval after public revision observation and compare the whole evidence. No HTTP route or key provisioning; key is injected for lab qualification. Do not equate cryptographic domain separation with independent key ownership: deployment must explicitly choose and scope a trusted key, and a holder of the same secret can sign both purposes. A signed reservation permits only a blocked placeholder, not a provider operation. The existing series contract remains byte-compatible. No real approval/authentication service deployment or revocation guarantee; remote media and public state rechecked by Insight before a blocked reservation. Production activation and operator UX remain separate.

### Blocked reservation REST transport candidate
Insight #179 adds an explicitly disabled-by-default branch of existing /api/editorial-os for the exclusive StudioReservation proof scheme; inventory bearer remains read-only. Studio reuses InsightCms's validated HTTPS origin and transport; sends exact envelope only, proof in Authorization, no inventory bearer, redirect or automatic retry; bound 32 KiB request, 16 KiB receipt, 30s network deadline, strict receipt identity/blocked state/no authority. Internal composition derives signed review instead of accepting arbitrary caller envelope, requires explicit enable and a dedicated key distinct from series. No route or scheduler calls it yet. An ambiguous response is not proof of failure; reconcile same intention before any deliberate retry. No secret configured, staging or production changes. Candidate requires independent key provisioning and reviewed isolated receiver, migration and actual human UX before operational use.
