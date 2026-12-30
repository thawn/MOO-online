<script lang="ts">
  import type { Snippet } from 'svelte';

  export interface OfferActionChoice {
    value: string;
    label: string;
    disabled?: boolean;
  }

  export type TreatyChoice = OfferActionChoice;

  interface Props {
    side: 'player' | 'opponent';
    heading: string;
    badge: string;
    direction: string;
    treatyPrefix: string;
    treatyType?: string;
    treatyLabel?: string;
    treatyOptions?: OfferActionChoice[];
    treatyPlaceholder?: string;
    onTreatyChange?: (value: string) => void;
    treatyDisabled?: boolean;
    children?: Snippet;
  }

  let {
    side,
    heading,
    badge,
    direction,
    treatyPrefix,
    treatyType = '',
    treatyLabel = '',
    treatyOptions,
    treatyPlaceholder,
    onTreatyChange,
    treatyDisabled = false,
    children,
  }: Props = $props();
</script>

<section class="offer-card {side}">
  <header class="offer-header">
    <div class="offer-title-row">
      <span class="offer-badge {side}">{badge}</span>
      <h5>{heading}</h5>
    </div>
    <span class="offer-direction">{direction}</span>
  </header>

  <div class="offer-treaty-row">
    <span class="treaty-prefix">{treatyPrefix}</span>
    {#if treatyOptions}
      <select
        value={treatyType}
        onchange={(event) => onTreatyChange?.(event.currentTarget.value)}
        disabled={treatyDisabled}
      >
        {#if treatyPlaceholder}
          <option value="">{treatyPlaceholder}</option>
        {/if}
        {#each treatyOptions as option (option.value)}
          <option value={option.value} disabled={option.disabled}>{option.label}</option>
        {/each}
      </select>
    {:else}
      <strong class="treaty-name">{treatyLabel}</strong>
    {/if}
  </div>

  {@render children?.()}
</section>

<style>
  .offer-card {
    margin: 0.5rem 0 0.75rem;
    padding: 0.65rem 0.7rem;
    border: 1px solid #30363d;
    border-left-width: 4px;
    border-radius: 5px;
    background: #0d1117;
  }

  .offer-card.player {
    border-color: #1f6feb;
    border-left-color: #58a6ff;
    background: rgba(31, 111, 235, 0.08);
  }

  .offer-card.opponent {
    border-color: #9e6a03;
    border-left-color: #d29922;
    background: rgba(210, 153, 34, 0.08);
  }

  .offer-header {
    display: flex;
    justify-content: space-between;
    align-items: center;
    flex-wrap: wrap;
    gap: 0.4rem;
    margin-bottom: 0.45rem;
  }

  .offer-title-row {
    display: flex;
    align-items: center;
    gap: 0.45rem;
  }

  .offer-badge {
    font-size: 0.6rem;
    font-weight: 700;
    letter-spacing: 0.05em;
    padding: 0.15rem 0.4rem;
    border-radius: 3px;
    text-transform: uppercase;
  }

  .offer-badge.player {
    color: #79c0ff;
    background: rgba(56, 139, 253, 0.22);
    border: 1px solid #1f6feb;
  }

  .offer-badge.opponent {
    color: #f0b429;
    background: rgba(210, 153, 34, 0.22);
    border: 1px solid #9e6a03;
  }

  .offer-header h5 {
    margin: 0;
    font-size: 0.82rem;
    color: #e6edf3;
  }

  .offer-direction {
    font-size: 0.68rem;
    color: #8b9bb0;
    font-weight: 600;
  }

  .offer-treaty-row {
    display: flex;
    align-items: center;
    gap: 0.4rem;
    margin-bottom: 0.55rem;
    font-size: 0.75rem;
    color: #c5d0de;
  }

  .treaty-prefix {
    color: #8b9bb0;
  }

  .offer-treaty-row select {
    background: #161b22;
    color: #e6edf3;
    border: 1px solid #30363d;
    border-radius: 3px;
    padding: 0.15rem 0.3rem;
    font-size: 0.75rem;
  }

  .treaty-name {
    color: #e6edf3;
  }
</style>
