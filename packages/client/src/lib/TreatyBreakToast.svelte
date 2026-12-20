<script lang="ts">
  import type { TreatyBreakEvent } from '@mooo/shared';
  import { ArrowRight, TriangleExclamationPoint } from '@lucide/svelte';
  import Icon from './Icon.svelte';
  import { formatSignedStanding } from './format.js';

  let {
    event,
    onOpenDiplomacy,
  }: {
    event: TreatyBreakEvent;
    onOpenDiplomacy: (breakerId: number) => void;
  } = $props();

  let exiting = $state(false);
  let dismissed = $state(false);

  $effect(() => {
    const timer = setTimeout(() => {
      exiting = true;
    }, 8000);
    return () => clearTimeout(timer);
  });

  function handleDismiss() {
    if (exiting) return;
    exiting = true;
    setTimeout(() => {
      dismissed = true;
    }, 500);
  }

  function handleOpenDiplomacy() {
    handleDismiss();
    onOpenDiplomacy(event.breakerId);
  }

  const reasonText = $derived(
    event.reason === 'combat'
      ? 'Combat losses affected standings'
      : event.reason === 'ally_combat'
        ? 'Allied combat affected standings'
        : event.reason === 'tribute_ended'
          ? 'Tribute agreement ended'
          : 'Standing decayed over time'
  );
</script>

<div class="toast-wrapper" class:exiting>
  {#if !dismissed}
    <div class="toast" onclick={handleOpenDiplomacy}>
      <span class="icon"><Icon icon={TriangleExclamationPoint} size="1em" /></span>
      <span class="content">
        <span class="breaker">{event.breakerName}</span> broke the
        <span class="treaty">{event.treatyType}</span> treaty
        <span class="detail">({reasonText})</span>
      </span>
      <span class="standing" class:negative={event.standingAfterBreak < event.standingBeforeBreak}>
        {formatSignedStanding(event.standingBeforeBreak)}
        <Icon icon={ArrowRight} size="1em" />
        {formatSignedStanding(event.standingAfterBreak)}
      </span>
      <span class="hint">[click for details]</span>
    </div>
  {/if}
</div>

<style>
  .toast-wrapper {
    pointer-events: auto;
  }

  .toast {
    display: flex;
    align-items: center;
    gap: 0.5rem;
    padding: 0.5rem 0.75rem;
    background: #2d1215;
    border: 1px solid #f85149;
    border-radius: 4px;
    font-size: 0.75rem;
    color: #f85149;
    min-width: 280px;
    max-width: 400px;
    animation: slide-in 0.3s ease-out;
    cursor: pointer;
    transition: background 0.15s;
  }

  .toast:hover {
    background: #3d1c1c;
  }

  .toast-wrapper.exiting {
    animation: fade-out 0.5s ease-in forwards;
  }

  .icon {
    font-size: 0.85rem;
    flex-shrink: 0;
  }

  .content {
    flex: 1;
    min-width: 0;
    white-space: nowrap;
    overflow: hidden;
    text-overflow: ellipsis;
  }

  .breaker {
    font-weight: bold;
    color: #ff6b6b;
  }

  .treaty {
    text-transform: uppercase;
    font-weight: bold;
    color: #d29922;
  }

  .detail {
    color: #8b949e;
    font-size: 0.7rem;
  }

  .standing {
    font-size: 0.7rem;
    color: #8b949e;
    flex-shrink: 0;
  }

  .standing.negative {
    color: #f85149;
  }

  .hint {
    font-size: 0.65rem;
    color: #484f58;
    flex-shrink: 0;
  }

  @keyframes slide-in {
    from {
      opacity: 0;
      transform: translateX(16px);
    }
    to {
      opacity: 1;
      transform: translateX(0);
    }
  }

  @keyframes fade-out {
    from {
      opacity: 1;
      transform: translateX(0);
    }
    to {
      opacity: 0;
      transform: translateX(16px);
    }
  }
</style>
