<script lang="ts">
  import type { PlanetWithStats, Player } from '@mooo/shared';
  import { calculatePlanetStats, adjustSliders, applySliderChange } from '@mooo/shared';
  import { queuePlanetUpdate } from '../stores/gameStore.js';

  export let planet: PlanetWithStats;
  export let player: Player;

  type SliderKey = 'shipResources' | 'defenseResources' | 'industryResources' | 'ecoResources' | 'researchResources';

  const SLIDER_KEYS: SliderKey[] = [
    'shipResources',
    'defenseResources',
    'industryResources',
    'ecoResources',
    'researchResources',
  ];

  const SLIDER_LABELS: Record<SliderKey, string> = {
    shipResources:     'Ships',
    defenseResources:  'Defense',
    industryResources: 'Industry',
    ecoResources:      'Ecology',
    researchResources: 'Research',
  };

  // Local slider values (editable copy).
  // Reset from props whenever the planet prop changes identity (e.g. switching
  // planets or receiving fresh server data after end turn), but NOT on every
  // reactive update — so user drag interactions are not clobbered.
  let sliders: Record<SliderKey, number> = {
    shipResources:     planet.shipResources,
    defenseResources:  planet.defenseResources,
    industryResources: planet.industryResources,
    ecoResources:      planet.ecoResources,
    researchResources: planet.researchResources,
  };
  // Focus key: the slider that absorbs the remainder when another slider is moved.
  // Initialized from the server-persisted planet.focus field.
  let focus: SliderKey = (SLIDER_KEYS.includes(planet.focus as SliderKey)
    ? planet.focus as SliderKey
    : 'industryResources');
  let _lastPlanet = planet;
  $: if (planet !== _lastPlanet) {
    _lastPlanet = planet;
    sliders = {
      shipResources:     planet.shipResources,
      defenseResources:  planet.defenseResources,
      industryResources: planet.industryResources,
      ecoResources:      planet.ecoResources,
      researchResources: planet.researchResources,
    };
    focus = (SLIDER_KEYS.includes(planet.focus as SliderKey)
      ? planet.focus as SliderKey
      : 'industryResources');
  }

  // Projected stats using the shared pure function — same logic as the server
  $: projectedStats = calculatePlanetStats(
    { ...planet, ...sliders },
    player,
  );

  $: effectiveMaxPop = planet.max_pop - planet.pollution / 10;

  function handleSliderChange(key: SliderKey, rawValue: number) {
    sliders = applySliderChange(
      sliders,
      key,
      rawValue,
      focus,
      planet.industry,
      projectedStats.max_industry,
      projectedStats.clean_eco_cost,
      projectedStats.current_gdp,
    );

    // Queue all slider values — normalization may have changed any of them
    for (const k of SLIDER_KEYS) {
      queuePlanetUpdate(planet.id, k, sliders[k]);
    }
    queuePlanetUpdate(planet.id, 'focus', focus);
  }

  function handleFocusClick(key: SliderKey) {
    focus = key;
    queuePlanetUpdate(planet.id, 'focus', key);
  }

  function handleAutoAdjust() {
    // Auto-adjust: pass a no-op change (set any key to its current value) so
    // only the industry-cap and eco-minimum rules are applied.
    sliders = adjustSliders(
      sliders,
      'industryResources',
      sliders.industryResources,
      planet.industry,
      projectedStats.max_industry,
      projectedStats.clean_eco_cost,
      projectedStats.current_gdp,
    );
    for (const key of SLIDER_KEYS) {
      queuePlanetUpdate(planet.id, key, sliders[key]);
    }
    queuePlanetUpdate(planet.id, 'focus', 'ecoResources');
  }
</script>

<div class="planet-panel">
  <h2 class="planet-name">{planet.name}</h2>

  <div class="planet-meta">
    <span class="tag">{planet.size}</span>
    <span class="tag">{planet.environment}</span>
    {#if planet.special !== 'none'}
      <span class="tag special">{planet.special}</span>
    {/if}
  </div>

  <div class="stats-grid">
    <div class="stat">
      <span class="label">Population</span>
      <span class="value">{planet.population.toFixed(1)} / {effectiveMaxPop.toFixed(1)}</span>
    </div>
    <div class="stat">
      <span class="label">Industry</span>
      <span class="value">{planet.industry.toFixed(1)} / {projectedStats.max_industry.toFixed(1)}</span>
    </div>
    <div class="stat">
      <span class="label">GDP</span>
      <span class="value">{projectedStats.current_gdp.toFixed(1)}</span>
    </div>
    <div class="stat">
      <span class="label">Defense</span>
      <span class="value">{planet.defense.toFixed(1)}</span>
    </div>
    {#if planet.pollution > 0}
      <div class="stat warn">
        <span class="label">Pollution</span>
        <span class="value">{planet.pollution.toFixed(2)}</span>
      </div>
    {/if}
  </div>

  <div class="sliders">
    {#each SLIDER_KEYS as key}
      <div class="slider-row">
        <button
          class="focus-label"
          class:is-focus={focus === key}
          on:click={() => handleFocusClick(key)}
          title="Click to set as focus (absorbs remainder)"
        >{SLIDER_LABELS[key]}{focus === key ? '*' : ''}</button>
        <input
          id="slider-{planet.id}-{key}"
          type="range"
          min="0"
          max="100"
          step="1"
          bind:value={sliders[key]}
          on:input={() => handleSliderChange(key, sliders[key])}
        />
        <span class="slider-value">{sliders[key]}%</span>
      </div>
    {/each}
  </div>

  <div class="eco-warning">
    {#if projectedStats.clean_eco_cost > 0}
      {@const minEcoPct = Math.ceil((projectedStats.clean_eco_cost / projectedStats.current_gdp) * 100)}
      {#if sliders.ecoResources < minEcoPct}
        <p class="warn-text">
          Ecology below {minEcoPct}% — planet will accumulate pollution this turn.
        </p>
        <button class="auto-adjust-btn" on:click={handleAutoAdjust}>
          Auto-adjust sliders
        </button>
      {/if}
    {/if}
  </div>
</div>

<style>
  .planet-panel {
    padding: 1rem;
    background: #0d1117;
    border: 1px solid #30363d;
    border-radius: 4px;
    color: #c9d1d9;
    font-family: monospace;
  }

  .planet-name {
    margin: 0 0 0.5rem;
    font-size: 1.1rem;
    color: #e6edf3;
  }

  .planet-meta {
    display: flex;
    gap: 0.4rem;
    flex-wrap: wrap;
    margin-bottom: 0.75rem;
  }

  .tag {
    background: #21262d;
    border: 1px solid #30363d;
    border-radius: 3px;
    padding: 0.1rem 0.4rem;
    font-size: 0.75rem;
  }

  .tag.special {
    border-color: #d29922;
    color: #d29922;
  }

  .stats-grid {
    display: grid;
    grid-template-columns: 1fr 1fr;
    gap: 0.4rem;
    margin-bottom: 1rem;
  }

  .stat {
    display: flex;
    flex-direction: column;
  }

  .stat.warn .value {
    color: #f85149;
  }

  .label {
    font-size: 0.7rem;
    color: #8b949e;
    text-transform: uppercase;
  }

  .value {
    font-size: 0.9rem;
  }

  .sliders {
    display: flex;
    flex-direction: column;
    gap: 0.5rem;
  }

  .slider-row {
    display: grid;
    grid-template-columns: 80px 1fr 40px;
    align-items: center;
    gap: 0.5rem;
    font-size: 0.8rem;
  }

  .focus-label {
    background: none;
    border: none;
    color: #8b949e;
    cursor: pointer;
    font-family: monospace;
    font-size: 0.8rem;
    padding: 0;
    text-align: left;
  }

  .focus-label:hover {
    color: #c9d1d9;
  }

  .focus-label.is-focus {
    color: #58a6ff;
  }

  .slider-value {
    text-align: right;
    color: #8b949e;
  }

  input[type='range'] {
    width: 100%;
    accent-color: #58a6ff;
  }

  .eco-warning {
    margin-top: 0.5rem;
    min-height: 1.2rem;
  }

  .warn-text {
    color: #f85149;
    font-size: 0.75rem;
    margin: 0 0 0.4rem;
  }

  .auto-adjust-btn {
    background: #21262d;
    border: 1px solid #f85149;
    border-radius: 3px;
    color: #f85149;
    cursor: pointer;
    font-family: monospace;
    font-size: 0.75rem;
    padding: 0.2rem 0.6rem;
  }

  .auto-adjust-btn:hover {
    background: #f85149;
    color: #0d1117;
  }
</style>
