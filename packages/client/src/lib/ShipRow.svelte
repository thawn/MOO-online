<script lang="ts">
  import type { Ship, ShipDesign } from '@mooo/shared';
  import InlineRename from './InlineRename.svelte';
  import { queueShipUpdate } from '../stores/gameStore.js';

  let {
    ship,
    design,
    currentPlayerId: ownerId,    canMove,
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
