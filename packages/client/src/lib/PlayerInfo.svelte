<script lang="ts">
  import type { Player, PlayerPublic } from '@mooo/shared';

  let { player, opponents = [] }: { player: Player | null; opponents?: PlayerPublic[] } = $props();
</script>

<div class="player-info">
  {#if player}
    <div class="card own-player" style="border-top: 2px solid {player.color}">
      <span class="name">{player.name}</span>
      <span class="species">{player.species}</span>
    </div>
  {/if}

  {#if opponents.length > 0}
    <span class="section-label">Opponents:</span>
  {/if}

  {#each opponents as opp (opp.id)}
    <div class="card opponent" style="border-top: 2px solid {opp.color}">
      <span class="name">{opp.name}</span>
      <span class="species">{opp.species}</span>
    </div>
  {/each}
</div>

<style>
  .player-info {
    display: flex;
    flex-direction: row;
    flex-wrap: wrap;
    gap: 0.4rem;
    font-family: monospace;
    font-size: 0.8rem;
    color: #c9d1d9;
  }

  .section-label {
    font-size: 0.7rem;
    color: #8b949e;
    text-transform: uppercase;
    align-self: center;
    padding: 0 0.2rem;
  }

  .card {
    display: flex;
    flex-direction: column;
    padding: 0.25rem 0.5rem;
    background: #0d1117;
    border: 1px solid #30363d;
    border-radius: 3px;
    min-width: 7rem;
  }

  .own-player {
    border-color: #30363d;
  }

  .opponent {
    border-color: #21262d;
  }

  .name {
    font-weight: bold;
    color: #e6edf3;
    white-space: nowrap;
  }

  .species {
    font-size: 0.7rem;
    color: #8b949e;
    white-space: nowrap;
  }
</style>
