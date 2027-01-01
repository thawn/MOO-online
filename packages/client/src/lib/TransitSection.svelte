<script lang="ts">
  import type { Ship, ShipDesign, Fleet, Star, PlanetWithStats, ShipComponent } from '@mooo/shared';
  import { groupShipsByFleet, designHasTroopPods, computeFleetTroops } from '@mooo/shared';
  import { ArrowRight, ChevronDown, ChevronRight, Target } from '@lucide/svelte';
  import Icon from './Icon.svelte';
  import InlineRename from './InlineRename.svelte';
  import TransitShipRow from './TransitShipRow.svelte';
  import WarpStatusBadges from './WarpStatusBadges.svelte';
  import { aggregateGroupWarpStatus, REDIRECT_BLOCKED_TITLE } from './warpStatus.js';
  import { queueShipUpdate } from '../stores/pendingInput.js';
  import { currentPlayerId } from '../stores/sessionState.js';
  import { startShipMove } from '../stores/shipMoveState.js';

  let {
    shipsInTransit,
    shipsOrbitingPlanets,
    planetsByIdMap,
    designsById,
    starsById,
    fleets,
    currentPlayer,
    shipComponents,
    canRedirect = false,
    canIntercept = false,
    canMove,
    canCancelTransit,
    loading = false,
    movingShipId = null,
    deploymentSourceStarId = null,
    selectedShipId = null,
    handleCancelTransitFleet,
    handleCancelTransitShip,
    handleCancelOrbitFleet,
    handleCancelOrbitShip,
    onInterceptStart,
    onScrapMenu,
  }: {
    shipsInTransit: Ship[];
    shipsOrbitingPlanets: Ship[];
    planetsByIdMap: Map<number, PlanetWithStats>;
    designsById: Map<number, ShipDesign>;
    starsById: Map<number, Star>;
    fleets: Fleet[];
    currentPlayer: number;
    shipComponents: ShipComponent[];
    canRedirect?: boolean;
    canIntercept?: boolean;
    canMove: (ship: Ship) => boolean;
    canCancelTransit: (ship: Ship) => boolean;
    loading?: boolean;
    movingShipId?: number | null;
    deploymentSourceStarId?: number | null;
    selectedShipId?: number | null;
    handleCancelTransitFleet: (fleetId: number) => void;
    handleCancelTransitShip: (ship: Ship) => void;
    handleCancelOrbitFleet: (shipIds: number[]) => void;
    handleCancelOrbitShip: (ship: Ship) => void;
    onInterceptStart?: (shipId: number) => void;
    onScrapMenu: (event: MouseEvent, ships: Ship[], isFleet: boolean) => void;
  } = $props();

  let expandedTransitShipIds = $state(new Set<number>());
  let expandedTransitFleetIds = $state(new Set<number>());

  const orbitingShipsByPlanet = $derived(
    (() => {
      const result: { planet: PlanetWithStats; ships: Ship[] }[] = [];
      for (const s of shipsOrbitingPlanets) {
        const planet = planetsByIdMap.get(s.location_id);
        if (!planet) continue;
        if (planet.owner_id == null || planet.owner_id === currentPlayer) continue;
        const design = designsById.get(s.design_id);
        if (!design || !designHasTroopPods(design)) continue;
        const existing = result.find((g) => g.planet.id === planet.id);
        if (existing) {
          existing.ships.push(s);
        } else {
          result.push({ planet, ships: [s] });
        }
      }
      return result;
    })()
  );

  function toggleTransitFleetExpanded(fleetId: number) {
    const next = new Set(expandedTransitFleetIds);
    if (next.has(fleetId)) next.delete(fleetId);
    else next.add(fleetId);
    expandedTransitFleetIds = next;
  }

  function toggleTransitShipExpanded(shipId: number) {
    const next = new Set(expandedTransitShipIds);
    if (next.has(shipId)) next.delete(shipId);
    else next.add(shipId);
    expandedTransitShipIds = next;
  }
</script>

{#if orbitingShipsByPlanet.length > 0}
  <div class="transit-section">
    <span class="transit-label">Orbiting</span>
    {#each orbitingShipsByPlanet as group (group.planet.id)}
      {@const totalHp = group.ships.reduce((sum, s) => sum + s.hp, 0)}
      {@const totalMaxHp = group.ships.reduce((sum, s) => sum + s.max_hp, 0)}
      {@const troopCount = computeFleetTroops(group.ships, shipComponents)}
      {@const showShip = group.ships[0]}
      {@const showDesign = showShip ? designsById.get(showShip.design_id) : undefined}
      <div class="fleet-group fleet-group-orbiting">
        <div class="fleet-header fleet-header-orbiting">
          <span class="orbiting-planet" title="Target planet"
            ><Icon icon={Target} size="1em" /> {group.planet.name}</span
          >
          <span class="fleet-meta">
            {group.ships.length} ship{group.ships.length !== 1 ? 's' : ''} · HP {totalHp}/{totalMaxHp}
            · {troopCount} pod{troopCount !== 1 ? 's' : ''}
          </span>
          <span class="orbiting-note">{troopCount > 0 ? 'invade next turn' : 'empty'}</span>
          {#if group.ships[0]?.owner_id === currentPlayer}
            <button
              class="cancel-dispatch-btn orbit-cancel-all"
              onclick={(e) => {
                e.stopPropagation();
                handleCancelOrbitFleet(group.ships.map((s) => s.id));
              }}
              disabled={loading}
              title="Cancel all — move ships back to star">Cancel All</button
            >
          {/if}
        </div>
        {#if showShip}
          <div
            class="ship-row fleet-member"
            role="group"
            oncontextmenu={(event) => {
              if (showShip.owner_id === currentPlayer) onScrapMenu(event, [showShip], false);
            }}
          >
            <div class="ship-info">
              <span class="ship-name">
                {#if showShip.owner_id === $currentPlayerId}<InlineRename
                    value={showShip.name}
                    onSave={(n) => queueShipUpdate(showShip.id, 'name', n)}
                  />{:else}{showShip.name}{/if}
              </span>
              <span class="ship-design"
                >{showDesign?.hull_size ?? '?'} · {showDesign?.name ?? '?'}</span
              >
            </div>
            <div class="ship-hp">
              HP: {showShip.hp}/{showShip.max_hp}
            </div>
            {#if showShip.owner_id === currentPlayer}
              <div class="ship-actions">
                <button
                  class="cancel-dispatch-btn"
                  onclick={() => handleCancelOrbitShip(showShip)}
                  disabled={loading}
                  title="Cancel invasion — move this ship back to star">Cancel</button
                >
              </div>
            {/if}
          </div>
        {/if}
      </div>
    {/each}
  </div>
{/if}

{#if shipsInTransit.length > 0}
  {@const transitByFleet = groupShipsByFleet(shipsInTransit, fleets)}
  <div class="transit-section">
    <span class="transit-label">In transit</span>
    {#each transitByFleet.fleets as group (group.fleet.id)}
      {@const isFleetExpanded = expandedTransitFleetIds.has(group.fleet.id)}
      {@const totalFleetHp = group.ships.reduce((sum, s) => sum + s.hp, 0)}
      {@const totalFleetMaxHp = group.ships.reduce((sum, s) => sum + s.max_hp, 0)}
      {@const allCancellable = group.ships.every(canCancelTransit)}
      {@const destStarId = group.ships[0].dest_star_id}
      {@const warpStatus = aggregateGroupWarpStatus(group.ships)}
      <div class="fleet-group">
        <div
          class="fleet-header fleet-header-transit"
          class:collapsed={!isFleetExpanded}
          role="button"
          tabindex="0"
          onclick={() => toggleTransitFleetExpanded(group.fleet.id)}
          oncontextmenu={(event) => onScrapMenu(event, group.ships, true)}
          onkeydown={(e: KeyboardEvent) => {
            e.preventDefault();
            toggleTransitFleetExpanded(group.fleet.id);
          }}
        >
          <span class="expand-icon"
            ><Icon icon={isFleetExpanded ? ChevronDown : ChevronRight} size="1em" /></span
          >
          <span class="fleet-name-transit">{group.fleet.name}</span>
          <span class="fleet-meta">
            {group.ships.length} ship{group.ships.length !== 1 ? 's' : ''} · HP {totalFleetHp}/{totalFleetMaxHp}
          </span>
          <span class="transit-dest"
            ><Icon icon={ArrowRight} size="1em" />
            {destStarId != null ? (starsById.get(destStarId)?.name ?? `#${destStarId}`) : '?'}</span
          >
          {#if warpStatus.disruptedCount > 0 || warpStatus.bubbleCount > 0}
            <WarpStatusBadges
              disrupted={warpStatus.disruptedCount > 0}
              disruptedCount={warpStatus.disruptedCount}
              bubbleActive={warpStatus.bubbleCount > 0}
              bubbleCount={warpStatus.bubbleCount}
            />
          {/if}
          {#if canRedirect && group.ships.some((s) => canCancelTransit(s) && canMove(s))}
            <button
              class="redirect-btn"
              onclick={(e) => {
                e.stopPropagation();
                startShipMove(group.ships[0].id);
              }}
              disabled={loading ||
                movingShipId !== null ||
                deploymentSourceStarId !== null ||
                warpStatus.anyRedirectBlocked}
              title={warpStatus.anyRedirectBlocked
                ? REDIRECT_BLOCKED_TITLE
                : 'Redirect fleet to a different star'}>Redirect</button
            >
          {/if}
          {#if allCancellable}
            <button
              class="cancel-dispatch-btn"
              onclick={(e) => {
                e.stopPropagation();
                handleCancelTransitFleet(group.fleet.id);
              }}
              disabled={loading}
              title="Cancel entire fleet transit">Cancel All</button
            >
          {/if}
        </div>
        {#if isFleetExpanded}
          {#each group.ships as ship (ship.id)}
            {@const design = designsById.get(ship.design_id)}
            {@const shipDestStar = ship.dest_star_id}
            {@const shipExpanded = expandedTransitShipIds.has(ship.id)}
            <TransitShipRow
              {ship}
              {design}
              expanded={shipExpanded}
              selected={selectedShipId === ship.id}
              currentPlayerId={currentPlayer}
              destLabel={shipDestStar != null
                ? (starsById.get(shipDestStar)?.name ?? `#${shipDestStar}`)
                : '?'}
              {loading}
              {canRedirect}
              {canIntercept}
              {canMove}
              {canCancelTransit}
              {movingShipId}
              {deploymentSourceStarId}
              fleetMember
              onToggle={() => toggleTransitShipExpanded(ship.id)}
              {onInterceptStart}
              onCancelTransit={handleCancelTransitShip}
              {onScrapMenu}
            />
          {/each}
        {/if}
      </div>
    {/each}
    {#each transitByFleet.soloShips as ship (ship.id)}
      {@const design = designsById.get(ship.design_id)}
      {@const destStar = ship.dest_star_id}
      {@const isExpanded = expandedTransitShipIds.has(ship.id)}
      <TransitShipRow
        {ship}
        {design}
        expanded={isExpanded}
        selected={selectedShipId === ship.id}
        currentPlayerId={currentPlayer}
        destLabel={destStar != null ? (starsById.get(destStar)?.name ?? `#${destStar}`) : '?'}
        {loading}
        {canRedirect}
        {canIntercept}
        {canMove}
        {canCancelTransit}
        {movingShipId}
        {deploymentSourceStarId}
        onToggle={() => toggleTransitShipExpanded(ship.id)}
        {onInterceptStart}
        onCancelTransit={handleCancelTransitShip}
        {onScrapMenu}
      />
    {/each}
  </div>
{/if}

<style>
  .transit-section {
    margin-top: 0.4rem;
    border-top: 1px dashed #30363d;
    padding-top: 0.3rem;
  }

  .transit-label {
    font-size: 0.7rem;
    color: #6e7681;
    text-transform: uppercase;
    letter-spacing: 0.05em;
    display: block;
    margin-bottom: 0.2rem;
  }

  .ship-row.transit {
    opacity: 0.7;
  }

  .ship-row.transit.selected {
    background: #0d2e1a;
    border-radius: 3px;
    outline: 1px solid #00ffcc44;
  }

  .transit-dest {
    font-size: 0.72rem;
    color: #6e7681;
    white-space: nowrap;
  }

  .redirect-btn {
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

  .redirect-btn:hover:not(:disabled) {
    background: #21262d;
    color: #58a6ff;
    border-color: #58a6ff;
  }

  .redirect-btn:disabled {
    opacity: 0.5;
    cursor: not-allowed;
  }

  .cancel-dispatch-btn {
    background: transparent;
    border: 1px solid #f85149;
    border-radius: 3px;
    color: #f85149;
    cursor: pointer;
    font-family: monospace;
    font-size: 0.72rem;
    padding: 0.15rem 0.4rem;
    white-space: nowrap;
  }

  .cancel-dispatch-btn:hover:not(:disabled) {
    background: #3d1a1a;
  }

  .cancel-dispatch-btn:disabled {
    opacity: 0.5;
    cursor: not-allowed;
  }

  .ship-info.clickable {
    cursor: pointer;
    user-select: none;
  }

  .ship-info.clickable:hover {
    opacity: 0.85;
  }

  .expand-icon {
    font-size: 0.65rem;
    color: #6e7681;
    vertical-align: middle;
  }

  .ship-details {
    grid-column: 1 / -1;
    display: grid;
    grid-template-columns: auto 1fr;
    gap: 0.1rem 0.5rem;
    font-size: 0.7rem;
    color: #8b949e;
    padding: 0.25rem 0.1rem 0.1rem;
    border-top: 1px dotted #21262d;
    margin-top: 0.2rem;
  }

  .detail-label {
    color: #6e7681;
    white-space: nowrap;
  }

  .detail-value {
    color: #c9d1d9;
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

  .fleet-header-transit {
    background: #0d1f38;
    border-left: 2px solid #58a6ff;
  }

  .fleet-name-transit {
    color: #79c0ff;
    font-weight: 600;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }

  .fleet-meta {
    margin-left: auto;
    font-size: 0.7rem;
    color: #8b949e;
    white-space: nowrap;
  }

  .fleet-group-orbiting {
    opacity: 0.85;
  }

  .fleet-header-orbiting {
    background: #2a1a1a;
    border-left: 2px solid #da3633;
  }

  .orbiting-planet {
    display: inline-flex;
    align-items: center;
    gap: 0.25rem;
    font-family: monospace;
    font-size: 0.85rem;
    white-space: nowrap;
    font-weight: 600;
    color: #f0883e;
  }

  .orbiting-note {
    font-size: 0.68rem;
    font-style: italic;
    color: #da3633;
    white-space: nowrap;
  }

  .ship-row {
    display: flex;
    align-items: center;
    gap: 0.5rem;
    padding: 0.3rem 0;
    border-top: 1px solid #21262d;
    font-size: 0.8rem;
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
</style>
