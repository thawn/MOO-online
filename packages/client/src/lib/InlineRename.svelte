<script lang="ts">
  import { Pencil } from '@lucide/svelte';
  import Icon from './Icon.svelte';

  let {
    value,
    onSave,
  }: {
    value: string;
    onSave: (newValue: string) => void;
  } = $props();

  let editing = $state(false);
  let editValue = $state('');
  let inputEl: HTMLInputElement | null = $state(null);

  $effect(() => {
    editValue = value;
  });

  function startEdit() {
    editing = true;
    editValue = value;
    void Promise.resolve().then(() => {
      inputEl?.select();
    });
  }

  function handleKeydown(e: KeyboardEvent) {
    if (e.key === 'Enter') {
      save();
    } else if (e.key === 'Escape') {
      editing = false;
    }
  }

  function save() {
    const trimmed = editValue.trim();
    if (trimmed && trimmed !== value) {
      onSave(trimmed);
    }
    editing = false;
  }

  function handleBlur() {
    save();
  }
</script>

<span class="inline-rename" class:editing ondblclick={startEdit} role="textbox" tabindex="0">
  {#if editing}
    <input
      type="text"
      bind:value={editValue}
      onkeydown={handleKeydown}
      onblur={handleBlur}
      bind:this={inputEl}
      class="rename-input"
    />
  {:else}
    <span class="rename-display">{value}</span>
    <span class="rename-hint" title="Double-click to rename"><Icon icon={Pencil} size="1em" /></span
    >
  {/if}
</span>

<style>
  .inline-rename {
    display: inline-flex;
    align-items: center;
    gap: 2px;
    cursor: default;
  }

  .inline-rename.editing {
    cursor: text;
  }

  .rename-display {
    line-height: 1;
  }

  .rename-hint {
    font-size: 0.6em;
    opacity: 0;
    transition: opacity 0.15s;
    user-select: none;
    margin-left: 1px;
  }

  .inline-rename:hover .rename-hint {
    opacity: 0.5;
  }

  .rename-input {
    background: #0d1117;
    border: 1px solid #1f6feb;
    border-radius: 3px;
    color: #e6edf3;
    font-family: monospace;
    font-size: inherit;
    padding: 1px 4px;
    outline: none;
    width: 120px;
  }

  .rename-input:focus {
    border-color: #58a6ff;
  }
</style>
