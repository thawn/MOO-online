<script lang="ts">
  import type { Ship, ShipDesign } from '@mooo/shared';
  import { ArrowRight, ChevronDown, ChevronUp } from '@lucide/svelte';
  import Icon from './Icon.svelte';
  import InlineRename from './InlineRename.svelte';
  import WarpStatusBadges from './WarpStatusBadges.svelte';
  import { REDIRECT_BLOCKED_TITLE } from './warpStatus.js';
  import { queueShipUpdate } from '../stores/pendingInput.js';
  import { startShipMove } from '../stores/shipMoveState.js';

  interface Props {
    ship: Ship;
    design: ShipDesign | undefined;
    expanded: boolean;
    selected: boolean;
    currentPlayerId: number;
    destLabel: string;
    loading: boolean;
    canRedirect: boolean;
    canIntercept: boolean;
    canMove: (ship: Ship) => boolean;
    canCancelTransit: (ship: Ship) => boolean;
    movingShipId: number | null;
    deploymentSourceStarId: number | null;
    fleetMember?: boolean;
    onToggle: () => void;
    onInterceptStart?: (shipId: number) => void;
    onCancelTransit: (ship: Ship) => void;
    onScrapMenu: (event: MouseEvent, ships: Ship[], isFleet: boolean) => void;
  }

  let {
    ship,
    design,
    expanded,
    selected,
    currentPlayerId,
    destLabel,
    loading,
    canRedirect,
    canIntercept,
    canMove,
    canCancelTransit,
    movingShipId,
    deploymentSourceStarId,
    fleetMember = false,
    onToggle,
    onInterceptStart,
    onCancelTransit,
    onScrapMenu,
  }: Props = $props();
</script>

<div
  class="ship-row transit"
  class:selected
  class:fleet-member={fleetMember}
  role="group"
  oncontextmenu={(event) => {
    if (ship.owner_id === currentPlayerId) onScrapMenu(event, [ship], false);
  }}
>
  <div
    class="ship-info clickable"
    onclick={onToggle}
    role="button"
    tabindex="0"
    onkeydown={(e) => {
      if (e.key === 'Enter' || e.key === ' ') {
        e.preventDefault();
        onToggle();
      }
    }}
    title="Click to expand ship details"
  >
    <span class="ship-name"
      >{#if ship.owner_id === currentPlayerId}<InlineRename
          value={ship.name}
          onSave={(n) => queueShipUpdate(ship.id, 'name', n)}
        />{:else}{ship.name}{/if}
      <span class="expand-icon"><Icon icon={expanded ? ChevronUp : ChevronDown} size="1em" /></span
      ></span
    >
    <span class="ship-design">{design?.hull_size ?? '?'} · {design?.name ?? '?'}</span>
    {#if ship.warp_disrupted || ship.deep_warp_bubble_active}
      <span class="ship-warp-status">
        <WarpStatusBadges
          disrupted={!!ship.warp_disrupted}
          bubbleActive={!!ship.deep_warp_bubble_active}
        />
      </span>
    {/if}
  </div>
  <div class="ship-hp">HP: {ship.hp}/{ship.max_hp}</div>
  {#if ship.owner_id === currentPlayerId}
    <div class="ship-actions">
      <span class="transit-dest"><Icon icon={ArrowRight} size="1em" /> {destLabel}</span>
      {#if canRedirect && canMove(ship)}
        <button
          class="redirect-btn"
          onclick={() => startShipMove(ship.id, fleetMember)}
          disabled={loading ||
            movingShipId !== null ||
            deploymentSourceStarId !== null ||
            ship.warp_redirect_blocked === true}
          title={ship.warp_redirect_blocked
            ? REDIRECT_BLOCKED_TITLE
            : 'Redirect ship to a different star'}>Redirect</button
        >
      {/if}
      {#if canIntercept}
        <button
          class="redirect-btn"
          onclick={() => onInterceptStart?.(ship.id)}
          disabled={loading}
          title="Use this ship to intercept an enemy ship in transit">Intercept</button
        >
      {/if}
      {#if canCancelTransit(ship)}
        <button
          class="cancel-dispatch-btn"
          onclick={() => onCancelTransit(ship)}
          disabled={loading}
          title="Cancel this ship's transit">Cancel</button
        >
      {/if}
    </div>
  {/if}
  {#if expanded && design}
    <div class="ship-details">
      <span class="detail-label">Components:</span>
      <span class="detail-value">{design.components.join(', ') || '—'}</span>
      <span class="detail-label">Progress:</span>
      <span class="detail-value">{Math.round(ship.transit_progress * 100)}%</span>
    </div>
  {/if}
</div>

<style>
  .ship-row {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: 0.4rem;
    padding: 0.25rem 0.35rem;
    border-radius: 3px;
    cursor: pointer;
  }
  .ship-row.transit {
    opacity: 0.7;
  }
  .ship-row.transit.selected {
    background: #0d2e1a;
    outline: 1px solid #00ffcc44;
    opacity: 1;
  }
  .ship-row.fleet-member {
    margin-left: 0.75rem;
  }
  .ship-info {
    display: flex;
    flex-direction: column;
    min-width: 0;
    flex: 1;
  }
  .ship-info.clickable {
    cursor: pointer;
    user-select: none;
  }
  .ship-info.clickable:hover {
    opacity: 0.85;
  }
  .ship-name {
    font-size: 0.78rem;
    color: #e6edf3;
    font-weight: 600;
  }
  .ship-design {
    font-size: 0.68rem;
    color: #8b949e;
  }
  .ship-warp-status {
    display: flex;
    flex-wrap: wrap;
    gap: 0.25rem;
    margin-top: 0.15rem;
  }
  .ship-hp {
    font-size: 0.7rem;
    color: #8b949e;
    white-space: nowrap;
  }
  .ship-actions {
    display: flex;
    flex-wrap: wrap;
    gap: 0.25rem;
    align-items: center;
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
  .redirect-btn:disabled,
  .cancel-dispatch-btn:disabled {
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
  .expand-icon {
    font-size: 0.65rem;
    color: #6e7681;
    vertical-align: middle;
  }
  .ship-details {
    width: 100%;
    display: flex;
    flex-wrap: wrap;
    gap: 0.3rem;
    font-size: 0.68rem;
    color: #8b949e;
    padding: 0.2rem 0;
  }
  .detail-label {
    color: #6e7681;
  }
  .detail-value {
    color: #c9d1d9;
  }
</style>
