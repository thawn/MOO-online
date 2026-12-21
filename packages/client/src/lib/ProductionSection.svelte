<script lang="ts">
  import type {
    ShipDesign,
    ShipBuildQueueItem,
    PlanetWithStats,
    ShipHullSize,
    ShipComponent,
    Star,
  } from '@mooo/shared';
  import { computeShipCost, computePpBreakdown, SHIP_UPKEEP_CONFIG } from '@mooo/shared';
  import {
    GripVertical,
    Infinity as InfinityIcon,
    RotateCw,
    TriangleExclamationPoint,
    X,
  } from '@lucide/svelte';
  import Icon from './Icon.svelte';
  import { computeQueueItemProgress } from './economy.js';

  let {
    designs,
    selectedDesignId,
    setSelectedDesignId,
    starBuildQueue,
    hullSizes,
    shipComponents,
    ownedStarPlanets,
    livePlanetSliders,
    stars,
    starId,
    deploymentTargetStarId,
    emergencyFundingPp = 0,
    playerCredits = 0,
    warnShipWaste = false,
    canRepeat = false,
    hasTradeGoods = false,
    loading = false,
    creditsNeededForItem,
    starShipOutput,
    systemCreditsPerTurn,
    starBuildQueueETA,
    handleBuildShip,
    handleRepeatQueueItem,
    handleBuildTradeGoods,
    handleRemoveQueueItem,
    handleAllocateCredits,
    handleAllocateAllCredits,
    startQueueDrag,
    dragState,
    deploymentSourceStarId,
    onDeploymentStart,
    onDeploymentCancel,
    changeAllForStarId,
    isChangeAllMode,
    onChangeAllStart,
    onChangeAllCancel,
    starsDeployingHere,
  }: {
    designs: ShipDesign[];
    selectedDesignId: number | null;
    setSelectedDesignId: (id: number | null) => void;
    starBuildQueue: ShipBuildQueueItem[];
    hullSizes: ShipHullSize[];
    shipComponents: ShipComponent[];
    ownedStarPlanets: PlanetWithStats[];
    livePlanetSliders: Record<number, Record<string, number>>;
    stars: Star[];
    starId: number;
    deploymentTargetStarId: number | null;
    emergencyFundingPp?: number;
    playerCredits?: number;
    warnShipWaste?: boolean;
    canRepeat?: boolean;
    hasTradeGoods?: boolean;
    loading?: boolean;
    creditsNeededForItem: (item: ShipBuildQueueItem) => number;
    starShipOutput: number;
    systemCreditsPerTurn: number;
    starBuildQueueETA: number[];
    handleBuildShip: (quantity: number) => Promise<boolean>;
    handleRepeatQueueItem: () => void;
    handleBuildTradeGoods: () => void;
    handleRemoveQueueItem: (itemId: number) => void;
    handleAllocateCredits: (item: ShipBuildQueueItem) => void;
    handleAllocateAllCredits: (items: ShipBuildQueueItem[]) => void;
    startQueueDrag: (e: PointerEvent, itemId: number) => void;
    dragState: {
      draggedItemId: number | null;
      dragOverItemId: number | 'end' | null;
    };
    deploymentSourceStarId: number | null;
    onDeploymentStart: (starId: number) => void;
    onDeploymentCancel: () => void;
    changeAllForStarId: number | null;
    isChangeAllMode: boolean;
    onChangeAllStart: (starId: number) => void;
    onChangeAllCancel: () => void;
    starsDeployingHere: number;
  } = $props();

  const selectedDesign = $derived(
    selectedDesignId !== null ? designs.find((d) => d.id === selectedDesignId) : undefined
  );

  let quantity = $state<number | undefined>(1);
  const validQuantity = $derived(
    typeof quantity === 'number' && Number.isSafeInteger(quantity) && quantity > 0
  );

  async function handleQueueBuild() {
    if (quantity === undefined) return;
    if (await handleBuildShip(quantity)) {
      quantity = 1;
    }
  }

  const tradeGoodsCount = $derived(starBuildQueue.filter((item) => item.is_trade_goods).length);

  const buyableItems = $derived(
    starBuildQueue.filter(
      (item) => !item.is_trade_goods && !item.is_repeat && creditsNeededForItem(item) > 0
    )
  );
  const buyAllCost = $derived(
    buyableItems.reduce((sum, item) => sum + creditsNeededForItem(item), 0)
  );

  const ppBreakdown = $derived(
    computePpBreakdown(starShipOutput, emergencyFundingPp, tradeGoodsCount)
  );

  const deploymentTargetStarName = $derived(
    deploymentTargetStarId !== null
      ? (stars.find((s) => s.id === deploymentTargetStarId)?.name ?? deploymentTargetStarId)
      : null
  );
</script>

{#if warnShipWaste}
  <div class="production-warn">
    <Icon icon={TriangleExclamationPoint} size="1em" /> Excess ship production is being wasted this turn.
  </div>
{/if}
<div class="production-header">
  <span class="production-label">Production</span>
  <span class="credits-display">+{systemCreditsPerTurn} cr/turn</span>
</div>

{#if ownedStarPlanets.length > 1}
  <div class="build-row">
    <label class="build-field-label" for="building-at-placeholder">Building at</label>
    <span class="build-star-planets">{ownedStarPlanets.map((p) => p.name).join(', ')}</span>
  </div>
{/if}

{#if stars && stars.length > 0}
  <button
    class="deployment-target-btn"
    class:active={deploymentSourceStarId !== null && deploymentSourceStarId === starId}
    onclick={() => {
      if (deploymentSourceStarId !== null && deploymentSourceStarId === starId) {
        onDeploymentCancel();
      } else {
        onDeploymentStart(starId);
      }
    }}
    title="Set automatic deployment target for ships built at this star"
  >
    {#if deploymentSourceStarId !== null && deploymentSourceStarId === starId}
      Selecting target…
    {:else if deploymentTargetStarId !== null}
      Change Deployment Target: {deploymentTargetStarName}
    {:else}
      Set Deployment Target
    {/if}
  </button>

  {#if starsDeployingHere > 0}
    <button
      class="deployment-target-btn change-all-btn"
      class:active={isChangeAllMode}
      onclick={() => {
        if (isChangeAllMode) {
          onChangeAllCancel();
        } else {
          onChangeAllStart(starId);
        }
      }}
      title={`Change deployment targets for all {starsDeployingHere} star(s) deploying to this system`}
    >
      {#if isChangeAllMode}
        Selecting target…
      {:else}
        Change All Deployment Targets
      {/if}
    </button>
  {/if}
{/if}

<div class="build-row">
  <label class="build-field-label" for="build-design-select">Design</label>
  <select
    id="build-design-select"
    class="build-select"
    value={selectedDesignId}
    onchange={(e) => setSelectedDesignId(Number((e.target as HTMLSelectElement).value))}
    disabled={loading || designs.length === 0}
  >
    {#each designs as d (d.id)}
      <option value={d.id}>{d.name} ({d.hull_size})</option>
    {/each}
  </select>
</div>

{#if selectedDesign}
  <div class="build-cost">
    Cost: {computeShipCost(
      selectedDesign.hull_size,
      selectedDesign.components,
      hullSizes,
      shipComponents
    )} PP
  </div>
{/if}

<div class="build-actions">
  <button
    class="build-btn"
    onclick={handleQueueBuild}
    disabled={loading ||
      ownedStarPlanets.length === 0 ||
      selectedDesignId === null ||
      !validQuantity}
    title="Add ship to build queue"
  >
    Queue Build
  </button>
  <input
    class="build-quantity"
    type="number"
    aria-label="Ship quantity"
    min="1"
    step="1"
    bind:value={quantity}
    disabled={loading}
  />
</div>

<button
  class="repeat-btn"
  onclick={handleRepeatQueueItem}
  disabled={loading || !canRepeat}
  title="Add repeat — permanently clones the item before it each time it completes"
>
  Repeat Previous
</button>

{#if !hasTradeGoods}
  <button
    class="build-gen-btn"
    onclick={handleBuildTradeGoods}
    disabled={loading}
    title="Add a trade goods — converts available PP into credits (2 PP = 1 credit/turn)"
  >
    Build Trade Goods (2PP = 1 credit)
  </button>
{/if}

{#if starBuildQueue.length > 0}
  <div class="queue-list" role="list">
    <div class="queue-header">
      <span class="queue-label">Queue</span>
      <span class="queue-output">
        {Math.round(starShipOutput)} PP/turn · {(() => {
          const parts: string[] = [];
          const efCr = Math.round(ppBreakdown.emergencyFundingPp);
          const tgCr = Math.round(ppBreakdown.tradeGoodsPp);
          const shipVal = Math.round(ppBreakdown.shipPp);
          if (efCr > 0) parts.push(`Emergency funding: ${efCr}`);
          if (tgCr > 0) parts.push(`Trade Goods: ${tgCr}`);
          parts.push(`Ships: ${shipVal}`);
          return parts.join(' · ');
        })()}
      </span>
    </div>
    {#if buyableItems.length > 0}
      <button
        class="buy-btn"
        onclick={() => handleAllocateAllCredits(buyableItems)}
        disabled={loading || playerCredits < buyAllCost}
        title={`Spend ${buyAllCost} credits to complete all queued ships`}
        >Buy All ({buyAllCost})</button
      >
    {/if}
    {#each starBuildQueue as item, idx (item.id)}
      {@const qDesign = item.design ?? (undefined as ShipDesign | undefined)}
      {@const eta = starBuildQueueETA[idx]}
      {@const isGen = item.is_trade_goods}
      {@const isRepeat = item.is_repeat}
      <div
        class="queue-item queue-drag-target"
        data-drag-id={item.id}
        draggable="true"
        class:drag-over={dragState.dragOverItemId === item.id}
        class:dragging={dragState.draggedItemId === item.id}
        class:generator={isGen}
        class:repeat={isRepeat}
        role="listitem"
      >
        <span
          class="queue-drag-handle"
          title="Drag to reorder"
          onpointerdown={(e) => startQueueDrag(e, item.id)}
          role="button"
          tabindex="0"
          onkeydown={(e: KeyboardEvent) => {
            e.stopPropagation();
            e.preventDefault();
          }}><Icon icon={GripVertical} size="1em" /></span
        >
        <span class="queue-pos">{idx + 1}.</span>
        <span class="queue-name">
          {#if isGen}
            Trade Goods
          {:else if isRepeat}
            <Icon icon={RotateCw} size="1em" /> Repeat
          {:else}
            {qDesign?.name ?? `Design #${item.design_id}`}
          {/if}
        </span>
        {#if isGen}
          <span class="queue-gen-info">Trade Goods</span>
        {:else if isRepeat}
          <span class="queue-gen-info">Repeat</span>
        {:else}
          {@const progress = computeQueueItemProgress(item, qDesign, hullSizes, shipComponents)}
          <span class="queue-progress">
            {progress.progressPp.toFixed(0)}/{progress.totalPp} PP ·
            {#if eta === Infinity}
              <Icon icon={InfinityIcon} size="1em" label="Infinite" />
            {:else if eta === 0}
              done
            {:else}
              {eta + (eta === 1 ? ' turn' : ' turns')}
            {/if}
          </span>
          {@const needed = creditsNeededForItem(item)}
          {#if needed > 0 && playerCredits >= needed}
            <button
              class="buy-btn"
              onclick={() => handleAllocateCredits(item)}
              disabled={loading}
              title={`Spend ${needed} credits to complete immediately`}>Buy ({needed})</button
            >
          {/if}
        {/if}
        <button
          class="queue-delete-btn"
          onclick={() => handleRemoveQueueItem(item.id)}
          disabled={loading}
          title="Remove from queue"
          aria-label="Remove from build queue"><Icon icon={X} size="1em" /></button
        >
      </div>
    {/each}
    {#if starBuildQueue.length > 1}
      <div
        class="queue-end-zone queue-drag-target"
        data-drag-id="end"
        class:drag-over={dragState.dragOverItemId === 'end'}
      ></div>
    {/if}
  </div>
{:else}
  <p class="queue-empty">No items queued.</p>
{/if}

<style>
  .production-warn {
    display: flex;
    align-items: center;
    gap: 0.3rem;
    margin-bottom: 0.4rem;
    padding: 0.3rem 0.5rem;
    background: rgba(210, 153, 34, 0.12);
    border: 1px solid #d29922;
    border-radius: 3px;
    font-size: 0.72rem;
    color: #d29922;
    animation: waste-pulse 2s ease-in-out infinite;
  }

  @keyframes waste-pulse {
    0%,
    100% {
      background: rgba(210, 153, 34, 0.08);
    }
    50% {
      background: rgba(210, 153, 34, 0.18);
    }
  }

  .production-header {
    display: flex;
    justify-content: space-between;
    align-items: baseline;
    margin-bottom: 0.4rem;
  }

  .production-label {
    font-size: 0.7rem;
    color: #6e7681;
    text-transform: uppercase;
    letter-spacing: 0.05em;
  }

  .credits-display {
    font-size: 0.72rem;
    color: #d29922;
    white-space: nowrap;
  }

  .build-row {
    display: grid;
    grid-template-columns: 48px 1fr;
    align-items: center;
    gap: 0.35rem;
    margin-bottom: 0.3rem;
  }

  .build-field-label {
    font-size: 0.72rem;
    color: #8b949e;
  }

  .build-star-planets {
    font-size: 0.72rem;
    color: #c9d1d9;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }

  .build-select {
    background: #010409;
    color: #c9d1d9;
    border: 1px solid #30363d;
    border-radius: 3px;
    padding: 0.2rem 0.3rem;
    font-family: monospace;
    font-size: 0.72rem;
    width: 100%;
  }

  .build-select:disabled {
    opacity: 0.5;
  }

  .build-cost {
    font-size: 0.72rem;
    color: #8b949e;
    margin-bottom: 0.4rem;
  }

  .build-actions {
    display: flex;
    gap: 0.35rem;
    margin-bottom: 0.4rem;
  }

  .build-quantity {
    width: 4.5rem;
    min-width: 0;
    background: #010409;
    color: #c9d1d9;
    border: 1px solid #30363d;
    border-radius: 3px;
    padding: 0.2rem 0.3rem;
    font-family: monospace;
    font-size: 0.72rem;
  }

  .build-btn {
    background: #1a3a1a;
    border: 1px solid #238636;
    border-radius: 3px;
    color: #3fb950;
    cursor: pointer;
    font-family: monospace;
    font-size: 0.72rem;
    padding: 0.2rem 0.5rem;
    flex: 1;
  }

  .build-btn:hover:not(:disabled) {
    background: #1e4620;
  }

  .build-btn:disabled {
    opacity: 0.4;
    cursor: not-allowed;
  }

  .repeat-btn {
    background: #1a1a3a;
    border: 1px solid #6e7681;
    border-radius: 3px;
    color: #8b949e;
    cursor: pointer;
    font-family: monospace;
    font-size: 0.72rem;
    padding: 0.2rem 0.5rem;
    width: 100%;
    margin-bottom: 0.4rem;
  }

  .repeat-btn:hover:not(:disabled) {
    background: #1e1e46;
    border-color: #58a6ff;
    color: #79c0ff;
  }

  .repeat-btn:disabled {
    opacity: 0.4;
    cursor: not-allowed;
  }

  .build-gen-btn {
    background: #1a2a1a;
    border: 1px solid #d29922;
    border-radius: 3px;
    color: #d29922;
    cursor: pointer;
    font-family: monospace;
    font-size: 0.72rem;
    padding: 0.2rem 0.5rem;
    width: 100%;
    margin-bottom: 0.4rem;
  }

  .build-gen-btn:hover:not(:disabled) {
    background: #1e3620;
  }

  .build-gen-btn:disabled {
    opacity: 0.4;
    cursor: not-allowed;
  }

  .queue-item.generator {
    background: rgba(210, 153, 34, 0.05);
    cursor: grab;
  }

  .queue-item.repeat {
    background: rgba(88, 166, 255, 0.05);
    cursor: grab;
  }

  .queue-gen-info {
    font-size: 0.68rem;
    color: #d29922;
    white-space: nowrap;
  }

  .buy-btn {
    background: transparent;
    border: 1px solid #d29922;
    border-radius: 3px;
    color: #d29922;
    cursor: pointer;
    font-family: monospace;
    font-size: 0.65rem;
    padding: 0.1rem 0.3rem;
    white-space: nowrap;
    flex-shrink: 0;
  }

  .buy-btn:hover:not(:disabled) {
    background: rgba(210, 153, 34, 0.1);
  }

  .buy-btn:disabled {
    opacity: 0.35;
    cursor: not-allowed;
  }

  .queue-label {
    font-size: 0.7rem;
    color: #6e7681;
    text-transform: uppercase;
    letter-spacing: 0.05em;
  }

  .queue-header {
    display: flex;
    justify-content: space-between;
    align-items: baseline;
    margin-bottom: 0.2rem;
  }

  .queue-output {
    font-size: 0.7rem;
    color: #58a6ff;
  }

  .queue-list {
    display: flex;
    flex-direction: column;
    gap: 0.15rem;
  }

  .queue-item {
    display: flex;
    align-items: center;
    gap: 0.3rem;
    font-size: 0.72rem;
    padding: 0.15rem 0;
    border-top: 1px solid #21262d;
    min-width: 0;
  }

  .queue-item.drag-over {
    border-top: 2px solid #1f6feb;
  }

  .queue-item.dragging {
    opacity: 0.4;
  }

  .queue-end-zone {
    height: 8px;
    min-height: 8px;
    padding: 0;
    cursor: default;
  }

  .queue-end-zone.drag-over {
    border-top: 2px solid #1f6feb;
  }

  .queue-drag-handle {
    color: #6e7681;
    font-size: 1.25rem;
    cursor: grab;
    flex-shrink: 0;
    line-height: 1;
    user-select: none;
    touch-action: none;
  }

  .queue-pos {
    color: #6e7681;
    flex-shrink: 0;
  }

  .queue-name {
    display: inline-flex;
    align-items: center;
    gap: 0.25rem;
    flex: 1;
    color: #c9d1d9;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }

  .queue-progress {
    font-size: 0.68rem;
    color: #8b949e;
    white-space: nowrap;
  }

  .queue-empty {
    font-size: 0.72rem;
    color: #6e7681;
    margin: 0.2rem 0 0;
  }

  .queue-delete-btn {
    background: none;
    border: none;
    color: #6e7681;
    cursor: pointer;
    font-size: 0.85rem;
    line-height: 1;
    padding: 0 0.1rem;
    flex-shrink: 0;
    margin-left: auto;
  }

  .queue-delete-btn:hover:not(:disabled) {
    color: #f85149;
  }

  .queue-delete-btn:disabled {
    opacity: 0.4;
    cursor: not-allowed;
  }

  .deployment-target-btn {
    background: #1d1d42;
    border: 1px solid #58a6ff;
    border-radius: 3px;
    color: #79c0ff;
    cursor: pointer;
    font-family: monospace;
    font-size: 0.72rem;
    padding: 0.2rem 0.5rem;
    width: 100%;
    margin-bottom: 0.8rem;
  }

  .deployment-target-btn:hover:not(:disabled) {
    background: #2b2b70;
  }

  .deployment-target-btn:disabled {
    opacity: 0.4;
    cursor: not-allowed;
  }

  .deployment-target-btn.active {
    background: #1f6feb;
    color: #ffffff;
  }

  .change-all-btn {
    background: #1d2d1d;
    border-color: #3fb950;
    color: #3fb950;
    margin-bottom: 0.4rem;
  }

  .change-all-btn:hover:not(:disabled) {
    background: #1d421d;
  }
</style>
