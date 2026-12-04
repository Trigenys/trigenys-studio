# Studio staging qualification (issue #66 / AppFactory #211)

The checked-in `services/api/wrangler.staging.jsonc` is a **qualification candidate**, not an authorized deployment configuration. It deliberately has no public ingress, cron, external identity provider, authentication origin, live integration or shared service binding. All integration adapters are mock. The Hyperdrive placeholder is not a real resource identifier.

Use AppFactory's existing reviewed isolation machinery (PRs #220, #221, #222, #224), not the production infrastructure workflow, direct Wrangler deployment, or production credentials. The TypeScript staging guard remains active.

## Preflight inventory (2026-12-03)

Cloudflare inventory identified `trigenys-studio-api`, `trigenys-studio-production` Hyperdrive and `trigenys-studio-media` R2. No dedicated Studio staging Worker, Hyperdrive or bucket was identified in the returned inventory. Editorial OS staging exists separately. Do not substitute any of these existing production resources.

## Required release gates

1. Confirm cost/quota and independently qualify an empty staging database environment and restricted role; no production copy or inherited access. Configure only the dedicated staging connection secret.
2. Verify dedicated Hyperdrive origin and R2 ownership, private managed domain and absent custom domains. The staged R2 name is `staging-trigenys-studio-media-isolated`.
3. Wire AppFactory's strict qualification gate into the reviewed build and pin the exact Worker name, revision and generated configuration. No deployment while the #220 guard remains active.
4. Qualify protected ingress and a staging-only authentication origin and secret; this candidate intentionally omits them, and authenticated application requests cannot yet be qualified. No production Auth/Notify/CMS/Buffer connection.
5. Run a controlled runtime acceptance test with synthetic data, then qualify the dedicated read-only Radar identity separately: restriction on Editorial OS before Access grant, positive and negative route tests, no editorial effects.

The existing Studio CI tests the candidate configuration, not live cloud behavior. Do not claim runtime qualification based on these tests. Production Radar remains mock; no publication or scheduling changes.


## Point de contrôle documentaire — 2026-12-04

L'inventaire du 3 décembre ci-dessus est historique. Le [registre AppFactory](https://github.com/Trigenys/appfactory#infrastructure-capability-registry--reuse-before-implementing) documente désormais les trois ressources isolées (Neon, Hyperdrive, R2) et le pilote GitOps R2 qualifié. La configuration versionnée reste une candidate, pas une preuve de Worker déployé. Les migrations réelles ont rencontré un échec CONNECT ; [Studio #114](https://github.com/Trigenys/trigenys-studio/pull/114) corrige le diagnostic TLS sans affaiblir la validation du certificat. Ne pas cocher les migrations, les droits après migration ou la recette de déploiement tant que les preuves réelles ne figurent pas dans #66. L'étape suivante demeure la validation du correctif par la CI, suivie de la qualification réelle dans le périmètre staging. Ne pas changer le mode Radar production.

## Preuves de migration et de connexion — 2026-12-04

- Studio #114 fusionnée, exécution [GitOps 47304506026](https://github.com/Trigenys/trigenys-studio/actions/runs/47304506026) réussie : contrôle du journal et des empreintes des 15 migrations, identité du propriétaire et métadonnées des permissions.
- Contrôle indépendant sur la base staging : 15 entrées Drizzle, 30 tables publiques ; connexion réelle avec le rôle runtime, lecture de la table product réussie (vide), 30 tables lisibles, usage public autorisé, création base/schéma et usage du schéma Drizzle interdits.
- Le trigger audit_event_append_only est actif et sa fonction rejette UPDATE/DELETE. Les privilèges SQL UPDATE/DELETE de cette table restent accordés ; une restriction ACL supplémentaire et la recette comportementale de l'audit sont à examiner séparément. Aucune écriture de test sur la base n'a été exécutée lors de ce contrôle indépendant.
- Le contrat de qualification de configuration TypeScript existe dans AppFactory #245, mais son raccordement au déploiement n'est pas encore implémenté. Garder le Worker sans ingress public, sans intégrations live, sans cron et sans secret de production ; prouver les bindings et le runtime via un mécanisme revu avant toute ouverture d'accès. Aucune validation via Hyperdrive ni aucun déploiement staging ne sont revendiqués ici.

## Staging audit least-privilege follow-up

Live inventory after the successful 15-migration run confirmed direct SELECT/INSERT/UPDATE/DELETE grants to the runtime role, no TRUNCATE/TRIGGER and no membership of the staging owner. The new staging-only reconciliation removes UPDATE/DELETE/TRUNCATE/TRIGGER from the fixed audit table/role after identity and migration journal verification, retaining SELECT/INSERT and the existing append-only trigger. Reconciliation is transactional and fails if effective column/inherited grants remain. It does not edit the historical migrations or production paths. PGlite fixtures exercise replay, append/read, denied mutation, unrelated table permissions and residual column grants. Actual staging acceptance requires the reviewed GitOps run, independent effective ACL readback and subsequent Hyperdrive smoke tests. The declaration is reordered solely to request the existing approved workflow, with no change in target or recipe.

## Qualification ACL réelle — 2026-12-04

Studio [#117](https://github.com/Trigenys/trigenys-studio/pull/117) est fusionnée ; [CI 47307301530](https://github.com/Trigenys/trigenys-studio/actions/runs/47307301530) et [GitOps 47308469787](https://github.com/Trigenys/trigenys-studio/actions/runs/47308469787) réussis. Le contrôle indépendant sous le rôle runtime confirme SELECT/INSERT autorisés, UPDATE (y compris colonne)/DELETE/TRUNCATE/TRIGGER interdits ; 15 migrations, 30 tables, trigger append-only actif. Les anciennes permissions décrites ci-dessus correspondent à l'état antérieur. Les tests comportementaux de mutation utilisent des fixtures PGlite ; aucune mutation de données réelle de vérification n'est revendiquée. Le déploiement et les smoke tests Hyperdrive restent ouverts. AppFactory [#249](https://github.com/Trigenys/appfactory/pull/249) prépare le contrôle des ressources et de la configuration au commit exact, sans autoriser de déploiement.

## Offline staging build evidence (no deployment)

The dedicated `.github/workflows/staging-build-evidence.yml` workflow checks out the exact CI revision, installs the lockfile with npm ci, checks the existing isolation tests and API contract, builds same-origin web assets and invokes Wrangler dry-run with a synthetic Hyperdrive identifier. It receives no cloud credentials or OIDC grant. The workflow retains an archive of the Worker bundle and web assets plus a manifest containing the revision, run identity/attempt, Node version and SHA-256 of the committed staging config, lockfile and actual archive. GitHub's upload-artifact digest describes the outer artifact archive, not the inner build tarball; keep these digests distinct. PR merge-ref evidence is never evidence of a reviewed main revision. Use the exact main revision for release qualification (manual build-only workflow is available for a revision without automatic path trigger). The fixture identifier is not a deployable binding; no claim of live resource qualification, signature-based provenance, authorization to deploy, deterministic rebuilds, or byte identity with a future Cloudflare release. Retention: seven days. The AppFactory release gate must independently validate GitHub run/artifact metadata and artifact bytes before accepting this evidence, then separately qualify live bindings, reviewed deployment and runtime.

## Qualification sous l'identité AppFactory

Le workflow `.github/workflows/studio-build-qualification.yml` attend un build offline réussi de la révision exacte de main, puis demande un reçu de qualification à AppFactory avec une audience OIDC dédiée. Il ne dispose que de Contents/Actions en lecture et de l'émission d'un jeton OIDC ; aucune clé Cloudflare, aucun bail de base, aucun déploiement. La déclaration `services/api/staging-build-qualification.json` déclenche le build existant et la qualification sur main sans modifier le blob de workflow déjà approuvé. Le reçu contient uniquement les identifiants du run et de l'artefact, la révision et les empreintes ; il doit expressément indiquer que les bindings réels et l'autorisation de déploiement ne sont pas acquis. Fusion après disponibilité de la route AppFactory #252 ; toute erreur arrête la qualification. Ne pas considérer les tests PR comme une preuve du runtime déployé.

## Qualification de préparation au déploiement

La qualification offline sous l'identité AppFactory déployée est réussie (run 47330521729, job 145035926665, après AppFactory #253). Sur la révision `c12de39e9cb9acfe6ee8196e176ac275e838b33d`, la vérification indépendante Neon a confirmé les 15 dates et empreintes SHA-256 du journal Drizzle par comparaison avec les fichiers SQL exacts, les 30 tables et les permissions effectives du rôle runtime (issue #66, commentaire 7411377403). Le workflow appelle ensuite le reçu global AppFactory #255 pour contrôler build, continuité historique des migrations et ressources isolées. Ce reçu reste en lecture seule et ne remplace pas la qualification automatique de l'état courant de la base ni le contrôle des bindings après mise en service. Fusionner seulement après déploiement confirmé du broker et CI verte.

## Qualification fraîche de la base avant release

Qualification globale AppFactory #255 / Studio #121 réussie sur main `7d0d107b51abb0b3e18d1fbed1d216d870169be2` : run [47340742854](https://github.com/Trigenys/trigenys-studio/actions/runs/47340742854), job 145068257102, artefact 15843868719. Première tentative HTTP 503 ROADMAP_UNAVAILABLE, seconde réussie sur la même révision. La cause exacte du premier 503 n'est pas établie. Les ressources Hyperdrive et R2 ont également été relues indépendamment.

`services/api/scripts/verify-staging-db.ts` réutilise la connexion postgres.js, le contrôle du bail de staging, le TLS verify-full et le contrôle ACL existants. Il exige une transaction PostgreSQL READ ONLY / REPEATABLE READ et vérifie l'état effectivement observé de ces paramètres, l'identité de la base et de son propriétaire, toutes les dates et empreintes des migrations, les droits effectifs du rôle runtime, l'interdiction d'accès au schéma drizzle et le trigger d'audit. Le reçu indique la révision, le digest du journal, la date de vérification et les booléens de qualification ; aucun secret ni détail d'erreur fournisseur n'est émis. Aucune commande de migration ou de réparation n'est exécutée. Le script est un composant autonome testé en CI ; son exécution réelle via le pipeline de migration déjà approuvé et sa consommation par le broker restent à qualifier. Ne pas élargir le bail de base à un nouveau workflow ; un changement des sources de migration qualifiées exige une nouvelle preuve approuvée. Le reçu n'autorise aucun déploiement.
