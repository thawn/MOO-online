<script lang="ts">
import type { PlanetWithStats, Player, PlanetSpecialBonus, UserWritableTable, ApiPlanetEnvironment, ApiPlanetSize } from '@mooo/shared';
import {
  calculatePlanetStats,
  applySliderChange,
  parseLockedSliders,
  serializeLockedSliders,
  computeMinEcoPct,
  transferFocus,
  transferFocusWithMinEco,
  getMinEcoPct,
  validateSliderValue,
  validateLockedSliders,
  ensureSliderSum,
  applyTurnToPlanet,
  SLIDER_KEYS,
  getNextEnvironment,
  getTerraformCost,
  canTerraform,
  estimateTerraformingTurns,
  TERRAFORM_POP_THRESHOLD,
} from '@mooo/shared';
import type { SliderKey } from '@mooo/shared';
  import { queuePlanetUpdate, getPendingInput, turn } from '../stores/gameStore.js';

   let {
    planet,
    player,
    planetSpecials,
    planetEnvironments,
    planetSizes,
    techBonuses,
    onsliderchange,
    highlightSlider,
  }: {
    planet: PlanetWithStats;
    player: Player;
    planetSpecials: PlanetSpecialBonus[];
    planetEnvironments: ApiPlanetEnvironment[];
    planetSizes: ApiPlanetSize[];
    techBonuses: Record<string, number>;
    /** Called whenever slider values change, with the planet id and current slider state. */
    onsliderchange?: (planetId: number, sliders: Record<SliderKey, number>) => void;
    /** Slider key to highlight (flash) to draw attention to wasted resources. */
    highlightSlider?: SliderKey | null;
  } = $props();

  const SLIDER_LABELS: Record<SliderKey, string> = {
    shipResources:     'Ships',
    defenseResources:  'Defense',
    industryResources: 'Industry',
    ecoResources:      'Ecology',
    researchResources: 'Research',
  };

  /**
   * Build the local editable slider state for a specific planet.
   * Applies queued slider updates from localStorage if available.
   *
   * @param p - Planet record used as source-of-truth for current slider values.
   * @returns Slider value object keyed by resource slider name.
   */
  function sliderStateFromPlanet(p: PlanetWithStats): Record<SliderKey, number> {
    const queued = getPendingInput().planets?.[p.id.toString()];
    return {
      shipResources: Number(queued?.shipResources ?? p.shipResources),
      defenseResources: Number(queued?.defenseResources ?? p.defenseResources),
      industryResources: Number(queued?.industryResources ?? p.industryResources),
      ecoResources: Number(queued?.ecoResources ?? p.ecoResources),
      researchResources: Number(queued?.researchResources ?? p.researchResources),
    };
  }

  /**
   * Resolve a valid focus slider key from a planet record, applying queued updates.
   *
   * @param p - Planet record whose persisted focus value should be normalized.
   * @returns A valid focus slider key, falling back to `industryResources`.
   */
  function focusFromPlanet(p: PlanetWithStats): SliderKey {
    const queued = getPendingInput().planets?.[p.id.toString()];
    const queuedFocus = queued?.focus as SliderKey;
    return SLIDER_KEYS.includes(queuedFocus)
      ? queuedFocus
      : SLIDER_KEYS.includes(p.focus as SliderKey)
        ? p.focus as SliderKey
        : 'industryResources';
  }

  let sliders: Record<SliderKey, number> = $state(sliderStateFromPlanet(planet));
  let focus: SliderKey = $state(focusFromPlanet(planet));
  let locked: Set<SliderKey> = $state(parseLockedSliders(planet.lockedSliders));

  let lastPlanetId = $state(planet.id);
  let lastTurn = $state(0);

  // Sync local controls from the planet prop when switching to a different planet.
  // Also re-sync after a turn change when there's no pending input — this picks up
  // server-side slider changes (e.g. auto-shift from industry to empire_focus).
  $effect(() => {
    const currentPlanetId = planet.id;
    const currentTurn = $turn;
    const hasPending = !!getPendingInput().planets?.[currentPlanetId.toString()];

    if (currentPlanetId !== lastPlanetId) {
      sliders = sliderStateFromPlanet(planet);
      focus = focusFromPlanet(planet);
      const queuedLocked = getPendingInput().planets?.[currentPlanetId.toString()]?.lockedSliders;
      locked = queuedLocked ? parseLockedSliders(queuedLocked as string) : parseLockedSliders(planet.lockedSliders);
      lastPlanetId = currentPlanetId;
      lastTurn = currentTurn;
    } else if (currentTurn !== lastTurn && !hasPending) {
      lastTurn = currentTurn;
      sliders = sliderStateFromPlanet(planet);
      focus = focusFromPlanet(planet);
      locked = parseLockedSliders(planet.lockedSliders);
    }
  });

  // Projected stats using the shared pure function — same logic as the server
  const projectedStats = $derived(calculatePlanetStats(
    { ...planet, ...sliders },
    player,
    planetSpecials,
    techBonuses,
  ));

  const effectiveMaxPop = $derived(Math.max(0.1, planet.max_pop - planet.pollution / 10));

  // Terraforming projection helpers
  const popFactors = $derived(
    Object.fromEntries(planetEnvironments.map((e) => [e.environment, e.population_factor])),
  );
  const sizePop = $derived(
    planetSizes.find((s) => s.size === planet.size)?.population ?? 8,
  );
  const tfParams = $derived({
    terraformLevel: player.terraform_level,
    populationFactors: popFactors,
    sizePopulation: sizePop,
    terraformProgress: planet.terraform_progress,
    terraformCount: planet.terraform_count,
  });
  const isTerraforming = $derived(
    tfParams.terraformLevel > 0 && canTerraform(planet.environment, tfParams.terraformLevel)
    && (planet.terraform_progress > 0 || planet.population >= 0.8 * planet.max_pop),
  );
  const nextEnv = $derived(getNextEnvironment(planet.environment));
  const tfCost = $derived(getTerraformCost(planet.terraform_count));
  const tfRemainingTurns = $derived(
    isTerraforming
      ? estimateTerraformingTurns(
          { ...planet, ...sliders },
          player,
          planetSpecials,
          popFactors,
          sizePop,
          tfParams.terraformLevel,
        )
      : 0,
  );

  // Estimated planet state after one turn given current slider positions
  const nextTurnResult = $derived(
    applyTurnToPlanet({ ...planet, ...sliders }, player, planetSpecials, techBonuses, tfParams),
  );
  const nextTurnPlanet = $derived(nextTurnResult.planet);
  const nextTurnTerraformingGdp = $derived(nextTurnResult.terraformingGdp);

  // Stats for the projected next-turn planet (used for GDP projection)
  const nextTurnStats = $derived(calculatePlanetStats(nextTurnPlanet, player, planetSpecials, techBonuses));

  // Minimum eco % needed to avoid accumulating pollution this turn.
  const minEcoPct = $derived(computeMinEcoPct(projectedStats));

  // Troop regeneration projection — mirrors server nextTurn step 6.
  // Uses next-turn population (after growth) since the server applies growth
  // before troop regeneration. Cap and regen are both based on the new population.
  const currentTroops = $derived(planet.troops ?? 0);
  const nextTurnPop = $derived(nextTurnPlanet.population);
  const troopCap = $derived(nextTurnPop * player.troop_factor);
  const troopRegen = $derived(player.troop_regeneration * nextTurnPop);
  const nextTurnTroops = $derived(Math.min(troopCap, currentTroops + troopRegen));

  /**
   * Apply a slider move and persist the updated five-slider distribution.
   *
   * @param key - Slider key actively changed by the user.
   * @param rawValue - Requested slider value from the range input.
   * @returns {void}. Invalid values are ignored.
   */
  function handleSliderChange(key: SliderKey, rawValue: number) {
    const valueError = validateSliderValue(key, rawValue);
    if (valueError) return;
    sliders = applySliderChange(sliders, key, rawValue, focus, locked);
    try {
      ensureSliderSum(sliders);
    } catch {
      return;
    }

    // Queue all slider values — normalization may have changed any of them
    for (const k of SLIDER_KEYS) {
      queuePlanetUpdate(planet.id, k, sliders[k]);
    }
    queuePlanetUpdate(planet.id, 'focus', focus);
    onsliderchange?.(planet.id, { ...sliders });
  }

  /**
   * Change focus slider and transfer old focus value into the new focus bucket.
   *
   * @param key - New focus slider key.
   * @returns {void}.
   */
  function handleFocusClick(key: SliderKey) {
    // If the new focus key was locked, clear the lock (focus can't be locked)
    if (locked.has(key)) {
      locked = new Set(locked);
      locked.delete(key);
      queuePlanetUpdate(planet.id, 'lockedSliders', serializeLockedSliders(locked));
    }
    const minEco = getMinEcoPct(
      planet.max_pop,
      player.industry_per_capita,
      player.waste,
      player.waste_cost,
      techBonuses,
      planet.pollution > 0.001 ? 0.1 : 0,
    );
    sliders = transferFocusWithMinEco(sliders, focus, key, minEco);
    focus = key;
    for (const k of SLIDER_KEYS) {
      queuePlanetUpdate(planet.id, k, sliders[k]);
    }
    queuePlanetUpdate(planet.id, 'focus', focus);
    onsliderchange?.(planet.id, { ...sliders });
  }

  /**
   * Toggle lock state for a non-focus slider and persist the lock string.
   *
   * @param key - Slider key whose lock state should toggle.
   * @returns {void}.
   */
  function handleLockClick(key: SliderKey) {
    // Focus slider must not be lockable
    if (key === focus) return;
    locked = new Set(locked);
    if (locked.has(key)) {
      locked.delete(key);
    } else {
      locked.add(key);
    }
    const serialized = serializeLockedSliders(locked);
    if (validateLockedSliders(serialized) === null) {
      queuePlanetUpdate(planet.id, 'lockedSliders', serialized);
    }
  }

</script>

<div class="planet-panel">
  <div class="stats-grid">
    <div class="stat">
      <span class="label">Population</span>
      <span class="value">{planet.population.toFixed(1)} / {effectiveMaxPop.toFixed(1)}</span>
      <span class="next-turn">→ {nextTurnPlanet.population.toFixed(1)}</span>
    </div>
    <div class="stat">
      <span class="label">Industry</span>
      <span class="value">{planet.industry.toFixed(1)} / {projectedStats.max_industry.toFixed(1)}</span>
      <span class="next-turn">→ {nextTurnPlanet.industry.toFixed(1)}</span>
    </div>
    <div class="stat">
      <span class="label">GDP</span>
      <span class="value">{projectedStats.current_gdp.toFixed(1)}</span>
      <span class="next-turn">→ {nextTurnStats.current_gdp.toFixed(1)}</span>
    </div>
    <div class="stat">
      <span class="label">Defense</span>
      <span class="value">{planet.defense.toFixed(1)}</span>
      <span class="next-turn">→ {nextTurnPlanet.defense.toFixed(1)}</span>
    </div>
    <div class="stat">
      <span class="label">Troops</span>
      <span class="value">{currentTroops.toFixed(1)} / {troopCap.toFixed(1)}</span>
      <span class="next-turn">{currentTroops < troopCap ? `+${troopRegen.toFixed(1)}` : ''}</span>
      <span class="next-turn">→ {nextTurnTroops.toFixed(1)}</span>
    </div>
    {#if planet.pollution > 0 || nextTurnPlanet.pollution > 0}
      <div class="stat warn">
        <span class="label">Pollution</span>
        <span class="value">{planet.pollution.toFixed(2)}</span>
        <span class="next-turn" class:warn={nextTurnPlanet.pollution > planet.pollution}>→ {nextTurnPlanet.pollution.toFixed(2)}</span>
      </div>
    {/if}
    {#if isTerraforming}
      <div class="stat terraforming">
        <span class="label">Terraforming</span>
        <span class="value">{planet.environment} → {nextEnv}</span>
        <span class="next-turn progress">{planet.terraform_progress.toFixed(0)} / {tfCost}
          {#if tfRemainingTurns > 0 && tfRemainingTurns <= 100} (~{tfRemainingTurns} turns){/if}
          {#if tfRemainingTurns === -1} (100+){/if}
        </span>
        <span class="next-turn" title="GDP per turn going into terraforming">+{nextTurnTerraformingGdp.toFixed(1)} GDP</span>
      </div>
    {/if}
  </div>

  <div class="sliders">
    {#each SLIDER_KEYS as key}
      <div class="slider-row" class:is-locked={locked.has(key)} class:highlight={highlightSlider === key}>
        <button
          class="focus-label"
          class:is-focus={focus === key}
          onclick={() => handleFocusClick(key)}
          title="Click to set as focus (absorbs remainder)"
        >{SLIDER_LABELS[key]}{focus === key ? '*' : ''}</button>
        <input
          id="slider-{planet.id}-{key}"
          type="range"
          min="0"
          max="100"
          step="1"
          aria-label="{SLIDER_LABELS[key]} allocation"
          value={sliders[key]}
          oninput={(e) => handleSliderChange(key, Number((e.currentTarget as HTMLInputElement).value))}
          class:locked-track={locked.has(key)}
        />
        <span class="slider-value">{sliders[key].toFixed(1)}%</span>
        <button
          class="lock-btn"
          class:is-locked={locked.has(key)}
          class:hidden={focus === key}
          onclick={() => handleLockClick(key)}
          title={locked.has(key) ? 'Unlock slider' : 'Lock slider'}
          aria-label={locked.has(key) ? `Unlock ${SLIDER_LABELS[key]}` : `Lock ${SLIDER_LABELS[key]}`}
          aria-pressed={locked.has(key)}
        >{locked.has(key) ? '\uD83D\uDD12' : '\uD83D\uDD13'}</button>
      </div>
    {/each}
  </div>

  {#if sliders.ecoResources < minEcoPct}
    <p class="pollution-warning">
      Ecology below {minEcoPct.toFixed(1)}% — planet will accumulate pollution this turn.
      <button class="fix-eco-btn" onclick={() => handleSliderChange('ecoResources', minEcoPct)}>
        Fix
      </button>
    </p>
  {/if}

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

  .stat.terraforming .value,
  .stat.terraforming .next-turn {
    color: #3fb950;
  }

  .label {
    font-size: 0.7rem;
    color: #8b949e;
    text-transform: uppercase;
  }

  .value {
    font-size: 0.9rem;
  }

  .next-turn {
    font-size: 0.72rem;
    color: #6e7681;
  }

  .next-turn.warn {
    color: #d29922;
  }

  .sliders {
    display: flex;
    flex-direction: column;
    gap: 0.5rem;
  }

  .slider-row {
    display: grid;
    grid-template-columns: 80px 1fr 44px 20px;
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

  input[type='range'].locked-track {
    accent-color: #8b949e;
  }

  .lock-btn {
    background: none;
    border: none;
    cursor: pointer;
    font-size: 0.75rem;
    padding: 0;
    line-height: 1;
    opacity: 0.4;
  }

  .lock-btn:hover {
    opacity: 0.8;
  }

  .lock-btn.is-locked {
    opacity: 1;
  }

  .lock-btn.hidden {
    visibility: hidden;
    pointer-events: none;
  }

  .pollution-warning {
    margin: 0.5rem 0 0;
    font-size: 0.75rem;
    color: #f85149;
  }

  .fix-eco-btn {
    background: none;
    border: 1px solid #f85149;
    border-radius: 3px;
    color: #f85149;
    cursor: pointer;
    font-family: monospace;
    font-size: 0.75rem;
    padding: 0.1rem 0.4rem;
    margin-left: 0.4rem;
    vertical-align: middle;
  }

  .fix-eco-btn:hover {
    background: #f8514920;
  }

  .slider-row.highlight {
    animation: waste-flash 2s ease-in-out infinite;
  }

  @keyframes waste-flash {
    0%, 100% {
      background: transparent;
    }
    50% {
      background: rgba(210, 153, 34, 0.15);
    }
  }

  @media (max-width: 900px) {
    .stats-grid {
      grid-template-columns: 1fr 1fr;
      gap: 0.3rem 0.5rem;
      margin-bottom: 0.6rem;
    }

    .stat {
      flex-direction: row;
      align-items: baseline;
      gap: 0.3rem;
    }

    .label {
      font-size: 0.65rem;
      flex-shrink: 0;
    }

    .value {
      font-size: 0.75rem;
    }

    .next-turn {
      font-size: 0.65rem;
    }

    .slider-row {
      grid-template-columns: 68px 1fr 36px 16px;
      gap: 0.3rem;
      font-size: 0.72rem;
    }

    .focus-label {
      font-size: 0.72rem;
    }

    .slider-value {
      font-size: 0.72rem;
    }
  }
</style>
