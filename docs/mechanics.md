# Game Mechanics

## Galaxy modes

- **Standard** — each player starts with one homeworld, 2 Scouts, 1 Colony Ship,
  and research set to level 1 in every category.
- **Combat Arena** — a single-star arena with pre-loaded combat and troop fleets.
- **Advanced Empire** — enabled from the Advanced Empire checkbox in Galaxy
  Settings. Every player starts with:
  - 5 medium terran planets across 3 closely clustered starting systems
    (2, 2, and 1 planets). Three planets have no special, one is ultra-rich, and
    one is inspiring. All five start with full population and industry. The
    starting systems also receive normal random planets as additional unowned
    worlds. Each player's three systems form a randomized, irregular close
    cluster, and each system's star type is randomly selected from yellow,
    orange, and white. The inspiring planet starts with the maximum remaining
    slider allocation in research, while every other advanced planet puts the
    maximum remaining allocation into ship production; all five retain the
    minimum ecology allocation needed to avoid pollution.
  - All research categories completed through level 3, with every tech effect
    applied and level 4 selected as the next research target.
  - 3 Scouts, 1 Colony Ship, and 1 Advanced Cruiser at the homeworld. The
    Advanced Cruiser is a large-hull design equipped with four plasma weapons,
    two improved armor components, and a deflector shield.

## Planet resource allocation

Each planet has five resource sliders that must sum to exactly 100%:

| Slider            | ID                  | Purpose                                                |
| ----------------- | ------------------- | ------------------------------------------------------ |
| **Ships**         | `shipResources`     | Production points for ship construction queue          |
| **Defense**       | `defenseResources`  | Accumulates planetary defense installations            |
| **Industry**      | `industryResources` | Accumulates infrastructure, which increases GDP        |
| **Economy (ECO)** | `ecoResources`      | Cleans pollution, grows population, fuels terraforming |
| **Research**      | `researchResources` | Generates research points                              |

### Focus system

One slider is designated as the **focus** (marked with *). The focus acts as a
dump valve — when you adjust any non-focus slider, the focus absorbs the
difference to maintain the 100% total. When you drag the focus slider directly,
the change is distributed equally among the other unlocked sliders.

A planet also has an **empire focus** — the default target when auto-switching
occurs. Some stars can override this with a **system focus**.

### Locked sliders

Any slider can be **locked**, freezing its value. Locked sliders are excluded
from the focus-distribution calculation. Changing the focus when sliders are
locked caps the focus at 100 minus the locked sum.

### AI governors

After researching Sociology level 6, players can assign an AI governor to a
planet, an entire star system, or their empire. Effective assignments resolve
planet → system → empire; explicit `none` disables inheritance. Governor
allocations are calculated live from the current planet state for the UI,
warnings, and read-only game state, and are recomputed before each turn so
they always match what would happen if a player had moved the sliders
manually. Assignments also persist the resulting sliders immediately, and
removing a governor freezes the allocation that was in effect as the new
manual sliders:

- **Ship**: during industry ramp-up below 80% population, balances the ecology
  and industry sliders to maximize the next-turn GDP projection (using the same
  next-turn simulation shown in the planet panel), never allocating below the
  pollution-safe ecology minimum. At or above 80% population it allocates only
  the pollution-safe ecology minimum, leaving the rest for base population
  growth. Industry is capped at the amount needed to finish max industry that
  turn, with any remainder immediately allocated to ships. Once max industry is
  reached, it switches to minimum ecology plus ship production.
- **Defense**: uses the same ramp-up ecology rules as Ship. Industry is capped
  at the amount needed to finish max industry and defense is capped at the
  remaining amount needed to reach its configured planetary-defense target;
  any remainder goes to ships. Defense targets are inherited from the scope
  that supplies the governor (planet, system, or empire).
- **Research**: 100% ecology while population is at or below 60% of max
  population, then minimum ecology plus research.
- **Terraforming**: the only governor that may spend excess ecology on
  terraforming. During industry ramp-up it uses the GDP-optimal ecology/industry
  split, capping industry to the amount needed to finish max industry and
  routing the remainder to ecology. Once max industry is reached, it switches
  to 100% ecology until the next environment is reached, repeats for each
  available environment level, and finally behaves as the Ship governor.

With no governor, sliders remain manually controlled. Owned planets in the
side panel and planets modal always show the active effective governor or a
muted **No governor** label next to the planet name, and clicking that label
opens the planet governor menu. The system and empire focus dropdowns combine manual resource focus
choices with the governor choices; selecting a manual focus clears the governor
at that scope, while system-level inheritance and explicit no-governor states
remain available.

When AI governors are researched for the first time, a one-time tutorial shows
an explanation modal followed by tooltips on the planet, system, and empire
governor choosers. Local storage is the single source of truth: completion
writes `true`, and starting a new game writes `false` so the tutorial can appear
again on the next unlock.
Focus and governor choosers use a consistent blue accent in all states.

### Auto-switch focus

At end of turn, the planet automatically switches focus when the current focus
goal is met:

- Focus = Industry and max industry reached → switches to effective focus (system or empire focus)
- Focus = ECO and pollution cleaned and terraforming done (or not possible) → switches to effective focus
- Effective max pop critically low due to pollution → force-switches to ECO

### Eco overflow and waste drain

When population is at 95%+ capacity, pollution is clean, and no terraforming is
possible, excess ECO beyond the minimum needed is automatically drained to the
planet's production focus.

## Planet stats

Planet stats are computed on demand at response-assembly time by
`calculatePlanetStats()` — never stored in the database. Key stats:

| Stat                | Formula                                                        |
| ------------------- | -------------------------------------------------------------- |
| **Max GDP**         | `population × 10 + industry`                                   |
| **Clean eco cost**  | `industry × waste × waste_cost`                                |
| **Max industry**    | `population × industry_per_capita`                             |
| **Current GDP**     | `population × 10 + industry × (1 - pollution / (2 × max_pop))` |
| **Defense output**  | `defenseResources / 100 × current_gdp / defense_cost`          |
| **Ship PP output**  | `shipResources / 100 × current_gdp`                            |
| **Research output** | `researchResources / 100 × current_gdp / research_cost`        |
| **ECO output**      | `ecoResources / 100 × current_gdp`                             |

Player species stats and tech bonuses multiply into these calculations. Multiply
tech effects are derived from the player's researched techs and applied exactly
once per calculation; they are not persisted into base player columns. Planet
special bonuses (derived from `planet_specials` row) add bonuses to GDP,
research, defense, and ship production.

All stats are affected by pollution — a polluted planet produces less GDP, and
its effective maximum population is reduced by `pollution / 10`.

## Population growth

Population follows a logistic growth curve. Each turn:

```text
new_pop = pop + pop × bonus_pop_growth × (effective_max_pop - pop) / effective_max_pop
```

where `effective_max_pop = max_pop - pollution / 10` (minimum 0.1).

The `bonus_pop_growth` stat comes from the player's species and tech bonuses.
If the planet runs an eco surplus after cleaning pollution, additional population
may be produced at the effective `additional_pop_cost` GDP per person (including
multiply tech bonuses).

When `effective_max_pop` drops below the generated minimum population
(extreme pollution), the planet's sliders are forced to 100% ECO to enable
recovery.

## Terraforming

Terraforming improves a planet's environment one step at a time along the
ordered progression from worst to best (defined in `planet_environments`
table, ordered by `terraform_order`).

### Requirements

- Player's `terraform_level` (from researched techs) must be sufficient. Higher
  terraform levels let you terraform harsher environments:

| Level | Worst terraformable           |
| ----- | ----------------------------- |
| 1     | Minimal+                      |
| 2     | Barren+                       |
| 3     | Tundra+                       |
| 4     | Dead+                         |
| 5     | Inferno+                      |
| 6     | Toxic+                        |
| 7     | Radiated+                     |
| 8     | All (including terran → gaia) |

- Population must be at least 80% of `max_pop` (`TERRAFORM_POP_THRESHOLD`).
- The planet's current environment must not be gaia.

### Cost

Each advancement costs `terraform_base_cost + (terraform_count × terraform_step_cost)`
in ECO surplus GDP (configured in `game_config` table, defaults: 200 + 200N), where
`terraform_count` tracks how many times THIS planet has been terraformed. Cost
increases for repeated terraforming of the same planet.

### Activation

When the planet runs an ECO surplus (after cleaning pollution), the surplus is
directed to terraforming if population is above the 80% threshold, terraforming
is possible, and the planet is manually controlled or has the Terraforming
governor. Other governor types cannot spend ecology on terraforming. Progress
accumulates across turns. When progress
reaches the cost, the environment advances one step. Overflow progress carries
forward. Advancing to gaia from terran requires terraform level 8.

## Colonization

A planet is colonizable if:

- It is owned by no one
- Its environment tier is **safe** (always colonizable), OR the player has
  researched the colony tech that unlocks that environment tier
- The player has a colony ship at the star with colony pods

Colony pods are carried in the `colony_pod` ship component. Landing colonists
transfers the pods' population to the planet and establishes ownership.

Completing a colony base or a ship carrying colonists deducts its population
cost from the player's planets in the system. The produced portion is shared
in proportion to their ship production at completion, while the portion bought
with credits is shared equally. Troop ships follow the same rule for troops.
Any unpaid share is redistributed to planets with the required resource; if no
planet is producing ships at completion, the cost is shared equally.

Each planet keeps a reserve of `COLONY_PRODUCTION_MIN_POP` (0.1) population:
usable population is `max(0, population - 0.1)` per planet, and population
deduction never reduces a planet below the reserve. If a pop-consuming design
reaches full production cost while available population is insufficient, its
production is held until enough population is available; the held ship's
excess production points flow to the next queue item.

If an armed player is blockading the star, colonization is blocked.

## Technology and research

### Categories

There are six research categories: `industry`, `research`, `defense`,
`planetology`, `propulsion`, and `sociology`. The player allocates their
research effort across these categories with a 100% total slider (same mechanics
as planet sliders). Each category has a current tech the player is researching.

Sociology unlocks diplomacy and governors:

- Level 1 enables the player to initiate peaceful diplomatic actions. The
  recipient does not need Sociology, and war/combat are never gated by it.
- Levels 3, 5, 7, 9, and 11 reduce positive treaty thresholds by factors
  0.9, 0.8, 0.7, 0.6, and 0.5. Negative and zero thresholds are unchanged.
- Levels 2, 4, 6, 8, and 10 increase trade revenue by factors 1.2, 1.4, 1.6,
  1.8, and 2.0. The higher factor of either trade partner applies to both.
- Level 6 enables AI governors.

AI players keep Sociology at 0% allocation until they encounter another
player, then immediately rush Sociology level 1 at the configured first-contact
allocation (100% by default before resuming normal research).

### Tech tree

Techs form a directed acyclic graph via the `tech_prerequisites` table. A tech
is **researchable** when all its prerequisites have been researched. The player
can see techs up to 2 levels ahead of their researched frontier.

### Completion

Research progress accumulates each turn based on the planet's research output
× the category's allocation percentage. Each turn, the game checks if the tech
is complete using a **logistic sigmoid** centered at the minimum tech cost
at that level (not the sum of all tech costs):

```text
P = 1 / (1 + exp(-k × (progress - cost)))
  where k = 4 / (cost × sigmaFraction)
```

At progress == cost, P = 50%. A smaller `sigmaFraction` (species stat) means a
sharper curve with less variance. Each turn, an RNG check against P determines
completion. Techs can complete early (lucky roll) or slightly past cost.

**Note**: Multiple techs may exist at the same research level. All techs at a
level complete together when the minimum cost threshold is met. The cost
threshold is the cheapest tech at that level, not the sum of all tech costs.

### Tech effects

When a tech completes, its effect is applied:

| Operation  | Target column     | Effect                                                                                        |
| ---------- | ----------------- | --------------------------------------------------------------------------------------------- |
| `set`      | any player column | Sets the column to `target_value`                                                             |
| `append`   | JSON array column | Appends `target_value` to the existing array                                                  |
| `multiply` | any player column | Multiplies the column by `target_value` once (derived from researched techs; never persisted) |
| `unmask`   | —                 | Unlocks visibility of new techs                                                               |

Some tech effect strings contain placeholder tokens (`{{range}}`, `{{speed}}`,
etc.) that are resolved to human-readable kpc values when displayed.

### Ship component techs

Defense research unlocks ship components through level 10:

- **Weapons**: Missile Systems (L2), Plasma Weapons (L3), Particle Weapons
  (L5), Tachyon Weapons (L7), Antimatter Weapons (L9).
- **Armor**: Improved Armor (L1), Advanced Armor (L4), Reinforced Armor (L6),
  Quantum Armor (L8), Dark Matter Armor (L10). Each armor component adds
  `hp_bonus` to ship HP.
- **Shields**: Deflector Shields (L1), Barrier Shields (L4), Phase Shields
  (L7), Quantum Shields (L10). Each ship may install only one shield
  component; shield components do not stack. Its `shield` level reduces the
  damage of every incoming shot by that amount (`max(0, shot − shield)`).
  At equal research levels, the best weapon's per-shot attack is always at
  least twice the shield level. Damage absorbed by shields does not count as
  damage dealt in battle reports.

Weapons and armor component techs progress every level; shield techs appear at
milestone levels 1, 4, 7, and 10. A component is usable in ship designs only
after its unlocking tech has been researched.

## Ship production

### Build queue

Each star system has a ship production queue powered by the `shipResources`
slider output from all planets at that star. Each turn:

1. Total available PP is computed (sum of `shipResources / 100 × GDP` per planet)
2. Emergency funding consumes PP first to cover credit shortfalls (2 PP per credit)
3. Trade goods items consume remaining PP to generate credits
4. Remaining PP is applied to the build queue in position order

### Ship construction

When PP is applied to a queue item, it accumulates as `production_points_invested`.
When the invested points meet or exceed the ship's total cost (hull + component
costs), the ship is complete and added to the fleet. Excess PP overflows to the
next item in the queue.

### Repeat items

A **repeat** is a special queue marker. When the item before a repeat completes,
a new copy of that item is spawned before the repeat. Surplus PP from the
completed item carries into the spawn, so excess is not wasted. Multiple ships
can be completed in one turn if PP is sufficient (inline completions).

### Credit acceleration

Credits can be spent to instantly add production points to a queue item at a
2:1 credit-to-PP ratio (`POST /api/allocate_credits`). This works beyond
production — you can pre-buy ships entirely with credits. AI opponents use the
same mechanic: they spend surplus credits above a configurable reserve to
accelerate queued ships or buy newly planned ships immediately (see
[AI opponents](ai.md)).

### Ship repair

Damaged ships at a star system can be repaired using available production
points. Each ship regains HP equal to the remaining PP (capped at `max_hp`).

### Trade goods

A trade goods item in the build queue continuously converts available PP into
credits at a rate of 2 PP per credit per turn. Trade goods never "complete" —
they persist indefinitely, generating credits each turn. Only one trade goods
per star system is typically effective.

### Credit generation & ship upkeep

Each turn, a player's credits flow is calculated:

**Income:**

1. **GDP income**: `sum(planet current_gdp × credits_per_gdp × tech_bonus)` across
   all owned planets
2. **Trade goods**: Generated as described above (PP → credits)

#### Expense — ship upkeep

Every ship costs credits each turn: `5% of production cost × location multiplier`

| Location          | Multiplier    |
| ----------------- | ------------- |
| Own star system   | 0.5×          |
| In transit        | 1×            |
| Enemy star system | 2×            |
| Blockading        | additional 2× |

Ships far from home with active blockades cost up to 4× (40% of production cost
per turn), creating strong strategic incentives to keep fleets close to home.

#### Shortfall resolution

If upkeep exceeds income, the deficit is covered by **emergency funding** —
automatically converting available PP into credits at 2:1 ratio. This reduces
PP available for ship production. If emergency funding still falls short, the
player's excess GDP is auto-converted to cover the remaining gap.

### Scrapping ships

A ship can be scrapped for 20% of its production cost in credits
(`POST /api/scrap_ship`). This provides a way to recover value from stranded or
obsolete ships.

## Ship movement

### Intra-system

Moving between a star and a planet (or between planets) within the same star
system takes exactly one turn. Ships at a planet must move to the star before
starting FTL transit.

### FTL transit

Ships can jump between stars using their FTL drive. Travel time depends on
distance and the player's `ftl_speed` (species property, modifiable by tech):

```text
progressPerTurn = ftl_speed / distance(origin, destination)
```

When `transit_progress` reaches 1.0, the ship arrives at its destination star.
FTL speed is measured in map units (0–1 space) per turn. When a ship passes through
a warp field disruptor zone, its speed is capped inside the zone and travel time
is integrated along the path instead of using a single constant speed.

### Warp field disruptor

The **Warp Field Disruptor** technology unlocks at defense level 7. Any planet
with at least 1 defense installation owned by a player with this technology
slows dangerous ships in FTL transit within 0.025 map units of its star down to
0.0125 map units per turn.

A ship is dangerous unless its owner has at least a non-aggression pact with the
field owner (`non_aggression`, `mutual_defense`, or `alliance`). Lower treaties
and the absence of a treaty do not protect a ship. The slowdown applies to any
transit path through the field (including flybys and departures) and is
integrated so high-speed ships cannot tunnel through a zone in one turn. Since
the final 0.025 map units inside the radius are crossed at 0.0125 per turn, a
straight approach to the defended star is delayed by two turns.

The **Deep Warp Bubble** technology unlocks at propulsion level 8. It negates warp
field disruptors for ships in FTL transit that are only passing through or
departing a hostile field. A Deep Warp Bubble ship is still slowed when its
destination is the hostile system projecting the field. While a Deep Warp Bubble
ship is under the effect of an active field (that is, heading into the defended
system), it cannot be redirected; redirecting outside the field radius or while
protected by a NAP+ treaty remains allowed.

Ships affected by a warp field disruptor and ships protected by an active Deep
Warp Bubble while passing through a field are marked on the galaxy map with
status rings, in the transit list with status badges, and in the ship detail
modal. A blocked redirect is also indicated by a disabled Redirect button with
an explanatory tooltip.

### Redirecting

A ship in transit can be redirected to a new destination. The ship's current
interpolated position becomes the new origin, so travel time is recalculated
from the redirect point — not the original departure star.

Redirecting a fleet directs all of its ships. Redirecting an individual ship
removes it from its fleet and redirects only that ship; the same applies when
moving an individual ship out of a fleet at a star.

### Reachable stars

A star is reachable from a player's empire if its distance to the nearest owned
star system is within the player's FTL range. Stars at enemy-blockaded systems
cannot be used as departure points.

### Infinite range

Researching the infinite range tech gives ships unlimited FTL range.

## Ship combat

### Encounter resolution

When ships from opposing players occupy the same star system, combat resolves
automatically each turn between owner pairs allowed by treaties and explicit
attack target orders (see [Attack target selection](#attack-target-selection)).
Combat resolves as a series of rounds (up to 20):

Each round:

1. Ships flagged `is_retreating` exit combat before the round (if not destroyed)
2. Each weapon component on a ship fires one shot, rolling its own damage:
   `shot = floor(attack × random(0.5, 1.5))`
3. Each fleet focuses fire on opposing ships ordered by descending
   `attack / effective time-to-kill`, where time-to-kill accounts for the
   target's shield against the firing fleet's shots. Ships that can be
   destroyed quickly and deal high damage are eliminated first; targets the
   fleet cannot hurt are deprioritized. All shots concentrate on the priority
   target until its HP reaches 0, then move to the next target. Excess damage
   from a single shot that destroys a ship does not spill over.
4. Each shot's damage is reduced by the target ship's shield level (sum of its
   shield components): `hpLoss = max(0, shot − shield)`. Shields recover every
   round and do not deplete. Battle reports list actual hull damage dealt
   separately from damage absorbed by shields; overkill damage is excluded.
5. Ships with HP ≤ 0 are destroyed

Combat continues until one side is eliminated or both sides retreat.

### Planetary defense in space combat

A planet's defense installations participate in space combat at their star. Each
whole unit of defense is represented by its own defense ship equivalent to one
battleship (huge hull with standard combat components), using the owner's best
researched weapon, armor, and shield components. A fractional remainder below 1
is represented by one ship with that fraction of a battleship's HP, attack, and
shield. Each defense ship is targeted and destroyed individually; its weapon
batteries fire one shot per reference battleship weapon slot (scaled by its
strength fraction), each reduced by the target's shield. Because shields are
per-ship, each defense ship's shield is at most a single shield component, so
equal-tier weapons always penetrate. Destroyed defense ships remove their full
defense contribution, while damaged ships reduce defense proportionally to
their remaining HP.

Planetary defense installations are **defend-only by default**: they do not
initiate combat against ships in their star system and only fight back when
attacked. The Ship Panel **Attack** button can explicitly authorize them to
attack selected opponents for one turn (see
[Attack target selection](#attack-target-selection)).

### Armed vs unarmed encounters

When an armed fleet encounters an unarmed fleet, no combat rounds occur.
Instead, each unarmed ship independently rolls a surrender check:

```text
surrenderChance = owner.surrender_chance × armedFleetOwner.xeno_friendliness
```

Ships that surrender switch ownership. Ships that fail are destroyed. The armed
fleet takes no damage. This is particularly relevant for colony ships and troop
transports without weapons.

Diplomatically, an encounter between armed and unarmed ships is never treated
as an attack by either side. A surrendered ship is treated as a monetary gift
equal to its full production cost (hull plus components): the capturer's
standing toward the surrendering owner increases using the credit-gift formula
against the capturer's income. The surrendering owner receives no loss penalty
for that ship. Destroyed unarmed ships still count as own losses for their
owner.

### Surrender and xeno-friendliness

Species traits `surrender_chance` (0–1) and `xeno_friendliness` (0–1, capped)
control capture behavior. A high `surrender_chance` with high
`xeno_friendliness` from opponents means more ships are captured intact rather
than destroyed in combat.

### Retreating

Ships with `is_retreating` flagged exit the current round of combat, preserving
their remaining HP. Retreated ships survive the engagement but remain at the
star system (damaged).

### Peace-treaty enforcement

When a **ceasefire**, **peace**, **non-aggression pact**, mutual defense pact, or
alliance is active between two players, automatic combat is suppressed — ships
and planetary defense installations (PD) from opposing players will not engage
each other, and invasions are blocked. This happens both at the turn level and at
the API level. Trade agreements are independent and do not suppress combat.

**Hostile actions require explicit authorization.** When a player attempts:

- Moving or redirecting armed ships to a star system where other players are present
- Intercepting a NAG+ partner's ship in transit
- Sending troop pods to orbit a NAG+ partner's planet (invasion)

...the server requires an explicit attack-target selection (or, for
intercept/invasion, `ignore_treaty: true`). For armed movement, the server
returns a `409` conflict carrying
`{ target_star_id, present_owner_ids, protected_owner_ids }` when no order is
configured yet. The client opens the target-selection dialog, sends the chosen
`target_owner_ids` (an empty array means "attack no one"), and only NAP+
treaties with selected owners are **automatically broken** with the standard
standing penalty applied. Unselected owners keep their treaties and are spared
for that engagement. Legacy `ignore_treaty: true` on `move_ship` still breaks
all NAP+ pacts with present owners.

**Fleet deployments default to non-attacking.** Setting a deployment target
does not require choosing attack targets and never breaks a treaty by itself.
Unless `target_owner_ids` is explicitly selected when the deployment is created,
auto-deployed ships carry an engage-nobody order (`''`) and will not initiate
combat; queueing or repeating an armed FTL ship also uses that stored default
rather than returning a `409`. Only explicitly selected owners are attacked and
have their treaties broken.

### Attack target selection

A ship can carry a one-turn attack order in its `attack_targets` column:

- `NULL` — unrestricted (default; fights every treaty-allowed opponent)
- `''` — explicitly engage nobody
- CSV of player IDs — only engage those owners (and other owners implicitly
  targeting this ship)

Planetary defense also supports a per-owner one-turn attack order stored in
`stars.pd_attack_targets`. Without an order, PD is defend-only and will not
initiate combat. Selecting targets with the Ship Panel **Attack** button
authorizes PD at that star to engage only the selected owners for that turn;
the order is cleared after combat resolves. An explicit star-level defend-only
order overrides PD attack authorization.

Whenever a battle-capable action could encounter opponents (moving or
redirecting armed ships, setting a deployment target, queueing/repeating an
armed FTL ship, the Ship Panel **Attack** button, interception, and invasion),
the client opens a target-selection dialog. The dialog lists the opponent
owners and updates live as choices change: selecting a NAP+ partner shows the
specific treaty that would be broken and its standing penalty, while selecting
a non-treaty player not at war warns that relations will be damaged. The
default selection includes non-protected opponents and excludes NAP+ partners.
The player can always choose **no one** (empty `target_owner_ids` /
`opponent_ids`) or cancel; for interception and invasion, deselecting the
single target disables confirmation. Only selected players are attacked and
have their treaties broken; unselected players are spared for that engagement,
even if the attacker is at war with them or their ships are aggressive.

The Ship Panel's **Attack** button calls
`POST /api/set_attack_targets` with `{ currentPlayer, star_id, opponent_ids }`.
Orders are cleared for stationary ships and planetary defense after the next
turn's combat resolves; ships still in transit keep their orders until arrival.

Deployment targets store a persistent per-system order in
`stars.deployment_attack_targets` (same encoding as `ship.attack_targets`).
`POST /api/set_deployment_target` and
`POST /api/change_all_deployment_targets` accept `target_owner_ids` and persist
that order; setting or changing a target does not itself break a treaty. When
`target_owner_ids` is omitted or empty, the stored order is `''` (engage
nobody). Legacy `NULL` orders are treated as `''` for deployments.
Queueing/repeating an armed FTL ship uses the stored order (defaulting to
engage-nobody when unset) and only breaks treaties for selected owners.
Completed auto-deployed ships copy the stored order into their
`attack_targets` (`''` by default). An explicit order that excludes a protected
partner dispatches safely, while an order that still targets a re-signed
protected partner holds the ship back. The same rule applies to ships produced
by repeat queues.

Unarmed ships (e.g. Scout without weapons) can move freely into a NAG+ partner's
star system without breaking the pact; they do not choose attack targets.
Allocating resources to planetary defense is passive by default, so it does not
open a target dialog; PD only participates when the star system is attacked. The
Ship Panel **Attack** button can explicitly opt PD into attacking selected
opponents for that turn.

**UI behavior**: When any opponent's ships or planets are present at the same
star system, the Ship Panel shows an "Attack" button (when the player has armed
ships or planetary defense there). Clicking it opens the target dialog;
confirming sets attack orders for ships and planetary defense via
`POST /api/set_attack_targets`, breaks selected NAP+ treaties, and deactivates
defend-only mode, allowing combat to resolve on the next turn. Issuing an attack
order against a planet's owner also
authorizes preparing an invasion of that planet while the defender's combat
ships are still present: space combat resolves first, and ground combat only
proceeds if the defenders are eliminated.

## Blockades

A player establishes a blockade at a star by moving an armed ship to the star
and activating the blockade via `POST /api/toggle_blockade`. The ship must have
at least one weapon with attack > 0 and set `is_blockading = true`.

**Effects on opponents:**

- Opponent ships at the blockaded star cannot start FTL transit out of the system
- Opponents cannot colonize planets at the star
- Intra-system movement (star ↔ planet) is unaffected
- Invasion (landing troops) is also blocked

**Ending a blockade**: The blockade ends automatically when all blockading ships
leave or are destroyed. The blockading player can also deactivate it manually.

**Upkeep cost**: Blockading ships incur a 2× multiplier on their upkeep cost,
making prolonged blockades expensive.

## FTL interception

Armed ships with FTL drive can intercept enemy ships in transit, provided the
player has researched the interception tech.

**Requirements**:

- The interceptor must have `ftl_drive` and at least one weapon
- The target ship must be in FTL transit
- The interceptor must be within **detection range** of the target's transit
  position

When resolved, the interceptor jumps to the target's position, the target is
forced out of transit, and combat is resolved as a single engagement.

## Invasion and ground combat

Conquering enemy planets requires a multi-step process:

1. **Space combat**: Eliminate or bypass enemy ships and planetary defenses
   at the target star.
2. **Troop deployment**: Send ships carrying `troop_pod` components to the
   enemy planet orbit via `POST /api/land_troops`.
3. **Ground combat**: Automatically resolved each turn when attacking ships
   with troop pods share a planet orbit with an enemy-owned planet.

While an opponent still has armed ships at the star or target planet,
`land_troops` is rejected unless the attacker has an explicit attack order
targeting that ship owner from ships in that star system (for example via
the Ship Panel **Attack** button). Ships belonging to the attacker, allies, or
other treaty partners that suppress combat (NAP+, peace, ceasefire) do not
block invasion. The UI hides the **Invade** button for the same condition. When
landing is allowed, space combat resolves first during the turn advance; if
opponent ships survive, ground combat is skipped.

### Troop pods

The `troop_pod` component carries troops aboard a ship. A ship's troop capacity
equals the number of `troop_pod` components in its design; its loaded troop
count is tracked per ship (`ships.troops`, 0 = empty).

### Planet troops

Each planet's troop count regenerates each turn. Regeneration is boosted by the
defense slider:

```text
multiplier = 1 + 3 × (defenseResources / 100)     # range: 1x to 4x
troopCap = population × troop_factor × multiplier
troopRegen = population × troop_regeneration × multiplier
newTroops = min(troopCap, oldTroops + troopRegen)
```

The `troop_factor` and `troop_regeneration` are species stats.

### Ground combat resolution

When attacking ships with troop pods arrive at an enemy planet orbit, ground
combat resolves during the turn advance:

- **Combat power** = `troops × troop_attack` (for both sides)
- **Defender advantage**: 1.25× multiplier to defender's combat power
- **Defense installations**: The planet's defense value adds flat defensive power
- Combat resolves in rounds (up to 15) until one side runs out of troops
- Each round, both sides lose troops proportional to the opponent's combat power

### Combat outcome

- **Attacker wins**: Planet ownership transfers to the attacker. Population
  becomes the attacker's surviving troops. Defense installations are destroyed
  (set to 0). Attacker ships lose their troops: interstellar troop ships
  (designs with `ftl_drive` + `troop_pod`) survive as empty hulls (0 troops)
  and return to star level in the same system, while regular in-system troop
  transports (no `ftl_drive`) are consumed.
- **Defender wins**: Attacker ships lose their troops the same way (interstellar
  troop ships become empty and return to star level; regular transports are
  consumed). Defender's troops are reduced to surviving count. Planet ownership
  and defense remain intact.

### Loading troops onto transports

An empty interstellar troop ship can be loaded with troops from loaded regular
in-system troop transports (troop pods without an `ftl_drive`) located in the
same star system via `POST /api/transfer_troops` (the **Load Troops** ship
action). Troops are transferred until the
interstellar ship reaches its design capacity; donor transports drained to 0
troops are consumed. Empty ships can still move, but cannot invade.
The **Load All Troops** action fills eligible ships at star level, including
ships in fleets, using available transports at the star or orbiting its planets.

Only loaded troop ships orbiting an enemy planet (about to invade next turn)
remain at planet orbit. After combat and orphan cleanup, all other
planet-orbiting ships return to star level in the same system.

### Invasion and blockades

If the attacker's player is blockaded at the target star by an opponent,
invasion cannot proceed. The blockading ships remain in orbit without resolving
ground combat. A blockade maintained only by allied or other non-opponent ships
does not block invasion.

### Ground weapons research

The `ground` research category improves the player's `troop_attack` multiplier,
making troops more effective in combat.

## Fleet management

### Fleets

Ships can be organized into named fleets for grouping and easy reference. The
game auto-generates fleet names using Greek alphabet: "Fleet Alpha", "Fleet
Beta", etc. After "Fleet Omega", numeric names wrap in ("Fleet 1", "Fleet 2").

### Fleet operations

| Operation   | Endpoint                      | Description                            |
| ----------- | ----------------------------- | -------------------------------------- |
| **Combine** | `POST /api/combine_ships`     | Create a new fleet from selected ships |
| **Assign**  | `POST /api/assign_to_fleet`   | Add ships to an existing fleet         |
| **Remove**  | `POST /api/remove_from_fleet` | Remove a single ship from its fleet    |
| **Merge**   | `POST /api/merge_fleets`      | Merge one fleet into another           |
| **Rename**  | `POST /api/fleet_rename`      | Rename a fleet                         |
| **Disband** | `POST /api/disband_fleet`     | Disband a fleet, freeing all ships     |

All fleet operations update the `fleet_id` on ships. Ships not in a fleet have
`fleet_id = null`.

### Movement from fleets

All ships in a fleet share the same movement orders. When a fleet moves, all
component ships move together.

## Visibility and fog of war

A player's visibility into the galaxy is limited by detection ranges:

| Source        | Range                      | Effect                                             |
| ------------- | -------------------------- | -------------------------------------------------- |
| Owned planets | `detection_range`          | **Detected**: full ship detail visible             |
| Owned ships   | `ship_detection_range`     | **Detected**: full ship detail visible             |
| Owned planets | `2 × detection_range`      | **Spotted**: limited info (position + design name) |
| Owned ships   | `2 × ship_detection_range` | **Spotted**: limited info                          |

A player always sees their own ships in full detail. Enemy ships outside both
detection and spotting ranges are completely invisible.

For in-transit ships, the interpolated position on the map determines
visibility. Ships at planets are positioned at their parent star's coordinates.

Planet detection upgrades are available at defense levels 1–8, scaling to
4 turns of warning against same-level FTL speed (0.1, 0.2, 0.3, 0.4, 0.5, 0.6,
0.8, 1.6 map units). At level 8 the range reaches 1.6, covering the entire
galaxy, so there are no further planet detection upgrades. Ship detection
upgrades are available at defense levels 1–9 (0.02, 0.04, 0.06, 0.1, 0.17,
0.25, 0.4, 0.8, 1.6): less than one turn of warning before level 4, one turn at
level 4, two turns at level 7, and galaxy-wide coverage at level 9.

## Defense installations

Defense installations accumulate each turn based on the `defenseResources`
slider and the planet's GDP:

```text
defense += (defenseResources / 100) × current_gdp / defense_cost
```

Defense installations persist across turns (they do not decay). They participate
in space combat at the planet's star (equivalent to battleship-fraction units).
In ground combat, defense value adds flat defensive power to the planet's defenders.

### Defense regeneration

After a combat, defense installations that survive are reduced proportionally to
their remaining combat HP. Destroyed defense installations are set to 0 and
regenerate over subsequent turns through normal defense production.

## Resource waste detection

The game detects wasted resources to warn the player:

- **Wasted GDP**: GDP not absorbed by any slider allocation (all sliders at
  minimum with no productive use)
- **Wasted PP**: Ships production points generating but no queue items to apply
  to (or trade goods consuming all available PP)
- **Wasted research**: Research output generating but no current tech selected

Warnings are surfaced in the client UI to help the player optimize allocations.
Planet allocation warnings are omitted for governor-controlled planets because
governors manage those sliders; ship queue and research warnings still apply.

## Diplomacy

Diplomatic relations between players are tracked by a **standing score** in the
range [-100, 100], rounded to two decimal places. The derived diplomatic state
follows these thresholds:

| Standing range | State |
| -------------- | ----- |
| >= 0           | Peace |
| -30 to -1      | Alert |
| < -30          | War   |

Peaceful diplomatic actions (normal treaties, trade agreements, gifts, tribute,
and technology sharing/trading) can only be initiated by a player who has
researched Sociology level 1 (`Diplomatic Protocols`). Incoming offers may be
viewed and answered by any player. War declarations and combat are unrestricted.

The initiating player's `treaty_threshold_factor` from Sociology scales only
positive treaty acceptance thresholds. For example, at factor 0.5 the alliance
threshold drops from 50 to 25 while peace remains at -7. The effective threshold
is used consistently for acceptance, standing deficits, goodwill targets, and
counter-offer budgets.

### Actions that affect standing

| Action                     | Effect                                                                                                            |
| -------------------------- | ----------------------------------------------------------------------------------------------------------------- |
| Gift: credits              | Positive: `min(10, round2(amount / opponent_income * 2))`                                                         |
| Gift: technology           | Positive: based on tech cost and opponent research level                                                          |
| Gift: planet               | Positive: `planetCompensationValue(population, max_pop, recipient_income, special)`                               |
| Trade technology           | Positive or zero: based on offer vs required cost                                                                 |
| Trade agreement            | +2.5 on formation; ongoing trade income improves standing like a credit gift                                      |
| Joint research agreement   | +3.5 on formation; ongoing bonus research improves standing at the tech-gift rate per RP                          |
| Combat (own losses)        | Negative: `-standingDeltaFromCredits(pp_lost / 0.5, own_income)` (destroyed ships only)                           |
| Unarmed ship surrenders    | Positive gift to capturer: credit-gift formula using ship credit equivalent (`ppCost / 0.5`)                      |
| Planet loss                | Additional negative for defender: `planetCompensationValue(population, max_pop, defender_income, planet_special)` |
| Joint attack (third party) | Positive: +3 per real combat battle against common enemy (not surrender encounters)                               |
| Passive decay              | Standing drifts toward 0 by 1% per turn                                                                           |

Combat outcomes never grant a positive attacker-loss bonus: losing an attack
does not increase the defender's standing. Unarmed ships never count as
attackers, and surrender encounters do not trigger joint-attack bonuses.

### Gifts

The diplomacy offer card defaults to **Gift (no treaty)**. A gift immediately
transfers any combination of credits, technologies, and/or planets to the
opponent without forming a treaty, rolling acceptance, or creating a counter
offer. Gifts use the same asset valuation, transfer rules, and standing gains
as treaty sweeteners; an empty gift is rejected. Gifting requires Diplomatic
Protocols (Sociology level 1).

### Tribute

A tribute agreement is a multi-turn diplomatic pact where one player pays
credits each turn to another.

**Offering tribute:**

- From the diplomacy offer card, select Tribute and set a per-turn credit amount and duration (1-10 turns).
- Amount per turn is capped at 100% of your net credits income (planet credit generation minus ship upkeep).
- You must have enough credits for the full tribute (`amount × duration`).
- Cannot offer tribute while at war (standing < -30 with the opponent).
- Only one tribute may exist per player pair at a time (neither direction).

**Credit transfer:**

- The full `amount × duration` is deducted from the payer's balance immediately.
- The first `amount` is transferred to the recipient immediately.
- Subsequent payments of `amount` per turn are processed during `nextTurn`.

**Standing gain:**

- The standing delta is computed as if the total tribute amount (`amount × duration`)
  were a single credit gift: `standingDeltaFromCredits(amount_per_turn * duration, opponent_income)`.
- 30% of the standing delta is applied immediately on agreement creation.
- 70% is spread evenly over the duration turns, with any rounding remainder
  applied on the last turn.

**Breaking a tribute:**

- The payer can break the agreement early via the diplomacy modal.
- Penalty: standing drops by `2 ×` the total standing gained so far from the tribute.
- No remaining credits are refunded.

**Expiry:**

- When all turns have elapsed, the agreement expires automatically.

### Trade agreements

A trade agreement has a 50% acceptance probability at 0 standing and improves
both partners' standing by 2.5 when established. Trade agreements coexist with
other treaties except war; declaring war ends trade. Each planet contributes
its species' base trade share of normal credit income (50% by default), halved for each turn of FTL travel to the
nearest planet of its trade partner. Travel time uses the faster partner's
researched FTL speed, the higher Sociology trade factor of either partner
applies, and each planet's trade revenue is at least 2.5% of its normal income. Trade revenue is paid to both partners each turn and improves
the recipient's standing toward the other partner using the credit-gift formula.
Breaking a trade agreement costs the breaking player 5 standing, including when
declaring war ends the agreement.

### Joint research agreements

A joint research agreement is an independent agreement analogous to trade. It
has a 50% acceptance probability at 5 standing (`joint_research` in
`treaty_config`), grants both partners +3.5 standing when signed, coexists with
trade and other non-war treaties, and ends if either player declares war.

Each owned planet receives bonus research equal to its normal research output
multiplied by the agreement factor: 75% base, halved for each turn of FTL
travel to the nearest planet of the partner, with a minimum of 5%. Travel time
uses the faster partner's researched FTL speed, and the higher Sociology joint
research factor of either partner applies (`Joint Research I–V`, up to 2.0x).
The bonus is based on the planet's fully effective research output (including
the global research tech multiplier) and is added to research points and
category progress in the same turn.

The bonus research a player receives also improves their standing toward the
partner. The conversion uses the same standing value per research point as a
technology gift: `min(10, round2(2 × bonusRP / recipientMeanNextLevelCost))`
per turn. Both partners earn standing from the bonus they receive. The research
modal shows base output, joint-research bonus, and total generated RP; the
diplomacy modal shows both sides' generated RP, both sides' trade income, and
the total credits generated by each trade agreement. Breaking joint research
costs the breaking player 5 standing.

### AI treaty offers, sweeteners, and goodwill

All AI treaty proposals to a human-controlled player (`ai_difficulty ===
'human'`) pause next-turn processing and open a dialog. Offers to AI-controlled
slots are resolved automatically in-turn using the same AI acceptance,
sweetener, and treaty-effect rules, without a dialog:

- **War declarations** are informational only. The dialog has a single
  **Acknowledge** button; there is no option to decline, counter, or prevent
  hostilities. Acknowledging applies the war declaration and resumes the turn.
  Declaring war lowers both players' standing toward each other, and an AI will
  not seek peace until its war commitment has elapsed.
- Offensive AI wars, treaty breaks, invasions, and extra troop-transport builds
  require an approved cost-benefit campaign: diplomatic planet value must exceed
  projected ship losses, troop losses, lost trade income over 10 turns, and
  diplomatic transition penalties. Standing loss caused by the defender losing a
  planet is not charged against the campaign. Wars against an attacker that is
  already attacking the AI are exempt.
- Approved offensive campaigns persist their initial target planets. The AI
  pursues those targets across turns, allocates multiple troop transports as
  needed, uses FTL transports for cross-system attacks, and reloads reusable
  FTL hulls from regular transports. It may append new targets after capturing
  the first target while still winning, and abandons the campaign after
  sustained can-win failure (`campaignAbandonHysteresisTurns`, default 3).
- **Non-war offers** show the proposed treaty, any compensation, and the
  consequences of acceptance. The player can accept, decline, or make one
  counter-offer.

Peace and ceasefire, like NAP and higher treaties, stop hostilities. Accepting
any combat-blocking AI offer (`ceasefire`, `peace`, `non_aggression`,
`mutual_defense`, `alliance`) removes the proposing AI from all of the player's
ship `attack_targets` and star `deployment_attack_targets` and forms the treaty.
Accepting `trade` keeps the normal immediate formation bonus and does not stop
combat.

**Sweeteners.** AI offers may include credits, technologies, and/or planets.
For most treaties the bundle is sized from the standing gap
`max(0, treaty_threshold - recipient_standing_to_proposer)`. Peace offers also
cover the gap from whichever side's standing is lower up to the peace recovery
target (`0`), so an AI that damaged relations by declaring war offers
compensation toward neutral standing:

- credits are valued with the normal credit-gift formula (single-gift cap +10);
- technologies are valued with the technology-share standing formula;
- a planet is worth
  `(standingDeltaFromCredits(colonyShipCreditValue(), recipient_income) + 10 × (population + 0.2 × max(0, max_pop - population))) × planet_special_multiplier`
  standing (the same planet-loss standing penalty as a successful invasion).
  `colonyShipCreditValue()` is `3600` credits (the credit equivalent of the
  default Colony Ship design). `planet_special_multiplier` is the product of
  `planet_specials.bonus_factor` for every special on the planet (`none` = 1;
  penalties such as poor `0.66` and hostile `0.5` apply).
- The giver keeps its homeworld and at least one planet. Transferring a planet
  changes ownership, resets defense/troops, and clears the old owner's build
  queue on that planet.

**Counter-offers.** A player counter changes the treaty type and can request
compensation from the AI as well as offer compensation to the AI (credits,
technologies, and planets, using the same valuation and transfer rules). The AI
uses its original offer as its baseline: the adjusted AI compensation budget is
`original_offer_value - |target(counter_treaty) - target(offered_treaty)|`, so
any treaty-level change lowers AI's budget by the absolute difference. Net AI
cost is `requested_value - offered_value`. Counter acceptance is probabilistic
using the same sigmoid shape as treaty acceptance:
`probability = clamp(1 / (1 + exp(-k × (adjusted_budget - net_ai_cost))), 0.01, 0.99)`
(at zero margin the chance is 50%). Each offer allows one counter attempt; on
rejection the original offer remains available. The same sweetener rules,
valuation, and treaty effects apply to AI-vs-AI offers, which resolve
automatically without a dialog. AI-vs-AI acceptance is deterministic (accepted
when effective standing meets the treaty threshold); human-facing offers keep
the probabilistic acceptance roll.

**Player-initiated offers and AI counter-offers.** The diplomacy modal uses a
single offer card with a dropdown for Gift (default, no treaty), Tribute, Trade
Technology (when tradeable technology exists), and treaty types. When the
player proposes a treaty, they may attach compensation using the same
credits/technologies/planets valuation and transfer rules. The acceptance roll
uses effective standing `clampStanding(standing + sweetener_value)` with the
player's Sociology treaty threshold factor; on acceptance the compensation is
transferred with the treaty.

If a non-war player offer is rejected, the AI first rolls whether to make a
counter-offer at all. The counter-offer probability uses the same sigmoid and
threshold factor as treaty acceptance, with the threshold lowered by
`treaty_counter_offer_threshold_offset` (default `2.124`): an offer at the 50%
acceptance threshold has a ~95% chance of receiving a counter-offer, and an
offer that is offset below the threshold has a 50% chance. The chance is clamped
to 1–99%, so counter-offers are never automatic.

When the roll succeeds, the AI responds with a counter-offer sized for a 95%
acceptance chance (`treaty_counter_target_probability`). It prefers the
requested treaty and extends the player's existing offer with the cheapest
additional assets until the target chance is met. If the player's available
assets cannot reach the target for that treaty even if everything is offered,
the AI counters with the highest valid lower treaty tier that can reach the
target; the counter includes the total compensation required for the counter
treaty. If no valid treaty tier can reach the target, the AI declines.

Taking an AI counter-offer re-validates the assets and the 95% target chance,
then applies the treaty deterministically (100% acceptance). The negotiated
terms include the counter treaty type, the required total compensation, and the
additional assets to add to the player's original offer.

**Breaking agreements.** `POST /api/break_treaty` requires an explicit
`treatyType` for the agreement being broken (the active diplomatic treaty,
`trade`, or `joint_research`). Breaking either independent agreement leaves the
treaty and the other independent agreement intact, and breaking the diplomatic
treaty preserves active independent agreements.

For accepted combat-blocking AI offers, the standing gap to
`acceptance_threshold + formation_bonus` (for example `30 + 10 = 40` for mutual
defense, and `-7 + 7 = 0` for peace) is measured in both directions at
acceptance and distributed over `treaty_goodwill_turns` (5) turns. Each turn
adds that ramp's scheduled share on top of the current standing, independent of
any other standing changes (gifts, later treaties, trade, combat, decay) during
those turns. While that ramp is active the AI is locked:
it cannot break, upgrade, or propose treaties with that player, and will not
attack them. The lock ends when the ramp finishes; it also ends early if the
treaty is broken or violated by an attack.

## Victory conditions

The game ends when one of two victory conditions is met:

**Conquest** — When a player is the last one with planets. All other players are eliminated (0 planets), the remaining player wins by conquest.

**Diplomacy** — When a surviving player holds an `alliance` treaty with every other surviving player, they win by diplomacy. Eliminated players (with 0 planets) do not require an alliance.

If only one player survives, they win by conquest, unless they hold alliances with every other player, in which case diplomacy victory takes priority.
