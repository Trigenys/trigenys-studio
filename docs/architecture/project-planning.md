# Project Planning & Operations Research — delivery plan

## P0 / increment 1: browser-side bounded simulation
- Generic, admin-only roadmap panel; no additional API, schema migration, service, storage, credential, scheduler or dependency.
- Explicit version 1 plan input: resource capacity in net hours/week, estimates O/M/P in effort hours, finish-to-start predecessor IDs, optional calendar minimum in weeks. 200 activities, 30 resources, finite bounded values; reject duplicates, missing predecessors, self edges and cycles.
- PERT expected effort and variance; CPM forward/backward dates, total and free float, all tight critical edges; parallel branches; feasible deterministic single-resource non-preemptive schedule, Gantt, one critical chain for the fixed schedule and resource load. Distinguish theoretical lower bound from heuristic feasible schedule; no optimality claim. Minimum weeks conservatively occupy the resource.
- Local ephemeral simulation only: inputs from manual paste/import, reset on selected roadmap/commit change; no localStorage, no writes to GitHub, no fake completion from roadmap status. Example explicitly fictional. Existing admin authorization unchanged.
- Proof: existing impact-aware web build/typecheck/Playwright, including cycle/error, multiple critical paths, deterministic scheduling, no overlap and roadmap permissions. No production release until gates pass.

## Increment 2: source-pinned engineering plan
- Add optional reviewed planning data to canonical per-product repository manifest; coordinate AppFactory broker validation, Studio REST/OpenAPI generated client and cache normalization. Validate DAG and size independently. Display source commit, estimate approval and stale state; no duplicate writable backlog. SchoolOS 22-activity P0 estimate proposal to be reviewed before adoption, then Virtual Learn.
- Link activities to roadmap task/issue IDs explicitly; distinguish estimates from execution and prepared status from verified completion. Define missing/deleted dependency behavior and sync backward compatibility.

## Increment 3: operations research
- Multi-project resource calendar and shared capacity, nonworking time, milestone deadline, optional WIP limits; lower bounds plus bounded exact optimization (or explicit heuristic and optimality gap). Compare scenarios, constrained critical chain and resource bottlenecks. Keep computation bounded/off main UI thread when needed; do not add a hosted solver before profiling.

## Increment 4: risk analysis
- Seeded Beta-PERT sampling with configurable correlations, reproducible P50/P80/P90, schedule uncertainty and sensitivity. Explain assumptions; no guaranteed launch probability. Version assumptions, reconcile actuals and reforecast.

## RAIDER
Risks: inaccurate estimates, correlated delays, overbooking shared people, large DAG rendering. Assumptions: one resource per activity, constant net weekly capacity, finish-to-start only, no preemption. Issues: no persistent imported plan or exact optimizer in increment 1. Dependencies: existing roadmap authorization and source commits; future broker contract. Evidence: test fixtures, CI and explicit source plan. Results: only declare features validated after gates, and never infer engineering completion from issue closure.
