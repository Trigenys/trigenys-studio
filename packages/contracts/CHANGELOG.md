# Changelog

## [0.2.0](https://github.com/Trigenys/trigenys-studio/compare/contracts-v0.1.0...contracts-v0.2.0) (2026-12-04)


### Features

* **alerts:** inbox d'alertes, acquittement, préférences et notifications e-mail ([#11](https://github.com/Trigenys/trigenys-studio/issues/11)) ([#36](https://github.com/Trigenys/trigenys-studio/issues/36)) ([4db19b2](https://github.com/Trigenys/trigenys-studio/commit/4db19b24ad9a75698346109441f46c893c4f50b5))
* **api:** assignation de tâches notifiée via Trigenys Notify ([#43](https://github.com/Trigenys/trigenys-studio/issues/43)) ([8510ca6](https://github.com/Trigenys/trigenys-studio/commit/8510ca6c6c0b6c5f9089628279193210551e5129))
* **api:** Better Auth identity, RBAC policies and append-only audit ([#22](https://github.com/Trigenys/trigenys-studio/issues/22)) ([fb29f3e](https://github.com/Trigenys/trigenys-studio/commit/fb29f3e777d1f40f83cb37b3710681b1d686a8b6))
* **api:** connect MCP clients through Trigenys Auth (OAuth 2.1) ([#58](https://github.com/Trigenys/trigenys-studio/issues/58)) ([92157e3](https://github.com/Trigenys/trigenys-studio/commit/92157e3037d0b9b7d12d302bd66bc3dcd293cd93))
* **api:** editorial pipeline, state machine, approvals bound to content hash and Idempotency-Key ([#23](https://github.com/Trigenys/trigenys-studio/issues/23)) ([8767e64](https://github.com/Trigenys/trigenys-studio/commit/8767e6471384981e3e1a143475d37b8fb096d80b))
* **api:** import the team from the Trigenys Auth directory ([#62](https://github.com/Trigenys/trigenys-studio/issues/62)) ([6ae5a0e](https://github.com/Trigenys/trigenys-studio/commit/6ae5a0e29867aef7e68e873ae94ba40e358694ea))
* **api:** readiness probe with a real database check ([#47](https://github.com/Trigenys/trigenys-studio/issues/47)) ([1f5b8c4](https://github.com/Trigenys/trigenys-studio/commit/1f5b8c4ae03340f4e0ecb5bfcf16906a4bb0fdb6))
* **api:** Worker foundation with OpenAPI contract, typed client and integration mocks ([#19](https://github.com/Trigenys/trigenys-studio/issues/19)) ([b357b5b](https://github.com/Trigenys/trigenys-studio/commit/b357b5b170dca76d7ddf2e53b97d497f2178ba8e))
* display read-only backlog reconciliation in Studio Roadmaps ([#93](https://github.com/Trigenys/trigenys-studio/issues/93)) ([2fd4a5b](https://github.com/Trigenys/trigenys-studio/commit/2fd4a5bae2d855553ae598471dc28d1626d31884))
* **editorial:** dossier, sources et assistant contextualisé avec propositions, diff et validation humaine ([#31](https://github.com/Trigenys/trigenys-studio/issues/31)) ([0b45755](https://github.com/Trigenys/trigenys-studio/commit/0b45755bfbc5dfaada8ec7f23060509a0056e210))
* expose approved AppFactory workflow dispatch to authorized Studio agents ([#104](https://github.com/Trigenys/trigenys-studio/issues/104)) ([202ce32](https://github.com/Trigenys/trigenys-studio/commit/202ce32a4634afa2f398697d4705e5f34dbe25a3))
* **imports:** entrées du CMS Insight et du radar Editorial OS ([#32](https://github.com/Trigenys/trigenys-studio/issues/32)) ([52f42ce](https://github.com/Trigenys/trigenys-studio/commit/52f42ceaa562c99ccde7522ea437935cc14890dd))
* **planning:** synchronize versioned GitHub project plans through AppFactory ([#69](https://github.com/Trigenys/trigenys-studio/issues/69)) ([60b5402](https://github.com/Trigenys/trigenys-studio/commit/60b54026be38ba15067b67b562ce4d21dcaa899f))
* **publishing:** calendrier, livraisons via Buffer et comptes sociaux ([#9](https://github.com/Trigenys/trigenys-studio/issues/9)) ([#34](https://github.com/Trigenys/trigenys-studio/issues/34)) ([39034c4](https://github.com/Trigenys/trigenys-studio/commit/39034c4782bdc7ef39020100546976e6bc080281))
* **reporting:** rapport éditorial mensuel, objectifs de contrat et mesures vérifiées ([#10](https://github.com/Trigenys/trigenys-studio/issues/10)) ([#35](https://github.com/Trigenys/trigenys-studio/issues/35)) ([dcd9482](https://github.com/Trigenys/trigenys-studio/commit/dcd9482481aaaf0da6739addf016a3ef88918067))
* **roadmaps:** private technical roadmap snapshot for web and MCP ([90872ef](https://github.com/Trigenys/trigenys-studio/commit/90872ef4b63ff3461ec2342717f8a4af2e842ae1))
* **roadmaps:** sync canonical GitHub project manifests and issue read model via AppFactory ([9a82982](https://github.com/Trigenys/trigenys-studio/commit/9a8298277d7a1377c3fb7454fd74a9d4999bd3e7))
* **roadmaps:** validate and cache source-pinned empirical planning snapshots ([#85](https://github.com/Trigenys/trigenys-studio/issues/85)) ([4d4b18a](https://github.com/Trigenys/trigenys-studio/commit/4d4b18afe3c2ad4211a1a03b5b909a550627f79c))
* **studio:** Tiffany readiness — UX, CMS inventory and import safety ([#67](https://github.com/Trigenys/trigenys-studio/issues/67)) ([4359811](https://github.com/Trigenys/trigenys-studio/commit/4359811f93ee9ed7675d8001a2abd1a08b75cb63))
* **tasks:** audited archival of unused tasks ([#89](https://github.com/Trigenys/trigenys-studio/issues/89)) ([3eb1380](https://github.com/Trigenys/trigenys-studio/commit/3eb1380e852640e2c9456f73043a7e0e9bad6873))
* **visuals:** pipeline visuel déterministe et kits de marque versionnés ([#33](https://github.com/Trigenys/trigenys-studio/issues/33)) ([579f2eb](https://github.com/Trigenys/trigenys-studio/commit/579f2eb6f30f8943c5deb65ea85d79bbabbd5523))
* **visuals:** private external PNG uploads with approval binding ([#80](https://github.com/Trigenys/trigenys-studio/issues/80)) ([ee2b150](https://github.com/Trigenys/trigenys-studio/commit/ee2b150ec99ab933191839fa483c9ef407a5f294))
* **watch:** ingest structured watch reports and track their priority actions ([#65](https://github.com/Trigenys/trigenys-studio/issues/65)) ([395b938](https://github.com/Trigenys/trigenys-studio/commit/395b93847663fe91c7c5b576b4a702f3a87aaf0e))
* **web:** editorial flow — create tasks, write versions, comment, send back with a reason ([#26](https://github.com/Trigenys/trigenys-studio/issues/26)) ([5650b7a](https://github.com/Trigenys/trigenys-studio/commit/5650b7ae98813ef1d8f40dc1b9de433e7dbf6f43))


### Bug Fixes

* **imports:** enforce product assignment and transactional notification ([#86](https://github.com/Trigenys/trigenys-studio/issues/86)) ([54dc821](https://github.com/Trigenys/trigenys-studio/commit/54dc8217d871870edda75c9ec06bc8c196c4139f))
