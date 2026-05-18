<script lang="ts">
  import type { PlanetWithStats, PlanetSpecialBonus } from '@mooo/shared';
  import { planetSpecialDescription } from '@mooo/shared';

  let {
    planet,
    planetSpecials,
    opponents,
  }: {
    planet: PlanetWithStats;
    planetSpecials: PlanetSpecialBonus[];
    opponents: Array<{ id: number; name: string }>;
  } = $props();

  const PLANET_SIZE_PX: Record<string, number> = {
    tiny:   36,
    small:  44,
    medium: 52,
    large:  60,
    huge:   68,
  };

  const planetImageSize = $derived(PLANET_SIZE_PX[planet.size] ?? 52);

  const specialsMap = $derived(
    Object.fromEntries(planetSpecials.map((s) => [s.special, s])),
  );

  /**
   * Resolve the display special tokens for this planet (split comma-separated).
   * Returns only tokens that are not 'none'.
   */
  const activeSpecials = $derived(
    planet.special
      .split(',')
      .map((s) => s.trim())
      .filter((s) => s && s !== 'none'),
  );
</script>

<div class="planet-panel" data-testid="unowned-planet-panel">
  <div class="planet-header">
    <img
      class="planet-image"
      style="width: {planetImageSize}px; height: {planetImageSize}px;"
      src="/images/planets/{planet.environment}.jpg"
      alt="{planet.environment} planet"
    />
    <div class="planet-details">
      <h2 class="planet-name">{planet.name}</h2>
      <div class="planet-meta">
        <span class="tag">{planet.size}</span>
        <span class="tag">{planet.environment}</span>
        {#each activeSpecials as special}
          {@const bonus = specialsMap[special]}
          <span
            class="tag special"
            title={bonus ? planetSpecialDescription(bonus) : special}
          >{special}</span>
        {/each}
      </div>
    </div>
  </div>

  {#if activeSpecials.length > 0}
    <div class="specials-list">
      {#each activeSpecials as special}
        {@const bonus = specialsMap[special]}
        {#if bonus}
          <div class="special-row">
            <span class="special-name">{special}</span>
            <span class="special-desc">{planetSpecialDescription(bonus)}</span>
          </div>
        {/if}
      {/each}
    </div>
  {/if}

  <div class="ownership">
    {#if planet.owner_id === null}
      <span class="unowned-label">Uncolonized</span>
    {:else}
      {@const owner = opponents.find((o) => o.id === planet.owner_id)}
      <span class="owned-label">{owner ? `Owned by ${owner.name}` : `Owned by Player ${planet.owner_id}`}</span>
    {/if}
  </div>

  <div class="stats-grid">
    <div class="stat">
      <span class="label">Max Pop.</span>
      <span class="value">{planet.max_pop.toFixed(1)}</span>
    </div>
  </div>
</div>

<style>
  .planet-panel {
    padding: 0.75rem;
    background: #0d1117;
    border: 1px solid #30363d;
    border-radius: 4px;
    color: #c9d1d9;
    font-family: monospace;
  }

  .planet-header {
    display: flex;
    align-items: center;
    gap: 0.75rem;
    margin-bottom: 0.6rem;
  }

  .planet-image {
    object-fit: contain;
    flex-shrink: 0;
    border-radius: 50%;
    background: #010409;
  }

  .planet-details {
    display: flex;
    flex-direction: column;
    gap: 0.3rem;
    overflow: hidden;
  }

  .planet-name {
    margin: 0;
    font-size: 1rem;
    color: #e6edf3;
    white-space: nowrap;
    overflow: hidden;
    text-overflow: ellipsis;
  }

  .planet-meta {
    display: flex;
    gap: 0.3rem;
    flex-wrap: wrap;
  }

  .tag {
    background: #21262d;
    border: 1px solid #30363d;
    border-radius: 3px;
    padding: 0.1rem 0.4rem;
    font-size: 0.72rem;
  }

  .tag.special {
    border-color: #d29922;
    color: #d29922;
    cursor: help;
  }

  .specials-list {
    display: flex;
    flex-direction: column;
    gap: 0.2rem;
    margin-bottom: 0.6rem;
    padding: 0.4rem 0.5rem;
    background: #161b22;
    border: 1px solid #30363d;
    border-radius: 3px;
  }

  .special-row {
    display: flex;
    justify-content: space-between;
    font-size: 0.75rem;
  }

  .special-name {
    color: #d29922;
  }

  .special-desc {
    color: #8b949e;
  }

  .ownership {
    margin-bottom: 0.5rem;
  }

  .unowned-label {
    color: #8b949e;
    font-size: 0.8rem;
  }

  .owned-label {
    color: #58a6ff;
    font-size: 0.8rem;
  }

  .stats-grid {
    display: grid;
    grid-template-columns: 1fr 1fr;
    gap: 0.4rem;
    margin-top: 0.4rem;
  }

  .stat {
    display: flex;
    flex-direction: column;
  }

  .label {
    font-size: 0.7rem;
    color: #8b949e;
    text-transform: uppercase;
  }

  .value {
    font-size: 0.85rem;
  }
</style>
