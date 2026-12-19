<script lang="ts">
  import type { Ship, ShipMenuEntry } from '@mooo/shared';
  import { Anchor, Rocket, Sparkles } from '@lucide/svelte';
  import Icon from './Icon.svelte';

  interface Props {
    menu: { ships: ShipMenuEntry[]; x: number; y: number };
    ownShips: Ship[];
    loading: boolean;
    onClose: () => void;
    onMoveStart: (ship: Ship) => void;
    onCombineAndMove: (ships: Ship[]) => void;
  }

  let { menu, ownShips, loading, onClose, onMoveStart, onCombineAndMove }: Props = $props();
</script>

<div
  class="modal-backdrop"
  role="presentation"
  onclick={onClose}
  style="position: fixed; inset: 0; z-index: 2000;"
>
  <div
    class="modal"
    role="menu"
    aria-label="Select ship to move"
    tabindex="-1"
    style="position: absolute; left: {menu.x}px; top: {menu.y}px; min-width: 200px; max-width: 300px; max-height: 400px; overflow: auto; padding: 0.5rem;"
    onclick={(event) => event.stopPropagation()}
    onkeydown={(event) => event.stopPropagation()}
  >
    {#each menu.ships as entry}
      <button
        class="ship-menu-item"
        class:fleet-entry={entry.isFleet}
        class:combine-all-entry={entry.isCombineAll}
        disabled={loading}
        onclick={() => {
          if (entry.isCombineAll && entry.fleetShips && entry.fleetShips.length >= 2) {
            onCombineAndMove(entry.fleetShips);
          } else if (entry.isFleet && entry.fleetShips) {
            onMoveStart(entry.fleetShips[0]);
          } else {
            const ship = ownShips.find((s: Ship) => s.id === entry.id);
            if (ship) onMoveStart(ship);
          }
        }}
        style="width: 100%; padding: 0.5rem; margin: 0.25rem 0; background: {entry.isCombineAll
          ? '#1a3a1a'
          : entry.isFleet
            ? '#1a1a3a'
            : '#21262d'}; border: 1px solid {entry.isCombineAll
          ? '#2ea043'
          : entry.isFleet
            ? '#3d3d8f'
            : '#30363d'}; border-radius: 4px; color: #c9d1d9; text-align: left; cursor: pointer;"
      >
        <Icon icon={entry.isCombineAll ? Sparkles : entry.isFleet ? Anchor : Rocket} size="1em" />
        <strong>{entry.name}</strong>
      </button>
    {/each}
  </div>
</div>

<style>
  .modal-backdrop {
    background: transparent;
  }

  .modal {
    border: 1px solid #30363d;
    border-radius: 6px;
    background: #0d1117;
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
</style>
