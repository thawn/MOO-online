<script lang="ts">
  import type { WasteWarning } from '@mooo/shared';
  import { TriangleExclamationPoint } from '@lucide/svelte';
  import Icon from './Icon.svelte';

  interface Props {
    wasteWarnings: WasteWarning[];
    settingsAutoFixEcology: boolean;
    onDismiss: (navigate: boolean) => void;
    onFixEcoWarning: (warning: WasteWarning) => void;
    onFixAllWarnings: () => void;
    onEndTurnAnyway: () => void;
    onNavigateToWarning: (warning: WasteWarning) => void;
    onAutoFixEcologyChange: (value: boolean) => void;
  }

  let {
    wasteWarnings,
    settingsAutoFixEcology,
    onDismiss,
    onFixEcoWarning,
    onFixAllWarnings,
    onEndTurnAnyway,
    onNavigateToWarning,
    onAutoFixEcologyChange,
  }: Props = $props();
</script>

<div class="modal-backdrop" role="presentation" onclick={() => onDismiss(false)}>
  <!-- svelte-ignore a11y_click_events_have_key_events a11y_no_static_element_interactions -->
  <div
    class="modal waste-modal"
    role="dialog"
    aria-modal="true"
    aria-label="Resource Waste Warning"
    tabindex="-1"
    onclick={(event) => event.stopPropagation()}
    onkeydown={(event) => event.stopPropagation()}
  >
    <h2 style="color: #d29922;">
      <Icon icon={TriangleExclamationPoint} size="1em" /> Resource Waste Warning
    </h2>
    <p class="waste-intro">
      Ending this turn will waste resources. Adjust allocations or end anyway.
    </p>
    <div class="waste-list">
      {#each wasteWarnings as warning}
        <div
          class="waste-item"
          onclick={(e) => {
            e.stopPropagation();
            onNavigateToWarning(warning);
          }}
          style="cursor: pointer;"
          role="button"
          tabindex="0"
          onkeydown={(e) => {
            if (e.key === 'Enter' || e.code === 'Space') {
              e.preventDefault();
              e.stopPropagation();
              onNavigateToWarning(warning);
            }
          }}
        >
          <span class="waste-type-tag">{warning.type.replace('-', ' ')}</span>
          <span class="waste-msg">{warning.message}</span>
          {#if warning.suggestedFixValue !== undefined && warning.sliderKey === 'ecoResources' && !warning.governed}
            <button
              class="eco-fix-btn"
              onclick={(ev) => {
                ev.stopPropagation();
                onFixEcoWarning(warning);
              }}>Fix</button
            >
          {/if}
        </div>
      {/each}
    </div>
    <div class="modal-actions">
      <label
        class="waste-checkbox"
        title="When enabled, ecology problems are automatically fixed whenever this modal appears."
      >
        <input
          type="checkbox"
          checked={settingsAutoFixEcology}
          onchange={(e) => {
            e.stopPropagation();
            onAutoFixEcologyChange((e.target as HTMLInputElement).checked);
          }}
        />
        <span>Auto-fix ecology</span>
      </label>
      <button class="waste-fix-btn" onclick={() => onFixAllWarnings()}>
        Fix all ecology issues
      </button>
      <button class="waste-fix-btn" onclick={() => onDismiss(true)}> Review &amp; Fix </button>
      <button onclick={() => onDismiss(false)}>Dismiss</button>
      <button class="primary" onclick={onEndTurnAnyway}> End Turn Anyway </button>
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

  .waste-modal {
    min-width: 460px;
  }

  .waste-intro {
    font-size: 0.85rem;
    color: #8b949e;
    margin: 0.25rem 0 0.75rem;
  }

  .waste-list {
    display: flex;
    flex-direction: column;
    gap: 0.4rem;
    max-height: 300px;
    overflow-y: auto;
    margin-bottom: 1rem;
  }

  .waste-item {
    display: flex;
    flex-direction: column;
    gap: 0.15rem;
    padding: 0.4rem 0.6rem;
    background: rgba(210, 153, 34, 0.08);
    border: 1px solid #d2992244;
    border-radius: 4px;
  }

  .waste-type-tag {
    font-size: 0.65rem;
    color: #d29922;
    text-transform: uppercase;
    letter-spacing: 0.05em;
  }

  .waste-msg {
    font-size: 0.8rem;
    color: #c9d1d9;
  }

  .eco-fix-btn {
    align-self: flex-start;
    margin-top: 0.2rem;
    padding: 0.15rem 0.5rem;
    background: #1a2e1a;
    border: 1px solid #3fb950;
    border-radius: 3px;
    color: #3fb950;
    font-family: monospace;
    font-size: 0.7rem;
    cursor: pointer;
  }

  .eco-fix-btn:hover {
    background: #2a3e2a;
  }

  .waste-fix-btn {
    background: #2a1f00;
    border: 1px solid #d29922;
    color: #d29922;
  }

  .waste-fix-btn:hover:not(:disabled) {
    background: #3d2e00;
  }

  .waste-checkbox {
    display: inline-flex;
    align-items: center;
    gap: 0.4rem;
    font-size: 0.75rem;
    color: #8b949e;
    cursor: pointer;
    user-select: none;
  }

  .waste-checkbox input[type='checkbox'] {
    accent-color: #388bfd;
  }

  .modal-actions {
    display: flex;
    justify-content: flex-end;
    gap: 0.5rem;
    margin-top: 1rem;
  }

  button {
    padding: 0.35rem 0.8rem;
    background: #21262d;
    border: 1px solid #30363d;
    border-radius: 4px;
    color: #c9d1d9;
    cursor: pointer;
    font-family: monospace;
    font-size: 0.85rem;
  }

  button:hover:not(:disabled) {
    background: #30363d;
  }

  button:disabled {
    opacity: 0.5;
    cursor: not-allowed;
  }

  button.primary {
    background: #1f6feb;
    border-color: #1f6feb;
    color: #fff;
  }

  button.primary:hover:not(:disabled) {
    background: #388bfd;
  }

  h2 {
    margin: 0 0 0.5rem;
    font-size: 1rem;
  }

  @media (max-width: 600px) {
    .waste-modal {
      min-width: unset;
      width: 95vw;
      max-width: 95vw;
    }

    .waste-intro {
      font-size: 0.75rem;
    }

    .modal {
      width: 95vw !important;
      min-width: 0 !important;
    }
  }

  @media (max-width: 900px) {
    .modal-actions {
      flex-wrap: wrap;
    }
  }
</style>
