<script lang="ts">
  import type { Ship, ShipDesign } from '@mooo/shared';
  import InlineRename from './InlineRename.svelte';
  import { queueShipUpdate } from '../stores/gameStore.js';

  let {
    ship,
    design,
    currentPlayerId: ownerId,
    canMove,
    isStranded = false,
    atOpponentStar = false,
    loading = false,
    movingShipId = null,
    selectedShipId = null,
    isFleetMember = false,
    shipDraggedId = null,
    shipDragOverId = null,
    handleMoveStart,
    handleMoveCancel,
    handleToggleRetreat,
    handleCancelDispatched,
    handleLeaveFleet,
    handleShipDragStart,
    handleShipDragOver,
    handleShipDragLeave,
    handleShipDrop,
    handleShipDragEnd,
  }: {
    ship: Ship;
    design: ShipDesign | undefined;
    ownerId: number | null;
    canMove: (ship: Ship) => boolean;
    isStranded?: boolean;
    atOpponentStar?: boolean;
    loading?: boolean;
    movingShipId?: number | null;
    selectedShipId?: number | null;
    isFleetMember?: boolean;
    shipDraggedId?: number | null;
    shipDragOverId?: number | null;
    handleMoveStart: (ship: Ship) => void;
    handleMoveCancel: () => void;
    handleToggleRetreat: (ship: Ship) => void;
    handleCancelDispatched: (ship: Ship) => void;
    handleLeaveFleet?: (ship: Ship) => void;
    handleShipDragStart?: (shipId: number) => void;
    handleShipDragOver?: (e: DragEvent) => void;
    handleShipDragLeave?: () => void;
    handleShipDrop?: () => void;
    handleShipDragEnd?: () => void;
  } = $props();

  const isMoving = movingShipId === ship.id;
  const isOwner = ship.owner_id === ownerId;
  const isDraggable = isOwner && !isFleetMember;
</script>

<div
  class="ship-row"
  class:fleet-member={isFleetMember}
  class:moving={isMoving}
  class:selected={selectedShipId === ship.id}
  class:dragging={shipDraggedId === ship.id}
  class:drag-over={!isFleetMember && shipDragOverId === ship.id}
  draggable={isDraggable}
  ondragstart={isDraggable ? () => handleShipDragStart?.(ship.id) : undefined}
  ondragover={isDraggable ? (e: DragEvent) => handleShipDragOver?.(e) : undefined}
  ondragleave={isDraggable ? () => handleShipDragLeave?.() : undefined}
  ondrop={isDraggable ? () => handleShipDrop?.() : undefined}
  ondragend={isDraggable ? () => handleShipDragEnd?.() : undefined}
>
  <div class="ship-info">
    <span class="ship-name">
      {#if isOwner}<InlineRename value={ship.name} onSave={(n) => queueShipUpdate(ship.id, 'name', n)} />{:else}{ship.name}{/if}
    </span>
    <span class="ship-design">{design?.hull_size ?? '?'} · {design?.name ?? '?'}</span>
  </div>
  <div class="ship-hp">
    HP: {ship.hp}/{ship.max_hp}
  </div>
  {#if isOwner}
    <div class="ship-actions">
      {#if canMove(ship)}
        <button
          class="move-btn"
          class:active={isMoving}
          onclick={() => isMoving ? handleMoveCancel() : handleMoveStart(ship)}
          disabled={loading || (movingShipId !== null && !isMoving)}
          title={isMoving ? 'Cancel move order' : 'Order ship to move to a star'}
        >
          {isMoving ? 'Moving…' : 'Move'}
        </button>
      {:else if isStranded}
        <span class="move-btn stranded" title="Ship is stranded — this system is not reachable">
          Stranded
        </span>
      {/if}
      {#if canMove(ship) && atOpponentStar}
        <button
          class="retreat-btn"
          class:retreating={ship.is_retreating}
          onclick={() => handleToggleRetreat(ship)}
          disabled={loading || movingShipId !== null}
          title={ship.is_retreating ? 'Cancel retreat order' : 'Order ship to retreat in combat'}
        >
          {ship.is_retreating ? 'Retreating' : 'Retreat'}
        </button>
      {/if}
      {#if ship.dispatched_this_turn === 1}
        <button
          class="cancel-dispatch-btn"
          onclick={() => handleCancelDispatched(ship)}
          disabled={loading}
          title="Cancel this ship's dispatch (only available this turn)"
        >Cancel</button>
      {/if}
      {#if isFleetMember && handleLeaveFleet}
        <button
          class="leave-fleet-btn"
          onclick={() => handleLeaveFleet(ship)}
          disabled={loading}
          title="Remove this ship from the fleet"
        >Leave Fleet</button>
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

  .expand-icon {
    font-size: 0.7rem;
    color: #6e7681;
    cursor: pointer;
  }

  .ship-design {
    font-size: 0.72rem;
    color: #8b949e;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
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

  .retreat-btn {
    background: #21262d;
    border: 1px solid #30363d;
    border-radius: 3px;
    color: #c9d1d9;
    cursor: pointer;
    font-family: monospace;
    font-size: 0.72rem;
    padding: 0.15rem 0.4rem;
    white-space: nowrap;
  }

  .retreat-btn:hover:not(:disabled) {
    background: #30363d;
  }

  .retreat-btn.retreating {
    border-color: #d29922;
    color: #d29922;
  }

  .retreat-btn:disabled {
    opacity: 0.5;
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
