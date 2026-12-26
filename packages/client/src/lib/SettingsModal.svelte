<script lang="ts">
  import { PLAYER_CONTROL_OPTIONS } from '@mooo/shared';
  import { playerControlLabel } from './settings.js';

  interface Props {
    loading: boolean;
    settingsNumStars: number;
    settingsNumPlayers: number;
    settingsGalaxyAge: string;
    settingsAvgPlanets: number;
    settingsAdvancedEmpire: boolean;
    settingsAutoFixEcology: boolean;
    species: string[];
    selectedSpecies: string[];
    selectedDifficulties: string[];
    minPlayers: number;
    maxPlayers: number;
    maxStars: number;
    minStarsPerPlayer: number;
    onClose: () => void;
    onNewGalaxy: () => void;
    onCombatArena: () => void;
    onReplayLoad: () => void;
    onNumStarsChange: (value: number) => void;
    onNumPlayersChange: (value: number) => void;
    onGalaxyAgeChange: (value: string) => void;
    onAvgPlanetsChange: (value: number) => void;
    onAdvancedEmpireChange: (value: boolean) => void;
    onAutoFixEcologyChange: (value: boolean) => void;
    onSpeciesSelection: (index: number, species: string) => void;
    onDifficultySelection: (index: number, difficulty: string) => void;
  }

  let {
    loading,
    settingsNumStars,
    settingsNumPlayers,
    settingsGalaxyAge,
    settingsAvgPlanets,
    settingsAdvancedEmpire,
    settingsAutoFixEcology,
    species,
    selectedSpecies,
    selectedDifficulties,
    minPlayers,
    maxPlayers,
    maxStars,
    minStarsPerPlayer,
    onClose,
    onNewGalaxy,
    onCombatArena,
    onReplayLoad,
    onNumStarsChange,
    onNumPlayersChange,
    onGalaxyAgeChange,
    onAvgPlanetsChange,
    onAdvancedEmpireChange,
    onAutoFixEcologyChange,
    onSpeciesSelection,
    onDifficultySelection,
  }: Props = $props();

  const humanIndex = $derived(selectedDifficulties.findIndex((value) => value === 'human'));
</script>

<div class="modal-backdrop" role="presentation" onclick={onClose}>
  <div
    class="modal"
    role="dialog"
    aria-modal="true"
    aria-label="Galaxy settings"
    tabindex="-1"
    onclick={(event) => event.stopPropagation()}
    onkeydown={(event) => event.stopPropagation()}
  >
    <h2>Galaxy Settings</h2>
    <div class="settings-grid">
      <label>
        Number of Stars
        <input
          type="number"
          min={settingsNumPlayers * minStarsPerPlayer}
          max={maxStars}
          step="1"
          value={settingsNumStars}
          oninput={(e) => onNumStarsChange(Number((e.target as HTMLInputElement).value))}
        />
      </label>
      <label>
        Number of Players
        <input
          type="number"
          min={minPlayers}
          max={maxPlayers}
          step="1"
          value={settingsNumPlayers}
          oninput={(e) => onNumPlayersChange(Number((e.target as HTMLInputElement).value))}
        />
      </label>
      <label>
        Galaxy Age
        <select
          value={settingsGalaxyAge}
          onchange={(e) => onGalaxyAgeChange((e.target as HTMLSelectElement).value)}
        >
          <option value="young">Young</option>
          <option value="average">Average</option>
          <option value="old">Old</option>
        </select>
        <span class="setting-hint">
          {#if settingsGalaxyAge === 'young'}
            More blue &amp; white stars; fewer red dwarfs and black holes.
          {:else if settingsGalaxyAge === 'old'}
            More red dwarfs, neutron stars, and black holes; fewer hot stars.
          {:else}
            Balanced mix of all star types.
          {/if}
        </span>
      </label>
      <label>
        Avg. Planets per Star
        <input
          type="number"
          min="1"
          max="10"
          step="1"
          value={settingsAvgPlanets}
          oninput={(e) => onAvgPlanetsChange(Number((e.target as HTMLInputElement).value))}
        />
        <span class="setting-hint"
          >Mean of a Poisson distribution; higher values produce denser systems.</span
        >
      </label>
      {#each Array.from({ length: settingsNumPlayers }, (_, i) => i) as playerIndex}
        {#if species.length > 0}
          <label>
            Player {playerIndex + 1} Species
            <select
              value={selectedSpecies[playerIndex] ?? species[0]}
              onchange={(event) =>
                onSpeciesSelection(playerIndex, (event.currentTarget as HTMLSelectElement).value)}
            >
              {#each species as sp}
                <option value={sp}>{sp}</option>
              {/each}
            </select>
          </label>
        {/if}
        <label>
          Player {playerIndex + 1} Control
          <select
            value={selectedDifficulties[playerIndex] ?? (playerIndex === 0 ? 'human' : 'medium')}
            onchange={(event) =>
              onDifficultySelection(playerIndex, (event.currentTarget as HTMLSelectElement).value)}
          >
            {#each PLAYER_CONTROL_OPTIONS as option}
              {#if option !== 'human' || playerIndex === humanIndex || humanIndex === -1}
                <option value={option}>{playerControlLabel(option)}</option>
              {/if}
            {/each}
          </select>
          <span class="setting-hint">Human or AI opponent.</span>
        </label>
      {/each}
    </div>
    <div class="settings-checklist">
      <label
        class="settings-checkbox"
        title="Every player starts with five fully developed medium terran planets across three clustered systems, level-3 research in every category, three scouts, a colony ship, and an advanced cruiser."
      >
        <input
          type="checkbox"
          checked={settingsAdvancedEmpire}
          onchange={(e) => onAdvancedEmpireChange((e.target as HTMLInputElement).checked)}
        />
        <span>Advanced Empire</span>
        <span style="font-size: 0.8rem; color: #6e7681;"
          >— five developed planets in three clustered systems, level-3 research, and an advanced
          fleet</span
        >
      </label>
      <label
        class="settings-checkbox"
        title="When enabled, the end-of-turn warning modal will show with all ecology problems automatically fixed. Only non-eco warnings (ship production, research, industry) will remain."
      >
        <input
          type="checkbox"
          checked={settingsAutoFixEcology}
          onchange={(e) => onAutoFixEcologyChange((e.target as HTMLInputElement).checked)}
        />
        <span>Auto-fix ecology problems</span>
        <span style="font-size: 0.8rem; color: #6e7681;"
          >— automatically fix eco sliders each turn to prevent pollution</span
        >
      </label>
    </div>
    <div class="modal-actions">
      <button onclick={onReplayLoad} disabled={loading}>Load Replay</button>
      <button onclick={onClose} disabled={loading}>Cancel</button>
      <button
        onclick={onCombatArena}
        disabled={loading}
        title="Single-star combat arena with pre-loaded combat and troop fleets"
        >Combat Arena</button
      >
      <button class="primary" onclick={onNewGalaxy} disabled={loading}>Create Galaxy</button>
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

  .settings-grid {
    display: grid;
    grid-template-columns: 1fr 1fr;
    gap: 0.75rem;
    margin-top: 0.75rem;
  }

  .settings-grid label {
    display: flex;
    flex-direction: column;
    gap: 0.35rem;
    font-size: 0.8rem;
    color: #8b949e;
  }

  .setting-hint {
    font-size: 0.72rem;
    color: #6e7681;
    line-height: 1.3;
  }

  .settings-checklist {
    margin-top: 1rem;
    padding-top: 0.75rem;
    border-top: 1px solid #30363d;
  }

  .settings-checkbox {
    display: inline-flex;
    align-items: flex-start;
    gap: 0.5rem;
    cursor: pointer;
    font-size: 0.85rem;
    color: #c9d1d9;
    user-select: none;
  }

  .settings-checkbox input[type='checkbox'] {
    margin-top: 2px;
    accent-color: #388bfd;
  }

  .settings-grid input,
  .settings-grid select {
    background: #010409;
    color: #c9d1d9;
    border: 1px solid #30363d;
    border-radius: 4px;
    padding: 0.35rem 0.5rem;
    font-family: monospace;
    font-size: 0.8rem;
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
    color: #e6edf3;
  }

  @media (max-width: 900px) {
    .settings-grid {
      grid-template-columns: 1fr;
    }

    .modal-actions {
      flex-wrap: wrap;
    }
  }

  @media (max-width: 600px) {
    .modal {
      width: 95vw !important;
      min-width: 0 !important;
    }
  }
</style>
