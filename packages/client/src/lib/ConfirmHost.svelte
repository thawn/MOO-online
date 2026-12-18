<script lang="ts">
  import ConfirmModal from './ConfirmModal.svelte';
  import { confirmPending, resolveConfirmation } from './confirmAction.js';
</script>

{#if $confirmPending}
  <ConfirmModal
    message={$confirmPending.message}
    onConfirm={() => resolveConfirmation(true)}
    onCancel={() => resolveConfirmation(false)}
  />
{/if}
