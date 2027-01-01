<script lang="ts">
  import type { Ship, ShipDesign, ShipComponent } from '@mooo/shared';
  import { designHasTroopPods, shipLoadedTroops, shipTroopCapacity } from '@mooo/shared';
  import { GripVertical } from '@lucide/svelte';
  import Icon from './Icon.svelte';
  import InlineRename from './InlineRename.svelte';
  import { queueShipUpdate } from '../stores/pendingInput.js';
  import { startShipMove } from '../stores/shipMoveState.js';

  let {
    ship,
    design,
    shipComponents = [],
    currentPlayerId: ownerId,
    canMove,
    isStranded = false,
    loading = false,
    movingShipId = null,
    deploymentSourceStarId = null,
    selectedShipId = null,
    isFleetMember = false,
    canLoadTroops = false,
    onLoadTroops,
    shipDraggedId = null,
    shipDragOverId = null,
    handleMoveCancel,
    handleCancelDispatched,
    handleLeaveFleet,
    handleShipPointerDown,
    onScrapMenu,
  }: {
    ship: Ship;
    design: ShipDesign | undefined;
    shipComponents?: ShipComponent[];
    currentPlayerId: number | null;
    canMove: (ship: Ship) => boolean;
    isStranded?: boolean;
    loading?: boolean;
    movingShipId?: number | null;
    deploymentSourceStarId?: number | null;
    selectedShipId?: number | null;
    isFleetMember?: boolean;
    canLoadTroops?: boolean;
    onLoadTroops?: () => void;
    shipDraggedId?: number | null;
    shipDragOverId?: number | null;
    handleMoveCancel: () => void;
    handleCancelDispatched: (ship: Ship) => void;
    handleLeaveFleet?: (ship: Ship) => void;
    handleShipPointerDown?: (e: PointerEvent) => void;
    onScrapMenu?: (event: MouseEvent, ships: Ship[], isFleet: boolean) => void;
  } = $props();

  const isMoving = $derived(movingShipId === ship.id);
  const isOwner = $derived(ship.owner_id === ownerId);
  const isDraggable = $derived(isOwner && !isFleetMember);
  const isTroopShip = $derived(!!design && designHasTroopPods(design));
  const troopCapacity = $derived(
    isTroopShip ? shipTroopCapacity({ ...ship, design }, shipComponents) : 0
  );
  const loadedTroops = $derived(
    isTroopShip ? shipLoadedTroops({ ...ship, design }, shipComponents) : 0
  );
</script>

<div
  class="ship-row"
  class:fleet-member={isFleetMember}
  class:moving={isMoving}
  class:selected={selectedShipId === ship.id}
  class:dragging={shipDraggedId === ship.id}
  class:drag-over={!isFleetMember && shipDragOverId === ship.id}
  data-drag-id={ship.id}
  role="listitem"
  oncontextmenu={(event) => {
    if (isOwner) onScrapMenu?.(event, [ship], false);
  }}
>
  {#if isDraggable && handleShipPointerDown}
    <span
      class="ship-drag-handle"
      title="Drag to combine fleet"
      onpointerdown={(e) => handleShipPointerDown!(e)}
      role="button"
      tabindex="0"
      onkeydown={(e: KeyboardEvent) => {
        e.stopPropagation();
        e.preventDefault();
      }}><Icon icon={GripVertical} size="1em" /></span
    >
  {/if}
  <div class="ship-info">
    <span class="ship-name">
      {#if isOwner}<InlineRename
          value={ship.name}
          onSave={(n) => queueShipUpdate(ship.id, 'name', n)}
        />{:else}{ship.name}{/if}
    </span>
    <span class="ship-design">{design?.hull_size ?? '?'} · {design?.name ?? '?'}</span>
  </div>
  {#if isTroopShip && troopCapacity > 0}
    <div class="ship-troops" class:empty={loadedTroops <= 0}>
      {loadedTroops <= 0 ? 'Empty' : `Troops: ${loadedTroops}/${troopCapacity}`}
    </div>
  {/if}
  <div class="ship-hp">
    HP: {ship.hp}/{ship.max_hp}
  </div>
  {#if isOwner}
    <div class="ship-actions">
      {#if canMove(ship)}
        <button
          class="move-btn"
          class:active={isMoving}
          onclick={() => (isMoving ? handleMoveCancel() : startShipMove(ship.id, isFleetMember))}
          disabled={loading ||
            deploymentSourceStarId !== null ||
            (movingShipId !== null && !isMoving)}
          title={isMoving ? 'Cancel move order' : 'Order ship to move to a star'}
        >
          {isMoving ? 'Moving…' : 'Move'}
        </button>
      {:else if isStranded}
        <span class="move-btn stranded" title="Ship is stranded — this system is not reachable">
          Stranded
        </span>
      {/if}

      {#if canLoadTroops && onLoadTroops}
        <button
          class="load-troops-btn"
          onclick={onLoadTroops}
          disabled={loading}
          title="Load troops from a loaded in-system troop transport at this star"
          >Load Troops</button
        >
      {/if}

      {#if ship.location_type === 'transit' && ship.dispatched_this_turn === 1}
        <button
          class="cancel-dispatch-btn"
          onclick={() => handleCancelDispatched(ship)}
          disabled={loading}
          title="Cancel this ship's dispatch (only available this turn)">Cancel</button
        >
      {/if}
      {#if isFleetMember && handleLeaveFleet}
        <button
          class="leave-fleet-btn"
          onclick={() => handleLeaveFleet(ship)}
          disabled={loading}
          title="Remove this ship from the fleet">Leave Fleet</button
        >
      {/if}
    </div>
  {/if}
</div>

<style>
  .ship-row {
    display: flex;
    align-items: center;
    gap: 0.5rem;
    padding: 0.3rem 0;
    border-top: 1px solid #21262d;
    font-size: 0.8rem;
  }

  .ship-drag-handle {
    color: #6e7681;
    font-size: 1.25rem;
    cursor: grab;
    flex-shrink: 0;
    line-height: 1;
    user-select: none;
    touch-action: none;
  }

  .ship-row.moving {
    background: #0d1f38;
    border-radius: 3px;
    padding-left: 0.3rem;
    margin: 0 -0.3rem;
  }

  .ship-row.selected {
    background: #0d2e1a;
    border-radius: 3px;
    padding-left: 0.3rem;
    margin: 0 -0.3rem;
    outline: 1px solid #00ffcc44;
  }

  .ship-row.dragging {
    opacity: 0.4;
  }

  .ship-row.drag-over {
    outline: 2px solid #1f6feb;
    outline-offset: -2px;
    border-radius: 3px;
  }

  .ship-row.fleet-member {
    padding-left: 1.2rem;
  }

  .ship-info {
    flex: 1;
    min-width: 0;
    display: flex;
    flex-direction: column;
    gap: 0.1rem;
    overflow: hidden;
  }

  .ship-name {
    color: #e6edf3;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }

  .ship-design {
    font-size: 0.72rem;
    color: #8b949e;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }

  .ship-troops {
    font-size: 0.75rem;
    color: #79c0ff;
    white-space: nowrap;
  }

  .ship-troops.empty {
    color: #d29922;
  }

  .load-troops-btn {
    background: #1f3d5a;
    border: 1px solid #1f6feb;
    border-radius: 3px;
    color: #79c0ff;
    cursor: pointer;
    font-family: monospace;
    font-size: 0.72rem;
    padding: 0.15rem 0.4rem;
    white-space: nowrap;
  }

  .load-troops-btn:hover:not(:disabled) {
    background: #1f4f80;
  }

  .load-troops-btn:disabled {
    opacity: 0.4;
    cursor: not-allowed;
  }

  .ship-hp {
    font-size: 0.75rem;
    color: #8b949e;
    white-space: nowrap;
  }

  .ship-actions {
    display: flex;
    gap: 0.25rem;
    align-items: center;
  }

  .move-btn {
    background: #1f3d5a;
    border: 1px solid #1f6feb;
    border-radius: 3px;
    color: #79c0ff;
    cursor: pointer;
    font-family: monospace;
    font-size: 0.72rem;
    padding: 0.15rem 0.4rem;
    white-space: nowrap;
  }

  .move-btn:hover:not(:disabled) {
    background: #1f4f80;
  }

  .move-btn.active {
    background: #1f6feb;
    color: #ffffff;
  }

  .move-btn:disabled {
    opacity: 0.4;
    cursor: not-allowed;
  }

  .move-btn.stranded {
    background: #2a1a00;
    border: 1px solid #ffaa00;
    color: #ffaa00;
    cursor: not-allowed;
  }

  .cancel-dispatch-btn {
    background: transparent;
    border: 1px solid #d29922;
    border-radius: 3px;
    color: #d29922;
    cursor: pointer;
    font-family: monospace;
    font-size: 0.72rem;
    padding: 0.15rem 0.4rem;
    white-space: nowrap;
  }

  .cancel-dispatch-btn:hover:not(:disabled) {
    background: #2a1f0d;
  }

  .cancel-dispatch-btn:disabled {
    opacity: 0.5;
    cursor: not-allowed;
  }

  .leave-fleet-btn {
    background: transparent;
    border: 1px solid #6e7681;
    border-radius: 3px;
    color: #8b949e;
    cursor: pointer;
    font-family: monospace;
    font-size: 0.72rem;
    padding: 0.15rem 0.4rem;
    white-space: nowrap;
  }

  .leave-fleet-btn:hover:not(:disabled) {
    background: #21262d;
    color: #f85149;
    border-color: #f85149;
  }

  .leave-fleet-btn:disabled {
    opacity: 0.5;
    cursor: not-allowed;
  }
</style>
