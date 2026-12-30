# AI opponents

Computer opponents can be controlled by either a deterministic heuristic
strategy or a reinforcement learning (RL) agent.

## How it works

When a human player ends their turn (`POST /api/next_turn`), the server
iterates over all other (AI) players. For each AI player it:

1. Builds an `AiGameState` — a fog-of-war-limited snapshot of everything the
   player can see (owned planets, explored planets, detected enemy ships,
   research state, ship designs, diplomacy)
2. Calls `AiStrategy.chooseActions(state)` to get a list of `AiAction[]`
3. Applies those actions to the database via the AI applier
4. Proceeds with planet simulation, ship production, movement, and combat

## Strategies

The strategy is selected by the `AI_STRATEGY` environment variable:

| Value                 | Strategy      | Description                                                                                                    |
| --------------------- | ------------- | -------------------------------------------------------------------------------------------------------------- |
| `heuristic` (default) | `@mooo/ai`    | Scoring-based deterministic AI — sees the fog-of-war-limited AI state, scores possible actions, picks the best |
| `rl`                  | `@mooo/ai-rl` | RL agent via HTTP — transformer model outputs planet slider allocations                                        |
| `mixed`               | both          | Even player IDs use the heuristic strategy, odd player IDs use the RL strategy                                 |

The RL server URL defaults to `http://localhost:8080` and can be overridden with
`AI_RL_URL`.

### Deterministic heuristic (`@mooo/ai`)

A pure TypeScript module with no server dependencies. Four independent
strategies run in sequence:

| Strategy  | Module                 | Controls                                                                                                       |
| --------- | ---------------------- | -------------------------------------------------------------------------------------------------------------- |
| Planet    | `planetStrategy.ts`    | Slider allocation per planet (grid-search optimizer, considers pollution, industry level, threats, game phase) |
| Research  | `researchStrategy.ts`  | Tech selection, allocation percentages, research focus                                                         |
| Ship      | `shipStrategy.ts`      | Custom ship designs, build queue, movement, colonization, land colonists                                       |
| Diplomacy | `diplomacyStrategy.ts` | Treaty offers/breaks, tribute, trade, and tech/credit sharing                                                  |

`combatEstimate.ts` provides invasion feasibility and threat-level estimates
used by the strategies. Invasion feasibility starts from a planet's actual
stored troops and defense, then projects one full turn where the defender puts
all remaining resources into defense while keeping enough ecology spending to
prevent pollution. That projection includes defense installation growth, troop
regeneration and the boosted troop cap from the shared turn simulation, plus
defender troop-attack tech bonuses. The scoring function is deterministic — no
randomness in the AI layer.

### RL agent (`@mooo/ai-rl`)

A Python/PyTorch model served over HTTP. It encodes the player's planets into a
transformer and decodes per-planet slider allocations (`setPlanetSliders`
actions) only. In `AI_STRATEGY=rl` mode the server applies those slider actions
as returned by the RL server — research, ship, and diplomacy actions are not
generated automatically. Use `AI_STRATEGY=mixed` to alternate heuristic and RL
players.

To enable:

```bash
# Start the RL inference server (default port 8080, override with AI_RL_PORT;
# optional checkpoint via RL_MODEL_CHECKPOINT)
cd packages/ai-rl && uv sync && uv run mooo-rl-serve

# Point the game server at the RL server
AI_STRATEGY=rl AI_RL_URL=http://localhost:8080 npm run dev -w packages/server
```

Train against the heuristic (training spawns its own game-server subprocesses on
ports starting at 4000, so no externally running server is required):

```bash
cd packages/ai-rl
uv run mooo-rl-train
```

Evaluate a checkpoint against the heuristic (requires a running game server,
default `GAME_SERVER_URL=http://localhost:3100`):

```bash
cd packages/ai-rl
uv run mooo-rl-eval --model models/<checkpoint>.pt --games 10
```

## Pluggable architecture

The server's `resolveStrategy()` function returns an `AiStrategy` instance.
The interface is:

```ts
interface AiStrategy {
  chooseActions(state: AiGameState): Promise<AiAction[]>;
}
```

New strategies can be added by implementing this interface and registering it
in the resolver.

## AI configuration

Heuristic AI behavior is tunable through a typed `AiConfig` defined in
`packages/ai/src/config.ts`. Defaults reproduce the original behavior, and
partial overrides are deep-merged over them.

Provide overrides via environment variables (no database change required):

- `AI_CONFIG` — inline JSON object
- `AI_CONFIG_FILE` — path to a JSON file
- `AI_DIFFICULTY` — `easy`, `medium`, `hard`, or `impossible`

The base difficulty for a player comes from the per-player selection stored in
the database (`players.ai_difficulty`, chosen in the web UI galaxy settings),
falling back to the `"difficulty"` field in the config file, then
`AI_DIFFICULTY`. Supported keys (all optional) are merged in precedence order
`difficulty` preset → `default` → `species` → `names` → `players`:

```json
{
  "difficulty": "hard",
  "default": { "economy": { "minResearchPct": 20 } },
  "species": { "Human": { "military": { "minWarships": 4 } } },
  "names": { "Player 2": { "diplomacy": { "treatyAggressiveness": 0.2 } } },
  "players": { "1": { "research": { "focusPriority": ["planetology", "defense", "propulsion"] } } }
}
```

### Configuration options

| Group       | Option                           | Default                                              | Description                                                                 |
| ----------- | -------------------------------- | ---------------------------------------------------- | --------------------------------------------------------------------------- |
| `economy`   | `industryPriority`               | `1`                                                  | Multiplier on industry slider scoring/boost                                 |
|             | `minResearchPct`                 | `20`                                                 | Minimum research slider percentage                                          |
|             | `inspiringMinResearchPct`        | `15`                                                 | Minimum research on inspiring planets                                       |
|             | `researchWeight`                 | `1`                                                  | Multiplier on research slider scoring                                       |
|             | `ecoGrowthWeight`                | `0.5`                                                | Eco weight on growing inspiring planets                                     |
|             | `ecoSteadyWeight`                | `0.2`                                                | Eco weight on near-max-pop inspiring planets                                |
|             | `defenseWeight`                  | `1`                                                  | Multiplier on defense slider scoring                                        |
|             | `shipWeightEarly`                | `2`                                                  | Ship slider weight before `earlyGameTurns`                                  |
|             | `shipWeightColonize`             | `4`                                                  | Ship slider weight when colonizable targets exist                           |
|             | `shipWeightMilitary`             | `3`                                                  | Ship slider weight after expansion, on contact, or while rearming           |
|             | `minMilitaryShipPct`             | `15`                                                 | Minimum ship slider percentage while rearming                               |
|             | `earlyGameTurns`                 | `15`                                                 | Turn cutoff for early ship weighting                                        |
|             | `expansionMinStarsForDefense`    | `3`                                                  | Skip defense sliders below this owned-star count                            |
|             | `pollutionEcoForcePct`           | `60`                                                 | Forced eco percentage under critical pollution                              |
| `research`  | `baseAllocation`                 | 17/17/17/16/16/17                                    | Base category allocation percentages                                        |
|             | `noColonizableAllocation`        | —                                                    | Allocation when no colonizable targets are reachable                        |
|             | `expansionColonizingAllocation`  | —                                                    | Allocation during expansion with colonizable targets                        |
|             | `expansionDefenseAllocation`     | `5`                                                  | Defense allocation during expansion                                         |
|             | `warDefenseMinAllocation`        | `30`                                                 | Minimum defense allocation after contact                                    |
|             | `propulsionRangeMinAllocation`   | `35`                                                 | Minimum propulsion allocation when range is limited                         |
|             | `planetologyHarshMinAllocation`  | `30`                                                 | Minimum planetology allocation when harsh planets exist                     |
|             | `sociologyContactAllocation`     | `100`                                                | Research allocation shifted to Sociology after first contact                |
|             | `focusPriority`                  | defense, planetology, propulsion                     | Ordered conditions for research focus                                       |
|             | `categoryPriority`               | order×5                                              | Additive per-category score bonus                                           |
|             | `rangeTechBonus`                 | `60`                                                 | Bonus for range tech when range is limited                                  |
|             | `ftlTechBonus`                   | `30`                                                 | Bonus for FTL speed tech when range is limited                              |
|             | `habitableTechBonus`             | `50`                                                 | Bonus for habitable-environment tech with harsh planets                     |
|             | `propulsionBonus`                | `15`                                                 | Flat propulsion bonus                                                       |
|             | `rangeStarFraction`              | `0.3`                                                | Reachable-star fraction below which range is limited                        |
|             | `costWeight`                     | `0.2`                                                | Weight of tech cost in scoring                                              |
|             | `levelRecencyWeight`             | `2`                                                  | Weight of lower tech levels in scoring                                      |
| `military`  | `maxQueueItems`                  | `3`                                                  | Max build queue items per star                                              |
|             | `requireMaxIndustry`             | `true`                                               | Wait for max industry before most ship builds                               |
|             | `minWarships`                    | `4`                                                  | Minimum desired warships                                                    |
|             | `warshipBuffer`                  | `2`                                                  | Extra warships over the strongest visible opponent target                   |
|             | `militaryRatioToOpponent`        | `1`                                                  | Desired ratio vs strongest visible opponent fleet (0 = count-based)         |
|             | `offensiveMilitaryRatio`         | `1`                                                  | Required own/visible-enemy ratio before going on offense                    |
|             | `weakerOpponentBonus`            | `100`                                                | Invasion score bonus against visibly weaker opponents                       |
|             | `warWarshipMultiplier`           | `1`                                                  | Warship target multiplier at war                                            |
|             | `minTroopShips`                  | `2`                                                  | Minimum troop transports                                                    |
|             | `warTroopShips`                  | `5`                                                  | Desired troop transports at war                                             |
|             | `warColonyShipCap`               | `2`                                                  | Colony ship cap at war                                                      |
|             | `colonyShipBuffer`               | `2`                                                  | Extra colony ships over known targets                                       |
|             | `minColonyShips`                 | `3`                                                  | Minimum colony ships while expanding                                        |
|             | `maxScouts`                      | `2`                                                  | Maximum active/queued scouts                                                |
|             | `scoutTurnLimit`                 | `10`                                                 | Legacy scout turn cutoff; replacement scouts continue while needed          |
|             | `aggression`                     | `1`                                                  | Multiplier on invasion desirability                                         |
|             | `invasionRiskAversion`           | `1`                                                  | Penalty multiplier for non-viable invasions                                 |
|             | `maxInvasionTargets`             | `0`                                                  | Max invasion targets assigned per turn (0 = unlimited)                      |
|             | `attackTradeHorizonTurns`        | `10`                                                 | Turns of lost trade income counted against an attack                        |
|             | `attackProfitMargin`             | `0.1`                                                | Required fractional net margin before approving an attack                   |
|             | `campaignAbandonHysteresisTurns` | `3`                                                  | Consecutive unwinnable turns before abandoning an active campaign           |
|             | `creditBuyEnabled`               | `true`                                               | Allow spending credits to instant-buy ships                                 |
|             | `creditBuyMinReserve`            | `200`                                                | Credits kept unspent for upkeep and diplomacy                               |
|             | `creditBuyMaxFraction`           | `0.5`                                                | Fraction of credits above the reserve spendable on ships per turn (0–1)     |
| `expansion` | `colonizePopWeight`              | `2`                                                  | Colonization score per max population                                       |
|             | `optimalEnvBonus`                | `50`                                                 | Bonus for optimal environment                                               |
|             | `specialBonus`                   | `10`                                                 | Bonus per planet special                                                    |
|             | `invadePopWeight`                | `3`                                                  | Invasion score per max population                                           |
|             | `invadePopulationWeight`         | `2`                                                  | Invasion score per current population                                       |
|             | `invadeDefensePenalty`           | `25`                                                 | Penalty per planetary defense point                                         |
|             | `warInvasionMultiplier`          | `1.5`                                                | Invasion score multiplier at war                                            |
|             | `attractiveColonizeScore`        | `20`                                                 | Minimum reachable colony score that keeps initial expansion active          |
|             | `requiredRangeTechLevel`         | `4`                                                  | Minimum propulsion level (Quantum Fuel Cells) before expansion can complete |
| `diplomacy` | `proposalStandingOffset`         | `5`                                                  | Offset making proposals harder                                              |
|             | `breakStandingOffset`            | `5`                                                  | Offset making breaks harder                                                 |
|             | `proposeProbabilityThreshold`    | `0.5`                                                | Minimum acceptance probability to propose                                   |
|             | `upgradeProbabilityThreshold`    | `0.6`                                                | Minimum acceptance probability to propose an upgrade                        |
|             | `tradeProbabilityThreshold`      | `0.6`                                                | Minimum acceptance probability to offer trade                               |
|             | `breakStandingDelta`             | `2`                                                  | Required standing drop before breaking (`delta < -N`)                       |
|             | `minTreatyDowngrade`             | `2`                                                  | Minimum treaty hierarchy drop before breaking                               |
|             | `treatyAggressiveness`           | `0`                                                  | Higher = harder to form treaties, easier to break                           |
|             | `postureFriendlyStanding`        | `0`                                                  | Standing at or above which the AI wants a friendly posture                  |
|             | `postureHostileStanding`         | `-30`                                                | Standing at or below which the AI wants a hostile posture                   |
|             | `postureHysteresisTurns`         | `3`                                                  | Consecutive turns a posture change must hold before taking effect           |
|             | `minWarTurns`                    | `8`                                                  | Minimum turns after war starts before seeking peace                         |
|             | `maxWarTurns`                    | `20`                                                 | War length after which the AI seeks peace regardless of standing            |
|             | `warPeaceStandingMargin`         | `10`                                                 | Extra standing above the ceasefire threshold needed to seek peace early     |
|             | `aiProposalCooldownTurns`        | `5`                                                  | Turns the AI waits after any proposal, including rejected ones              |
|             | `treatyChangeGraceTurns`         | `3`                                                  | Turns after a treaty change before the AI may change it again               |
|             | `treatyThresholdMultiplier`      | ceasefire 1.25, peace 1.5, NAG 1.5, MD 2, alliance 3 | Multipliers on required military advantage before attacking treaty partners |

### Difficulty presets

Named presets live in `packages/ai/src/difficulty.ts`:

- `easy` — inefficient economy/research, cautious expansion and diplomacy, low
  military production and aggression (`militaryRatioToOpponent: 0.8`,
  `minWarships: 2`, `warshipBuffer: 1`); credit buying keeps a large reserve
  (`creditBuyMinReserve: 500`, `creditBuyMaxFraction: 0.25`).
- `medium` — default AI behavior (identical to `DEFAULT_AI_CONFIG`:
  `militaryRatioToOpponent: 1`, `minWarships: 4`, `warshipBuffer: 2`).
- `hard` — stronger economy and research, expands and produces military before
  all industry is maxed, more aggressive offensive and treaty thresholds
  (`militaryRatioToOpponent: 1.3`, `minWarships: 5`, `warshipBuffer: 3`); spends
  more surplus credits on ships (`creditBuyMinReserve: 100`,
  `creditBuyMaxFraction: 0.75`).
- `impossible` — same military/diplomacy policy as `hard` with stronger
  economy, research, expansion, and invasion scoring (`minWarships: 6`); buys
  ships with nearly all surplus credits (`creditBuyMinReserve: 0`,
  `creditBuyMaxFraction: 1`).

In the web UI, open **Settings → Galaxy Settings** and choose **Player N
Control** for each player slot: `Human` or `AI Easy` / `AI Medium` / `AI Hard` /
`AI Impossible`. Only one player slot can be Human at a time; the `Human` option
is hidden for the other slots while one is selected. The selection is saved per
player on galaxy creation (`players.ai_difficulty`; `'human'` marks a
human-controlled slot) and takes precedence over server-level difficulty
settings. Without a UI selection, difficulty comes from
`AI_DIFFICULTY=hard npm run dev -w packages/server`, a `"difficulty"` field in
an `AI_CONFIG` / `AI_CONFIG_FILE` payload, or the trainer contestant
`"difficulty"` field. Per-player config-file overrides are still applied on top
of the preset.

Every player slot has an explicit control value: `human` or an AI difficulty.
AI slots are played automatically during `next_turn`, including the current
player when it is AI-controlled. When an API client omits `difficulties` during
galaxy creation, player 1 defaults to `human` and the remaining players default
to `medium`.

### Expansion completion and exploration

The server passes the AI's persisted `exploredStarIds` into `AiGameState`, so
empty or planetless star systems are still tracked as explored. Initial
expansion completes only when all three conditions hold:

1. The AI has researched the configured minimum range technology
   (`expansion.requiredRangeTechLevel`, default level 4 — **Quantum Fuel
   Cells**; higher propulsion levels also satisfy it).
2. No reachable unowned planet remains whose colonization score is at least
   `expansion.attractiveColonizeScore` (including colonies inside owned
   systems).
3. No reachable star is unexplored. Stars outside current ship range do not
   block completion, and if the AI has no scout design or way to build one,
   unexplored stars are treated as unavailable rather than deadlocking
   expansion forever.

Before the range technology is available, expansion cannot complete even when
no stars are currently reachable; propulsion/range research is prioritized.
Scout maintenance stays active while reachable unexplored stars exist: the AI
builds replacement scouts up to `maxScouts` (not blocked by `needsExpansion` or
`scoutTurnLimit`) and counts only actual unarmed FTL scouts, including queued
and in-transit ships. Colony ships, colony pods, and troop transports never
count as scouts.

### First-contact Sociology research

AI players keep Sociology at 0% allocation before encountering another player.
First contact is detected through diplomatic contact state, explored
opponent-owned planets, or detected/spotted enemy ships. On the first contact
turn while Diplomatic Protocols (Sociology level 1) is not yet researched, the
AI switches all research to Sociology level 1 (`sociologyContactAllocation`,
default 100%) and returns to normal allocation once it completes.

### Offensive fleet matching

After expansion completes, on hostile contact, or while under attack, the AI
opens offensive production. Its warship target matches the strongest visible
opponent's offensive fleet (the player and all visible AIs):

```text
strongest = max visible opponent armed fleet (detected armed ships = 1,
            spotted ships = 0.5, static defenses excluded)
enemyTarget = ceil(strongest * militaryRatioToOpponent)
desiredWarships = max(minWarships,
  ceil((enemyTarget + warshipBuffer) * (atWar ? warWarshipMultiplier : 1)))
```

Owned capacity counts every owned armed ship (including transit) and every
queued item whose design carries a weapon. Static planetary defenses are
excluded from offensive fleet matching but still counted in attack and treaty
threshold estimates (`offensiveMilitaryRatio`).

AI warship designs always use the highest-attack researched weapon component.
When a newly researched weapon outclasses the AI's existing warships, the AI
creates a new design using the smallest hull that fits the weapon and fills the
remaining slots with it; production waits for the new design instead of
building the obsolete loadout. AI-created design names are unique across the
galaxy (case-insensitive), falling back to numeric suffixes such as
`AI Fighter 2` when a name is already taken.

Set `offensiveMilitaryRatio` higher to require a larger military edge before
attacking. Opponents with no visible military are always considered weaker.

During initial expansion the AI avoids proactive warships and wars unless
hostile contact or an under-attack state unlocks offense; a known weaker
opponent alone does not. Once offense is unlocked, the AI:

- Treats planets of visibly weaker opponents as valid invasion targets even if
  a local defender is present, and gives them `weakerOpponentBonus`.
- Sends warships toward detected and spotted enemy ships, and toward planets of
  opponents it can attack.
- Sends surplus warships to search the nearest reachable unexplored star when
  no target is known after expansion, and never lets armed ships fall into
  scout movement.

Troop transports are dispatched using invasion target score adjusted by
distance, respect `maxInvasionTargets`, avoid duplicate targets, and obey all
treaty checks. Feasibility estimates use the planet's real defenders projected
through one all-defense turn (with anti-pollution eco) rather than the old
population × troop-factor approximation. After expansion completes the AI
builds at least `minTroopShips` even before a target is known.

The default industry gate waits for all owned planets to max industry before
military builds, but it is bypassed once initial expansion is complete or
hostile contact occurs. After expansion, military ships, troops, search
scouts, then marginal colony builds are queued in that priority order.
`colonizeUrgent` slider reactions use reachable attractive targets only;
military production receives `shipWeightMilitary`, a `shipResources` focus
unless defense threat is higher, and `minMilitaryShipPct` while the fleet is
below its target.

### Credit buying

When `creditBuyEnabled` is true, the AI spends surplus credits above
`creditBuyMinReserve`, capped at `creditBuyMaxFraction` of the surplus per turn,
to complete ships immediately using the same credit-acceleration mechanic as
human players (`allocateCredits`). It prioritizes ships already in its build
queues, then newly planned builds, and ranks warships and troop transports
ahead of colony ships and scouts. A ship bought while queuing is enqueued and
fully paid for in the same turn, so it completes during that turn's ship
production phase. Bought ships still require the normal colony population or
troop availability before completion.

Active treaties above war (ceasefire, peace, NAP, mutual defense, alliance) do
not forbid attacking outright — they raise the required military advantage
threshold via `treatyThresholdMultiplier`. If the AI's visible military still
exceeds the raised threshold and it has a visible target, it emits
`breakTreaty` before any offensive actions that turn, then attacks. Below the
threshold it avoids targeting or moving against that treaty partner.

### Diplomacy and war declarations

- Each AI keeps a persistent, directional posture toward every contacted
  opponent: `neutral`, `friendly`, `hostile`, `war`, or `seeking_peace`
  (`ai_diplomatic_intents`). Posture changes require several consecutive turns
  (`postureHysteresisTurns`), so small standing swings do not flip treaties.
- `friendly` requires sustained positive standing; `hostile` requires sustained
  low standing **and** a military advantage. Neutral AIs do not negotiate, and
  hostile AIs do not propose treaties — their break/war actions come from the
  offensive planner.
- The AI never proposes war through the standing-threshold diplomacy path.
  When hostile with a visible military advantage it emits an `offerTreaty` with
  `treatyType: 'war'` before offensive ship actions. If a non-combat treaty is
  in the way, `breakTreaty` is emitted first, then the war declaration. Only
  hostile/war opponents are targeted; neutral and friendly contacts are ignored
  even when militarily weaker.
- Peace is deliberate: an AI cannot seek peace before `minWarTurns`, and
  `seeking_peace` itself must settle under hysteresis. It then offers `peace`
  when feasible, falling back to `ceasefire`. After any treaty change the AI
  waits `treatyChangeGraceTurns` before changing it again.
- Every AI proposal, including a rejected one, sets an
  `aiProposalCooldownTurns` cooldown. Standing-improving actions do not lift
  proposal cooldowns.
- Treaty proposals only choose transitions allowed from the current treaty state
  (`canOfferTreaty`); AI proposals skip `peace`/`ceasefire` unless already at
  war or in a ceasefire.
- War declarations now lower standing in both directions, so the aggressor and
  target share a hostile baseline instead of the aggressor immediately seeking
  peace with a still-friendly target.
- All offers to a human-controlled slot (`ai_difficulty === 'human'`) pause the
  turn: war declarations appear as an informational dialog (acknowledge only),
  while non-war offers show compensation and allow accept, decline, or one
  counter-offer. Offers to AI-controlled slots resolve automatically in-turn
  using the AI acceptance rules.
- AI offers attach a sweetener bundle based on the standing gap to the desired
  treaty threshold (for peace, the gap to neutral recovery from either side's
  standing): credits first, then a minimal-overpay technology set, then
  lowest-value eligible planets. The AI state includes `sweetenerCapacity` (total
  transferable standing value) and `underAttack`; upgrades can bridge one tier
  with sweeteners.
- Player counter-offers use the AI's chosen offer as the baseline: adjusted AI
  compensation budget is `original_offer_value - |target(counter) - target(offered)|`,
  and acceptance uses the treaty-acceptance sigmoid on the net compensation
  margin (`adjusted_budget - (requested - offered)`), with the player able to
  offer credits, technologies, and planets in return.
- AI-to-AI offers use the same sweetener valuation and apply the same
  treaty/attack-cancellation/goodwill effects, but acceptance is deterministic:
  the offer is accepted exactly when effective standing
  (`standing + sweetener value`) meets the treaty threshold. This keeps AI
  diplomacy reproducible and avoids rerolling the same decision each turn.
  Offers to the human player keep the normal probabilistic acceptance rules.
- When the human player initiates a treaty proposal, it may include player
  compensation and uses probabilistic acceptance on
  `clampStanding(standing + sweetener value)`. A rejected non-war player offer
  gets an AI counter-offer targeting
  `treaty_counter_target_probability` (default `0.95`): the same treaty with
  additional compensation when affordable, otherwise the highest valid lower
  treaty tier that can reach the target, or a decline with the maximum
  achievable chance. Accepting an AI counter-offer is deterministic and
  requires the offered package to meet the 95% target.
- After the player accepts a combat-blocking AI offer, the AI receives
  `treatyLocked: true` in its diplomatic state while the 5-turn goodwill ramp
  runs. Locked opponents are skipped by diplomacy proposals and treaty breaks
  and cannot be targeted offensively (`canAttackOpponent` returns false). A
  player attack that breaks the treaty clears the lock.

### Attack cost-benefit analysis

Before declaring an offensive war, breaking a treaty, invading a planet, or
building extra troop transports, the AI evaluates a campaign against each
known opponent in standing-equivalent points:

- **Gain:** `planetCompensationValue(population, aiIncome, planetSpecial)` for
  every selected known enemy planet. Planets of the same star system are
  evaluated together so the space battle and orbital defense are counted once.
- **Troops:** use `estimateMinimumInvasionTroops` (deterministic ground combat
  estimator) after projecting defender troops/defense with
  `projectPlanetDefenseAfterTurn`. Troop losses are valued using the default
  **non-FTL** `Troop Transport` design from `default_ship_designs` (hull +
  `troop_pod` cost per carried troop), not an interstellar variant, because the
  FTL hull is reusable.
- **Ships:** simulate the attack fleet against visible defenders and planetary
  defenses with `estimateSpaceBattleLosses` (deterministic
  `resolveLocationCombatWithDefense`). Lost own ships are valued with
  `computeShipCost` and converted to standing-equivalent cost.
- **Trade:** if trade is active with the target, add the trade-break standing
  penalty and current trade income from that partner × `attackTradeHorizonTurns`
  (default 10), converted to standing-equivalent value.
- **Diplomatic transition:** add the existing treaty-break penalty, trade-break
  penalty, and the attacker-side war-declaration standing penalty. The
  defender's standing loss from losing a planet (`battlePlanetLossExtra`) is
  deliberately excluded; otherwise conquest could never pay for itself.

A campaign is approved only when total gain exceeds
`totalCost × (1 + attackProfitMargin)`. Profitable systems are selected first,
reusing surviving ships for subsequent systems so one fleet is not counted
against multiple targets. Without an approved campaign the AI does not declare
offensive war, break a treaty to attack, invade, or queue transports beyond its
baseline reserve. Wars declared because the AI is already under attack remain
defensive exceptions.

Fog-of-war applies: only explored/known planets and detected enemy ships are
modeled. Spotted ships without component details are not included.

### Campaign persistence and execution

Approved offensive campaigns are persisted in `ai_attack_campaigns`. The
initial target planets are a fixed snapshot of the decision that justified the
war; campaign profitability is not re-evaluated after declaration.

- Each AI turn reconciles active campaigns: captured targets are removed, peace
  or opponent elimination clears the campaign, and the remaining targets stay
  fixed until captured or abandoned.
- Movement prioritizes campaign target systems for warships and assigns enough
  loaded troop transports to each planet to cover its required troop count.
  Multiple ships may be assigned to one planet. FTL transports handle
  cross-system targets; non-FTL transports are used only in their own system.
- Building separates interstellar troop transports from regular non-FTL troop
  transports. Empty FTL troop hulls are reusable and are reloaded from regular
  transports via the `transferTroops` AI action.
- If the first initial target is captured while the campaign is still winning,
  the AI may append new profitable, feasible targets (`origin: 'expansion'`).
  Expansion must pass the same gain-versus-cost margin and must not make the
  remaining campaign unwinnable.
- Each turn the AI also computes a can-win estimate for the fixed targets:
  deterministic space battles against visible defenders and planetary defense,
  ground assault feasibility, and a comparison of the opponent's visible fleet
  versus the AI's available fleet. Profitability is not part of this check.
- If the campaign is unwinnable for `campaignAbandonHysteresisTurns` consecutive
  turns, it is marked `abandoned` and all campaign movement/build/transfer
  orders stop. A winning estimate resets the counter. Abandonment does not
  automatically make peace, and the AI does not immediately start another
  offensive campaign against the same opponent during the same war.

- Trainer runs track `warsDeclared`, `treatiesFormed`, `treatiesBroken`, and
  `failedActions` per contestant; the CLI summary prints `Wars`, `Treaties`,
  and `Broken` totals. Full counts are also in the results JSON.

## Trainer mode

The trainer pits AI configurations against each other in headless all-AI games
and saves replay snapshots that can be loaded in the client (Settings → Load
Replay) for inspection.

```bash
npm run trainer -w packages/server -- --configs trainer-config.json
```

Example config file:

```json
{
  "contestants": [
    { "name": "easy", "difficulty": "easy" },
    { "name": "medium", "difficulty": "medium" },
    { "name": "hard", "difficulty": "hard" },
    { "name": "impossible", "difficulty": "impossible" },
    {
      "name": "militarist",
      "difficulty": "hard",
      "config": { "military": { "militaryRatioToOpponent": 1.5, "warWarshipMultiplier": 1.5 } }
    }
  ]
}
```

Options:

- `--games <n>` — number of games (default `1`)
- `--turns <n>` — maximum turns per game (default `200`)
- `--players <n>` — players per game (default: number of contestants)
- `--stars <n>` — stars per galaxy (default `50`)
- `--age <age>` — `young`, `average`, or `old`
- `--avg-planets <n>` — average planets per star (default `5`)
- `--out <file>` — results JSON path (default `trainer-results.json`)
- `--replay-dir <dir>` — replay snapshot directory (default `trainer-replays`)
- `--no-replay` — skip replay snapshots
- `--seed <n>` — deterministic RNG seed for reproducible games
- `--keep-db <file>` — preserve the final SQLite database for direct serving

Contestant assignments rotate across player slots between games. The output
includes per-game results, win counts, win rates, average final metrics
(population, GDP, planets, star systems, ships, warships, techs), and
diplomacy event counts (wars declared, treaties formed/broken, failed actions).
