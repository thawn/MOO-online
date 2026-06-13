# Game Mechanics

## Invasion and ground combat

Conquering enemy planets requires a multi-step process:

  1. **Space combat**: Eliminate or bypass enemy ships at the target star.
  2. **Troop deployment**: Send ships carrying `troop_pod` components to the enemy star.
  3. **Ground combat**: Automatically resolved each turn when attacking ships with
     troop pods share a location with an enemy-owned planet.

### Troop pods

The `troop_pod` component (2 slots, 40 cost) carries 1 troop per pod on the ship.
Each ship can carry multiple troop pods. Ships must have an `ftl_drive` to travel
between stars.

A ship's total troop count equals the number of `troop_pod` components in its
design.

### Planet troops

Each planet's troop count is computed each turn as:

```
troops = population * player.troop_factor
```

The `troop_factor` is a per-player species stat (default 0.5). The `troop_attack`
stat (default 1.0) modifies combat effectiveness.

### Ground combat resolution

When attacking ships with troop pods arrive at an enemy planet, combat resolves
automatically during the turn advance:

  - **Combat power** = troops * attack_stat (for both attacker and defender)
  - **Defender advantage**: The defender gets a 1.25x multiplier to combat power
    (home-field advantage).
  - **Defense installations**: The planet's `defense` value adds flat defensive value
    to the defender's combat power.
  - Combat resolves in rounds (up to 15) until one side runs out of troops.
  - Each round, both sides lose troops proportional to the opponent's combat power.

### Combat outcome

  - **Attacker wins**: Planet ownership transfers to the attacker. Population becomes
    the attacker's surviving troops. Defense installations are destroyed (set to 0).
    Attacker ships lose their troop pods (components are removed from the design;
    ships with no remaining components are destroyed).
  - **Defender wins**: Attacker ships lose their troop pods. Defender's troops are
    reduced to the surviving count. Planet ownership and defense installations remain
    intact.

### Blockades

If the attacker's player is blockaded at the target star by an enemy player,
invasion cannot proceed. Blockaded ships remain in orbit without landing troops.

### Ground weapons research

The `ground` research category contains 5 levels of ground weapons technology.
Researching ground weapons improves the player's `troop_attack` multiplier,
making their troops more effective in combat.

### AI invasion behavior

The AI will:
  - Build troop transport ships (with `ftl_drive` + `troop_pod`) once enemies are
    detected and colonization needs are met.
  - Move transports to the nearest reachable enemy-owned planets, prioritized by
    population and max_pop score.
  - Maintain enough transports to cover reachable invasion targets (minimum 2).
