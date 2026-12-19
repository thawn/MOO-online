<script lang="ts">
  import { Star } from '@lucide/svelte';
  import Icon from './Icon.svelte';

  let { message }: { message: string } = $props();
  let exiting = $state(false);

  $effect(() => {
    const timer = setTimeout(() => {
      exiting = true;
    }, 4500);
    return () => clearTimeout(timer);
  });
</script>

<div class="toast" class:exiting>
  <span class="icon"><Icon icon={Star} size="1em" /></span>
  <span class="text">{message}</span>
</div>

<style>
  .toast {
    display: flex;
    align-items: center;
    gap: 0.5rem;
    padding: 0.5rem 0.75rem;
    background: #121d2a;
    border: 1px solid #238636;
    border-radius: 4px;
    font-size: 0.75rem;
    color: #3fb950;
    min-width: 240px;
    max-width: 360px;
    animation: slide-in 0.3s ease-out;
  }

  .toast.exiting {
    animation: fade-out 0.5s ease-in forwards;
  }

  .icon {
    font-size: 0.7rem;
    flex-shrink: 0;
    color: #d29922;
  }

  .icon :global(.app-icon) {
    fill: currentColor;
  }

  .text {
    white-space: nowrap;
    overflow: hidden;
    text-overflow: ellipsis;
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
