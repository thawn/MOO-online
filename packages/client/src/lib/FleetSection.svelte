<script lang="ts">
  import type { Ship, ShipDesign, Fleet } from '@mooo/shared';
  import { canAllShipsMove, designHasFTL } from '@mooo/shared';
  import InlineRename from './InlineRename.svelte';
  import ShipRow from './ShipRow.svelte';
  import { currentPlayerId } from '../stores/gameStore.js';

  let {
    shipsAtStarByFleet,
    designsById,
    canMergeAllAtStar = false,
    canMoveAllAtStar = false,
    atOpponentStar = false,
    isBlockadingThisStar = false,
    isStandDownAtStar = false,
    isOwnStar = false,
    hasArmedShipsAtStar = false,
    movingShipId = null,
    deploymentSourceStarId = null,
    selectedShipId = null,
    loading = false,
    canMove,
    isShipStranded,
    canFleetMove,
    handleToggleBlockade,
    handleMergeAllAtStar,
    handleMoveAllAtStar,
    onmovestart = () => {},
    onmovecancel = () => {},
    ondeploycancel = () => {},
    handleCancelDispatched,
    handleLeaveFleet,
    startFleetDrag,
    startShipDrag,
    handleFleetRename,
    dragState,
    onDragPointerUp,
  }: {
    shipsAtStarByFleet: { fleets: { fleet: Fleet; ships: Ship[] }[]; soloShips: Ship[] };
    designsById: Map<number, ShipDesign>;
    canMergeAllAtStar?: boolean;
    canMoveAllAtStar?: boolean;
    atOpponentStar?: boolean;
    isBlockadingThisStar?: boolean;
    isStandDownAtStar?: boolean;
    isOwnStar?: boolean;
    hasArmedShipsAtStar?: boolean;
    movingShipId?: number | null;
    deploymentSourceStarId?: number | null;
    selectedShipId?: number | null;
    loading?: boolean;
    canMove: (ship: Ship) => boolean;
    isShipStranded: (ship: Ship) => boolean;
    canFleetMove: (ships: Ship[]) => boolean;
    handleToggleBlockade: () => void;
    handleToggleStandDown: () => void;
    handleMergeAllAtStar: () => void;
    onmovestart?: (ship: Ship) => void;
    onmovecancel?: () => void;
    ondeploycancel?: () => void;
    handleCancelDispatched: (ship: Ship) => void;
    handleLeaveFleet: (ship: Ship) => void;
    startFleetDrag: (e: PointerEvent, fleetId: number) => void;
    startShipDrag: (e: PointerEvent, shipId: number) => void;
    dragState: {
      fleetDragOverId: number | null;
      fleetDraggedId: number | null;
      shipDragOverId: number | null;
      shipDraggedId: number | null;
    };
    onDragPointerUp: () => void;
    handleFleetRename: (fleetId: number, name: string) => void;
  } = $props();

  let expandedFleetIds = $state(new Set<number>());

  function toggleFleetExpanded(fleetId: number) {
    const next = new Set(expandedFleetIds);
    if (next.has(fleetId)) next.delete(fleetId);
    else next.add(fleetId);
    expandedFleetIds = next;
  }
</script>

{#if hasArmedShipsAtStar}
  <div class="blockade-controls">
    <button
      class="blockade-btn"
      class:active={isBlockadingThisStar}
      onclick={handleToggleBlockade}
      disabled={loading}
      title={isBlockadingThisStar
        ? isOwnStar
          ? 'Deactivate defend — allow opponents to colonize and leave'
          : 'Deactivate blockade — allow opponents to colonize and leave'
        : isOwnStar
          ? 'Activate defend — prevent opponents from colonizing or leaving this system'
          : 'Activate blockade — prevent opponents from colonizing or leaving this system'}
    >
      {isBlockadingThisStar
        ? isOwnStar
          ? '⊘ End Defend'
          : '⊘ End Blockade'
        : isOwnStar
          ? '⊗ Defend'
          : '⊗ Blockade'}
    </button>
    {#if isBlockadingThisStar}
      <span class="blockade-active-label">{isOwnStar ? 'Defend active' : 'Blockade active'}</span>
    {/if}
  </div>
  <div class="blockade-controls">
    <button
      class="blockade-btn"
      class:active={isStandDownAtStar}
      onclick={handleToggleStandDown}
      disabled={loading}
      title={isStandDownAtStar
        ? 'Deactivate stand down — armed ships will engage in combat'
        : 'Activate stand down — armed ships will defend but not initiate combat'}
    >
      {isStandDownAtStar ? '⊘ End Stand Down' : '⊗ Stand Down'}
    </button>
    {#if isStandDownAtStar}
      <span class="blockade-active-label">Stand down active</span>
    {/if}
  </div>
{/if}
{#if canMergeAllAtStar || canMoveAllAtStar}
  <div class="blockade-controls">
    {#if canMergeAllAtStar}
      <button
        class="blockade-btn"
        onclick={handleMergeAllAtStar}
        disabled={loading}
        title="Merge all FTL ships at this star into one fleet"
      >
        Combine All
      </button>
    {/if}
    {#if canMoveAllAtStar && movingShipId === null && deploymentSourceStarId === null}
      <button
        class="blockade-btn"
        onclick={handleMoveAllAtStar}
        disabled={loading}
        title="Combine all FTL ships at this star into one fleet and move it"
      >
        Move All
      </button>
    {/if}
  </div>
{/if}
{#if movingShipId !== null}
  <div class="move-prompt">
    <span class="move-prompt-text">Click a star on the map to move the ship there.</span>
    <button class="cancel-btn" onclick={() => onmovecancel()}>Cancel</button>
  </div>
{/if}
{#if deploymentSourceStarId !== null}
  <div class="move-prompt">
    <span class="move-prompt-text">Click a star on the map to set the deployment target.</span>
    <button class="cancel-btn" onclick={() => ondeploycancel()}>Cancel</button>
  </div>
{/if}

<div class="ships-section" role="list">
  {#each shipsAtStarByFleet.fleets as group (group.fleet.id)}
    {@const isExpanded = expandedFleetIds.has(group.fleet.id)}
    {@const totalHp = group.ships.reduce((sum, s) => sum + s.hp, 0)}
    {@const totalMaxHp = group.ships.reduce((sum, s) => sum + s.max_hp, 0)}
    <div class="fleet-group">
      <div
        class="fleet-header"
        data-drag-id={group.fleet.id}
        class:collapsed={!isExpanded}
        class:fleet-drag-over={dragState.fleetDragOverId === group.fleet.id}
        class:ship-drag-over={dragState.shipDragOverId === group.fleet.id}
        class:fleet-dragging={dragState.fleetDraggedId === group.fleet.id}
        role="button"
        tabindex="0"
        onclick={() => toggleFleetExpanded(group.fleet.id)}
        onkeydown={(e: KeyboardEvent) => {
          e.preventDefault();
          toggleFleetExpanded(group.fleet.id);
        }}
      >
        <span
          class="fleet-drag-handle"
          title="Drag to merge fleet"
          onpointerdown={(e) => startFleetDrag(e, group.fleet.id)}
          onclick={(e) => e.stopPropagation()}
          role="button"
          tabindex="0"
          onkeydown={(e: KeyboardEvent) => {
            e.stopPropagation();
            e.preventDefault();
          }}>⠿</span
        >
        <span class="expand-icon">{isExpanded ? '▾' : '▸'}</span>
        <InlineRename
          value={group.fleet.name}
          onSave={(n) => handleFleetRename(group.fleet.id, n)}
        />
        <span class="fleet-meta">
          {group.ships.length} ship{group.ships.length !== 1 ? 's' : ''} · HP {totalHp}/{totalMaxHp}
        </span>
        {#if canFleetMove(group.ships)}
          <button
            class="fleet-move-btn"
            class:active={movingShipId !== null && group.ships.some((s) => s.id === movingShipId)}
            onclick={(e) => {
              e.stopPropagation();
              onmovestart?.(group.ships[0]);
            }}
            disabled={loading ||
              deploymentSourceStarId !== null ||
              (movingShipId !== null && !group.ships.some((s) => s.id === movingShipId))}
            title="Move entire fleet to a star"
          >
            {movingShipId !== null && group.ships.some((s) => s.id === movingShipId)
              ? 'Moving…'
              : 'Move Fleet'}
          </button>
        {/if}
      </div>
      {#if isExpanded}
        {#each group.ships as ship (ship.id)}
          <ShipRow
            {ship}
            design={designsById.get(ship.design_id)}
            currentPlayerId={$currentPlayerId}
            {canMove}
            isStranded={isShipStranded(ship)}
            {movingShipId}
            {deploymentSourceStarId}
            {selectedShipId}
            isFleetMember={true}
            shipDraggedId={dragState.shipDraggedId}
            shipDragOverId={dragState.shipDragOverId}
            handleMoveStart={onmovestart ?? (() => {})}
            handleMoveCancel={onmovecancel ?? (() => {})}
            {handleCancelDispatched}
            {handleLeaveFleet}
          />
        {/each}
      {/if}
    </div>
  {/each}
  {#each shipsAtStarByFleet.soloShips as ship (ship.id)}
    <ShipRow
      {ship}
      design={designsById.get(ship.design_id)}
      currentPlayerId={$currentPlayerId}
      {canMove}
      isStranded={isShipStranded(ship)}
      {loading}
      {movingShipId}
      {deploymentSourceStarId}
      {selectedShipId}
      shipDraggedId={dragState.shipDraggedId}
      shipDragOverId={dragState.shipDragOverId}
      handleMoveStart={onmovestart ?? (() => {})}
      handleMoveCancel={onmovecancel ?? (() => {})}
      {handleCancelDispatched}
      handleShipPointerDown={(e: PointerEvent) => startShipDrag(e, ship.id)}
    />
  {/each}
</div>

<style>
  .move-prompt {
    display: flex;
    align-items: center;
    gap: 0.5rem;
    margin-bottom: 0.5rem;
    padding: 0.4rem 0.5rem;
    background: #112244;
    border: 1px solid #1f6feb;
    border-radius: 3px;
    font-size: 0.78rem;
  }

  .move-prompt-text {
    flex: 1;
    color: #79c0ff;
  }

  .cancel-btn {
    padding: 0.2rem 0.5rem;
  }

  .fleet-group {
    border-top: 1px solid #21262d;
  }

  .fleet-header {
    display: flex;
    align-items: center;
    gap: 0.35rem;
    padding: 0.35rem 0.2rem;
    font-size: 0.8rem;
    color: #79c0ff;
    cursor: pointer;
    user-select: none;
    border-radius: 3px;
  }

  .fleet-header:hover {
    background: #0d1f38;
  }

  .fleet-header.collapsed {
    padding-left: 0;
  }

  .fleet-header.ship-drag-over {
    outline: 2px solid #1f6feb;
    outline-offset: -2px;
    border-radius: 3px;
  }

  .fleet-header.fleet-drag-over {
    outline: 2px solid #3fb950;
    outline-offset: -2px;
    border-radius: 3px;
    background: #0d2e1a;
  }

  .fleet-header.fleet-dragging {
    opacity: 0.4;
  }

  .fleet-drag-handle {
    color: #6e7681;
    font-size: 1.25rem;
    cursor: grab;
    flex-shrink: 0;
    line-height: 1;
    user-select: none;
    touch-action: none;
  }

  .fleet-meta {
    margin-left: auto;
    font-size: 0.7rem;
    color: #8b949e;
    white-space: nowrap;
  }

  .fleet-move-btn {
    background: #1f3d5a;
    border: 1px solid #1f6feb;
    border-radius: 3px;
    color: #79c0ff;
    cursor: pointer;
    font-family: monospace;
    font-size: 0.72rem;
    padding: 0.15rem 0.4rem;
    white-space: nowrap;
    flex-shrink: 0;
  }

  .fleet-move-btn:hover:not(:disabled) {
    background: #1f4f80;
  }

  .fleet-move-btn.active {
    background: #1f6feb;
    color: #ffffff;
  }

  .fleet-move-btn:disabled {
    opacity: 0.4;
    cursor: not-allowed;
  }

  .expand-icon {
    font-size: 0.65rem;
    color: #6e7681;
    vertical-align: middle;
  }

  .blockade-controls {
    display: flex;
    align-items: center;
    gap: 0.5rem;
    margin-bottom: 0.4rem;
  }

  .blockade-btn {
    background: #1a1a2e;
    border: 1px solid #6e7681;
    border-radius: 3px;
    color: #8b949e;
    cursor: pointer;
    font-family: monospace;
    font-size: 0.72rem;
    padding: 0.2rem 0.5rem;
    white-space: nowrap;
  }

  .blockade-btn:hover:not(:disabled) {
    background: #2a1a1a;
    border-color: #f85149;
    color: #f85149;
  }

  .blockade-btn.active {
    background: rgba(248, 81, 73, 0.15);
    border-color: #f85149;
    color: #f85149;
  }

  .blockade-btn.active:hover:not(:disabled) {
    background: rgba(248, 81, 73, 0.25);
  }

  .blockade-btn:disabled {
    opacity: 0.4;
    cursor: not-allowed;
  }

  .blockade-active-label {
    font-size: 0.68rem;
    color: #f85149;
    animation: blockade-pulse 2s ease-in-out infinite;
  }

  @keyframes blockade-pulse {
    0%,
    100% {
      opacity: 0.7;
    }
    50% {
      opacity: 1;
    }
  }

  .ships-section {
    position: relative;
  }
</style>
