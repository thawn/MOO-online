<script lang="ts">
  import type { Player, PlayerPublic } from '@mooo/shared';

  let { player, opponents = [] }: { player: Player | null; opponents?: PlayerPublic[] } = $props();
</script>

<div class="player-info">
  {#if player}
    <div class="own-player" style="border-left: 3px solid {player.color}">
      <span class="name">{player.name}</span>
      <span class="species">{player.species}</span>
    </div>
  {/if}

  {#if opponents.length > 0}
    <div class="opponents">
      <span class="section-label">Opponents</span>
      {#each opponents as opp (opp.id)}
        <div class="opponent" style="border-left: 3px solid {opp.color}">
          <span>{opp.name}</span>
          <span class="species">{opp.species}</span>
        </div>
      {/each}
    </div>
  {/if}
</div>

<style>
  .player-info {
    font-family: monospace;
    font-size: 0.85rem;
    color: #c9d1d9;
  }

  .own-player {
    display: flex;
    flex-direction: column;
    padding: 0.4rem 0.6rem;
    margin-bottom: 0.5rem;
    background: #0d1117;
    border: 1px solid #30363d;
    border-radius: 3px;
  }

  .name {
    font-weight: bold;
    color: #e6edf3;
  }

  .species {
    font-size: 0.75rem;
    color: #8b949e;
  }

  .opponents {
    display: flex;
    flex-direction: column;
    gap: 0.3rem;
  }

  .section-label {
    font-size: 0.7rem;
    color: #8b949e;
    text-transform: uppercase;
    margin-bottom: 0.2rem;
    display: block;
  }

  .opponent {
    display: flex;
    justify-content: space-between;
    padding: 0.3rem 0.6rem;
    background: #0d1117;
    border: 1px solid #21262d;
    border-radius: 3px;
  }
</style>
