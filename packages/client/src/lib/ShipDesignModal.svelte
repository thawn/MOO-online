<script lang="ts">
  import type {
    ShipDesign,
    ShipHullSize,
    ShipComponent,
    HullSizeName,
    ComponentEffects,
  } from '@mooo/shared';
  import {
    validateShipDesign,
    computeShipCost,
    computeShipHP,
    computeShipAttack,
    computeShipShield,
    computeFTLDriveSlots,
    computeFTLDriveCost,
    HULL_ORDER,
  } from '@mooo/shared';
  import { api, ApiError } from '../api/client.js';
  import { requestConfirmation } from './confirmAction.js';
  import { modalClose } from './modalClose.js';

  let {
    currentPlayer,
    shipDesigns,
    hullSizes,
    allShipComponents,
    researchedTechIds,
    researchedTechNames = [],
    onClose = (() => {}) as () => void,
    onDesignSaved = (() => {}) as () => void,
    onBack = null,
  }: {
    currentPlayer: number;
    shipDesigns: ShipDesign[];
    hullSizes: ShipHullSize[];
    allShipComponents: ShipComponent[];
    researchedTechIds: number[];
    researchedTechNames: string[];
    onClose: () => void;
    onDesignSaved: () => void;
    onBack: (() => void) | null;
  } = $props();

  let name = $state('');
  let hullSize = $state<HullSizeName>('small');
  let components = $state<string[]>([]);
  let editingDesignId = $state<number | null>(null);
  let error = $state('');
  let isLoading = $state(false);

  const hullMap = $derived(new Map(hullSizes.map((h) => [h.name, h])));
  const compMap = $derived(new Map(allShipComponents.map((c) => [c.name, c])));

  const sortedHulls = $derived(
    HULL_ORDER.filter((h) => hullMap.has(h)).map((h) => hullMap.get(h)!)
  );

  let selectedHull = $derived(hullMap.get(hullSize));
  let usedSlots = $derived(components.reduce((sum, c) => sum + componentSlots(c), 0));
  let maxSlots = $derived(selectedHull?.slots ?? 0);
  let slotPercentage = $derived(maxSlots > 0 ? (usedSlots / maxSlots) * 100 : 0);

  let availableComponents = $derived(
    allShipComponents.filter((c) => {
      if (!c.tech_name) return true;
      return researchedTechNames.includes(c.tech_name);
    })
  );

  let lockedComponents = $derived(
    allShipComponents.filter((c) => {
      if (!c.tech_name) return false;
      return !researchedTechNames.includes(c.tech_name);
    })
  );

  let validation = $derived(validateShipDesign(hullSize, components, hullSizes, allShipComponents));
  let cost = $derived(computeShipCost(hullSize, components, hullSizes, allShipComponents));
  let hp = $derived(computeShipHP(hullSize, components, hullSizes, allShipComponents));
  let attack = $derived(computeShipAttack(components, allShipComponents));
  let shield = $derived(computeShipShield(components, allShipComponents));

  let baseHullHp = $derived(selectedHull?.base_hp ?? 0);
  let armorBonus = $derived(hp - baseHullHp);

  let hasFTL = $derived(components.includes('ftl_drive'));
  let hasColonyBase = $derived(components.includes('colony_base'));
  let podCount = $derived(components.filter((c) => c === 'colony_pod').length);
  let podPop = $derived(
    podCount > 0
      ? ((compMap.get('colony_pod')?.effects as ComponentEffects)?.transport_pop ?? 0) * podCount
      : 0
  );
  let basePop = $derived(
    hasColonyBase ? ((compMap.get('colony_base')?.effects as ComponentEffects)?.pop ?? 0) : 0
  );

  function formatComponentName(compName: string): string {
    const comp = compMap.get(compName);
    if (!comp) return compName;
    return comp.name
      .split('_')
      .map((w) => w.charAt(0).toUpperCase() + w.slice(1))
      .join(' ');
  }

  function formatHullName(hName: string): string {
    return hName.charAt(0).toUpperCase() + hName.slice(1);
  }

  function getTechName(techName: string | undefined): string {
    const techNameString = techName ?? '';
    return techNameString
      .split('_')
      .map((w) => w.charAt(0).toUpperCase() + w.slice(1))
      .join(' ');
  }

  function componentSlots(compName: string): number {
    return compName === 'ftl_drive'
      ? computeFTLDriveSlots(hullSize, hullSizes)
      : (compMap.get(compName)?.slot_cost ?? 0);
  }

  function componentCost(comp: ShipComponent): number {
    return comp.name === 'ftl_drive'
      ? computeFTLDriveCost(hullSize, hullSizes, allShipComponents)
      : comp.production_cost;
  }

  function canAddComponent(compName: string): boolean {
    const comp = compMap.get(compName);
    if (!comp) return false;
    if (comp.tech_name && !researchedTechNames.includes(comp.tech_name)) return false;
    if (comp.min_hull_size) {
      const hullRankOrder = HULL_ORDER;
      const currentRank = hullRankOrder.indexOf(hullSize);
      const requiredRank = hullRankOrder.indexOf(comp.min_hull_size as HullSizeName);
      if (currentRank < requiredRank) return false;
    }
    return usedSlots + componentSlots(compName) <= maxSlots;
  }

  function addComponent(compName: string) {
    if (!canAddComponent(compName)) return;
    components = [...components, compName];
    error = '';
  }

  function removeComponent(index: number) {
    components = components.filter((_, i) => i !== index);
    error = '';
  }

  function resetForm() {
    name = '';
    hullSize = 'small';
    components = [];
    editingDesignId = null;
    error = '';
  }

  function loadTemplate(design: ShipDesign) {
    const match = design.name.match(/^(.+?)\s+(\d+)$/);
    const baseName = match ? match[1] : design.name;
    let maxNum = 1;
    for (const d of shipDesigns) {
      if (d.name === baseName) continue;
      const m = d.name.match(
        new RegExp(`^${baseName.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}\\s+(\\d+)$`)
      );
      if (m) {
        const n = parseInt(m[1], 10);
        if (n >= maxNum) maxNum = n + 1;
      }
    }
    name = `${baseName} ${maxNum}`;
    hullSize = design.hull_size as HullSizeName;
    components = [...design.components];
    editingDesignId = design.id;
    error = '';
  }

  async function saveDesign() {
    if (!validation.valid) return;
    if (!name.trim()) {
      error = 'Design name is required';
      return;
    }
    error = '';
    isLoading = true;
    try {
      await api.createShipDesign({
        currentPlayer,
        name: name.trim(),
        hull_size: hullSize,
        components,
      });
      resetForm();
      onDesignSaved();
    } catch (err) {
      if (err instanceof ApiError) {
        const bodyMessage =
          err.body && typeof err.body === 'object' && 'message' in err.body
            ? String((err.body as { message: unknown }).message)
            : err.message;
        error =
          err.status === 409
            ? 'A design with this name already exists'
            : bodyMessage.replace(/^Invalid ship design:\s*/, '');
      } else {
        error = err instanceof Error ? err.message : 'Failed to save design';
      }
    } finally {
      isLoading = false;
    }
  }

  async function deleteCurrentDesign() {
    if (editingDesignId == null) return;
    const confirmed = await requestConfirmation(`Delete design "${name}"? This cannot be undone.`);
    if (!confirmed) return;
    error = '';
    isLoading = true;
    try {
      await api.deleteShipDesign({ currentPlayer, design_id: editingDesignId! });
      resetForm();
      onDesignSaved();
    } catch (err) {
      if (
        err instanceof ApiError &&
        err.body &&
        typeof err.body === 'object' &&
        'message' in err.body
      ) {
        error = String((err.body as { message: unknown }).message);
      } else {
        error = err instanceof Error ? err.message : 'Failed to delete design';
      }
    } finally {
      isLoading = false;
    }
  }
</script>

<div class="modal-backdrop" role="presentation" use:modalClose={{ onClose }}>
  <div
    class="modal"
    role="dialog"
    aria-modal="true"
    aria-label="Ship Design"
    tabindex="-1"
    onclick={(e) => e.stopPropagation()}
    onkeydown={(e) => e.stopPropagation()}
  >
    <div class="modal-header">
      <h2>Ship Design</h2>
      {#if onBack}
        <button class="secondary back-btn" onclick={onBack}>← Back</button>
      {:else}
        <button class="close-btn" onclick={onClose} aria-label="Close">&times;</button>
      {/if}
    </div>

    <div class="modal-body">
      {#if error}
        <div class="error-banner">{error}</div>
      {/if}

      <div class="design-form">
        <div class="form-group">
          <label for="design-template">Template</label>
          <select
            id="design-template"
            value=""
            onchange={(e) => {
              const design = shipDesigns.find(
                (d) => d.id === Number((e.target as HTMLSelectElement).value)
              );
              if (design) loadTemplate(design);
            }}
          >
            <option value="">Start from scratch</option>
            {#each shipDesigns as design}
              <option value={design.id}>{design.name} ({design.hull_size})</option>
            {/each}
          </select>
        </div>

        <div class="form-group">
          <label for="design-name">Design Name</label>
          <input id="design-name" type="text" bind:value={name} placeholder="My Great Ship" />
        </div>

        <div class="form-group">
          <div class="label" id="hull-size-label">Hull Size</div>
          <div class="hull-selector" role="group" aria-labelledby="hull-size-label">
            {#each sortedHulls as hull}
              <button
                class="hull-btn {hull.name === hullSize ? 'selected' : ''}"
                onclick={() => {
                  hullSize = hull.name;
                  error = '';
                }}
              >
                <span class="hull-name">{formatHullName(hull.name)}</span>
                <span class="hull-slots">{hull.slots} slots</span>
                <span class="hull-hp">HP {hull.base_hp}</span>
              </button>
            {/each}
          </div>
        </div>

        <div class="form-group">
          <div class="label" id="avail-comps-label">Available Components</div>
          <div class="components-grid" role="group" aria-labelledby="avail-comps-label">
            {#each availableComponents as comp}
              <button
                class="comp-btn {canAddComponent(comp.name) ? '' : 'disabled-comp'}"
                onclick={() => addComponent(comp.name)}
              >
                <span class="comp-name">{formatComponentName(comp.name)}</span>
                <span class="comp-costs">
                  {componentSlots(comp.name)} slot{componentSlots(comp.name) > 1 ? 's' : ''} · {componentCost(
                    comp
                  )} PP
                </span>
              </button>
            {/each}
            {#if lockedComponents.length > 0}
              <div class="locked-section">
                <div class="locked-heading">🔒 Locked Components</div>
                {#each lockedComponents as comp}
                  <div
                    class="comp-btn locked"
                    title="Requires: {getTechName(comp.tech_name ?? undefined)}"
                  >
                    <span class="comp-name">{formatComponentName(comp.name)}</span>
                    <span class="comp-costs">
                      {componentSlots(comp.name)} slot{componentSlots(comp.name) > 1 ? 's' : ''} · {componentCost(
                        comp
                      )} PP
                    </span>
                    <span class="lock-hint"
                      >Requires: {getTechName(comp.tech_name ?? undefined)}</span
                    >
                  </div>
                {/each}
              </div>
            {/if}
          </div>
        </div>

        <div class="form-group">
          <div class="label" id="equipped-comps-label">
            Equipped Components
            <span class="slot-indicator">
              ({usedSlots}/{maxSlots} slots {slotPercentage.toFixed(0)}%)
            </span>
          </div>
          <div class="slot-bar">
            <div
              class="slot-fill {validation.valid ? '' : 'over'}"
              style="width: {Math.min(slotPercentage, 100)}%"
            ></div>
          </div>
          {#if components.length > 0}
            <div class="equipped-list">
              {#each components as comp, i}
                <div class="equipped-chip">
                  <span class="comp-name">{formatComponentName(comp)}</span>
                  <span class="comp-slots"
                    >{componentSlots(comp)} slot{componentSlots(comp) > 1 ? 's' : ''}</span
                  >
                  <button
                    class="remove-btn"
                    onclick={() => removeComponent(i)}
                    aria-label="Remove component">&times;</button
                  >
                </div>
              {/each}
            </div>
          {:else}
            <div class="empty-state">Click components above to equip them</div>
          {/if}
        </div>
      </div>

      <div class="stats-panel">
        <h3>Ship Stats</h3>

        <div class="stat-row">
          <span class="stat-label">HP</span>
          <span class="stat-value">{hp}</span>
          <span class="stat-detail">({baseHullHp} base + {armorBonus} armor)</span>
        </div>

        <div class="stat-row">
          <span class="stat-label">Attack</span>
          <span class="stat-value">{attack}</span>
        </div>

        <div class="stat-row">
          <span class="stat-label">Shield</span>
          <span class="stat-value">{shield}</span>
        </div>

        <div class="stat-row">
          <span class="stat-label">Cost</span>
          <span class="stat-value">{cost} PP</span>
        </div>

        <div class="capabilities">
          {#if hasFTL}<span class="capability ftl">FTL</span>{/if}
          {#if hasColonyBase}<span class="capability colony">Colony Ship</span>{/if}
          {#if podCount > 0}<span class="capability transport"
              >Transport ({podPop.toFixed(1)} pop)</span
            >{/if}
        </div>

        {#if !validation.valid && validation.errors.length > 0}
          <div class="validation-errors">
            {#each validation.errors as err}
              <div class="validation-error">{err}</div>
            {/each}
          </div>
        {/if}
      </div>
    </div>

    <div class="modal-actions">
      <button class="secondary" onclick={resetForm}>Reset</button>
      {#if editingDesignId != null}
        <button class="danger" onclick={deleteCurrentDesign} disabled={isLoading}>Delete</button>
      {/if}
      <button
        class="primary"
        onclick={saveDesign}
        disabled={!validation.valid || !name.trim() || isLoading}
      >
        {isLoading ? 'Saving...' : 'Save Design'}
      </button>
    </div>
  </div>
</div>

<style>
  .modal-backdrop {
    position: fixed;
    inset: 0;
    background: rgba(1, 4, 9, 0.65);
    z-index: 1000;
    display: flex;
    align-items: center;
    justify-content: center;
    padding: 1rem;
  }

  .modal {
    background: #161b22;
    border: 1px solid #30363d;
    border-radius: 6px;
    max-width: 900px;
    max-height: 90vh;
    overflow-y: auto;
    width: 100%;
  }

  .modal-header {
    display: flex;
    justify-content: space-between;
    align-items: center;
    padding: 1rem 1.5rem;
    border-bottom: 1px solid #30363d;
  }

  .modal-header h2 {
    margin: 0;
    color: #e6edf3;
    font-size: 1.1rem;
  }

  .close-btn {
    background: none;
    border: none;
    color: #8b949e;
    font-size: 1.5rem;
    cursor: pointer;
    padding: 0.25rem;
    line-height: 1;
  }

  .close-btn:hover {
    color: #e6edf3;
  }

  .back-btn {
    background: #21262d;
    border: 1px solid #30363d;
    border-radius: 4px;
    color: #c9d1d9;
    cursor: pointer;
    font-family: monospace;
    font-size: 0.85rem;
    padding: 0.35rem 0.8rem;
  }

  .back-btn:hover {
    background: #30363d;
  }

  .modal-body {
    padding: 1.5rem;
  }

  .error-banner {
    background: #2d1215;
    border: 1px solid #f85149;
    border-radius: 4px;
    padding: 0.5rem 0.75rem;
    color: #f85149;
    margin-bottom: 1rem;
    font-size: 0.8rem;
  }

  .design-form {
    margin-bottom: 1.5rem;
  }

  .form-group {
    margin-bottom: 1rem;
  }

  .form-group label {
    display: block;
    color: #8b949e;
    font-size: 0.75rem;
    margin-bottom: 0.25rem;
  }

  select,
  input[type='text'] {
    width: 100%;
    background: #21262d;
    padding: 0.375rem 0.5rem;
    border: 1px solid #30363d;
    border-radius: 4px;
    color: #c9d1d9;
    font-size: 0.85rem;
    box-sizing: border-box;
  }

  select:focus,
  input[type='text']:focus {
    outline: none;
    border-color: #58a6ff;
  }

  .hull-selector {
    display: flex;
    gap: 0.375rem;
    flex-wrap: wrap;
  }

  .hull-btn {
    flex: 1;
    min-width: 100px;
    background: #21262d;
    border: 1px solid #30363d;
    border-radius: 4px;
    padding: 0.5rem;
    cursor: pointer;
    display: flex;
    flex-direction: column;
    gap: 2px;
    align-items: center;
    transition: border-color 0.15s;
  }

  .hull-btn:hover {
    border-color: #58a6ff;
  }

  .hull-btn.selected {
    border-color: #58a6ff;
    background: #1a3a5c;
  }

  .hull-name {
    color: #e6edf3;
    font-size: 0.8rem;
    font-weight: 600;
  }

  .hull-slots,
  .hull-hp {
    color: #8b949e;
    font-size: 0.7rem;
  }

  .components-grid {
    display: flex;
    flex-wrap: wrap;
    gap: 0.375rem;
  }

  .comp-btn {
    background: #21262d;
    border: 1px solid #30363d;
    border-radius: 4px;
    padding: 0.375rem 0.625rem;
    cursor: pointer;
    display: flex;
    flex-direction: column;
    gap: 2px;
    transition: border-color 0.15s;
    min-width: 200px;
  }

  .comp-btn:hover {
    border-color: #58a6ff;
  }

  .comp-name {
    color: #c9d1d9;
    font-size: 0.8rem;
  }

  .comp-costs {
    color: #8b949e;
    font-size: 0.65rem;
  }

  .locked-section {
    width: 100%;
    margin-top: 0.5rem;
    padding-top: 0.5rem;
    border-top: 1px solid #30363d;
  }

  .locked-heading {
    color: #6e7681;
    font-size: 0.75rem;
    margin-bottom: 0.375rem;
  }

  .comp-btn.locked {
    background: #0d1117;
    border-color: #21262d;
    opacity: 0.6;
    cursor: not-allowed;
    margin-bottom: 0.25rem;
  }

  .lock-hint {
    color: #6e7681;
    font-size: 0.6rem;
    font-style: italic;
  }

  .slot-indicator {
    color: #58a6ff;
    margin-left: 0.5rem;
  }

  .slot-bar {
    height: 6px;
    background: #21262d;
    border-radius: 3px;
    overflow: hidden;
    margin-bottom: 0.5rem;
  }

  .slot-fill {
    height: 100%;
    background: #3fb950;
    transition:
      width 0.15s,
      background 0.15s;
  }

  .slot-fill.over {
    background: #f85149;
  }

  .equipped-list {
    display: flex;
    flex-wrap: wrap;
    gap: 0.375rem;
  }

  .equipped-chip {
    background: #1a3a5c;
    border: 1px solid #58a6ff;
    border-radius: 4px;
    padding: 0.25rem 0.25rem 0.25rem 0.5rem;
    display: inline-flex;
    align-items: center;
    gap: 0.375rem;
    font-size: 0.75rem;
  }

  .equipped-chip .comp-name {
    color: #e6edf3;
  }

  .equipped-chip .comp-slots {
    color: #8b949e;
    font-size: 0.65rem;
  }

  .remove-btn {
    background: none;
    border: none;
    color: #f85149;
    cursor: pointer;
    font-size: 1rem;
    padding: 0;
    line-height: 1;
  }

  .remove-btn:hover {
    color: #ff6b6b;
  }

  .empty-state {
    color: #6e7681;
    font-size: 0.75rem;
    font-style: italic;
    padding: 0.75rem;
    text-align: center;
  }

  .stats-panel {
    background: #0d1117;
    border: 1px solid #30363d;
    border-radius: 6px;
    padding: 1rem;
  }

  .stats-panel h3 {
    color: #8b949e;
    font-size: 0.75rem;
    margin: 0 0 0.75rem;
    text-transform: uppercase;
    letter-spacing: 0.05em;
  }

  .stat-row {
    margin-bottom: 0.5rem;
  }

  .stat-label {
    color: #8b949e;
    font-size: 0.8rem;
    margin-right: 0.5rem;
  }

  .stat-value {
    color: #e6edf3;
    font-size: 0.9rem;
    font-weight: 600;
  }

  .stat-detail {
    color: #6e7681;
    font-size: 0.7rem;
    margin-left: 0.25rem;
  }

  .capabilities {
    display: flex;
    flex-wrap: wrap;
    gap: 0.375rem;
    margin: 0.75rem 0;
  }

  .capability {
    font-size: 0.7rem;
    padding: 0.2rem 0.5rem;
    border-radius: 3px;
    font-weight: 500;
  }

  .capability.ftl {
    background: #1a3a5c;
    border: 1px solid #58a6ff;
    color: #58a6ff;
  }

  .capability.colony {
    background: #1a4a2a;
    border: 1px solid #3fb950;
    color: #3fb950;
  }

  .capability.transport {
    background: #3d2a1a;
    border: 1px solid #d29922;
    color: #d29922;
  }

  .validation-errors {
    margin-top: 0.75rem;
    padding-top: 0.75rem;
    border-top: 1px solid #30363d;
  }

  .validation-error {
    color: #f85149;
    font-size: 0.75rem;
    margin-bottom: 0.25rem;
    padding-left: 0.5rem;
    border-left: 2px solid #f85149;
  }

  .modal-actions {
    display: flex;
    justify-content: flex-end;
    gap: 0.5rem;
    padding: 1rem 1.5rem;
    border-top: 1px solid #30363d;
  }

  .modal-actions button {
    background: #21262d;
    border: 1px solid #30363d;
    border-radius: 4px;
    padding: 0.375rem 0.75rem;
    font-size: 0.8rem;
    cursor: pointer;
    color: #c9d1d9;
  }

  .modal-actions button:hover {
    border-color: #8b949e;
  }

  .modal-actions button:disabled {
    opacity: 0.5;
    cursor: not-allowed;
  }

  .modal-actions button.primary {
    background: #238636;
    border-color: #238636;
    color: #fff;
  }

  .modal-actions button.primary:hover:not([disabled]) {
    background: #2ea043;
  }

  .modal-actions button.danger {
    background: #4a1515;
    border-color: #f85149;
    color: #f85149;
  }

  .modal-actions button.danger:hover {
    background: #5c1a1a;
  }

  .modal-actions button.secondary {
    color: #8b949e;
  }

  @media (max-width: 600px) {
    .modal {
      max-width: 98vw;
      max-height: 95vh;
    }

    .modal-body {
      padding: 1rem;
    }

    .hull-btn {
      min-width: 80px;
      padding: 0.375rem;
    }

    .comp-btn {
      min-width: 140px;
    }

    .modal-actions {
      flex-wrap: wrap;
      padding: 0.75rem 1rem;
    }
  }
</style>
