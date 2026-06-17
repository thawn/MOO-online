# Contributing

## Svelte state management pattern

**Canonical pattern for editable props: `localX` + `effectiveX = $derived(localX ?? prop)`**

When a component receives a value from a prop that the user can edit (sliders, allocation, focus, locked), use this pattern:

```ts
/** Local edits — `null` means "use server values". */
let localSliders: Record<SliderKey, number> | null = $state(null);
let localFocus: SliderKey | null = $state(null);
let localLocked: Set<SliderKey> | null = $state(null);

// Derive from local edits OR fall back to prop (always valid, never zero-initialized)
const effectiveSliders = $derived(localSliders ?? sliderStateFromPlanet(planet));
const effectiveFocus = $derived(localFocus ?? focusFromPlanet(planet));
const effectiveLocked = $derived(localLocked ?? parseLockedSliders(planet.lockedSliders));

// Detect prop changes (e.g. next turn, planet switch) and discard stale local edits
let prevPlanetId = $state(0);
let prevTurn = $state(0);
$effect(() => {
  const currentPlanetId = planet.id;
  const currentTurn = $turn;
  if (prevPlanetId !== 0 && (currentPlanetId !== prevPlanetId || currentTurn !== prevTurn)) {
    localSliders = null;
    localFocus = null;
    localLocked = null;
  }
  prevPlanetId = currentPlanetId;
  prevTurn = currentTurn;
});
```

Handler pattern — initialize `localX` from `effectiveX` on first edit, then mutate `localX`:

```ts
function handleSliderChange(key: SliderKey, newValue: number) {
  if (localSliders === null) localSliders = { ...effectiveSliders };
  localSliders = applySliderChange(localSliders, key, newValue, effectiveFocus, effectiveLocked);
  // ... persist
}
```

**Why this pattern:**

- `$derived` evaluates eagerly during render, before `$effect` runs — zero-initialized `$state` causes `ensureSliderSum` crashes
- `effectiveX` always has a valid value (from prop) regardless of `localX` being null
- All template references and `$derived` computations use `effectiveX`
- `$effect` tracks identity changes (planet id, turn, prop reference) to clear stale edits
- **Never** initialize `$state` from a prop and then sync in `$effect` — this causes Svelte warnings and race conditions

**Files using this pattern:** `PlanetPanel.svelte`, `ResearchModal.svelte`
