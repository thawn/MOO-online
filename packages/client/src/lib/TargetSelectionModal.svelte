<script lang="ts">
  import type { TargetOption } from './confirmAction.js';

  interface Props {
    title: string;
    message: string;
    targets: TargetOption[];
    defaultSelectedIds?: number[];
    requireSelection?: boolean;
    confirmLabel?: string;
    emptySelectionLabel?: string;
    onConfirm: (selectedIds: number[]) => void;
    onCancel: () => void;
  }

  let {
    title,
    message,
    targets,
    defaultSelectedIds,
    requireSelection = false,
    confirmLabel,
    emptySelectionLabel,
    onConfirm,
    onCancel,
  }: Props = $props();

  function initialSelection(): Set<number> {
    return new Set(defaultSelectedIds ?? targets.filter((t) => !t.breaksTreaty).map((t) => t.id));
  }

  let selected = $state<Set<number>>(initialSelection());

  function toggle(id: number) {
    const next = new Set(selected);
    if (next.has(id)) next.delete(id);
    else next.add(id);
    selected = next;
  }

  const selectedTargets = $derived(targets.filter((t) => selected.has(t.id)));
  const treatyBreaks = $derived(selectedTargets.filter((t) => t.breaksTreaty));
  const notAtWarTargets = $derived(
    selectedTargets.filter((t) => t.atWar === false && !t.breaksTreaty)
  );
  const confirmDisabled = $derived(requireSelection && selected.size === 0);

  function actionLabel(): string {
    if (selected.size === 0) return emptySelectionLabel ?? 'Attack No One';
    return confirmLabel ?? 'Attack Selected';
  }
</script>

<div class="modal-backdrop" role="presentation" onclick={onCancel}>
  <!-- svelte-ignore a11y_click_events_have_key_events a11y_no_static_element_interactions -->
  <div
    class="modal target-selection-modal"
    role="dialog"
    aria-modal="true"
    aria-label={title}
    tabindex="-1"
    onclick={(e) => e.stopPropagation()}
    onkeydown={(e) => e.stopPropagation()}
  >
    <h4 class="target-title">{title}</h4>
    <p class="target-message">{message}</p>
    <div class="target-list">
      {#each targets as target (target.id)}
        <label class="target-option">
          <input
            type="checkbox"
            checked={selected.has(target.id)}
            onchange={() => toggle(target.id)}
          />
          <span class="target-name">{target.label}</span>
          {#if target.statusLabel}
            <span class="target-status" class:breaks={target.breaksTreaty}
              >{target.statusLabel}</span
            >
          {/if}
          {#if target.breaksTreaty && selected.has(target.id)}
            <span class="target-warning">breaks pact</span>
          {/if}
        </label>
      {/each}
    </div>
    {#if selectedTargets.length === 0}
      <p class="target-info">No players will be attacked.</p>
    {/if}
    {#if treatyBreaks.length > 0}
      <div class="target-treaty-warning">
        {#each treatyBreaks as target (target.id)}
          <p>
            Attacking {target.label} will break your {target.treatyLabel ??
              'non-aggression pact'}{#if target.breakingPenalty}({target.breakingPenalty} standing){/if}.
          </p>
        {/each}
      </div>
    {/if}
    {#if notAtWarTargets.length > 0}
      <div class="target-peace-warning">
        {#each notAtWarTargets as target (target.id)}
          <p>
            You are not at war with {target.label}; attacking will damage diplomatic relations.
          </p>
        {/each}
      </div>
    {/if}
    <div class="modal-actions">
      <button class="danger" disabled={confirmDisabled} onclick={() => onConfirm([...selected])}>
        {actionLabel()}
      </button>
      <button class="secondary" onclick={onCancel}>Cancel</button>
    </div>
  </div>
</div>

<style>
  .modal-backdrop {
    position: fixed;
    inset: 0;
    background: rgba(1, 4, 9, 0.7);
    display: flex;
    align-items: center;
    justify-content: center;
    z-index: 2000;
  }

  .modal {
    width: min(460px, calc(100vw - 2rem));
    padding: 1rem;
    border: 1px solid #30363d;
    border-radius: 6px;
    background: #0d1117;
  }

  .target-title {
    margin: 0 0 0.4rem;
    font-size: 0.85rem;
    color: #e0e8f0;
  }

  .target-message {
    font-size: 0.78rem;
    color: #c5d0de;
    line-height: 1.4;
    margin-bottom: 0.75rem;
  }

  .target-list {
    display: flex;
    flex-direction: column;
    gap: 0.4rem;
    margin-bottom: 0.75rem;
  }

  .target-option {
    display: flex;
    align-items: center;
    gap: 0.5rem;
    font-size: 0.78rem;
    color: #e0e8f0;
    cursor: pointer;
  }

  .target-name {
    font-weight: 600;
  }

  .target-status {
    font-size: 0.65rem;
    padding: 0.1rem 0.35rem;
    border-radius: 3px;
    border: 1px solid #2a3950;
    color: #8b949e;
  }

  .target-status.breaks {
    border-color: #9e6a03;
    color: #d29922;
  }

  .target-warning {
    font-size: 0.65rem;
    color: #d29922;
  }

  .target-info {
    font-size: 0.72rem;
    color: #8b949e;
    margin: 0 0 0.75rem;
  }

  .target-treaty-warning,
  .target-peace-warning {
    font-size: 0.72rem;
    color: #d29922;
    margin: 0 0 0.75rem;
  }

  .target-treaty-warning p,
  .target-peace-warning p {
    margin: 0 0 0.2rem;
  }

  .target-peace-warning {
    color: #c5d0de;
  }

  .modal-actions {
    display: flex;
    justify-content: center;
    gap: 0.5rem;
  }

  .modal-actions button {
    padding: 0.4rem 1.2rem;
    border-radius: 4px;
    border: none;
    cursor: pointer;
    font-size: 0.75rem;
    font-weight: 600;
  }

  .modal-actions button.danger {
    background: #da3633;
    color: #ffffff;
  }

  .modal-actions button.danger:hover:not(:disabled) {
    background: #f85149;
  }

  .modal-actions button.danger:disabled {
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
      width: 95vw;
    }
  }
</style>
