<script lang="ts">
  import type { BattleResult, BattleReport, BattleRoundLog } from '@mooo/shared';
  import { ArrowRight, ChevronLeft, ChevronRight, X } from '@lucide/svelte';
  import Icon from './Icon.svelte';
  import { gameStore } from '../stores/gameStore.js';

  let {
    battle,
    playerNames,
    onclose,
    battles,
    onnavigate,
  }: {
    battle: BattleReport;
    playerNames: Record<number, string>;
    onclose: () => void;
    battles: BattleReport[];
    onnavigate: (battle: BattleReport) => void;
  } = $props();

  interface DestroyedShip {
    shipId: number;
    shipName: string;
  }

  function getDestroyedShips(
    rounds: BattleRoundLog[],
    side: 'attacker' | 'defender'
  ): Map<number, DestroyedShip> {
    const map = new Map<number, DestroyedShip>();
    for (const round of rounds) {
      const list =
        side === 'attacker' ? round.attackerShipsDestroyed : round.defenderShipsDestroyed;
      for (const s of list) {
        if (!map.has(s.shipId)) {
          map.set(s.shipId, s);
        }
      }
    }
    return map;
  }

  function markRead() {
    gameStore.markBattleRead(battle.dbRowId ?? 0);
  }

  const showNav = $derived(battles.length > 1);
  const battleIndex = $derived(battles.findIndex((b) => b.dbRowId === battle.dbRowId));
  const isFirst = $derived(battleIndex <= 0);
  const isLast = $derived(battleIndex >= battles.length - 1);

  function goPrev() {
    markRead();
    const idx = battleIndex - 1;
    if (idx >= 0 && idx < battles.length) {
      onnavigate(battles[idx]);
    }
  }

  function goNext() {
    markRead();
    const idx = battleIndex + 1;
    if (idx >= 0 && idx < battles.length) {
      onnavigate(battles[idx]);
    }
  }

  function handleKeydown(e: KeyboardEvent) {
    if (e.key === 'Escape') {
      e.preventDefault();
      e.stopPropagation();
      markRead();
      onclose();
    } else if (showNav) {
      if (e.key === 'ArrowLeft') {
        e.preventDefault();
        e.stopPropagation();
        goPrev();
      } else if (e.key === 'ArrowRight') {
        e.preventDefault();
        e.stopPropagation();
        goNext();
      }
    }
  }

  const isGround = $derived('battleType' in battle && battle.battleType === 'ground');
  const spaceBattle = $derived(isGround ? null : battle);
  const groundBattle = $derived(isGround ? battle : null);

  const attackerName = $derived(
    playerNames[battle.attackerOwnerId] ?? `Player ${battle.attackerOwnerId}`
  );
  const defenderName = $derived(
    playerNames[battle.defenderOwnerId] ?? `Player ${battle.defenderOwnerId}`
  );

  const locationLabel = $derived(() => {
    if (isGround) {
      return `${battle.planetName} (${battle.starName})`;
    }
    const sb = spaceBattle!;
    return sb.interceptingPlayerId != null ? 'FTL Interception' : sb.starName;
  });

  const winnerLabel = $derived(() => {
    if (isGround) {
      const gb = groundBattle!;
      const winnerId = gb.attackerWon ? gb.attackerOwnerId : gb.defenderOwnerId;
      const name = playerNames[winnerId] ?? `Player ${winnerId}`;
      return `${name} wins`;
    }
    const sb = spaceBattle!;
    if (sb.winnerOwnerId == null) return 'Draw';
    const name = playerNames[sb.winnerOwnerId] ?? `Player ${sb.winnerOwnerId}`;
    return `${name} wins`;
  });

  const winnerClass = $derived(() => {
    if (isGround) {
      const gb = groundBattle!;
      return gb.attackerWon ? 'attacker-win' : 'defender-win';
    }
    const sb = spaceBattle!;
    if (sb.winnerOwnerId == null) return 'draw';
    if (sb.winnerOwnerId === sb.attackerOwnerId) return 'attacker-win';
    return 'defender-win';
  });

  const battleTypeLabel = $derived(isGround ? 'Ground Battle Report' : 'Battle Report');

  const roundDivisor = $derived(isGround ? 100 : 1);

  // Space combat helpers
  const attackerAllDead = $derived(
    spaceBattle
      ? spaceBattle.attackerSurvivors.length === 0 ||
          spaceBattle.attackerSurvivors.every((s: { hp: number }) => s.hp <= 0)
      : false
  );
  const defenderAllDead = $derived(
    spaceBattle
      ? spaceBattle.defenderSurvivors.length === 0 ||
          spaceBattle.defenderSurvivors.every((s: { hp: number }) => s.hp <= 0)
      : false
  );

  // Reconstruct destroyed ships from combat log (unique by shipId)
  const attackerDestroyed = $derived(
    spaceBattle ? getDestroyedShips(spaceBattle.rounds, 'attacker') : new Map()
  );
  const defenderDestroyed = $derived(
    spaceBattle ? getDestroyedShips(spaceBattle.rounds, 'defender') : new Map()
  );

  // Unarmed ships destroyed during surrender encounters
  const destroyedUnarmed = $derived(
    spaceBattle
      ? new Map((spaceBattle.destroyedUnarmedShips ?? []).map((s) => [s.shipId, s]))
      : new Map()
  );
</script>

<div class="modal-backdrop" role="presentation" onclick={onclose}>
  <div
    class="modal"
    role="dialog"
    aria-modal="true"
    aria-label="Battle results"
    tabindex="-1"
    onclick={(event) => event.stopPropagation()}
    onkeydown={handleKeydown}
  >
    <div class="modal-header">
      <h2>{battleTypeLabel}</h2>
      <button
        class="close-btn"
        onclick={() => {
          markRead();
          onclose();
        }}
        aria-label="Close"><Icon icon={X} size="1em" /></button
      >
    </div>

    <div class="location">{locationLabel()}</div>

    {#if !isGround && spaceBattle}
      <!-- Space combat: ship-by-ship fleet display -->
      <div class="fleets">
        <div class="fleet attacker">
          <div class="fleet-label">{attackerName}</div>
          {#if attackerAllDead}
            {#each attackerDestroyed.values() as s}
              <div class="ship-entry destroyed">
                <span class="ship-name">{s.shipName}</span>
                <span class="destroyed-label">destroyed</span>
              </div>
            {/each}
            {#if attackerDestroyed.size === 0 && destroyedUnarmed.size === 0}
              <div class="fleet-status destroyed">All ships destroyed</div>
            {/if}
          {:else}
            {#each spaceBattle.attackerSurvivors as s}
              <div class="ship-entry alive">
                <span class="ship-name">{s.shipName}</span>
                <div class="hp-bar">
                  <div class="hp-fill" style="width: {(s.hp / s.maxHp) * 100}%"></div>
                </div>
                <span class="hp-text">{s.hp.toFixed(0)}/{s.maxHp.toFixed(0)}</span>
              </div>
            {/each}
          {/if}
        </div>

        <div class="vs">VS</div>

        <div class="fleet defender">
          <div class="fleet-label">{defenderName}</div>
          {#if defenderAllDead}
            {#each defenderDestroyed.values() as s}
              <div class="ship-entry destroyed">
                <span class="ship-name">{s.shipName}</span>
                <span class="destroyed-label">destroyed</span>
              </div>
            {/each}
            {#if defenderDestroyed.size === 0 && destroyedUnarmed.size === 0}
              <div class="fleet-status destroyed">All ships destroyed</div>
            {/if}
          {:else}
            {#each spaceBattle.defenderSurvivors as s}
              <div class="ship-entry alive">
                <span class="ship-name">{s.shipName}</span>
                <div class="hp-bar">
                  <div class="hp-fill" style="width: {(s.hp / s.maxHp) * 100}%"></div>
                </div>
                <span class="hp-text">{s.hp.toFixed(0)}/{s.maxHp.toFixed(0)}</span>
              </div>
            {/each}
          {/if}
        </div>
      </div>

      {#if spaceBattle.surrenderedShips && spaceBattle.surrenderedShips.length > 0}
        <div class="surrendered">
          <div class="surrendered-label">Surrendered Ships</div>
          {#each spaceBattle.surrenderedShips as s}
            <div class="surrendered-entry">
              <span>{s.shipName}</span>
              <Icon icon={ArrowRight} size="0.9em" />
              {playerNames[s.newOwnerId] ?? `Player ${s.newOwnerId}`}
            </div>
          {/each}
        </div>
      {/if}

      {#if spaceBattle.destroyedUnarmedShips && spaceBattle.destroyedUnarmedShips.length > 0}
        <div class="surrendered">
          <div class="surrendered-label">Destroyed (failed to surrender)</div>
          {#each spaceBattle.destroyedUnarmedShips as s}
            <div class="surrendered-entry">
              <span class="ship-name">{s.shipName}</span>
              <span class="destroyed-label">destroyed</span>
            </div>
          {/each}
        </div>
      {/if}
    {/if}

    {#if isGround && groundBattle}
      <!-- Ground combat: troop count display -->
      <div class="ground-combat">
        <div class="ground-force attacker">
          <div class="ground-label">{attackerName}</div>
          <div class="ground-stats">
            <div class="ground-stat-row">
              <span class="ground-stat-label">Troops sent</span>
              <span class="ground-stat-value">{groundBattle.attackerTroopsSent.toFixed(1)}</span>
            </div>
            <div class="ground-stat-row">
              <span class="ground-stat-label">Survivors</span>
              <span class="ground-stat-value">{groundBattle.attackerSurvivors.toFixed(1)}</span>
            </div>
          </div>
          <div class="troop-bar">
            <div
              class="troop-fill"
              style="width: {groundBattle.attackerTroopsSent > 0
                ? (groundBattle.attackerSurvivors / groundBattle.attackerTroopsSent) * 100
                : 0}%"
            ></div>
          </div>
        </div>

        <div class="vs">VS</div>

        <div class="ground-force defender">
          <div class="ground-label">{defenderName}</div>
          <div class="ground-stats">
            <div class="ground-stat-row">
              <span class="ground-stat-label">Troops</span>
              <span class="ground-stat-value">{groundBattle.defenderTroopsInitial.toFixed(1)}</span>
            </div>
            <div class="ground-stat-row">
              <span class="ground-stat-label">Defense</span>
              <span class="ground-stat-value">{groundBattle.planetDefense.toFixed(0)}</span>
            </div>
            <div class="ground-stat-row">
              <span class="ground-stat-label">Survivors</span>
              <span class="ground-stat-value">{groundBattle.defenderSurvivors.toFixed(1)}</span>
            </div>
          </div>
          <div class="troop-bar">
            <div
              class="troop-fill"
              style="width: {groundBattle.defenderTroopsInitial > 0
                ? (groundBattle.defenderSurvivors / groundBattle.defenderTroopsInitial) * 100
                : 0}%"
            ></div>
          </div>
        </div>
      </div>

      {#if groundBattle.attackerWon}
        <div class="planet-captured">{attackerName} captures {groundBattle.planetName}!</div>
      {:else}
        <div class="planet-held">{defenderName} defends {groundBattle.planetName}!</div>
      {/if}
    {/if}

    <div class="result {winnerClass()}">{winnerLabel()}</div>

    <div class="rounds">
      <h3>Combat Log</h3>
      {#each battle.rounds as round}
        <div class="round">
          <div class="round-header">Round {round.round}</div>
          <div class="round-damage">
            <span class="dmg attacker-dmg"
              >{attackerName} deals {(round.attackerDamageDealt / roundDivisor).toFixed(1)} damage{#if !isGround && (round.attackerDamageAbsorbed ?? 0) > 0}{' '}<span
                  class="absorbed"
                  >({(round.attackerDamageAbsorbed ?? 0) / roundDivisor} absorbed by shields)</span
                >{/if}</span
            >
            <span class="dmg defender-dmg"
              >{defenderName} deals {(round.defenderDamageDealt / roundDivisor).toFixed(1)} damage{#if !isGround && (round.defenderDamageAbsorbed ?? 0) > 0}{' '}<span
                  class="absorbed"
                  >({(round.defenderDamageAbsorbed ?? 0) / roundDivisor} absorbed by shields)</span
                >{/if}</span
            >
          </div>
          {#if !isGround && (round as BattleResult['rounds'][number]).attackerShipsDestroyed?.length > 0}
            <div class="destroyed attacker-destroyed">
              {#each (round as BattleResult['rounds'][number]).attackerShipsDestroyed as s}
                <span>{s.shipName} destroyed</span>
              {/each}
            </div>
          {/if}
          {#if !isGround && (round as BattleResult['rounds'][number]).defenderShipsDestroyed?.length > 0}
            <div class="destroyed defender-destroyed">
              {#each (round as BattleResult['rounds'][number]).defenderShipsDestroyed as s}
                <span>{s.shipName} destroyed</span>
              {/each}
            </div>
          {/if}
        </div>
      {/each}
    </div>

    <div class="modal-actions">
      {#if showNav}
        <button
          class="nav-btn"
          disabled={isFirst}
          onclick={goPrev}
          title="Previous battle (←)"
          aria-label="Previous battle (←)"><Icon icon={ChevronLeft} size="1em" /> Prev</button
        >
        <button
          class="close-btn-action"
          onclick={() => {
            markRead();
            onclose();
          }}>Close</button
        >
        <button
          class="nav-btn"
          disabled={isLast}
          onclick={goNext}
          title="Next battle (→)"
          aria-label="Next battle (→)">Next <Icon icon={ChevronRight} size="1em" /></button
        >
      {:else}
        <button
          class="primary"
          onclick={() => {
            markRead();
            onclose();
          }}>Acknowledge</button
        >
      {/if}
    </div>
  </div>
</div>

<style>
  .modal-backdrop {
    position: fixed;
    inset: 0;
    background: rgba(1, 4, 9, 0.75);
    display: flex;
    align-items: center;
    justify-content: center;
    z-index: 1000;
  }

  .modal {
    width: min(520px, calc(100vw - 2rem));
    max-height: calc(100vh - 2rem);
    overflow-y: auto;
    padding: 1rem;
    background: #131b29;
    border: 1px solid #2a3950;
    border-radius: 8px;
    color: #c5d0de;
    font-size: 0.8rem;
    line-height: 1.4;
  }

  .modal-header {
    display: flex;
    justify-content: space-between;
    align-items: center;
    margin-bottom: 0.5rem;
  }

  .modal-header h2 {
    margin: 0;
    font-size: 1rem;
    color: #e0e8f0;
  }

  .close-btn {
    background: none;
    border: none;
    color: #6b7b8d;
    font-size: 1.3rem;
    cursor: pointer;
    padding: 0.1rem 0.4rem;
  }

  .close-btn:hover {
    color: #e0e8f0;
  }

  .location {
    text-align: center;
    font-size: 0.85rem;
    color: #6b7b8d;
    margin-bottom: 0.75rem;
    padding-bottom: 0.5rem;
    border-bottom: 1px solid #2a3950;
  }

  .fleets {
    display: flex;
    gap: 0.5rem;
    align-items: flex-start;
    margin-bottom: 0.75rem;
  }

  .fleet {
    flex: 1;
    padding: 0.5rem;
    border-radius: 4px;
    background: #0d131f;
    border: 1px solid #1e2d42;
  }

  .fleet.attacker {
    border-left: 2px solid #4a9eff;
  }

  .fleet.defender {
    border-left: 2px solid #f85149;
  }

  .fleet-label {
    font-weight: 600;
    font-size: 0.75rem;
    margin-bottom: 0.3rem;
    color: #8899aa;
    text-transform: uppercase;
    letter-spacing: 0.05em;
  }

  .ship-entry.alive {
    display: grid;
    grid-template-columns: 1fr auto auto;
    align-items: center;
    gap: 0.3rem;
    padding: 0.2rem 0;
  }

  .ship-name {
    font-size: 0.75rem;
    white-space: nowrap;
    overflow: hidden;
    text-overflow: ellipsis;
  }

  .hp-bar {
    width: 40px;
    height: 4px;
    background: #1e2d42;
    border-radius: 2px;
    overflow: hidden;
  }

  .hp-fill {
    height: 100%;
    background: #3fb950;
    border-radius: 2px;
  }

  .hp-text {
    font-size: 0.65rem;
    color: #6b7b8d;
  }

  .vs {
    display: flex;
    align-items: center;
    justify-content: center;
    font-weight: 700;
    font-size: 0.7rem;
    color: #6b7b8d;
    padding-top: 0.5rem;
  }

  .fleet-status {
    font-size: 0.7rem;
    font-style: italic;
    padding: 0.3rem 0;
  }

  .fleet-status {
    color: #f85149;
  }

  .ship-entry.destroyed {
    display: flex;
    justify-content: space-between;
    align-items: center;
    padding: 0.2rem 0;
  }

  .ship-entry.destroyed .ship-name {
    text-decoration: line-through;
    opacity: 0.6;
  }

  .destroyed-label {
    font-size: 0.65rem;
    color: #f85149;
    font-style: italic;
  }

  .surrendered {
    margin-bottom: 0.75rem;
    padding: 0.5rem;
    border-radius: 4px;
    background: #0d131f;
    border: 1px solid #1e2d42;
  }

  .surrendered-label {
    font-weight: 600;
    font-size: 0.75rem;
    color: #d29922;
    margin-bottom: 0.3rem;
    text-transform: uppercase;
    letter-spacing: 0.05em;
  }

  .surrendered-entry {
    font-size: 0.7rem;
    color: #8899aa;
    padding: 0.15rem 0;
  }

  /* Ground combat styles */
  .ground-combat {
    display: flex;
    gap: 0.5rem;
    align-items: flex-start;
    margin-bottom: 0.75rem;
  }

  .ground-force {
    flex: 1;
    padding: 0.5rem;
    border-radius: 4px;
    background: #0d131f;
    border: 1px solid #1e2d42;
  }

  .ground-force.attacker {
    border-left: 2px solid #4a9eff;
  }

  .ground-force.defender {
    border-left: 2px solid #f85149;
  }

  .ground-label {
    font-weight: 600;
    font-size: 0.75rem;
    margin-bottom: 0.3rem;
    color: #8899aa;
    text-transform: uppercase;
    letter-spacing: 0.05em;
  }

  .ground-stats {
    margin-bottom: 0.3rem;
  }

  .ground-stat-row {
    display: flex;
    justify-content: space-between;
    padding: 0.15rem 0;
    font-size: 0.7rem;
  }

  .ground-stat-label {
    color: #6b7b8d;
  }

  .ground-stat-value {
    font-weight: 600;
    color: #c5d0de;
  }

  .troop-bar {
    width: 100%;
    height: 6px;
    background: #1e2d42;
    border-radius: 3px;
    overflow: hidden;
    margin-top: 0.4rem;
  }

  .troop-fill {
    height: 100%;
    background: #3fb950;
    border-radius: 3px;
  }

  .ground-force.attacker .troop-fill {
    background: #4a9eff;
  }

  .ground-force.defender .troop-fill {
    background: #f85149;
  }

  .planet-captured {
    text-align: center;
    font-weight: 600;
    font-size: 0.8rem;
    padding: 0.3rem;
    margin-bottom: 0.75rem;
    border-radius: 4px;
    color: #3fb950;
    background: rgba(63, 185, 80, 0.08);
  }

  .planet-held {
    text-align: center;
    font-weight: 600;
    font-size: 0.8rem;
    padding: 0.3rem;
    margin-bottom: 0.75rem;
    border-radius: 4px;
    color: #d29922;
    background: rgba(210, 153, 34, 0.08);
  }

  .result {
    text-align: center;
    font-weight: 600;
    font-size: 0.85rem;
    padding: 0.3rem;
    margin-bottom: 0.75rem;
    border-radius: 4px;
  }

  .result.draw {
    color: #6b7b8d;
    background: #1e2d42;
  }

  .result.attacker-win {
    color: #4a9eff;
    background: rgba(74, 158, 255, 0.08);
  }

  .result.defender-win {
    color: #f85149;
    background: rgba(248, 81, 73, 0.08);
  }

  .rounds {
    margin-bottom: 0.75rem;
  }

  .rounds h3 {
    font-size: 0.8rem;
    color: #8899aa;
    margin: 0 0 0.4rem 0;
  }

  .round {
    padding: 0.4rem;
    margin-bottom: 0.3rem;
    background: #0d131f;
    border-radius: 4px;
    border: 1px solid #1e2d42;
  }

  .round-header {
    font-size: 0.7rem;
    font-weight: 600;
    color: #6b7b8d;
    margin-bottom: 0.2rem;
  }

  .round-damage {
    display: flex;
    flex-direction: column;
    gap: 0.15rem;
    margin-bottom: 0.2rem;
  }

  .dmg {
    font-size: 0.7rem;
  }

  .attacker-dmg {
    color: #4a9eff;
  }

  .defender-dmg {
    color: #f85149;
  }

  .absorbed {
    color: #8b949e;
  }

  .destroyed {
    font-size: 0.65rem;
    padding-left: 0.3rem;
  }

  .destroyed span {
    color: #f85149;
    font-style: italic;
  }

  .attacker-destroyed {
    color: #4a9eff;
  }

  .defender-destroyed {
    color: #f85149;
  }

  .modal-actions {
    display: flex;
    justify-content: center;
    gap: 0.5rem;
  }

  .modal-actions button {
    padding: 0.4rem 1.2rem;
    border-radius: 4px;
    border: none;
    cursor: pointer;
    font-size: 0.75rem;
    font-weight: 600;
  }

  .modal-actions button.primary {
    background: #3a59b0;
    color: #e0e8f0;
  }

  .modal-actions button.primary:hover {
    background: #4a6fc7;
  }

  .nav-btn {
    flex: 1;
    padding: 0.4rem 0.8rem;
    border-radius: 4px;
    border: 1px solid #2a3950;
    cursor: pointer;
    font-size: 0.75rem;
    font-weight: 600;
    background: #1e2d42;
    color: #c5d0de;
    transition: background 0.15s;
  }

  .nav-btn:hover:not(:disabled) {
    background: #2a3a50;
  }

  .nav-btn:disabled {
    opacity: 0.3;
    cursor: default;
  }

  .close-btn-action {
    padding: 0.4rem 1.2rem;
    border-radius: 4px;
    border: none;
    cursor: pointer;
    font-size: 0.75rem;
    font-weight: 600;
    background: #3a59b0;
    color: #e0e8f0;
    transition: background 0.15s;
  }

  .close-btn-action:hover {
    background: #4a6fc7;
  }
</style>
