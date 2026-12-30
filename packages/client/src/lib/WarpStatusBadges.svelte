<script lang="ts">
  import { Shield, TriangleExclamationPoint } from '@lucide/svelte';
  import Icon from './Icon.svelte';
  import { DEEP_WARP_BUBBLE_BADGE, WARP_DISRUPTED_BADGE } from './warpStatus.js';

  let {
    disrupted = false,
    disruptedCount = 1,
    bubbleActive = false,
    bubbleCount = 1,
  }: {
    disrupted?: boolean;
    disruptedCount?: number;
    bubbleActive?: boolean;
    bubbleCount?: number;
  } = $props();
</script>

{#if disrupted}
  <span
    class="warp-badge disrupted"
    data-testid="warp-badge-disrupted"
    title={WARP_DISRUPTED_BADGE.description}
  >
    <Icon icon={TriangleExclamationPoint} size="0.85em" />
    {WARP_DISRUPTED_BADGE.label}{#if disruptedCount > 1}
      ×{disruptedCount}{/if}
  </span>
{/if}
{#if bubbleActive}
  <span
    class="warp-badge bubble"
    data-testid="warp-badge-bubble"
    title={DEEP_WARP_BUBBLE_BADGE.description}
  >
    <Icon icon={Shield} size="0.85em" />
    {DEEP_WARP_BUBBLE_BADGE.label}{#if bubbleCount > 1}
      ×{bubbleCount}{/if}
  </span>
{/if}

<style>
  .warp-badge {
    display: inline-flex;
    align-items: center;
    gap: 0.2rem;
    padding: 0.05rem 0.3rem;
    border-radius: 999px;
    border: 1px solid;
    font-family: monospace;
    font-size: 0.62rem;
    line-height: 1.3;
    white-space: nowrap;
    vertical-align: middle;
  }
  .warp-badge.disrupted {
    color: #d29922;
    border-color: #d29922;
    background: rgba(210, 153, 34, 0.12);
  }
  .warp-badge.bubble {
    color: #58a6ff;
    border-color: #58a6ff;
    background: rgba(88, 166, 255, 0.12);
  }
</style>
