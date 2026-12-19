<script lang="ts">
  import type { Ship, PlayerPublic } from '@mooo/shared';
  import { X } from '@lucide/svelte';
  import Icon from './Icon.svelte';

  interface Props {
    interceptTargets: Ship[];
    interceptTargetShipId: number | null;
    opponents: PlayerPublic[];
    onSelectTarget: (shipId: number) => void;
    onExecute: () => void;
    onClose: () => void;
  }

  let {
    interceptTargets,
    interceptTargetShipId,
    opponents,
    onSelectTarget,
    onExecute,
    onClose,
  }: Props = $props();
</script>

<div class="modal-backdrop" role="presentation" onclick={onClose}>
  <!-- svelte-ignore a11y_click_events_have_key_events a11y_no_static_element_interactions -->
  <div
    class="modal intercept-modal"
    role="dialog"
    aria-modal="true"
    aria-label="Select intercept target"
    tabindex="-1"
    onclick={(e) => e.stopPropagation()}
    onkeydown={(e) => e.stopPropagation()}
  >
    <div class="modal-header">
      <h2>Intercept Target</h2>
      <button class="close-btn" onclick={onClose} aria-label="Close"
        ><Icon icon={X} size="1em" /></button
      >
    </div>
    <p class="intercept-hint">Select an enemy ship in transit to intercept:</p>
    {#each interceptTargets as target}
      <div
        class="intercept-target"
        class:selected={interceptTargetShipId === target.id}
        onclick={() => onSelectTarget(target.id)}
        role="button"
        tabindex="0"
        onkeydown={(e) => {
          if (e.key === 'Enter' || e.code === 'Space') {
            e.preventDefault();
            onSelectTarget(target.id);
          }
        }}
      >
        <span class="target-name">{target.name}</span>
        <span class="target-owner">
          {opponents.find((o) => o.id === target.owner_id)?.name ?? `Player ${target.owner_id}`}
        </span>
      </div>
    {/each}
    {#if interceptTargets.length === 0}
      <p class="no-targets">No enemy ships in transit within interception range.</p>
    {/if}
    <div class="modal-actions">
      <button class="primary" onclick={onExecute} disabled={interceptTargetShipId == null}>
        Intercept
      </button>
      <button class="secondary" onclick={onClose}> Cancel </button>
    </div>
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
    width: min(520px, calc(100vw - 2rem));
    max-height: calc(100vh - 2rem);
    overflow: auto;
    padding: 1rem;
    border: 1px solid #30363d;
    border-radius: 6px;
    background: #0d1117;
  }

  .intercept-modal .modal-header {
    display: flex;
    justify-content: space-between;
    align-items: center;
    margin-bottom: 0.5rem;
  }

  .intercept-modal .modal-header h2 {
    margin: 0;
    font-size: 1rem;
    color: #e0e8f0;
  }

  .close-btn {
    background: none;
    border: none;
    color: #6b7b8d;
    font-size: 1.3rem;
    cursor: pointer;
    padding: 0.1rem 0.4rem;
  }

  .close-btn:hover {
    color: #e0e8f0;
  }

  .intercept-hint {
    font-size: 0.75rem;
    color: #6b7b8d;
    margin-bottom: 0.5rem;
  }

  .intercept-target {
    display: flex;
    justify-content: space-between;
    padding: 0.4rem 0.6rem;
    margin-bottom: 0.2rem;
    border-radius: 4px;
    background: #0d131f;
    border: 1px solid #1e2d42;
    cursor: pointer;
    font-size: 0.75rem;
  }

  .intercept-target:hover {
    border-color: #3a59b0;
  }

  .intercept-target.selected {
    border-color: #f85149;
    background: rgba(248, 81, 73, 0.08);
  }

  .target-name {
    color: #c5d0de;
  }

  .target-owner {
    color: #6b7b8d;
  }

  .no-targets {
    font-size: 0.75rem;
    color: #6b7b8d;
    font-style: italic;
    text-align: center;
    padding: 1rem;
  }

  .modal-actions {
    display: flex;
    justify-content: center;
    gap: 0.5rem;
    margin-top: 0.75rem;
  }

  .modal-actions button {
    padding: 0.4rem 1.2rem;
    border-radius: 4px;
    border: none;
    cursor: pointer;
    font-size: 0.75rem;
    font-weight: 600;
  }

  .modal-actions button.primary {
    background: #3a59b0;
    color: #e0e8f0;
  }

  .modal-actions button.primary:hover:not(:disabled) {
    background: #4a6fc7;
  }

  .modal-actions button.primary:disabled {
    opacity: 0.5;
    cursor: not-allowed;
  }

  .modal-actions button.secondary {
    background: transparent;
    border: 1px solid #2a3950;
    color: #6b7b8d;
  }

  .modal-actions button.secondary:hover {
    border-color: #6b7b8d;
    color: #c5d0de;
  }

  @media (max-width: 600px) {
    .modal {
      width: 95vw !important;
      min-width: 0 !important;
    }
  }
</style>
