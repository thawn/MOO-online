<script lang="ts">
  import type { Star, PlanetWithStats } from '@mooo/shared';
  import { createEventDispatcher } from 'svelte';

  export let stars: Star[] = [];
  export let ownedPlanets: PlanetWithStats[] = [];
  export let exploredPlanets: PlanetWithStats[] = [];

  const dispatch = createEventDispatcher<{ selectStar: { starId: number } }>();

  // Build a lookup: starId → planets
  $: planetsByStar = [...ownedPlanets, ...exploredPlanets].reduce(
    (acc, p) => {
      (acc[p.star_id] ??= []).push(p);
      return acc;
    },
    {} as Record<number, PlanetWithStats[]>,
  );

  const STAR_COLORS: Record<string, string> = {
    'red-dwarf': '#ff6666',
    red:         '#ff4444',
    orange:      '#ffaa44',
    yellow:      '#ffee44',
    white:       '#ffffff',
    blue:        '#6699ff',
    neutron:     '#cc88ff',
    blackhole:   '#444466',
  };

  function starColor(type: string): string {
    return STAR_COLORS[type] ?? '#ffffff';
  }

  function handleStarClick(starId: number) {
    dispatch('selectStar', { starId });
  }
</script>

<div class="map-container">
  <svg viewBox="0 0 1000 1000" xmlns="http://www.w3.org/2000/svg" class="galaxy-map">
    <!-- Background -->
    <rect width="1000" height="1000" fill="#05050f" />

    {#each stars as star (star.id)}
      {@const cx = star.x * 1000}
      {@const cy = star.y * 1000}
      {@const color = starColor(star.type)}
      {@const planets = planetsByStar[star.id] ?? []}
      {@const hasOwned = planets.some((p) => p.owner_id !== null)}

      <!-- svelte-ignore a11y-click-events-have-key-events -->
      <!-- svelte-ignore a11y-interactive-supports-focus -->
      <g
        class="star-group"
        role="button"
        on:click={() => handleStarClick(star.id)}
      >
        <!-- Glow for player-owned systems -->
        {#if hasOwned}
          <circle cx={cx} cy={cy} r="10" fill={color} opacity="0.2" />
        {/if}

        <circle
          cx={cx}
          cy={cy}
          r="5"
          fill={color}
          stroke={hasOwned ? '#ffffff' : 'none'}
          stroke-width="1"
        />

        <text
          x={cx + 8}
          y={cy + 4}
          fill={color}
          font-size="9"
          font-family="monospace"
          opacity="0.8"
        >
          {star.name}
        </text>
      </g>
    {/each}
  </svg>
</div>

<style>
  .map-container {
    width: 100%;
    aspect-ratio: 1;
    background: #05050f;
    border: 1px solid #223;
  }

  .galaxy-map {
    width: 100%;
    height: 100%;
  }

  .star-group {
    cursor: pointer;
  }

  .star-group:hover circle {
    opacity: 0.9;
  }
</style>
