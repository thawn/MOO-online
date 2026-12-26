<script lang="ts">
  import type { Player, PlayerPublic, DiplomaticState } from '@mooo/shared';
  import { getDiplomaticStatus } from './diplomacy.js';
  import { formatStanding } from './format.js';
  import { EMPIRE_FOCUS_OPTIONS, FOCUS_LABELS } from './uiConstants.js';
  import { setEmpireGovernor } from './governorActions.js';

  let {
    player,
    opponents = [],
    diplomaticStates = [],
    showFocusHint = false,
    focusDisabled = false,
    onSetEmpireFocus,
    onOpenDiplomacy,
  }: {
    player: Player | null;
    opponents?: PlayerPublic[];
    diplomaticStates?: DiplomaticState[];
    showFocusHint?: boolean;
    focusDisabled?: boolean;
    onSetEmpireFocus: (focus: string) => void;
    onOpenDiplomacy?: (opponent: PlayerPublic) => void;
  } = $props();

  let focusOpen = $state(false);
  const GOVERNOR_OPTIONS = [
    { value: 'none', label: 'No governor (manual)' },
    { value: 'ship', label: 'Governor: Ship' },
    { value: 'research', label: 'Governor: Research' },
    { value: 'terraform', label: 'Governor: Terraform' },
  ];
  const governorsEnabled = $derived((player?.governors_enabled ?? 0) > 0);
  async function changeEmpireGovernor(governor: string) {
    if (!player) return;
    try {
      await setEmpireGovernor(player.id, governor);
    } catch {
      // Keep the current assignment if rejected.
    }
  }

  const diplomacyMap = $derived(
    new Map(diplomaticStates.map((d: DiplomaticState) => [d.opponentId, d]))
  );

  const opponentsWithDiplo = $derived(
    opponents
      .filter((o) => diplomacyMap.has(o.id))
      .map((o) => ({ opp: o, diplo: diplomacyMap.get(o.id) as DiplomaticState }))
  );
</script>

<div class="player-info">
  {#if player}
    <button
      type="button"
      class="card own-player"
      style="border-top: 2px solid {player.color}"
      aria-expanded={focusOpen}
      onclick={() => (focusOpen = !focusOpen)}
    >
      <span class="name">{player.name}</span>
      <span class="species">{player.species}</span>
      {#if showFocusHint}
        <span class="focus-hint"
          >Focus: {FOCUS_LABELS[player.empire_focus] ?? player.empire_focus}</span
        >
      {/if}
    </button>
    {#if focusOpen}
      <label class="focus-selector">
        Empire focus
        <select
          value={player.empire_focus}
          disabled={focusDisabled}
          onchange={(e) => onSetEmpireFocus((e.target as HTMLSelectElement).value)}
        >
          {#each EMPIRE_FOCUS_OPTIONS as option}
            <option value={option.value}>{option.label}</option>
          {/each}
        </select>
      </label>
      {#if governorsEnabled}
        <label class="focus-selector">
          Empire governor
          <select
            value={player.empire_governor ?? 'none'}
            disabled={focusDisabled}
            onchange={(e) => changeEmpireGovernor((e.target as HTMLSelectElement).value)}
          >
            {#each GOVERNOR_OPTIONS as option}
              <option value={option.value}>{option.label}</option>
            {/each}
          </select>
        </label>
      {/if}
    {/if}
  {/if}

  {#if opponents.length > 0}
    <span class="section-label">Opponents:</span>
  {/if}

  {#each opponentsWithDiplo as item (item.opp.id)}
    {@const status = getDiplomaticStatus(item.diplo)}
    <button
      type="button"
      class="card opponent"
      style="border-top: 2px solid {item.opp.color}"
      onclick={() => onOpenDiplomacy?.(item.opp)}
    >
      <span class="name">{item.opp.name}</span>
      <span class="species">{item.opp.species}</span>
      {#if item.opp.status === 'eliminated'}
        <span class="diplomatic-badge defeated">Defeated</span>
      {:else}
        <span class="diplomatic-badge {status.cssClass}">
          {status.label} ({formatStanding(item.diplo.standing)})
        </span>
      {/if}
    </button>
  {/each}
</div>

<style>
  .player-info {
    display: flex;
    flex-direction: row;
    flex-wrap: wrap;
    gap: 0.4rem;
    font-family: monospace;
    font-size: 0.8rem;
    color: #c9d1d9;
  }

  .section-label {
    font-size: 0.7rem;
    color: #8b949e;
    text-transform: uppercase;
    align-self: center;
    padding: 0 0.2rem;
  }

  .card {
    display: flex;
    flex-direction: column;
    padding: 0.25rem 0.5rem;
    background: #0d1117;
    border: 1px solid #30363d;
    border-radius: 3px;
    min-width: 7rem;
  }

  .own-player {
    border-color: #30363d;
    color: inherit;
    font: inherit;
    text-align: left;
    cursor: pointer;
  }

  .own-player:hover {
    background: #161b22;
  }

  .focus-selector {
    display: flex;
    flex-direction: column;
    gap: 0.25rem;
    align-self: center;
  }

  .opponent {
    border-color: #21262d;
    cursor: pointer;
  }

  .opponent:hover {
    background: #161b22;
  }

  .name {
    font-weight: bold;
    color: #e6edf3;
    white-space: nowrap;
  }

  .species {
    font-size: 0.7rem;
    color: #8b949e;
    white-space: nowrap;
  }

  .focus-hint {
    font-size: 0.65rem;
    color: #58a6ff;
    white-space: nowrap;
    margin-top: 0.1rem;
  }

  .diplomatic-badge {
    font-size: 0.65rem;
    padding: 0.1rem 0.3rem;
    border-radius: 2px;
    margin-top: 0.1rem;
    white-space: nowrap;
  }

  .diplomatic-badge.war {
    color: #f85149;
    background: rgba(248, 81, 73, 0.1);
  }

  .diplomatic-badge.alert {
    color: #d29922;
    background: rgba(210, 153, 34, 0.1);
  }

  .diplomatic-badge.peace {
    color: #3fb950;
    background: rgba(63, 185, 80, 0.1);
  }

  .diplomatic-badge.defeated {
    color: #8b949e;
    background: rgba(139, 148, 158, 0.1);
  }
</style>
