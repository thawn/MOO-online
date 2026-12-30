<script lang="ts">
  import type { Ship, ShipDesign } from '@mooo/shared';
  import { ArrowRight, X } from '@lucide/svelte';
  import Icon from './Icon.svelte';
  import { modalClose } from './modalClose.js';
  import WarpStatusBadges from './WarpStatusBadges.svelte';
  import {
    DEEP_WARP_BUBBLE_BADGE,
    REDIRECT_BLOCKED_TITLE,
    WARP_DISRUPTED_BADGE,
  } from './warpStatus.js';

  let {
    ship,
    ownerName,
    ownerColor,
    starName,
    etaTurns,
    isOwn = false,
    onredirect,
    onintercept,
    redirectDisabled = false,
    interceptDisabled = false,
    onclose,
  }: {
    ship: Ship;
    ownerName: string;
    ownerColor: string;
    starName?: string;
    etaTurns: number | null;
    isOwn?: boolean;
    onredirect?: () => void;
    onintercept?: () => void;
    redirectDisabled?: boolean;
    interceptDisabled?: boolean;
    onclose: () => void;
  } = $props();

  const design = $derived(ship.design as ShipDesign | undefined);
  const hullSize = $derived(design?.hull_size ?? 'unknown');
  const designName = $derived(design?.name ?? 'Unknown Design');
  const hpPercent = $derived(ship.max_hp > 0 ? (ship.hp / ship.max_hp) * 100 : 0);
  const hpColor = $derived(hpPercent > 60 ? '#3fb950' : hpPercent > 30 ? '#d29922' : '#f85149');

  const locationText = $derived(() => {
    if (ship.location_type === 'transit') {
      return 'In transit';
    }
    if (starName) {
      return starName;
    }
    return ship.location_type === 'planet' ? 'On planet' : 'At star';
  });
</script>

<div class="modal-backdrop" role="presentation" use:modalClose={{ onClose: onclose }}>
  <div
    class="modal"
    role="dialog"
    aria-modal="true"
    aria-label={isOwn ? 'Ship details' : 'Detected ship details'}
    tabindex="-1"
    onclick={(event) => event.stopPropagation()}
    onkeydown={(event) => event.stopPropagation()}
  >
    <div class="modal-header">
      <div class="ship-title">
        <span class="owner-dot" style="background: {ownerColor}"></span>
        <span class="ship-name">{ship.name}</span>
      </div>
      <button class="close-btn" onclick={onclose} aria-label="Close"
        ><Icon icon={X} size="1em" /></button
      >
    </div>

    <div class="detail-row">
      <span class="label">Owner</span>
      <span class="value owner">{ownerName}</span>
    </div>

    <div class="detail-row">
      <span class="label">Design</span>
      <span class="value">{designName}</span>
    </div>

    <div class="detail-row">
      <span class="label">Hull</span>
      <span class="value">{hullSize}</span>
    </div>

    <div class="detail-row hp-row">
      <span class="label">HP</span>
      <div class="hp-bar-wrap">
        <div class="hp-bar">
          <div class="hp-fill" style="width: {hpPercent}%; background: {hpColor}"></div>
        </div>
        <span class="hp-text">{ship.hp.toFixed(0)} / {ship.max_hp.toFixed(0)}</span>
      </div>
    </div>

    <div class="detail-row">
      <span class="label">Location</span>
      <span class="value">
        {#if ship.location_type === 'transit' && starName}
          In transit <Icon icon={ArrowRight} size="1em" /> {starName}
        {:else}
          {locationText()}
        {/if}
      </span>
    </div>

    {#if ship.location_type === 'transit' && etaTurns != null}
      <div class="detail-row">
        <span class="label">ETA</span>
        <span class="value eta">{etaTurns} turn{etaTurns !== 1 ? 's' : ''}</span>
      </div>
    {/if}

    {#if ship.warp_disrupted || ship.deep_warp_bubble_active}
      <div class="detail-row warp-status-row">
        <span class="label">Warp status</span>
        <div class="warp-status-details">
          <WarpStatusBadges
            disrupted={!!ship.warp_disrupted}
            bubbleActive={!!ship.deep_warp_bubble_active}
          />
          {#if ship.warp_disrupted}
            <span class="warp-detail">{WARP_DISRUPTED_BADGE.description}.</span>
          {/if}
          {#if ship.deep_warp_bubble_active}
            <span class="warp-detail bubble">{DEEP_WARP_BUBBLE_BADGE.description}.</span>
          {/if}
        </div>
      </div>
    {/if}

    {#if design && design.components.length > 0}
      <div class="detail-row">
        <span class="label">Components</span>
        <div class="components">
          {#each design.components as comp}
            <span class="comp-tag">{comp}</span>
          {/each}
        </div>
      </div>
    {/if}
    {#if onredirect || onintercept}
      <div class="modal-actions">
        {#if onredirect}
          <button
            onclick={onredirect}
            disabled={redirectDisabled || ship.warp_redirect_blocked === true}
            title={ship.warp_redirect_blocked
              ? REDIRECT_BLOCKED_TITLE
              : 'Redirect ship to a new destination'}>Redirect</button
          >
        {/if}
        {#if onintercept}
          <button onclick={onintercept} disabled={interceptDisabled}>Intercept</button>
        {/if}
      </div>
    {/if}
  </div>
</div>

<style>
  .modal-backdrop {
    position: fixed;
    inset: 0;
    background: rgba(1, 4, 9, 0.65);
    display: flex;
    align-items: center;
    justify-content: center;
    z-index: 1000;
  }

  .modal {
    width: min(400px, calc(100vw - 2rem));
    padding: 1rem;
    border: 1px solid #30363d;
    border-radius: 6px;
    background: #0d1117;
  }

  .modal-header {
    display: flex;
    align-items: center;
    justify-content: space-between;
    margin-bottom: 0.75rem;
    padding-bottom: 0.5rem;
    border-bottom: 1px solid #21262d;
  }

  .ship-title {
    display: flex;
    align-items: center;
    gap: 0.5rem;
    font-size: 0.95rem;
    font-weight: 600;
    color: #c9d1d9;
    font-family: monospace;
  }

  .owner-dot {
    width: 10px;
    height: 10px;
    border-radius: 50%;
    flex-shrink: 0;
  }

  .ship-name {
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }

  .close-btn {
    background: none;
    border: none;
    color: #8b949e;
    font-size: 1.5rem;
    cursor: pointer;
    padding: 0 0.25rem;
    line-height: 1;
  }

  .close-btn:hover {
    color: #c9d1d9;
  }

  .detail-row {
    display: flex;
    align-items: center;
    gap: 0.5rem;
    padding: 0.35rem 0;
    font-size: 0.82rem;
  }

  .label {
    color: #8b949e;
    width: 70px;
    flex-shrink: 0;
  }

  .value {
    color: #c9d1d9;
    font-family: monospace;
  }

  .value.owner {
    display: flex;
    align-items: center;
    gap: 0.35rem;
  }

  .value.eta {
    color: #79c0ff;
    font-weight: 600;
  }

  .hp-row {
    align-items: flex-start;
  }

  .hp-bar-wrap {
    display: flex;
    align-items: center;
    gap: 0.5rem;
    flex: 1;
  }

  .hp-bar {
    flex: 1;
    height: 8px;
    background: #161b22;
    border-radius: 4px;
    overflow: hidden;
  }

  .hp-fill {
    height: 100%;
    border-radius: 4px;
    transition: width 0.2s;
  }

  .hp-text {
    color: #8b949e;
    font-family: monospace;
    font-size: 0.75rem;
    white-space: nowrap;
  }

  .components {
    display: flex;
    flex-wrap: wrap;
    gap: 0.25rem;
  }

  .comp-tag {
    background: #161b22;
    color: #8b949e;
    padding: 0.1rem 0.4rem;
    border-radius: 3px;
    font-size: 0.72rem;
    font-family: monospace;
  }

  .modal-actions {
    display: flex;
    gap: 0.5rem;
    margin-top: 0.75rem;
  }

  .modal-actions button {
    background: #1c2a38;
    border: 1px solid #388bfd;
    border-radius: 4px;
    color: #79c0ff;
    cursor: pointer;
    padding: 0.3rem 0.6rem;
  }

  .modal-actions button:disabled {
    cursor: not-allowed;
    opacity: 0.5;
  }

  .warp-status-details {
    display: flex;
    flex-direction: column;
    align-items: flex-start;
    gap: 0.25rem;
    min-width: 0;
  }
  .warp-detail {
    font-size: 0.72rem;
    color: #d29922;
    line-height: 1.3;
  }
  .warp-detail.bubble {
    color: #58a6ff;
  }
</style>
