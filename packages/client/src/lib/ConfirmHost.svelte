<script lang="ts">
  import ConfirmModal from './ConfirmModal.svelte';
  import TargetSelectionModal from './TargetSelectionModal.svelte';
  import {
    confirmPending,
    resolveConfirmation,
    targetSelectionPending,
    resolveTargetSelection,
  } from './confirmAction.js';
</script>

{#if $confirmPending}
  <ConfirmModal
    message={$confirmPending.message}
    onConfirm={() => resolveConfirmation(true)}
    onCancel={() => resolveConfirmation(false)}
  />
{/if}

{#if $targetSelectionPending}
  <TargetSelectionModal
    title={$targetSelectionPending.title}
    message={$targetSelectionPending.message}
    targets={$targetSelectionPending.targets}
    defaultSelectedIds={$targetSelectionPending.defaultSelectedIds}
    requireSelection={$targetSelectionPending.requireSelection}
    confirmLabel={$targetSelectionPending.confirmLabel}
    emptySelectionLabel={$targetSelectionPending.emptySelectionLabel}
    onConfirm={(ids) => resolveTargetSelection(ids)}
    onCancel={() => resolveTargetSelection(null)}
  />
{/if}
