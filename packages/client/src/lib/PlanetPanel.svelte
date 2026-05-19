<script lang="ts">
  import type {
    PlanetWithStats,
    Player,
    PlanetSpecialBonus,
  } from "@mooo/shared";
  import {
    calculatePlanetStats,
    applySliderChange,
    parseLockedSliders,
    serializeLockedSliders,
    computeMinEcoPct,
    transferFocus,
    validateSliderValue,
    validateLockedSliders,
    ensureSliderSum,
  } from "@mooo/shared";
  import type { SliderKey } from "@mooo/shared";
  import { queuePlanetUpdate } from "../stores/gameStore.js";

  let {
    planet,
    player,
    planetSpecials,
    onsliderchange,
  }: {
    planet: PlanetWithStats;
    player: Player;
    planetSpecials: PlanetSpecialBonus[];
    /** Called whenever slider values change, with the planet id and current slider state. */
    onsliderchange?: (
      planetId: number,
      sliders: Record<SliderKey, number>,
    ) => void;
  } = $props();

  const SLIDER_KEYS: SliderKey[] = [
    "shipResources",
    "defenseResources",
    "industryResources",
    "ecoResources",
    "researchResources",
  ];

  const SLIDER_LABELS: Record<SliderKey, string> = {
    shipResources: "Ships",
    defenseResources: "Defense",
    industryResources: "Industry",
    ecoResources: "Ecology",
    researchResources: "Research",
  };

  const planetImageSize = $derived(
    PLANET_SIZE_PX[planet.size] ?? DEFAULT_PLANET_SIZE_PX,
  );

  const specialsMap = $derived(buildSpecialsMap(planetSpecials));

  const activeSpecials = $derived(parsePlanetSpecials(planet.special));

  /**
   * Build the local editable slider state for a specific planet.
   * Applies queued slider updates from localStorage if available.
   *
   * @param p - Planet record used as source-of-truth for current slider values.
   * @returns Slider value object keyed by resource slider name.
   */
  function sliderStateFromPlanet(
    p: PlanetWithStats,
  ): Record<SliderKey, number> {
    const queued = getPendingInput().planets?.[p.id.toString()];
    return {
      shipResources: queued?.shipResources ?? p.shipResources,
      defenseResources: queued?.defenseResources ?? p.defenseResources,
      industryResources: queued?.industryResources ?? p.industryResources,
      ecoResources: queued?.ecoResources ?? p.ecoResources,
      researchResources: queued?.researchResources ?? p.researchResources,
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
        ? (p.focus as SliderKey)
        : "industryResources";
  }

  let sliders: Record<SliderKey, number> = $state(
    sliderStateFromPlanet(planet),
  );
  let focus: SliderKey = $state(focusFromPlanet(planet));
  let locked: Set<SliderKey> = $state(parseLockedSliders(planet.lockedSliders));

  let lastPlanetId = $state(planet.id);

  // Sync local controls from the planet prop only when switching to a different planet.
  // This preserves user modifications when the same planet's data updates (e.g., after next turn).
  $effect(() => {
    const currentPlanetId = planet.id;
    if (currentPlanetId !== lastPlanetId) {
      sliders = sliderStateFromPlanet(planet);
      focus = focusFromPlanet(planet);
      const queuedLocked =
        getPendingInput().planets?.[currentPlanetId.toString()]?.lockedSliders;
      locked = queuedLocked
        ? parseLockedSliders(queuedLocked as string)
        : parseLockedSliders(planet.lockedSliders);
      lastPlanetId = currentPlanetId;
    }
  });

  // Projected stats using the shared pure function — same logic as the server
  const projectedStats = $derived(
    calculatePlanetStats({ ...planet, ...sliders }, player, planetSpecials),
  );

  const effectiveMaxPop = $derived(
    Math.max(0.1, planet.max_pop - planet.pollution / 10),
  );

  // Estimated planet state after one turn given current slider positions
  const nextTurnPlanet = $derived(
    applyTurnToPlanet({ ...planet, ...sliders }, player, planetSpecials).planet,
  );

  // Stats for the projected next-turn planet (used for GDP projection)
  const nextTurnStats = $derived(
    calculatePlanetStats(nextTurnPlanet, player, planetSpecials),
  );

  // Minimum eco % needed to avoid accumulating pollution this turn.
  const minEcoPct = $derived(computeMinEcoPct(projectedStats));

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
    queuePlanetUpdate(planet.id, "focus", focus);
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
      queuePlanetUpdate(
        planet.id,
        "lockedSliders",
        serializeLockedSliders(locked),
      );
    }
    sliders = transferFocus(sliders, focus, key);
    focus = key;
    for (const k of SLIDER_KEYS) {
      queuePlanetUpdate(planet.id, k, sliders[k]);
    }
    queuePlanetUpdate(planet.id, "focus", focus);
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
      queuePlanetUpdate(planet.id, "lockedSliders", serialized);
    }
  }
</script>

<div class="planet-panel">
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
            >{special}</span
          >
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

  <div class="stats-grid">
    <div class="stat">
      <span class="label">Population</span>
      <span class="value"
        >{planet.population.toFixed(1)} / {effectiveMaxPop.toFixed(1)}</span
      >
      <span class="next-turn">→ {nextTurnPlanet.population.toFixed(1)}</span>
    </div>
    <div class="stat">
      <span class="label">Industry</span>
      <span class="value"
        >{planet.industry.toFixed(1)} / {projectedStats.max_industry.toFixed(
          1,
        )}</span
      >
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
    {#if planet.pollution > 0 || nextTurnPlanet.pollution > 0}
      <div class="stat warn">
        <span class="label">Pollution</span>
        <span class="value">{planet.pollution.toFixed(2)}</span>
        <span
          class="next-turn"
          class:warn={nextTurnPlanet.pollution > planet.pollution}
          >→ {nextTurnPlanet.pollution.toFixed(2)}</span
        >
      </div>
    {/if}
  </div>

  <div class="sliders">
    {#each SLIDER_KEYS as key}
      <div class="slider-row" class:is-locked={locked.has(key)}>
        <button
          class="focus-label"
          class:is-focus={focus === key}
          onclick={() => handleFocusClick(key)}
          title="Click to set as focus (absorbs remainder)"
          >{SLIDER_LABELS[key]}{focus === key ? "*" : ""}</button
        >
        <input
          id="slider-{planet.id}-{key}"
          type="range"
          min="0"
          max="100"
          step="1"
          aria-label="{SLIDER_LABELS[key]} allocation"
          value={sliders[key]}
          oninput={(e) =>
            handleSliderChange(
              key,
              Number((e.currentTarget as HTMLInputElement).value),
            )}
          class:locked-track={locked.has(key)}
        />
        <span class="slider-value">{sliders[key].toFixed(1)}%</span>
        <button
          class="lock-btn"
          class:is-locked={locked.has(key)}
          class:hidden={focus === key}
          onclick={() => handleLockClick(key)}
          title={locked.has(key) ? "Unlock slider" : "Lock slider"}
          aria-label={locked.has(key)
            ? `Unlock ${SLIDER_LABELS[key]}`
            : `Lock ${SLIDER_LABELS[key]}`}
          aria-pressed={locked.has(key)}
          >{locked.has(key) ? "\uD83D\uDD12" : "\uD83D\uDD13"}</button
        >
      </div>
    {/each}
  </div>

  {#if sliders.ecoResources < minEcoPct}
    <p class="pollution-warning">
      Ecology below {minEcoPct.toFixed(1)}% — planet will accumulate pollution
      this turn.
      <button
        class="fix-eco-btn"
        onclick={() => handleSliderChange("ecoResources", minEcoPct)}
      >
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
    font-size: 1.1rem;
    color: #e6edf3;
    white-space: nowrap;
    overflow: hidden;
    text-overflow: ellipsis;
  }

  .planet-meta {
    display: flex;
    gap: 0.4rem;
    flex-wrap: wrap;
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
    cursor: help;
  }

  .specials-list {
    display: flex;
    flex-direction: column;
    gap: 0.2rem;
    margin-bottom: 0.75rem;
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

  input[type="range"] {
    width: 100%;
    accent-color: #58a6ff;
  }

  input[type="range"].locked-track {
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
</style>
