<script lang="ts">
  import type { BattleResult, BattleRoundLog } from '@mooo/shared';

  let {
    battle,
    playerNames,
    onclose,
  }: {
    battle: BattleResult;
    playerNames: Record<number, string>;
    onclose: () => void;
  } = $props();

  function handleKeydown(e: KeyboardEvent) {
    if (e.key === 'Escape') {
      e.preventDefault();
      e.stopPropagation();
      onclose();
    }
  }

  const attackerName = $derived(playerNames[battle.attackerOwnerId] ?? `Player ${battle.attackerOwnerId}`);
  const defenderName = $derived(playerNames[battle.defenderOwnerId] ?? `Player ${battle.defenderOwnerId}`);
  const locationLabel = $derived(battle.interceptingPlayerId != null ? 'FTL Interception' : battle.starName);

  const winnerLabel = $derived(() => {
    if (battle.winnerOwnerId == null) return 'Draw';
    const name = playerNames[battle.winnerOwnerId] ?? `Player ${battle.winnerOwnerId}`;
    return `${name} wins`;
  });

  const winnerClass = $derived(() => {
    if (battle.winnerOwnerId == null) return 'draw';
    if (battle.winnerOwnerId === battle.attackerOwnerId) return 'attacker-win';
    return 'defender-win';
  });

  const attackerAllDead = $derived(
    battle.attackerSurvivors.length === 0 || battle.attackerSurvivors.every((s) => s.hp <= 0)
  );
  const defenderAllDead = $derived(
    battle.defenderSurvivors.length === 0 || battle.defenderSurvivors.every((s) => s.hp <= 0)
  );
</script>

<div class="modal-backdrop" role="presentation" onclick={onclose} onkeydown={handleKeydown}>
  <div
    class="modal"
    role="dialog"
    aria-modal="true"
    aria-label="Battle results"
    tabindex="-1"
    onclick={(event) => event.stopPropagation()}
    onkeydown={(event) => event.stopPropagation()}
  >
    <div class="modal-header">
      <h2>Battle Report</h2>
      <button class="close-btn" onclick={onclose} aria-label="Close">&times;</button>
    </div>

    <div class="location">{locationLabel}</div>

    <div class="fleets">
      <div class="fleet attacker">
        <div class="fleet-label">{attackerName}</div>
        {#each battle.attackerSurvivors as s}
          <div class="ship-entry alive">
            <span class="ship-name">{s.shipName}</span>
            <div class="hp-bar">
              <div class="hp-fill" style="width: {(s.hp / s.maxHp) * 100}%" />
            </div>
            <span class="hp-text">{s.hp.toFixed(0)}/{s.maxHp.toFixed(0)}</span>
          </div>
        {/each}
        {#if attackerAllDead}
          {#if battle.attackerRetreated}
            <div class="fleet-status retreat">All ships retreated</div>
          {:else}
            <div class="fleet-status destroyed">All ships destroyed</div>
          {/if}
        {/if}
      </div>

      <div class="vs">VS</div>

      <div class="fleet defender">
        <div class="fleet-label">{defenderName}</div>
        {#each battle.defenderSurvivors as s}
          <div class="ship-entry alive">
            <span class="ship-name">{s.shipName}</span>
            <div class="hp-bar">
              <div class="hp-fill" style="width: {(s.hp / s.maxHp) * 100}%" />
            </div>
            <span class="hp-text">{s.hp.toFixed(0)}/{s.maxHp.toFixed(0)}</span>
          </div>
        {/each}
        {#if defenderAllDead}
          {#if battle.defenderRetreated}
            <div class="fleet-status retreat">All ships retreated</div>
          {:else}
            <div class="fleet-status destroyed">All ships destroyed</div>
          {/if}
        {/if}
      </div>
    </div>

    <div class="result {winnerClass()}">{winnerLabel()}</div>

    <div class="rounds">
      <h3>Combat Log</h3>
      {#each battle.rounds as round}
        <div class="round">
          <div class="round-header">Round {round.round}</div>
          <div class="round-damage">
            <span class="dmg attacker-dmg">{attackerName} deals {round.attackerDamageDealt} damage</span>
            <span class="dmg defender-dmg">{defenderName} deals {round.defenderDamageDealt} damage</span>
          </div>
          {#if round.attackerShipsDestroyed.length > 0}
            <div class="destroyed attacker-destroyed">
              {#each round.attackerShipsDestroyed as s}
                <span>{s.shipName} destroyed</span>
              {/each}
            </div>
          {/if}
          {#if round.defenderShipsDestroyed.length > 0}
            <div class="destroyed defender-destroyed">
              {#each round.defenderShipsDestroyed as s}
                <span>{s.shipName} destroyed</span>
              {/each}
            </div>
          {/if}
        </div>
      {/each}
    </div>

    <div class="modal-actions">
      <button class="primary" onclick={onclose}>Acknowledge</button>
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

  .fleet-status.retreat {
    color: #d29922;
  }

  .fleet-status.destroyed {
    color: #f85149;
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
</style>
