# Diplomacy counter-offers, planet valuation, and credit-equivalent standing

This document specifies the remaining diplomacy/valuation work. It assumes the
following baseline changes are already present in the repository:

- Peace acceptance threshold is `-7`; peace goodwill target is therefore `0`.
- Peace compensation is sized toward neutral recovery using
  `treatyCompensationDeficit`.
- `PendingTreatyOffer` includes `recipientStanding` and `proposerStanding`.

## 1. Counter-offers

### 1.1 Compensation and player counter-payment

- AI's original pending offer defines its chosen level `T_ai` and original
  compensation value `V_ai = offer.sweetenerValue`.
- Treaty level value = `getTreatyGoodwillTarget(treatyType)`
  (`peace 0`, `non_aggression 17`, `mutual_defense 40`, `alliance 62`,
  `ceasefire -25`, `trade 2.5`).
- For a counter treaty `T_p`:

```text
adjustedAiBudget = V_ai - |levelValue(T_p) - levelValue(T_ai)|
netAiCost = requestedValue - offeredValue
margin = adjustedAiBudget - netAiCost
```

- If `adjustedAiBudget >= 0`, AI may pay up to that net compensation to the
  player.
- If `adjustedAiBudget < 0`, the player must pay at least
  `-adjustedAiBudget` net compensation to the AI.
- Any treaty-level change lowers AI's budget by the absolute level target
  difference ("lower in both directions").

Counter input contains both:

- `sweeteners`: compensation requested **from the AI** by the player.
- `playerSweeteners`: compensation offered **by the player to the AI**.
- Player compensation supports credits, technologies, and planets using the
  same transfer and valuation rules as AI sweeteners.
- Excess offered compensation transfers as entered.

### 1.2 Counter acceptance probability

Use the same sigmoid shape and clamping as treaty acceptance:

```ts
counterOfferAcceptanceProbability(
  originalTreatyType,
  counterTreatyType,
  originalOfferValue,
  requestedValue,
  offeredValue
):
  budget = counterCompensationBudget(
    originalTreatyType,
    counterTreatyType,
    originalOfferValue
  )
  margin = round2(budget - (requestedValue - offeredValue))
  z = TREATY_SIGMOID_STEEPNESS * margin
  return clamp(1 / (1 + exp(-z)), 0.01, 0.99)

counterOfferAccepted(...):
  return Math.random() < counterOfferAcceptanceProbability(...)
```

- At `margin = 0` (meeting AI's reservation value exactly), acceptance
  probability is 50%, analogous to being at a treaty threshold.
- Better deals approach 99%; worse deals approach 1%.
- Asset validation remains a hard `400` error before the roll.

### 1.3 Shared helpers and types

`packages/shared/src/game/diplomacy.ts`:

- `counterCompensationBudget(offeredTreaty, counterTreaty, originalOfferValue)`
- `counterOfferAcceptanceProbability(...)`
- `counterOfferAccepted(...)`

`packages/shared/src/types/api.ts`:

- `PendingTreatyOffer`: add `playerAssets: ProposerAssets` (recipient/player's
  transferable credits, techs, and planets, valued with the AI recipient's
  income).
- `CounterTreatyOffer`: add `playerSweeteners: TreatySweeteners`.
- Document `sweeteners` as compensation requested from the AI.

### 1.4 Server

`packages/server/src/services/pendingTreatyOffers.ts`:

- `listPendingTreatyOffersForPlayer`: include
  `playerAssets = await listProposerAssets(playerId, record.proposerId)`.
- `counterPendingTreatyOffer`:
  - Normalize and validate `requested` against AI assets and `playerOffered`
    against player assets.
  - Compute `originalValue`, `requestedValue`, `offeredValue`, budget, margin,
    and acceptance probability.
  - Roll `counterOfferAccepted(...)`.
  - On rejection: mark `counterAttempted`, keep original offer, return a
    message including the acceptance probability, for example:
    `Counter-offer rejected (AI acceptance chance: 18%).`
  - On acceptance: call
    `applyTreatyAgreement(..., counterType, requested, playerOffered)`.

`packages/server/src/services/treatyNegotiation.ts`:

- Extend `applyTreatyAgreement` with an optional `recipientSweeteners`
  parameter (compensation from recipient to proposer).
- Validate both directions before the transaction.
- Apply both bundles inside the transaction via nested `applySweeteners`.

`packages/server/src/routes/resolveTreatyOffer.ts`:

- Parse `counter.playerSweeteners` (default empty sweeteners) and pass it to
  `counterPendingTreatyOffer`.

### 1.5 Client

`packages/client/src/lib/TreatyOfferModal.svelte`:

- Counter form has two compensation sections:
  - **Requested from AI**: credits/techs/planets from `offer.proposerAssets`.
  - **Your compensation**: credits/techs/planets from `offer.playerAssets`.
- Reset player compensation fields on `openCounter()`.
- Display:
  - `requestedValue`, `offeredValue`,
  - `adjustedAiBudget`,
  - `counterOfferAcceptanceProbability(...)` as `AI acceptance chance: X%`.
- Submit
  `{ treatyType, sweeteners: requestedFromAI, playerSweeteners: offeredByPlayer }`.

## 2. Colony ship credit value

### 2.1 Codegen

Extend `packages/shared/scripts/generate-constants.ts` to parse:

- `ship_hull_sizes` (`base_cost`, insertion order),
- `ship_components` (`production_cost`),
- `default_ship_designs` (find the `Colony Ship` design).

Emit:

```ts
export const COLONY_SHIP_PP_COST = 1800;
```

using the same FTL scaling as `computeShipCost` (large hull `400` + large FTL
`900` + colony base `500`). Handle inline test schemas without these tables
gracefully.

Also parse `planet_specials` and emit:

```ts
export const PLANET_SPECIAL_MULTIPLIERS: Record<string, number> = {
  // special -> bonus_factor, derived from planet_specials
};
```

Run `npm run codegen -w packages/shared` after editing codegen. Never hand-edit
generated constants.

### 2.2 Shared credit helpers

`packages/shared/src/game/credits.ts`:

- `ppToCredits(pp) = pp / SHIP_UPKEEP_CONFIG.CREDIT_TO_PP_RATIO`
  (`2 credits per PP`).
- `colonyShipCreditValue() = Math.ceil(COLONY_SHIP_PP_COST / CREDIT_TO_PP_RATIO)`
  -> `3600 credits`.
- Reuse `ppToCredits` in credit-cost helpers.

## 3. Planet asset value

```text
planetValue = round2(
  (standingDeltaFromCredits(colonyShipCreditValue(), recipientIncome)
   + 10 * population)
  * planetSpecialMultiplier
)
```

- The colony ship portion is the standing equivalent of a 3600-credit donation
  using the existing credit-gift formula
  `standingDeltaFromCredits(3600, recipientIncome)` (single-gift cap `+10`,
  returns `0` when income is `0`).
- Population value is `10 * population` (updating current `5 * population`).
- `planetSpecialMultiplier` is the product of `planet_specials.bonus_factor`
  for all comma-separated specials on the planet:
  - `none` = `1`;
  - unknown specials are ignored;
  - penalties are included (`poor 0.66`, `hostile 0.5`, etc.);
  - multiple specials multiply together (`rich,inspiring` = `2 * 2 = 4`).

Example values (income 100, recipient standing scale capped at +10 for credits):

| Planet            | Population | Special multiplier | Value              |
| ----------------- | ---------- | ------------------ | ------------------ |
| none              | 2          | 1                  | `10 + 20 = 30`     |
| rich              | 2          | 2                  | `30 * 2 = 60`      |
| rich,inspiring    | 2          | 4                  | `30 * 4 = 120`     |
| poor              | 2          | 0.66               | `30 * 0.66 = 19.8` |
| none, income 1000 | 2          | 1                  | `7.2 + 20 = 27.2`  |
| none, income 0    | 2          | 1                  | `20`               |

### 3.1 Shared helpers and types

`packages/shared/src/game/diplomacy.ts`:

- `getPlanetSpecialMultiplier(special?: string | null): number`.
- `planetCompensationValue(population, recipientIncome, special = 'none')`.

`packages/shared/src/types/ship.ts`:

- Add optional `planetSpecial?: string` to `GroundBattleResult`.

### 3.2 Call sites

`packages/server/src/services/treatyNegotiation.ts`:

- `listProposerAssets`:
  `planetCompensationValue(planet.population ?? 0, recipientIncome, planet.special)`.
- `applySweeteners`: same using `assets.recipientIncome` and `planet.special`.

`packages/server/src/services/nextTurn/diplomacy/standing.ts`:

- `battlePlanetLossExtra` uses
  `planetCompensationValue(battle.planetPopulation ?? 0, defenderIncome, battle.planetSpecial ?? 'none')`.
- Pass `creditIncomeByPlayer.get(defId) ?? 0` as defender income.

`packages/server/src/services/invasion.ts`:

- Populate `planetSpecial: planet.special` when creating `GroundBattleResult`.

Player counter-offer `playerAssets` and AI `proposerAssets` automatically use
the updated planet valuation through `listProposerAssets`.

## 4. Combat and surrender standing use credit donations

### 4.1 Combat as a negative credit donation

`combatStandingPenalty` in `packages/shared/src/game/diplomacy.ts` changes to
accept the player's credit income:

```ts
export function combatStandingPenalty(myPp: number, income: number): number {
  if (myPp === 0) return 0;
  const creditsLost = ppToCredits(myPp);
  return standingDeltaFromCredits(creditsLost, income);
}
```

Callers continue applying the result negatively:

```ts
-(penalty * warPenaltyMultiplier);
```

Effective combat standing change:

```text
standingDelta = -standingDeltaFromCredits(pp_lost / CREDIT_TO_PP_RATIO, playerIncome)
```

- Cap becomes the donation cap of `10` (instead of 25).
- The old minimum of `5` is removed; tiny losses can produce smaller penalties.
- If income is `0`, `standingDeltaFromCredits` returns `0` (same as credit
  gifts).

In `applyCombatPenalties` (`packages/server/src/services/nextTurn/diplomacy/standing.ts`):

```ts
const atkPenalty = combatStandingPenalty(atkPpLost, creditIncomeByPlayer.get(atkId) ?? 0);
const defPenalty =
  combatStandingPenalty(defPpLost, creditIncomeByPlayer.get(defId) ?? 0) +
  battlePlanetLossExtra(battle, defId, creditIncomeByPlayer.get(defId) ?? 0);

const warPenaltyMultiplier = treatyMap.get(treatyKey(atkId, defId)) === 'war' ? 0.5 : 1;

await DiplomaticStatesRepo.modifyStanding(atkId, defId, -(atkPenalty * warPenaltyMultiplier));
await DiplomaticStatesRepo.modifyStanding(defId, atkId, -(defPenalty * warPenaltyMultiplier));
```

Use each loser's own credit income because the modified row is that player's
standing toward the opponent (same owner-of-row convention as surrender gifts,
which use the capturer's income for the capturer's row).

### 4.2 Destroyed vs surrendered unarmed ships

- Destroyed unarmed ships (`destroyedUnarmedShips`) are counted in
  `computePlayerPpLost` as fixed `100 PP` per ship (existing behavior, not
  actual production cost). They continue through `combatStandingPenalty`, so
  they now get the negative-donation conversion automatically.
- Surrendered ships (`surrenderedShips`) are excluded from own loss PP in
  `computePlayerPpLost`. Instead, in `standing.ts`, convert total surrendered
  `ppCost` with `ppToCredits(totalPp)` and pass it through
  `standingDeltaFromCredits(..., capturerIncome)` as a positive gift.

Examples (destroyed unarmed ship, `100 PP` loss -> `200 credits`):

| Player income | Donation standing `min(10, credits/income*2)` | Penalty | At war (`* 0.5`) |
| ------------- | --------------------------------------------- | ------- | ---------------- |
| 50            | `8`                                           | `-8`    | `-4`             |
| 20            | `10` (capped)                                 | `-10`   | `-5`             |
| 100           | `4`                                           | `-4`    | `-2`             |
| 0             | `0`                                           | `0`     | `0`              |

Surrender gift example: `100 PP` surrendered -> `200 credits`; capturer income
`50` -> `standingDeltaFromCredits(200, 50) = 8` -> `+8` standing.

### 4.3 Standing conversion summary

- **Credit gift from A to B**: `+standingDeltaFromCredits(amount, B_income)`
- **Surrender gift**: `+standingDeltaFromCredits(ppToCredits(shipPpCost), capturer_income)`
- **Planet value**: `+standingDeltaFromCredits(3600, recipient_income) + 10*population`,
  then `* planetSpecialMultiplier`
- **Combat loss**: `-standingDeltaFromCredits(ppToCredits(pp_lost), loser_income)`
- **Planet loss**: same planet value formula using defender income and planet
  special, applied negatively

## 5. Tests and fixtures

### Shared

`packages/shared/src/game/__tests__/diplomacy.test.ts`:

- `colonyShipCreditValue() === 3600`.
- `getPlanetSpecialMultiplier`: none, rich, poor, hostile, `rich,inspiring`,
  unknown, whitespace.
- `planetCompensationValue` examples above.
- `combatStandingPenalty` income-based donation expectations:
  - `(100, 50) -> 8`, `(100, 20) -> 10`, `(50, 50) -> 4`,
  - `(0, 50) -> 0`, `(100, 0) -> 0`.
- Counter helpers:
  - budget calculation including peace -> NAP = `7 - 17 = -10`,
  - probability at margin `0` = `0.5`, positive/negative margins, clamps
    `[0.01, 0.99]`,
  - `counterOfferAccepted` with mocked `Math.random`.

`packages/shared/src/game/__tests__/credits.test.ts`:

- `ppToCredits`, `colonyShipCreditValue`, consistency with credit-cost helpers.

`packages/shared/scripts/__tests__/generate-constants.test.ts`:

- Colony ship PP cost derivation (`1800`) and planet special multiplier map
  from inline schema and real schema.

Ground battle fixtures in shared tests accept `planetSpecial` (default `'none'`).

### Server

`packages/server/src/__tests__/services.treaty-negotiation.integration.test.ts`:

- Planet value expectations use the new formula and actual recipient income.
- Add rich-special planet valuation test.
- Add both-direction `applyTreatyAgreement` sweetener transfer test.

`packages/server/src/__tests__/routes.resolve-treaty-offer.integration.test.ts`:

- Counter tests with mocked `Math.random`:
  - AI Peace offer with compensation; player counters NAP with required player
    compensation -> accepted when roll succeeds; both transfers occur.
  - Insufficient player compensation / failed roll -> `counter_rejected`,
    original offer remains, `counterAttempted` set, message includes chance.
  - Same-treaty counter lowering requested compensation.
  - Ceasefire counter requires player compensation under "lower in both
    directions".
  - Invalid/untransferable player compensation -> `400`.
- Update planet valuation assertions in offers.

`packages/server/src/__tests__/services.combat-standing.integration.test.ts`:

- Surrender gift: `100 PP` -> `200 credits` -> `+8` at income 50.
- Destroyed unarmed ship: `100 PP` -> `200 credits` -> `-8` at income 50;
  war-halved `-4`.
- Ground battle planet loss: verify `planetCompensationValue` with defender
  income and special.
- Empty income map yields `0` combat penalties.

`packages/server/src/__tests__/routes.diplomatic-state.integration.test.ts`:

- Update combat/surrender expectations affected by credit-donation conversion.

Ground battle helpers accept `planetSpecial` (default `'none'`).

### Client / E2E

- Add `playerAssets` to `PendingTreatyOffer` fixtures in
  `packages/client/src/stores/__tests__/gameStore.test.ts` and
  `packages/e2e/tests/ui-diplomacy-treaty.spec.ts`.
- Update E2E counter test to fill both requested-from-AI and player-offered
  compensation controls and assert `playerSweeteners` in the payload and
  acceptance-chance text.
- Update mocked planet `standingValue` fixtures where assertions depend on them.

## 6. Documentation

Update `docs/mechanics.md` and `docs/ai.md`:

- Counter-offer budget formula, net cost, player compensation, and sigmoid
  acceptance probability (50% at `margin = 0`, clamped 1%-99%).
- Planet value formula:
  `(standingDeltaFromCredits(colonyShipCreditValue(), recipientIncome) + 10 * population) * planetSpecialMultiplier`.
- Colony ship credit value = `ceil(default Colony Ship PP cost / credit_to_pp_ratio)` = `3600`.
- Planet special multiplier = product of `bonus_factor` from all specials on the
  planet.
- Combat standing uses negative credit-donation conversion:
  `-standingDeltaFromCredits(ppToCredits(pp_lost), ownIncome)`; cap `10`, no
  minimum, zero income -> `0`.
- Surrender gifts use ship credit equivalent.
- Planet loss penalty uses the same planet value formula with the defender's
  income and planet special.

## 7. Verification

- `npm run codegen -w packages/shared`
- `npm run build`
- `npm run test -w packages/shared`
- `npm run test -w packages/server`
- `npm run test -w packages/ai`
- `npm run test -w packages/client`
- `npm run lint`
- `npm run lint:md`
- `npm run e2e -- tests/ui-diplomacy-treaty.spec.ts`
