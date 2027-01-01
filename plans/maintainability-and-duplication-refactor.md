# Maintainability, Duplication, and SRP Refactoring Plan

## Status

In progress. Completed slices:

- 1.1 One research-output contract: shared breakdown helper, removed duplicate
  multipliers from server/client projections and turn processing.
- 1.2 Repeat-queue PP accounting: remaining PP now flows to items after a
  repeat marker.
- 1.3 Tech granting: single grant path records techs once, applies set/append
  once, and derives multiply effects exclusively through `computeTechBonuses`.
- 1.4 Tribute funding: funded installments tracked explicitly and released
  without debiting the payer again.
- 1.5 Atomic writes and turn hardening: pre-write validation in
  `storeResearch` and `storeUserInput`, explicit rollback mechanism, governor
  recomputation inside the unit of work, serialized turn execution with AI
  planning outside the transaction, one combat persistence transaction, and
  rollback/retry/concurrency regression tests.
- 1.6 Star authorization: shared presence guard covers star names, focus,
  governor changes, defend-only toggling, and deployment orders; treaty attack
  cancellation and deployment bulk changes use owner-scoped star queries.
- 1.7 Replay metadata: canonical `RUNTIME_TABLES` tuple shared by replay,
  export, import, and validation; schema-derived column value kinds; reverse
  completeness test; import workflow moved to `exportGame` service; replay
  version bumped to 8.
- 2.1 Shared mechanics: planet formulas, troop cap/multiplier, armed/blockade
  predicates, weapon-name lookup, queue/credit/ship-output helpers,
  planetary-defense reference stats derived from the schema Battleship design +
  config, and a single defense-ship type/guard.
- 2.2 Constant migration: upkeep/credit conversion, repair/scrap rates, ground
  combat, diplomacy, and population growth values moved into `game_config` and
  consumed through generated constants.
- 2.3 Terraforming cycle: `estimateTerraformingTurns` moved to
  `terraformingEstimate.ts`, removing the `terraforming -> turnSimulation ->
planetTurnCore -> terraforming` cycle.
- 2.4 Partial: `NewGalaxyRequest.mode` consumed by server/client;
  `LandTroopsRequest` reused; complete tech-category maps derive from
  `TECH_CATEGORIES`; E2E declares `@mooo/shared` and uses the shared galaxy
  response contract. Remaining E2E local row-type cleanup.
- 3.1 Route workflows: queue edits, send cancellation, battle clearing,
  export/import, and defend-only toggling moved into services.
- 3.2 Common projections: shared research projection, planet projection,
  agreement-pair inputs, and AI state loading module (`aiState.ts`).
- 3.3 Treaty agreement: asset valuation/bundles now live in `treatyAssets.ts`;
  transfers/finalization in `treatyAgreement.ts`; proposal validation,
  war-declaration, and accepted-agreement writes share one core.
- 3.4 Route registration/error mapping: one `registerRoutes()`, explicit
  seed-route option, shared `treaty_conflict` mapping, and a single queue
  enqueue helper.
- 3.5 Orchestrator splits: AI state builder separated, seed scenario
  construction moved to `seedScenarios.ts`, and ship-production resource
  deduction split into `shipProductionResources.ts`.
- 4.1–4.3 Client boundaries: canonical view-model context/selectors for
  allocations, finance, research, production, selection and fleets; client
  mechanics copy cleanup; split game/pending/local/replay stores; serialized
  full-reload mutations; replay request sequencing and pause semantics; App
  session adapter extracted. Regression tests cover stale trades, production
  projection parity, non-unit tech bonuses, pending reconciliation and replay
  races.
- 5.1 AI planning context: one per-turn context caches state indexes, attack
  campaigns, threat level, and a projected active/inbound/queued/emitted ship
  inventory; build queues each category once without a second expansion pass.
- 5.2 AI action boundary: shared armed/fleet primitives, explicit slider focus,
  fleet detachment, and war attack targets applied through services; dead
  config knobs removed.
- 5.3 RL contracts: shared observation DTO and generated observation config JSON;
  non-overlapping reward, server gameOver/winner termination/evaluation,
  pending-offer/non-advancing turn handling, and corrected categorical PPO
  action sampling/log-prob/ratio accounting.
- Phase 6: Codegen, fixtures, and E2E infrastructure: explicit codegen schema
  input and direct dependencies, shared ship-cost/FTL primitive, centralized
  server Vitest DB fixture/lifecycle, focused AI/client fixture factories, shared
  E2E runtime config with dynamic ports/unique temp dirs/process-group cleanup,
  and deterministic seed scenarios replacing runtime `test.skip()`
  preconditions.

Remaining: E2E local row-type cleanup from 2.4.

## Objective

Reduce duplicate code paths, establish one owner for each game rule and state
transition, and bring the implementation back in line with the responsibilities
defined in `AGENTS.md`:

- Game mechanics belong in `packages/shared/src/game/`.
- Shared types and API contracts belong in `packages/shared/src/types/`.
- Database access belongs in `packages/server/src/db/repositories/`.
- Route handlers orchestrate; services own game-mutating workflows.
- AI returns actions and applies them through the server service layer.
- Client components consume shared mechanics and derived view models rather
  than reimplementing rules.

The selected approach is **correctness fixes plus refactoring**. Several
duplicated paths have already diverged behaviorally, so each correctness fix
must land with regression tests and, where possible, removal of the duplicate
implementation in the same vertical slice.

## Guiding constraints

1. Land small, independently testable slices rather than one repository-wide
   rewrite.
2. Add characterization tests before merging divergent implementations.
3. Preserve intentional variations explicitly; similar formulas are not always
   duplicates.
4. Keep `packages/server/db/schema.sql` as the configuration source of truth.
   Never hand-edit generated files.
5. Do not move persistence into shared or game mechanics into routes, client
   components, or AI strategies.
6. Update `docs/` whenever mechanics or architectural ownership change.
7. Run focused tests after every slice and the full verification suite before
   considering the phase complete.

## Review summary

| Priority | Finding                                                                                                    | Primary evidence                                                                                                                                                                                                                             |
| -------- | ---------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Critical | Research tech multipliers are applied again by turn processing, server projections, and client projections | `packages/shared/src/game/planetStats.ts:77-91`, `packages/server/src/services/nextTurn/planetTurn.ts:96-131`, `packages/server/src/services/gameState.ts:319-328`, `packages/client/src/lib/economy.ts:250-274`                             |
| Critical | Repeat-queue completion can spend the same production points twice                                         | `packages/shared/src/game/shipProduction.ts:138-199`, `packages/shared/src/game/shipProduction.ts:216-311`                                                                                                                                   |
| Critical | Multiply tech effects can be persisted and then derived again                                              | `packages/server/src/services/techEffects.ts:86-116`, `packages/server/src/services/tradeTech.ts:176-209`, `packages/shared/src/game/research.ts:59-79`                                                                                      |
| High     | Tribute appears to debit the payer upfront and again on later turns                                        | `packages/server/src/services/offerTribute.ts:129-150`, `packages/server/src/services/nextTurn/diplomacy/tributes.ts:11-47`                                                                                                                  |
| High     | Failed service results and turn phases can leave partial writes                                            | `packages/server/src/db/transaction.ts:25-45`, `packages/server/src/services/storeResearch.ts:22-70`, `packages/server/src/services/nextTurn.ts:117-245`                                                                                     |
| High     | Star-scoped mutations do not share a consistent authorization guard                                        | `packages/server/src/routes/toggleStandDown.ts:22`, `packages/server/src/services/treatyAttackCancellation.ts:16-53`                                                                                                                         |
| High     | Export normalization uses a hand-maintained type map and corrupts omitted text fields                      | `packages/server/src/services/exportGame.ts:7-79`                                                                                                                                                                                            |
| High     | Routes contain service and repository workflows                                                            | `packages/server/src/routes/removeBuildQueueItem.ts:22-39`, `packages/server/src/routes/cancelSends.ts:20-64`, `packages/server/src/routes/exportGame.ts:27-40`                                                                              |
| High     | Main, fallback, and AI server projections independently recompute state                                    | `packages/server/src/services/gameState.ts:102-534`, `packages/server/src/services/nextTurn/ai.ts:55-168`                                                                                                                                    |
| High     | Client components duplicate economy, production, colonization, and mechanics derivations                   | `packages/client/src/App.svelte:362-542`, `packages/client/src/lib/ShipPanel.svelte:831-856`, `packages/client/src/lib/PlanetPanel.svelte:128-182`                                                                                           |
| Medium   | Shared planet, ship, and agreement helpers have duplicate implementations                                  | `packages/shared/src/game/planetTurnCore.ts:58-74`, `packages/shared/src/game/planetTurnCore.ts:168-193`, `packages/shared/src/game/trade.ts:37-110`, `packages/shared/src/game/jointResearch.ts:43-119`                                     |
| Medium   | Large modules combine state construction, planning, persistence, and UI adaptation                         | `packages/client/src/App.svelte:447-738`, `packages/client/src/stores/gameStore.ts:282-421`, `packages/server/src/services/nextTurn/ai.ts:55-737`, `packages/server/src/services/treatyNegotiation.ts:59-478`                                |
| Medium   | API, replay, route-registration, AI, and RL contracts have parallel owners                                 | `packages/shared/src/types/api.ts:25-36`, `packages/shared/src/types/replay.ts:31-89`, `packages/server/src/db/runtimeTables.ts:4-30`, `packages/server/src/index.ts:86-134`, `packages/server/src/__tests__/integrationFixtures.ts:104-150` |
| Medium   | Codegen and E2E infrastructure duplicate formulas, configuration, and cleanup logic                        | `packages/shared/src/schema.ts:1-10`, `packages/shared/scripts/generate-constants.ts:271-298`, `packages/e2e/tests/fixtures/setup.ts:11-92`                                                                                                  |

## Phase 1: Correctness safety net and immediate deduplication

Land each subsection as a separate commit-sized slice. Start with characterization
tests that demonstrate the current defect, then apply the smallest fix and remove
the redundant path where practical.

### 1.1 Establish one research-output contract

Files:

- `packages/shared/src/game/planetStats.ts`
- `packages/shared/src/game/jointResearch.ts`
- `packages/shared/src/game/agreements.ts`
- `packages/server/src/services/nextTurn/planetTurn.ts`
- `packages/server/src/services/gameState.ts`
- `packages/server/src/services/nextTurn/ai.ts`
- `packages/client/src/lib/economy.ts`
- `packages/client/src/lib/wasteWarnings.ts`

Tasks:

1. Document whether each existing function returns raw or fully effective research.
   Recommended contract: `calculateResearchOutput()` returns fully effective
   planetary output, including applicable tech and special multipliers.
2. Add one shared empire-research breakdown helper for base, joint, and total
   output. It must have one explicit owner for every multiplier.
3. Make `computeJointResearchBonuses()` follow that same contract; update its
   currently contradictory documentation.
4. Remove outer research multipliers from turn processing, main/fallback server
   projections, client display, and waste warnings.
5. Reuse the breakdown helper in AI state construction instead of maintaining a
   separate aggregation formula.
6. Extract only the genuinely common pair traversal/accumulation between trade
   and joint research. Keep credit generation and research output as thin,
   domain-specific wrappers around `computeAgreementFactor()`.

Tests:

- Shared: non-unit `research` and `research_per_capita` bonuses, planet specials,
  and joint research combine exactly once.
- Server: actual research points awarded, main game state, and fallback research
  state agree for the same position.
- Client: live research breakdown and waste-warning input agree with the shared
  result.
- Parity case: a `1.25` multiplier produces `1.25x`, never `1.5625x`.

### 1.2 Make repeat-queue PP accounting conservative

Files:

- `packages/shared/src/game/shipProduction.ts`
- `packages/shared/src/game/__tests__/shipProduction.test.ts`
- `packages/server/src/services/nextTurn/shipProduction.ts`

Tasks:

1. Return unconsumed PP from repeat-chain processing and assign it to
   `pointsLeft` in both completion branches.
2. Extract one synthetic-spawn factory and one shared completion handler.
3. Preserve existing behavior for zero-cost guards, credit-bought items, held
   items, synthetic IDs, and queue renumbering unless a test demonstrates a
   defect.
4. Verify server persistence consumes the same remainder returned by shared.

Tests:

- PP invested across all completed and partial items never exceeds PP supplied.
- Items after a repeat marker receive only the actual remainder.
- Blocked repeat completions flow PP forward correctly.
- Exact-cost, partial, multi-repeat, zero-PP, and credit-bought cases.

### 1.3 Unify tech granting and effect application

Files:

- `packages/server/src/services/techEffects.ts`
- `packages/server/src/services/tradeTech.ts`
- `packages/server/src/services/treatyNegotiation.ts`
- `packages/shared/src/game/techCompletion.ts`
- `packages/shared/src/game/research.ts`
- `packages/server/src/services/invasion.ts`

Tasks:

1. Create one tech-grant service used by research, trade, gifts, treaty
   sweeteners, and scenario setup.
2. Record acquired tech in `player_techs` exactly once.
3. Apply `set` and `append` effects once through the same acquisition path.
4. Derive `multiply` effects exclusively through `computeTechBonuses()`; do not
   permanently multiply the base player column and then apply the same factor
   again during combat or projections.
5. Keep target-column validation in one place rather than interpolating
   unchecked column names in multiple services.

Tests:

- Effective stats are identical regardless of acquisition path.
- A traded `1.25` multiply tech produces `1.25x`, not `1.5625x`.
- Set/append effects are not duplicated on retries or counter-offers.

### 1.4 Resolve tribute funding semantics

Files:

- `packages/server/src/services/offerTribute.ts`
- `packages/server/src/services/nextTurn/diplomacy/tributes.ts`
- `packages/server/src/db/repositories/TributesRepo.ts`
- `docs/mechanics.md`

Tasks:

1. Confirm the documented prepaid model in `docs/mechanics.md:927-945` before
   changing behavior.
2. For that model, deduct the full amount once, pay the immediate installment,
   and credit only funded recipient installments on later turns.
3. Track remaining funded payments explicitly and separately from standing
   duration processing.
4. If pay-per-turn is intentionally chosen instead, update documentation and
   remove the upfront full deduction; do not retain both models accidentally.

Tests:

- Exact payer and recipient balances after creation and every subsequent turn.
- Expiration, early termination, insufficient funds, and fractional credits.
- Total recipient payments never exceed the funded amount.

### 1.5 Make failed writes and turn execution atomic

Files:

- `packages/server/src/db/transaction.ts`
- `packages/server/src/services/storeResearch.ts`
- `packages/server/src/services/userInput.ts`
- `packages/server/src/services/nextTurn.ts`
- `packages/server/src/services/nextTurn/battles.ts`

Tasks:

1. Validate complete requests before the first write in `storeResearch()` and
   `storeUserInput()`.
2. Add an explicit rollback-on-failure mechanism so a normally returned `fail`
   cannot commit earlier writes. Avoid making the generic transaction helper
   inspect arbitrary callback result shapes.
3. Include governor recomputation and other required post-processing in the same
   unit of work.
4. Serialize turn execution per game.
5. Keep external/AI planning outside the database transaction, then apply the
   turn through one atomic boundary. If external side effects prevent a single
   transaction, add a persisted turn/idempotency record with explicit phase
   recovery instead.
6. Remove nested independent combat transactions that can commit only part of a
   turn.

Tests:

- A valid early write followed by an invalid later write leaves no changes.
- Failure injection at every turn phase leaves either the old complete turn or
  the new complete turn.
- Two concurrent next-turn requests cannot apply the same turn twice.
- Retry after failure does not duplicate income, research, production, movement,
  or combat.

### 1.6 Centralize star authorization

Files:

- `packages/server/src/services/userInput.ts`
- `packages/server/src/routes/toggleStandDown.ts`
- `packages/server/src/services/treatyAttackCancellation.ts`
- `packages/server/src/db/repositories/StarsRepo.ts`

Tasks:

1. Add one service-level ownership/presence guard for star-scoped mutations.
2. Move defend-only toggling behind a service and apply the guard.
3. Apply the guard to star names, system focus, governor changes, and deployment
   orders.
4. Add owner-scoped repository queries/updates; treaty cancellation must not scan
   and mutate every player's stars.

Tests:

- Player 2 cannot mutate player 1's star or a third player's deployment orders.
- Allowed owners/occupants retain their intended permissions.

### 1.7 Generate replay serialization metadata

Files:

- `packages/shared/src/types/replay.ts`
- `packages/server/src/db/runtimeTables.ts`
- `packages/server/src/services/exportGame.ts`
- `packages/server/src/routes/exportGame.ts`
- `packages/shared/scripts/generate-types.ts`

Tasks:

1. Define one ordered runtime-table tuple and derive replay validation, export,
   import, and tests from it.
2. Generate column names and types from `packages/server/db/schema.sql`; remove
   the manual `TEXT_COLUMNS` map.
3. Add a reverse completeness assertion so adding a snapshot table fails until
   runtime metadata is updated.
4. Remove the `unknown` cast used to construct `GameSnapshot`.
5. Move import clearing/insertion out of the route and into a service.
6. Bump the replay version if the serialized shape or normalization semantics
   change.

Tests:

- Round-trip literal CSV, JSON, posture, status, empty-string, and reason values.
- Specifically cover `stars.deployment_attack_targets`, `ships.attack_targets`,
  `ai_diplomatic_intents`, and `ai_attack_campaigns`.
- Exact key equality between snapshot tables and runtime tables.

## Phase 2: Single-source shared mechanics and contracts

### 2.1 Remove duplicate planet and ship formulas

- Reuse `calculateMaxPop()` (`packages/shared/src/config/planetSizeClasses.ts`),
  `effectiveMaxPop()` (`packages/shared/src/game/planetStats.ts`), and
  `calculateTroopCap()` (`packages/shared/src/game/planetTurnCore.ts`) instead
  of maintaining inline copies.
- Use `calculateTroopCap()` for both regeneration and display; extract only the
  shared defense multiplier if intermediate values are needed.
- Replace name-based ship capability checks with config-aware effect predicates
  where effects exist in `packages/shared/src/config/shipComponents.ts`.
- Derive planetary-defense baseline stats from the default Battleship design
  instead of the second definition in
  `packages/shared/src/game/planetaryDefense.ts`.
- Remove or schema-generate fallback values that disagree with
  `packages/server/db/schema.sql`.
- Add real-schema parity tests; do not enshrine divergent fixture values as expected
  behavior.

### 2.2 Migrate hardcoded mechanics constants incrementally

Move constants one domain at a time into `game_config` and generated constants.
Start with upkeep/credit conversion, repair/scrap rates, ground combat,
diplomacy, and population growth. Keep intentionally asymmetric rates as separate
keys. Update tests to assert behavior rather than duplicated literals.

Relevant starting points:

- `packages/shared/src/game/shipUpkeep.ts`
- `packages/shared/src/config/shipComponents.ts`
- `packages/shared/src/config/startingFleets.ts`
- `packages/shared/src/game/groundCombat.ts`
- `packages/shared/src/game/diplomacy.ts`
- `packages/shared/src/game/populationGrowth.ts`

### 2.3 Break the terraforming dependency cycle

The current cycle is:

```text
terraforming.ts -> turnSimulation.ts -> planetTurnCore.ts -> terraforming.ts
```

Move `estimateTerraformingTurns()` into `turnSimulation.ts` or a focused
`terraformingEstimate.ts`. Leave `terraforming.ts` responsible only for
low-level environment, cost, and progress rules. Add a lightweight import/unit
test for the estimation module.

### 2.4 Consolidate API and category types

- Add missing fields such as `NewGalaxyRequest.mode` to
  `packages/shared/src/types/api.ts` and consume that type in server, client,
  and E2E.
- Reuse the existing `LandTroopsRequest` instead of redeclaring it.
- Derive tech-category maps from `TECH_CATEGORIES`; use complete
  `Record<TechCategory, ...>` types and iterate generated category keys.
- Replace E2E `unknown` responses and local row types with shared contracts.
- Declare `@mooo/shared` in E2E dependencies where runtime imports are used.

## Phase 3: Restore server SRP boundaries

### 3.1 Move route workflows into services

Move the existing blocks unchanged first, then add tests:

- `packages/server/src/routes/removeBuildQueueItem.ts`
- `packages/server/src/routes/reorderBuildQueue.ts`
- `packages/server/src/routes/cancelSends.ts`
- `packages/server/src/routes/exportGame.ts`
- `packages/server/src/routes/clearBattles.ts`
- `packages/server/src/routes/toggleStandDown.ts`

Routes should retain only request validation, service invocation, and response
mapping.

### 3.2 Extract common server projections

Refactor `packages/server/src/services/gameState.ts` and
`packages/server/src/services/nextTurn/ai.ts` around shared projection helpers:

- effective planet allocations and stats;
- resolved tech effects and bonuses;
- research breakdown and visible category/level grouping;
- trade/joint-research inputs.

Database loading remains in server data loaders. Pure calculations move to
shared where they represent mechanics. Main, fallback, and AI paths must consume
the same helper rather than merely calling similarly named copies.

### 3.3 Consolidate treaty application

Extract a common agreement core from:

- `packages/server/src/services/offerTreaty.ts:192-254`
- `packages/server/src/services/treatyNegotiation.ts:355-478`

Keep thin human/AI adapters for intentional differences in goodwill, attack
cancellation, two-sided sweeteners, standing responses, and acceptance policy.
Do not blindly delete one path before characterization tests document those
differences.

Split asset valuation/bundles from transfers/agreement finalization so each can
be tested independently.

### 3.4 Unify route registration and error mapping

- Extract one `registerRoutes()` used by `packages/server/src/index.ts` and
  `packages/server/src/__tests__/integrationFixtures.ts`.
- Make test-only seed routes explicit options rather than maintaining a second
  supposedly complete list.
- Complete `sendServiceResult()` in `packages/server/src/routes/helpers.ts`,
  including `treaty_conflict`, and remove custom per-route mappings.
- Extract one private enqueue helper in
  `packages/server/src/db/repositories/ShipBuildQueueRepo.ts` for the repeated
  position/insert/reload sequence.

### 3.5 Split oversized orchestrators by responsibility

- `packages/server/src/services/nextTurn/ai.ts`: AI state loading, planning,
  action application, and event derivation.
- `packages/server/src/services/treatyNegotiation.ts`: valuation, transfers,
  and agreement finalization.
- `packages/server/src/services/nextTurn/shipProduction.ts`: resource deduction
  versus production orchestration.
- Seed routes: move scenario construction out of route files and reuse
  `spawnShip()` instead of manual ship inserts.

Preserve current public entry points as thin orchestrators during the move.

## Phase 4: Client view models and store boundaries

### 4.1 Create shared client selectors

Extract derivations currently embedded in `packages/client/src/App.svelte` into
focused selector/view-model modules for:

- effective planet allocations;
- empire economy and finances;
- research breakdown;
- per-star production and ETA;
- colonization/invasion selection;
- fleet troop counts and combat eligibility.

Consume these selectors from the header, finances modal, ship panel, production
section, planets modal, and waste warnings. A value needed in multiple components
should have one derivation owner.

### 4.2 Remove client copies of shared mechanics

- Use shared star-output, effective-population, troop-cap, terraforming-threshold,
  ship-validation, capability, interception, and blockade helpers.
- Validate candidate designs through `validateShipDesign()` in
  `packages/client/src/lib/ShipDesignModal.svelte` rather than maintaining a
  second rule set.
- Pass canonical allocations and `techBonuses` consistently instead of
  recalculating stats with different inputs in `PlanetEntry.svelte` and
  `PlanetPanel.svelte`.

### 4.3 Split store and component responsibilities

- Separate game-state storage, pending-input persistence, and replay state from
  the current `packages/client/src/stores/gameStore.ts` responsibilities.
- Replace handwritten diplomacy/tech patch reconstruction with a full state
  reload after successful mutations, or return and atomically apply a complete
  `GameStateResponse`.
- Move the large `session` adapter in `packages/client/src/App.svelte` into a
  focused view-model/context module.
- Keep presentational components free of direct global-store mutation.
- Sequence replay snapshot requests and ignore stale responses; separate explicit
  user pause behavior from automatic turn loading.

Tests:

- Accepted joint research, war, and tech trades never leave stale local state.
- Parent/child production projections are identical.
- Client projections match shared/server results with non-unit tech bonuses.
- Rapid replay navigation cannot display an older response last.

## Phase 5: AI and RL maintainability

### 5.1 Build one AI planning context per turn

- Evaluate attack campaigns once and pass the immutable result to treaty, build,
  movement, target, and lifecycle strategies.
- Replace duplicate campaign evaluation in
  `packages/ai/src/attackCampaign*.ts`, `packages/ai/src/ship/targets.ts`, and
  `packages/ai/src/treaties.ts`.
- Use one projected inventory containing active, inbound, queued, and
  already-emitted ships.
- Call each ship queue category once in `packages/ai/src/ship/build.ts`; remove
  the independent second expansion pass.

### 5.2 Reuse shared rules and complete the action boundary

- Use shared armed-design, capability, and fleet-strength primitives; retain only
  fog-of-war weighting and strategic scoring in AI.
- Align `AiAction` with server services. In particular, preserve slider `focus`,
  attack targets, and explicit fleet-detachment semantics instead of dropping or
  persisting them through a side channel.
- Apply every mutating AI action through the existing service layer.
- Wire each configuration knob to one behavior or remove it and its preset entries.

Tests:

- Apply generated actions through real services, not only action-shape tests.
- No FTL-less interstellar orders, conflicting landing/movement orders, or
  duplicate queue requests caused by stale inventory.

### 5.3 Align RL contracts and remove duplicated mechanics

- Define one observation DTO shared by `state_encoder.py`, `game_env.py`,
  `ml_server.py`, and `model.py`; add shape/field contract tests.
- Expose slider keys and environment/size/special ordering through one JSON
  configuration generated from shared/schema data.
- Remove duplicate reward mechanics and count each event at most once.
- Use server `gameOver`/`winner` for termination and evaluation.
- Use one action preprocessing/decoder path for training and inference.
- Before relying on PPO results, correct rollout storage to sampled action indices
  and old action log probabilities, and compute ratios from those sampled actions.
- Set explicit player controls in evaluation and handle pending treaty offers or
  non-advancing turns explicitly.

Relevant files include `packages/ai-rl/src/train.py`,
`packages/ai-rl/src/action_decoder.py`, `packages/ai-rl/src/state_encoder.py`,
`packages/ai-rl/src/game_env.py`, `packages/ai-rl/src/reward.py`, and
`packages/ai-rl/src/eval.py`.

## Phase 6: Codegen, fixtures, and E2E infrastructure

1. Make the schema path an explicit codegen input instead of having shared runtime
   code resolve `../../server/db/schema.sql` in
   `packages/shared/src/schema.ts`.
2. Declare direct codegen dependencies and executables in
   `packages/shared/package.json`; do not rely on transitive workspace hoisting.
3. Reuse one pure ship-cost/FTL primitive in runtime and
   `packages/shared/scripts/generate-constants.ts`.
4. Centralize repeated server connection mocks and pool lifecycle in Vitest setup
   helpers.
5. Create focused AI and client fixture factories. Derive production-like defaults
   from generated config or label arbitrary test values explicitly.
6. Define E2E worker count/base port once, preferably allocating free ports
   dynamically and using a unique temporary directory per run.
7. Remove unconditional `lsof`/`kill` cleanup from E2E setup/teardown. Clean up
   only spawned process groups and use one log stream per server.
8. Replace runtime `test.skip()` calls caused by failed preconditions with explicit
   assertions and deterministic scenarios. Reserve skips for static,
   issue-linked unsupported cases.

## Additional cross-package deduplication deltas

These findings supplement the phases above and should be folded into the
indicated slices:

- **Shared predicates (2.1):** replace string-based weapon detection in
  `shared/game/combatEstimate.ts`, `ai/src/combatEstimate.ts`,
  `ai/src/scoring.ts`, and `ai/src/ship/designs.ts` with one config-aware armed
  predicate. Unify the two `DefenseShip` definitions/guards.
- **Queue/credit ownership (2.1/2.2):** extract one shared
  remaining-PP/ship-output/ETA helper used by `credits.ts`, `resourceWaste.ts`,
  server production, and client `economy.ts`. Resolve the contradictory
  `CREDIT_PPCOST_PER_CREDIT` and `CREDIT_TO_PP_RATIO` constants.
- **Route response pipeline (3.4):** `routes/nextTurn.ts`,
  `routes/resolveTreatyOffer.ts`, and `routes/gameData.ts` duplicate victory,
  battle selection, and game-state response assembly. Extract one turn/state
  response helper.
- **Treaty proposal validation (3.3):** centralize duplicated diplomacy and
  existing-treaty precondition checks in addition to the agreement core.
- **Dead AI wrappers (3.5):** remove `runAiTurns()` and reconcile the private
  batch loop in `nextTurn/ai.ts` with `ai/applier.ts`.
- **AI decomposition (5.1/5.2):** split `getMovementActions` and
  `getBuildActions` into per-role helpers; use one `computeThreatLevel` entry
  point; use shared credit generation and one defender projection in campaign
  evaluation; consolidate known-planet lookups and split `scoring.ts`.
- **Client specifics (4.2/4.3):** move direct `api.*` calls in `ShipPanel` and
  `DiplomacyModal` behind action modules; replace hardcoded `stand < -30` with
  `stateFromStanding`; unify transit-aware ship-to-star resolution across
  `lookups.ts`, `economy.ts`, `ShipsModal`, `ShipPanel`, and `shipCategories`.
- **Validation (3.4):** centralize repeated route precondition validation, not
  only error mapping.

## Verification

Run focused tests after every slice. Run the following before completing each
phase:

```bash
npm run build
npm run test
npm run lint
npm run lint:md
```

Run relevant E2E files during development, then the full suite before phase
completion. Redirect large output as documented:

```bash
npm run e2e > .opencode/e2e.log 2>&1; echo "exit code: $?"
```

For mechanics changes, also run:

```bash
npm run docs
```

## Risks and decisions to keep explicit

- **Research contract:** decide and document raw versus effective output before
  removing multipliers; tests must cover actual turn awards, not only display.
- **Tribute model:** the documentation describes prepaid funding; changing to
  pay-per-turn would be a mechanics decision, not a refactor.
- **Turn atomicity:** external AI calls and pending offers require planning outside
  the transaction or a persisted recovery protocol.
- **Treaty variations:** human and AI paths have intentional differences; share
  the core without erasing those policies.
- **Schema ownership:** retain `packages/server/db/schema.sql` as source of truth
  unless a separate architecture decision changes it.
- **Replay compatibility:** although the game is alpha, bump `REPLAY_VERSION` when
  snapshot shape or normalization changes.
- **Generated files:** regenerate through codegen; never patch generated output.

## Definition of done

- Every confirmed correctness defect has a regression test.
- Each duplicated rule has one implementation owner and thin consumers.
- Routes contain no business or persistence workflows.
- Main, fallback, AI, and client projections agree on shared mechanics.
- AI actions retain their full semantics through services.
- Production and test route registration cannot drift independently.
- E2E setup cannot kill unrelated processes.
- Full build, unit/integration tests, lint, relevant E2E, and documentation checks
  pass.
