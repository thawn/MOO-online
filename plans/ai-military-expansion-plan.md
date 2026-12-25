# AI Offensive Military Build-Up and Expansion Completion Plan

## Objective

Make the AI:

1. Build more offensive military ships.
2. Try to match the strongest visible opponent's military power, including both other AIs and the player.
3. Finish its initial expansion phase deliberately, without ending early because of unexplored areas or short ship range.
4. Start building a military fleet and searching for invasion targets once initial expansion is complete.
5. Require at least the **Quantum Fuel Cells** range technology before ending the initial expansion phase.

This plan only changes AI planning logic, AI configuration/defaults, tests, and documentation. No database schema changes are planned.

## Current behavior and gaps

- `packages/ai/src/ship/build.ts`
  - Offensive production is gated by `postExpansion`, which means hostile ship contact or a known opponent that is already weaker.
  - The default AI config has `requireMaxIndustry: true`, which blocks warship and troop transport production until every owned planet maxes industry.
  - `militaryRatioToOpponent` defaults to `0`, which uses local detected/spotted ship counts instead of matching the strongest visible opponent.
  - Active warships exclude ships in transit; queued warships only count the first weapon design.
  - Queued troop transports are not counted, so duplicate transports can be queued.
  - Colony production runs before military production and can keep delaying military buildup.
- `packages/ai/src/ship/designs.ts`
  - Warship designs are skipped during `isExpansionPhase()` when no opponents are known.
  - After expansion, if no enemy has been detected yet, the AI may not have created a fighter design to build.
- `packages/ai/src/scoring.ts`
  - `isExpansionPhase()` only means "no detected or spotted enemy ships"; it does not represent completion of exploration or colonization.
  - `estimateVisibleEnemyMilitaryByOpponent()` is not used per opponent for military build targeting.
  - There is no explicit offensive-fleet estimator.
- `packages/ai/src/helpers.ts` / `packages/ai/src/scoring.ts`
  - `getExploredStarIds()` derives explored stars from planet maps. Empty/planetless stars may appear unexplored indefinitely.
- `packages/ai/src/ship/build.ts`
  - Scout production is skipped when `needsExpansion` causes an early return.
  - `scoutTurnLimit` can stop scout replacement.
  - Active scout counting includes other unarmed FTL ships such as colony and troop transports, while excluding queued/transit scouts.
- `packages/ai/src/planetStrategy.ts`
  - After `earlyGameTurns`, ship sliders only receive a positive score when colonizable planets are reachable. Once expansion ends, ship production can receive little or no slider priority.
- `packages/ai/src/ship/movement.ts`
  - Warships only consider detected enemy ships and weaker-opponent invasion targets.
  - Spotted enemy ships are ignored for warship movement.
  - When no target exists, unassigned warships can fall through into the scout movement loop.
  - Troop transports are sorted by distance, ignoring the invasion target score ordering produced by `getInvasionTargets()`.

## Config and state changes

### `packages/ai/src/types.ts`

Add explicit explored-star data to `AiGameState`:

```ts
exploredStarIds: number[];
```

The server already computes explored star IDs in `buildAiGameState` and will pass them into the AI state. This distinguishes "star has been explored but has no planets" from "star has never been explored".

### `packages/ai/src/config.ts`

Add/adjust config fields with suggested initial defaults:

#### Expansion config

- `expansion.attractiveColonizeScore`: `20`
  - Minimum `scoreColonizePlanet()` score for a reachable unowned colony to count as attractive.
  - Marginal worlds below this score do not keep the AI in initial expansion phase.
- `expansion.requiredRangeTechLevel`: `4`
  - Minimum propulsion level needed before initial expansion can finish.
  - Propulsion level 4 corresponds to **Quantum Fuel Cells**. Higher range technologies also satisfy the requirement.
  - Implementation should allow checking either researched tech name (`Quantum Fuel Cells`) or propulsion level; prefer a level/range threshold so higher techs also satisfy it.

#### Economy config

- `economy.shipWeightMilitary`: `3`
  - Positive ship-slider weight applied when expansion is complete, a hostile contact exists, or the military fleet is below its desired target.
- `economy.minMilitaryShipPct`: `15` (optional/tunable)
  - Minimum ship slider percentage while military production is needed, borrowed from surplus defense/research above their required minimums.

#### Military config defaults

Suggested defaults, still configurable per difficulty:

- Default/medium:
  - `militaryRatioToOpponent: 1`
  - `minWarships: 4`
  - `warshipBuffer: 2`
  - `requireMaxIndustry: true` remains the config default, but the build logic bypasses the gate after expansion or on hostile contact.
- Easy:
  - `militaryRatioToOpponent: 0.8`
  - `minWarships: 2`
  - `warshipBuffer: 1`
- Hard:
  - `militaryRatioToOpponent: 1.3`
  - `minWarships: 5`
  - `warshipBuffer: 3`
- Impossible:
  - `militaryRatioToOpponent: 1.3`
  - `minWarships: 6`
  - `warshipBuffer: 3`

Keep existing attack-threshold settings such as `offensiveMilitaryRatio`, `warWarshipMultiplier`, troop ship counts, and aggression settings unless tests show a needed adjustment.

### `packages/server/src/services/nextTurn/ai.ts`

Pass the existing explored star list into `AiGameState`:

```ts
exploredStarIds,
```

No other server state changes are required.

## Expansion completion rules

### Explicit definition

Create a shared AI helper, e.g. `packages/ai/src/expansion.ts`:

```ts
isInitialExpansionComplete(state, config);
```

It returns `true` only when all of the following are true:

1. **Range technology satisfied**
   - AI has researched at least Quantum Fuel Cells (propulsion level `config.expansion.requiredRangeTechLevel`, default 4).
   - Higher range/propulsion technologies also satisfy the requirement.
2. **No reachable attractive unowned colony remains**
   - Use `scoreColonizePlanet(planet, state.player, config)`.
   - Only consider unowned, colonizable planets at reachable stars (including colonizable planets in owned systems).
   - Consider an unowned planet attractive when `score >= config.expansion.attractiveColonizeScore`.
   - Already-owned planets do not block completion.
3. **No reachable star remains unexplored**
   - Use `state.exploredStarIds` from the server, not a planet-map-derived set.
   - A reachable star id not in `exploredStarIds` blocks completion, even if it currently has no known planets.
   - Unreachable stars outside current ship range do not block completion.

Required behavior when early range is too short:

- Before Quantum Fuel Cells is researched, initial expansion cannot complete, even if there are currently no reachable stars or no known colonizable planets.
- The AI continues research/range preparation instead of switching to military production.
- Once range technology is researched, newly reachable stars become "reachable unexplored stars" and must be explored before expansion can finish.

### Keeping exploration active

Add exploration-maintenance behavior so expansion does not stall or finish due to lack of scouting:

- In `ship/build.ts`:
  - Do not skip scout production behind `needsExpansion` early returns.
  - When reachable unexplored stars exist and active/queued scouts are below `maxScouts`, build or replace scouts.
  - Allow a replacement scout even after `scoutTurnLimit` when no active scout exists and expansion is still incomplete.
  - Count actual scout designs correctly:
    - active scouts at stars/planets;
    - scouts in transit;
    - queued scouts.
  - Do not count colony ships, colony pods, or troop transports as scouts.
- In `ship/movement.ts`:
  - Use `state.exploredStarIds` for "unexplored" checks.
  - Continue sending scouts to the nearest reachable unexplored star, skipping armed enemy stars.
- Range expansion:
  - If a new range technology makes additional stars reachable, they count as reachable unexplored stars and keep expansion incomplete until explored, unless the AI is in hostile contact/under attack.
- Deadlock fallback:
  - If reachable unexplored stars exist but the AI has no FTL scout design and cannot build one, do not block expansion completion forever. Treat exploration as unavailable for completion purposes only in that fallback.

### Research and slider behavior during expansion

- In `packages/ai/src/researchStrategy.ts`:
  - Extend `needsExtendedRange` to also be true while the required range technology is missing.
  - This keeps propulsion/range research prioritized when the AI has no reachable stars due to limited range.
- In `packages/ai/src/planetStrategy.ts`:
  - `colonizeUrgent` should use reachable attractive colonizable targets, not merely any colonizable planet.
  - While expansion is incomplete, do not apply `shipWeightMilitary`; keep expansion/research allocation behavior.

## Offensive fleet matching

### New estimators

Add helpers in `packages/ai/src/scoring.ts`:

- `estimateOwnOffensiveFleetPower(state)`
  - Counts all owned armed ships.
  - Includes ships in transit.
  - Excludes static planetary defense.
- `estimateVisibleOffensiveFleetByOpponent(state)`
  - Detected armed enemy ships: `1` each.
  - Spotted enemy ships: `0.5` each (loadout unknown).
  - Excludes planetary defenses from the offensive fleet count.
- `getStrongestVisibleOpponentOffensivePower(state)`
  - Evaluates player + all visible AIs.
  - Returns the maximum per-opponent visible offensive fleet power.
  - Unknown/unseen opponents contribute `0`; `minWarships` provides the baseline.
- Keep existing `estimateVisibleEnemyMilitaryByOpponent()` / `estimateVisibleEnemyMilitary()` for:
  - attack thresholds (`hasMilitaryAdvantageOver`);
  - treaty breaking thresholds;
  - invasion target risk/advantage checks.

### Warship target formula

In `ship/build.ts`:

```text
strongest = getStrongestVisibleOpponentOffensivePower(state)
enemyTarget = ceil(strongest * militaryRatioToOpponent)
desiredWarships =
  max(minWarships,
      ceil((enemyTarget + warshipBuffer) *
           (isAtWar ? warWarshipMultiplier : 1)))
```

Use this target instead of the default count-based branch. Keep a legacy behavior only for explicitly configured `militaryRatioToOpponent === 0` if desired, but default/medium needs ratio `1`.

Owned capacity accounting:

- Count all owned armed ships for `activeWarships`, including transit ships.
- Count queued items for any design containing a weapon component, not only `warDesigns[0]`.
- Ensure the required number of new warships is queued across owned stars up to `maxQueueItems`.

## Expansion-to-military transition

### Offense unlock

In `ship/build.ts`:

```ts
const hostileContact = hostileDetected.length + hostileSpotted.length > 0;
const expansionComplete = isInitialExpansionComplete(state, config);
const offenseUnlocked = expansionComplete || hostileContact;
```

- During initial expansion, avoid proactive offensive builds unless hostile contact occurs.
- Existing known-opponent weaker-target logic should not start a war during initial expansion; it becomes active after expansion completion or under hostile contact.
- After expansion completes or hostile contact, run offensive builds and target search.

### Industry gate

Current behavior blocks all non-colony ships until every owned planet has max industry when `requireMaxIndustry` is true.

Change the gate to:

```text
industryGateBlocksMilitary =
  config.military.requireMaxIndustry
  && !industryMaxed
  && !expansionComplete
  && !hostileContact
```

So:

- During initial expansion, default/medium still prioritize industry.
- After expansion completes or an enemy is detected, warships and troop transports can be built even if some planets are still developing industry.
- Hard/impossible with `requireMaxIndustry: false` continue to allow earlier military builds.

### Colony and military priority

- During initial expansion, prioritize colony bases/ships for reachable attractive targets.
- Once expansion is complete, marginal/low-attractiveness colony targets must not delay military production.
- Build order after expansion:
  1. military ships needed for target fleet;
  2. troop transports for expansion-complete minimum / known targets;
  3. scouts/search support if needed;
  4. marginal colony expansion only with remaining queue capacity.

### Design creation

Update `getCreateDesignActions(state, config)` and `getShipActions` to pass config:

- Replace the `isExpansionPhase && knownOpponents === 0` warship skip with the expansion-complete/hostile-contact condition.
- Allow creating the AI Fighter design once initial expansion is complete, even if no enemy ships are detected yet, so the AI can start building warships.

## Sliders and production priority

Update `packages/ai/src/planetStrategy.ts`:

- Add a military ship weighting branch in `scoreAllocation`:

```text
if (militaryProductionNeeded) {
  score += shipPct * config.economy.shipWeightMilitary;
}
```

where `militaryProductionNeeded` is true when:

- initial expansion is complete; or
- hostile contact exists; or
- owned + queued warships are below `desiredWarships`.

- Use reachable attractive targets for `colonizeUrgent`.
- Prefer `shipResources` focus when military production is needed and defense threat is not immediately higher.
- Preserve `minResearchPct` and eco minimum constraints.
- Ensure the industry-slider override and minimum-research borrowing do not reduce ship allocation to zero while the military fleet is below target:
  - apply `minMilitaryShipPct` while military production is needed;
  - borrow from defense/research surplus first, respecting research minimum.

## Target search and invasion behavior

### Troop transport sizing

In `ship/build.ts`:

- Count active (including transit) and queued troop transports; avoid duplicate queueing.
- When expansion is complete, build at least `minTroopShips` even if no invasion target is currently known.
- During war/alert, continue using the existing war troop target logic (`warTroopShips`, reachable invasion targets, minimums).

### Movement and target search

Update `packages/ai/src/ship/movement.ts`:

- Warship enemy destinations should include:
  - detected enemy ships;
  - spotted enemy ships (respecting treaty/treaty-lock filters);
  - stars of known invasion targets for opponents the AI can attack.
- If expansion is complete and no enemy/invasion destination is known:
  - send surplus warships to the nearest reachable unexplored star to search for targets;
  - perform this in the warship loop, not by letting warships fall through into the scout loop.
- Explicitly exclude weapon-bearing ships from the scout movement filter.
- Keep warship escort priority for in-transit troop transports.
- Improve troop transport dispatch:
  - use the scored `getInvasionTargets()` ordering, adjusted by distance, instead of purely nearest target;
  - still respect `maxInvasionTargets`;
  - avoid assigning two troop ships to the same target unless intended by existing rules.
- Keep all treaty checks (`isTreatyBlockingAttack`, `canAttackOpponent`, `treatyLocked`) before adding enemy stars or moving armed ships.

### Proactive war declarations

Update `packages/ai/src/treaties.ts` / `index.ts` as needed:

- Proactive war declarations and offensive treaty breaks should respect the same offense unlock:
  - allowed after initial expansion is complete or on hostile contact/under attack;
  - not triggered solely by a known weaker opponent while initial expansion is still active.
- Continue to prefer weakest known opponent based on visible military advantage.
- Preserve treaty break-before-war ordering when an attack is authorized.

## Edge cases

- No reachable stars early:
  - missing Quantum Fuel Cells keeps expansion incomplete;
  - research focus must prioritize propulsion/range;
  - military production does not begin merely because no stars are reachable.
- Empty star systems:
  - must be marked explored via `exploredStarIds`; otherwise the AI may repeatedly scout them or end/continue expansion incorrectly.
- Lost scouts:
  - replace while reachable unexplored stars remain, even past `scoutTurnLimit`.
- Colonizable planets in owned systems:
  - attractive unowned planets in owned systems also keep expansion active until colonized.
- Marginal planets:
  - do not block completion; do not outrank military production after expansion completes.
- New range technology:
  - newly reachable unexplored stars block completion until explored; hostile contact may still permit defensive military builds without marking expansion complete.
- No scout capability:
  - include the deadlock fallback described above.
- Hidden enemy power:
  - unseen opponents contribute zero to visible matching; `minWarships` provides baseline defense until contact.
- Treaty partners:
  - visible treaty partners still count for general fleet-matching competition, but attack/invasion targeting remains treaty-aware and respects `offensiveMilitaryRatio` and `treatyLocked`.

## Tests

### `packages/ai`

Add/update tests for:

- Expansion completion:
  - no Quantum Fuel Cells + no reachable stars means expansion incomplete;
  - Quantum Fuel Cells satisfied by exact tech or higher propulsion level;
  - reachable unexplored star blocks completion;
  - empty explored star does not block completion;
  - reachable attractive target blocks completion;
  - marginal target below threshold does not block completion;
  - range technology unlocking new reachable stars keeps expansion incomplete until explored;
  - fallback when no scout capability exists.
- Scout maintenance:
  - scouts are built despite `needsExpansion`;
  - lost scouts are replaced after `scoutTurnLimit` while unexplored reachable stars remain;
  - active/transit/queued scout counting only counts actual scouts.
- Military matching:
  - strongest visible opponent target includes player and AIs;
  - target uses `militaryRatioToOpponent` + `warshipBuffer` + `warWarshipMultiplier`;
  - transit and all weapon-design queue items count toward owned fleet;
  - offensive fleet excludes static defenses while attack estimates still include them.
- Build policy:
  - no proactive warships during initial expansion (unless hostile contact);
  - warship design and warship builds start after expansion completes with no enemy contact;
  - industry gate is bypassed after expansion/hostile contact;
  - expansion-complete builds at least `minTroopShips`;
  - queued troop transports are not duplicated;
  - marginal colony targets do not outrank military production.
- Sliders:
  - ship allocation and focus increase after expansion completion while fleet is below target;
  - minimum research/eco constraints still hold;
  - `colonizeUrgent` uses attractive targets.
- Movement/targeting:
  - spotted enemy ships become warship destinations;
  - surplus warships search unexplored reachable stars when no target is known;
  - warships never enter scout movement;
  - troop transport target ordering follows target score/distance ordering;
  - treaty-blocked and locked opponents are skipped.
- Difficulty/config:
  - updated defaults and preset overrides;
  - `militaryRatioToOpponent` default is non-zero;
  - new config fields merge correctly.

### `packages/server`

- Verify `buildAiGameState` passes `exploredStarIds` into AI state.
- Update server config tests if defaults/presets are asserted.
- Check `trainer.integration.test.ts` still produces deterministic results and valid metrics.
- Add an integration test if needed that a turn with an AI lacking range tech does not emit warship builds, and that after satisfying expansion conditions warship builds appear.

### `packages/e2e`

No UI changes are expected. Existing E2E tests should continue to pass. No new E2E tests are required unless simulation output exposes changed AI behavior.

## Documentation

Update `docs/ai.md`:

- Document `expansion.attractiveColonizeScore` and `expansion.requiredRangeTechLevel`.
- Document `economy.shipWeightMilitary` and optional `minMilitaryShipPct`.
- Document new default military values and per-difficulty differences.
- Explain the expansion-completion formula:
  - required range tech (Quantum Fuel Cells+);
  - no reachable attractive colonies;
  - no reachable unexplored stars.
- Explain exploration maintenance and empty-star tracking.
- Explain strongest-visible-opponent matching formula and offensive fleet estimate.
- Explain industry gate bypass after expansion/hostile contact.
- Explain post-expansion target search, spotted enemy handling, warship scouting, and marginal colony deprioritization.

## Implementation order

1. Add `exploredStarIds` to AI state/server construction and new config fields/defaults.
2. Add expansion/exploration helpers and required range-tech check.
3. Update design creation, build gating, industry gate, scout maintenance, and military target calculations.
4. Update sliders/research allocation.
5. Update movement/target search and proactive war gating.
6. Update existing tests and add new tests.
7. Update `docs/ai.md`.
8. Run build, lint, tests, and targeted E2E verification.

## Verification commands

```bash
npm run build
npm run test -w packages/shared
npm run test -w packages/ai
npm run test -w packages/server
npm run test -w packages/client
npm run lint
npm run lint:md
```

## Acceptance criteria

- AI with no Quantum Fuel Cells never considers initial expansion complete, even with no currently reachable stars.
- AI researches toward range tech and scouts reachable systems before declaring expansion complete.
- AI builds offensive warships after expansion completion even with no enemy contact, provided the industry gate is bypassed under the new rules.
- AI warship target scales with the strongest visible opponent's military, including the player and other AIs, rather than only nearby detected ships.
- AI begins producing military ships and searching for invasion targets once initial expansion is complete, while defensive military response remains available under hostile contact.
- Scout production and empty-star exploration work without early termination or scout-resource deadlocks.
- Existing game/server behavior remains compatible; no schema migration is required.
