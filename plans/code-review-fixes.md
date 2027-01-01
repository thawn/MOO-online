# Code Review Fix Plan

## Status

Completed: 1.1, 1.2, 1.3, 1.4, 1.5, 1.6, 1.7, 2.1, 2.2, 2.3, 2.4, 3.1, 3.2,
3.3, 3.4, 3.5, 3.6, 4.1, 4.2, 4.3, 4.4. Tracks the findings from the review of
`thawn/refactor/reduce-duplication` against `main`.

The branch is large and mostly mechanical, but several correctness and
concurrency regressions need to be fixed before merge. Land each slice
independently with regression tests. Prefer correcting the shared contract once
and making all consumers use it instead of adding local multipliers or guards.

## Scope

Findings are grouped into these areas:

1. Mechanics, authorization, and transaction integrity.
2. Client replay and state-request races.
3. AI planning/action and RL contract regressions.
4. Codegen and lower-priority cleanup.

## 1. Mechanics, authorization, and transaction integrity

### 1.1 Apply multiply tech effects consistently

Problem:

`applyPlayerTechEffect()` no longer persists `multiply` effects, but several
runtime calculations still read raw player columns:

- `packages/shared/src/game/planetTurnCore.ts`:
  - defense accumulation uses `player.defense_cost`
  - pollution cleanup uses `player.waste_cost`
  - population growth cost uses `player.additional_pop_cost`
  - pollution generation uses `player.waste`
- `packages/shared/src/game/resourceWaste.ts`: pollution warnings use raw
  `player.waste`
- `packages/shared/src/game/governors.ts`: defense target allocation uses raw
  `player.defense_cost`

Meanwhile `calculatePlanetStats()` applies `techBonus('waste')` and
`techBonus('waste_cost')`, so projections and turn processing disagree.

Tasks:

1. Audit every `multiply` target column in `schema.sql`
   (`research`, `defense_cost`, `troop_attack`, `pop_growth`, `waste`,
   `waste_cost`, `additional_pop_cost`, `colony_multiplier`) and identify all
   consumers.
2. Add one shared helper for effective player values, or consistently pass
   `techBonuses` into every turn and projection calculation that consumes a
   multiply target.
3. Make `applyPlanetTurnCore()`, waste warnings, governor helpers, and any
   other turn consumers use effective values exactly once.
4. Confirm `computeTechBonuses()` remains the single owner of multiply factors;
   do not restore persisting multiply effects into base player columns.
5. Add shared unit tests and server integration tests proving each multiply
   target changes behavior once (not zero times, not twice).
6. Update `docs/mechanics.md` if any documented tick behavior changes.

Primary files:

- `packages/shared/src/game/planetTurnCore.ts`
- `packages/shared/src/game/planetStats.ts`
- `packages/shared/src/game/resourceWaste.ts`
- `packages/shared/src/game/governors.ts`
- `packages/shared/src/game/research.ts`
- `packages/server/src/services/nextTurn/*`

Tests:

- Defense accumulation with Orbital Defense / Shield Harmonics.
- Pollution cleanup and pollution generation with Waste Reduction / Waste
  Cleanup.
- Population growth cost with Pop Cost Reduction.
- Ground combat with `troop_attack` techs.
- `1.25x` multiplier applied exactly once in turn results and projections.

### 1.2 Make nested transactions safe for AI actions

Problem:

`withTransaction()` returns `fn(active)` when a transaction is already active
without a savepoint boundary. `applyAiAction()` catches and swallows exceptions,
so an AI action that throws after partial writes leaves those writes in the
outer turn transaction. A nested `rollbackTransaction()` marker is also not
translated for the active-transaction branch.

Tasks:

1. Implement savepoint-based nested transaction handling in
   `packages/server/src/db/transaction.ts` (`SAVEPOINT`, `RELEASE`,
   `ROLLBACK TO SAVEPOINT`) or make AI action application run each action in an
   explicit savepoint.
2. Handle `TransactionRollback` consistently in nested and outermost paths.
3. Ensure an exception in an AI action rolls back that action's writes before
   `applyAiAction()` logs and returns `null`.
4. Audit call sites that nest `withTransaction()` inside another transaction
   and either rely on savepoints or use explicit action-level boundaries.
5. Add tests covering:
   - nested success committing with the outer transaction;
   - nested failure rolling back only the inner writes;
   - `rollbackTransaction()` inside a nested transaction;
   - AI treaty sweetener failure leaving no partial treaty/sweetener writes.

Primary files:

- `packages/server/src/db/transaction.ts`
- `packages/server/src/ai/applier.ts`
- `packages/server/src/services/nextTurn.ts`
- `packages/server/src/services/treatyAgreement.ts`
- `packages/server/src/services/treatyNegotiation.ts`

### 1.3 Address SQLite transaction concurrency and turn locking

Problem:

The entire next-turn pipeline now runs in one transaction on a single SQLite
connection. Concurrent service requests that call `withTransaction()` can fail
with `SQLite transaction already active`, and non-transactional queries share
the same connection and can be included in or rolled back with the turn.
`turnChain` is also module-global rather than per game.

Tasks:

1. Decide the SQLite concurrency model explicitly:
   - serialize database work behind a mutex/queue, or
   - use a dedicated connection per transaction where supported, or
   - split the turn into smaller atomic units with explicit idempotency.
2. Ensure concurrent requests cannot join or corrupt an in-flight turn
   transaction.
3. Key turn serialization by game ID rather than using a single module-global
   promise chain.
4. Add concurrency regression tests:
   - a concurrent mutation during a slow turn does not throw or commit partial
     state unexpectedly;
   - two next-turn requests for the same game cannot apply the same turn twice;
   - two different games can progress without global serialization.
5. Keep AI planning outside the transaction only if its writes are explicitly
   handled per slice 1.4.

Primary files:

- `packages/server/src/services/nextTurn.ts`
- `packages/server/src/db/sqlitePool.ts`
- `packages/server/src/db/connection.ts`
- `packages/server/src/db/transaction.ts`

### 1.4 Keep joint research and base research on the same planet projection

Problem:

Base research and joint research use inconsistent planet lists after
projection:

- `loadGameStateBase()` computes base research from projected owned planets but
  joint research from raw `allPlanets`.
- `buildResearchStateForPlayer()` fallback uses effective planets for base
  research but raw `allPlanets` for joint research.

Tasks:

1. Compute base and joint research from the same projected planet set, or make
   `computeJointResearchBonuses()` explicitly project partner/owner planets the
   same way.
2. Verify `/api/get_player_game_data`, fallback research state, and
   `/api/store_research` agree with governors and system focus active.
3. Add regression tests for joint research with projected allocations and
   non-unit tech bonuses.

Primary files:

- `packages/server/src/services/gameState.ts`
- `packages/server/src/services/planetProjection.ts`
- `packages/shared/src/game/jointResearch.ts`

### 1.5 Fix star presence and sovereign star-field authorization

Problem:

- `playerHasStarPresence()` returns false for a planetless star before checking
  stationed ships, blocking legitimate defend-only and star updates.
- `store_user_input` allows star-level sovereign fields (`name`,
  `system_focus`) with mere ship presence, allowing a hostile ship at a star to
  change the owner's star naming/focus.

Tasks:

1. Remove the early planetless return from `playerHasStarPresence()`.
2. Split star authorization into:
   - planet-owner authorization for sovereign fields (`name`,
     `system_focus`, `governor`, `governor_defense_target`);
   - presence authorization for per-player fleet actions such as defend-only
     and attack targets.
3. Add integration tests for:
   - ships at a planetless star updating defend-only/per-player state;
   - player 2 ships at player 1's star attempting name/system-focus changes;
   - allowed owners and occupants retaining intended permissions.

Primary files:

- `packages/server/src/services/starAccess.ts`
- `packages/server/src/services/userInput.ts`
- `packages/server/src/services/defendOnly.ts`
- `packages/shared/src/config/userWritableColumns.ts`

### 1.6 Make AI war declaration and attack campaign recording atomic

Problem:

`resolveAiTreatyOffer()` applies a war declaration and then records the attack
campaign in a separate operation. If campaign recording fails, the war treaty
and standing penalties are already committed. The same risk exists inside the
outer turn transaction because a plain failure result does not roll back prior
writes.

Tasks:

1. Wrap war declaration and campaign recording in one transaction/savepoint.
2. On campaign recording failure, return a rollback marker or throw so no war
   declaration persists.
3. Add tests for campaign validation/recording failure leaving treaty and
   standing unchanged.

Primary files:

- `packages/server/src/services/treatyNegotiation.ts`
- `packages/server/src/services/treatyAgreement.ts`
- `packages/server/src/services/aiAttackCampaigns.ts`

### 1.7 Clear stale star attack orders on planet transfer/loss

Problem:

Treaty attack cancellation scans only stars returned by
`StarsRepo.getByPlanetOwner(playerId)`. Planet transfers or losses can leave
`deployment_target_star_id` / `deployment_attack_targets` on stars the player no
longer owns, so the orders are missed and continue affecting AI/attack logic.

Tasks:

1. Clear deployment target and attack-order fields when a planet is transferred
   or lost, or query/cancel stale orders independently of current planet
   ownership.
2. Apply the cleanup consistently in treaty sweeteners, invasion/capture, and
   orphan planet paths.
3. Add tests for attack orders after planet transfer and treaty cancellation.

Primary files:

- `packages/server/src/services/treatyAgreement.ts`
- `packages/server/src/services/treatyAttackCancellation.ts`
- `packages/server/src/services/invasion.ts`
- `packages/server/src/services/nextTurn/*`

## 2. Client state and replay correctness

### 2.1 Serialize replay snapshot loads and guard side effects

Problem:

`loadReplaySnapshot()` bypasses `enqueueGameTask()`, calls `importGame()` and
`getPlayerGameData()` before checking request currency, and calls
`clearPendingInput()` unconditionally. Concurrent replay seeks/auto-play or
exiting replay can overwrite the server with stale snapshots and clear newer
live edits.

Tasks:

1. Run replay imports/loads through a serialized queue (shared with live tasks
   or a dedicated replay queue awaited on deactivate).
2. Check request currency before `importGame()`, `clearPendingInput()`, and
   other side effects.
3. Add tests for rapid replay navigation and exiting replay while a load is
   in flight.

Primary files:

- `packages/client/src/lib/app/gameController.ts`
- `packages/client/src/lib/app/replayController.ts`
- `packages/client/src/lib/app/__tests__/replayController.test.ts`

### 2.2 Only sync pending-input context on accepted commits

Problem:

`syncPendingInputContext()` runs before `commitGameState()` /
`commitLiveState()` validates request currency. Stale responses rewrite pending
input context and localStorage for an older turn.

Tasks:

1. Move pending-context synchronization into the successful commit path after
   currency checks.
2. Ensure failed or stale responses never mutate pending input state.
3. Add a test where a stale replay/live response arrives after a newer commit
   and assert pending input context remains on the newer turn.

Primary files:

- `packages/client/src/lib/app/gameController.ts`
- `packages/client/src/stores/pendingInput.ts`

### 2.3 Prevent live requests from invalidating replay requests

Problem:

`fetchLiveGame()` begins a live request before checking replay state. A queued
live task during replay consumes the latest request ID, then refuses to commit
because replay is active, while the replay response is rejected as stale.

Tasks:

1. Skip or defer live fetch/commit work while replay is active.
2. Avoid consuming a request ID for work that will be refused.
3. Add a regression test with a replay load and a queued live mutation racing.

Primary files:

- `packages/client/src/lib/app/gameController.ts`
- `packages/client/src/lib/app/replayController.ts`
- `packages/client/src/stores/gameState.ts`

### 2.4 Fix replay player context, pause, and initial-load lifecycle

Problem:

- Initial replay loading can fetch player `1` while the replay starts at
  another player ID.
- Exiting replay reloads the live game as the replay's first player, not the
  original live player.
- Changing the replay view player does not update the player used by view
  models/ownership filters.
- Pausing does not invalidate an in-flight automatic load, so the paused replay
  can still advance.
- Failed initial snapshot loads leave replay active over stale live state.

Tasks:

1. Track live player and replay view player separately; use the replay view
   player for replay requests/view models and restore the live player on exit.
2. Initialize the first snapshot with the first replay player.
3. Invalidate or cancel in-flight replay requests on pause/manual navigation
   and update `currentTurnIndex` only after a successful load.
4. On initial load failure, deactivate replay and restore prior live state/player
   ID.
5. Add tests for first-player replay loading, exit player restoration, view
   player switching, pause during in-flight auto load, and initial load failure.

Primary files:

- `packages/client/src/App.svelte`
- `packages/client/src/lib/ReplayOverlay.svelte`
- `packages/client/src/lib/app/replayController.ts`
- `packages/client/src/stores/replayState.ts`
- `packages/client/src/lib/app/__tests__/replayController.test.ts`

## 3. AI and RL correctness

### 3.1 Apply the AI's own tech bonuses consistently

Problem:

- AI invasion estimates use raw `state.player.troop_attack` while defenders get
  `techBonuses`.
- AI research-per-turn still manually sums `calculateResearchOutput()` without
  the shared breakdown/joint-research contract.
- Military armed-count helpers use `computeFleetStrength()` while enemy checks
  use `isArmedShip()`; with partial `shipComponents`, classifications can
  disagree.
- `getWeaponComponentNames()` falls back to name matching for unknown components
  even when component configs are supplied.

Tasks:

1. Expose the AI player's own `techBonuses` in `AiGameState` or pass them into
   estimate helpers; use effective `troop_attack` and effective research.
2. Compute AI research through `computeEmpireResearchBreakdown()` and include
   joint-research factors from the planning state.
3. Use one config-aware armed-ship capability path for own and enemy estimates.
4. Change `getWeaponComponentNames()` so unknown components are not treated as
   weapons when configs are supplied.
5. Add tests for own-tech invasion estimates, research-per-turn parity with
   server projections, and partial component configs.

Primary files:

- `packages/ai/src/combatEstimate.ts`
- `packages/ai/src/attackCampaign.ts`
- `packages/ai/src/military.ts`
- `packages/server/src/services/nextTurn/aiState.ts`
- `packages/shared/src/config/shipComponents.ts`

### 3.2 Keep AI planning writes inside turn atomicity

Problem:

AI state construction and offer staging write exploration, intents, campaigns,
and cooldown state before the turn transaction. A later failure rolls back turn
effects but leaves planning writes committed.

Tasks:

1. Make planning reads non-mutating where possible.
2. Move required exploration/intent/campaign/pending-offer writes inside the
   turn transaction, or document and test an explicit separate committed phase
   with recovery semantics.
3. Add failure-injection tests for turn rollback after planning writes.

Primary files:

- `packages/server/src/services/nextTurn.ts`
- `packages/server/src/services/nextTurn/ai.ts`
- `packages/server/src/services/nextTurn/aiState.ts`

### 3.3 Fix AI build expansion and transport accounting

Problem:

- `activeTransports` includes inbound/transit ships and uses a different design
  set than queued/emitted counters.
- With hostile contact, the early expansion pass queues all colonizable targets
  before military builds, potentially filling queue slots and suppressing
  warship/transport production.
- Setter ordering changed from colony bases/ships to scouts-first.

Tasks:

1. Restore attractive-only pre-military expansion; keep all-target expansion
   after military builds.
2. Make transport counts use one design set and exclude irrelevant transit
   ships or account for destination.
3. Preserve or explicitly test the scout/colony build order.
4. Add tests for low-pop homeworld with inbound colony pod, expansion with
   hostile contact, and multiple colony-pod designs.

Primary files:

- `packages/ai/src/ship/build.ts`
- `packages/ai/src/ship/inventory.ts`
- `packages/ai/src/__tests__/shipPriority.test.ts`

### 3.4 Filter non-FTL targets before colony target selection

Problem:

`getMovementActions()` selects the best cross-star target for a non-FTL colony
ship, then discards the destination instead of falling back to a valid
same-star target.

Tasks:

1. Filter reachable targets with `shipHasFtl(ship) || target.starId === shipStarId`
   before sorting, matching troop transport behavior.
2. Add tests with a more attractive cross-star target and a valid same-star
   target.

Primary files:

- `packages/ai/src/ship/movement.ts`
- `packages/ai/src/__tests__/shipStrategy.movement.test.ts`

### 3.5 Make RL observation config ordering deterministic

Problem:

`validate_config_ordering()` rejects differing row orders, but
`GameConfigRepo.ts` queries `planet_specials` without `ORDER BY`; environment
codegen uses `terraform_order` while the server orders by `id`.

Tasks:

1. Add deterministic `ORDER BY` clauses matching generated ordering for all
   ordered config queries (or order by explicit generated order keys).
2. Or validate by name set and map rows by name while preserving generated
   canonical order.
3. Add a Python/TS contract test that a shuffled or reordered DB response
   still produces the expected canonical encoding or fails with a clear
   deterministic error.

Primary files:

- `packages/ai-rl/src/observation.py`
- `packages/ai-rl/src/state_encoder.py`
- `packages/server/src/db/repositories/GameConfigRepo.ts`
- `packages/shared/scripts/generate-constants.ts`

### 3.6 Align remaining RL contracts

Problem:

- `compute_termination()` only checks server `gameOver`; in multi-player games
  eliminating the RL player can leave training running with no planets.
- `game_env.py` hardcodes slider keys instead of generated `SLIDER_KEYS`.
- `PLANET_BASE_FEATURE_NAMES` lists `owned` in the base block, while
  `encode_planet()` emits it after focus one-hots (dimension matches; named
  layout is wrong).

Tasks:

1. Decide and test multi-player elimination termination semantics (server
   `gameOver` plus optional controlled-player elimination check).
2. Build slider updates from generated `SLIDER_KEYS`.
3. Fix `PLANET_BASE_FEATURE_NAMES` / `PLANET_FEAT_BASE` to match encoder layout
   and add a feature-name/vector-length contract test.
4. Update RL docs if termination semantics change.

Primary files:

- `packages/ai-rl/src/reward.py`
- `packages/ai-rl/src/game_env.py`
- `packages/ai-rl/src/observation.py`
- `packages/ai-rl/src/state_encoder.py`

## 4. Codegen and low-priority cleanup

### 4.1 Remove codegen dependency on generated output

Problem:

`generate-constants.ts` imports `SLIDER_KEYS` from `game/sliders.ts`, which
imports `TECH_CATEGORIES` from generated `generatedConstants.ts`. Codegen now
depends on its own output being valid at import time.

Tasks:

1. Move `SLIDER_KEYS` into a pure module without generated imports.
2. Import that pure module from `sliders.ts` and codegen.
3. Update CLI usage headers to include the required `--schema` input for
   `generate-types.ts` and `generate-constants.ts`.

Primary files:

- `packages/shared/scripts/generate-constants.ts`
- `packages/shared/scripts/generate-types.ts`
- `packages/shared/src/game/sliders.ts`

### 4.2 Fix planetary-defense codegen component aggregation

Problem:

Generated planetary-defense reference stats assume all weapon/armor components
on the default Battleship are identical and multiply the first component's stat
by count.

Tasks:

1. Sum each component's own `attack` / `hp_bonus` / `shield` effect.
2. Emit a clear failure or documented fallback when the reference design is
   missing.
3. Add schema-parity tests with mixed component tiers.

Primary files:

- `packages/shared/scripts/generate-constants.ts`
- `packages/shared/scripts/__tests__/generate-constants.test.ts`

### 4.3 Use generated minimum population consistently

Problem:

`planetTurnCore.ts` hardcodes `< 0.1` for critically polluted planets while
population growth uses generated `MIN_POPULATION`.

Tasks:

1. Import and use `MIN_POPULATION` from generated constants.
2. Add a config-driven test proving both paths use the same threshold.

Primary files:

- `packages/shared/src/game/planetTurnCore.ts`
- `packages/shared/src/game/populationGrowth.ts`

### 4.4 Remove dead client imports/derived values

Problem:

`App.svelte` retains unused imports/derived values after the refactor:
`tick`, `tradeIncomeByPlanet`, `getSelectedPlanetForStar`, `endTurn`,
`effectivePlanetSliders`, `governedPlanetIds`, `effectiveOwnedPlanets`, and
`tradeGoodsIncomePerTurn`.

Tasks:

1. Remove dead imports/declarations or wire them to components if they were
   meant to remain.
2. Verify the Svelte build and lint output have no new warnings.

Primary files:

- `packages/client/src/App.svelte`

## Verification

Run focused tests after every slice, then the full suite:

```bash
npm run build
npm run test
npm run lint -- --deny-warnings
npm run lint:md
npm run e2e > .opencode/e2e.log 2>&1; echo "exit code: $?"
```

Also run:

```bash
npm run docs
```

when mechanics behavior or documented RL contracts change.

## Suggested execution order

1. 1.1 multiply tech application.
2. 1.2 nested transactions/AI rollback, then 1.3 concurrency.
3. 1.4 joint research consistency, 1.5 star authorization, 1.6 war/campaign
   atomicity, 1.7 stale star attack cleanup.
4. 2.1–2.4 client replay/state races.
5. 3.1–3.6 AI/RL correctness.
6. 4.1–4.4 codegen and dead-code cleanup.

Each slice should include the regression tests listed above before moving on.
