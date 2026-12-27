<script lang="ts">
  import type { Player, BattleReport } from '@mooo/shared';
  import { GOVERNOR_TYPES } from '@mooo/shared';
  import {
    Coins,
    Microscope,
    Orbit,
    Rocket,
    Settings,
    TrendingDown,
    TrendingUp,
    Users,
  } from '@lucide/svelte';
  import Icon from './Icon.svelte';
  import { EMPIRE_FOCUS_OPTIONS } from './uiConstants.js';
  import { setEmpireDefenseTarget, setEmpireFocusOrGovernor } from './governorActions.js';
  import {
    GOVERNOR_LABELS,
    getEmpireChoiceLabel,
    getEmpireChoiceValue,
    governorChoiceValue,
  } from './governorFocus.js';

  interface Props {
    loading: boolean;
    turn: number;
    currentPlayerData: Player | null;
    creditsIncomePerTurn: number;
    empireFocusSaving: boolean;
    battles: BattleReport[];
    menuOpen: boolean;
    onEndTurn: () => void;
    onToggleSettings: (open: boolean) => void;
    onOpenResearch: () => void;
    onOpenPlanets: () => void;
    onOpenShips: () => void;
    onOpenPlayers: () => void;
    onOpenFinances: () => void;
    onOpenBattles: () => void;
    onToggleMenu: () => void;
  }

  let {
    loading,
    turn,
    currentPlayerData,
    creditsIncomePerTurn,
    empireFocusSaving,
    battles,
    menuOpen,
    onEndTurn,
    onToggleSettings,
    onOpenResearch,
    onOpenPlanets,
    onOpenShips,
    onOpenPlayers,
    onOpenFinances,
    onOpenBattles,
    onToggleMenu,
  }: Props = $props();

  const unreadBattleCount = $derived(battles.filter((b) => !b.read).length);
  async function changeEmpireChoice(value: string) {
    if (!currentPlayerData) return;
    try {
      await setEmpireFocusOrGovernor(currentPlayerData.id, value);
    } catch {
      // Keep the current assignment if rejected.
    }
  }
  async function changeDefenseTarget(target: number) {
    if (!currentPlayerData) return;
    try {
      await setEmpireDefenseTarget(currentPlayerData.id, target);
    } catch {
      // Keep the current target if rejected.
    }
  }
</script>

{#snippet creditsButton(extraClass: string)}
  <button
    class="credits-btn {extraClass}"
    onclick={() => onOpenFinances()}
    disabled={loading}
    title="Empire Finances"
  >
    <span class="coin-icon"><Icon icon={Coins} size="1em" /></span>
    <span
      class="credits-value {(() => {
        const b = (currentPlayerData?.credits ?? 0) + creditsIncomePerTurn;
        return b < 0 ? 'emergency-active' : '';
      })()}">{currentPlayerData ? (currentPlayerData.credits ?? 0).toFixed(1) : '0.0'}</span
    >
    <span
      class="credits-income {creditsIncomePerTurn >= 0 ? 'income-positive' : 'income-negative'}"
    >
      <Icon icon={creditsIncomePerTurn >= 0 ? TrendingUp : TrendingDown} size="1em" />
      {creditsIncomePerTurn >= 0 ? '+' : ''}{creditsIncomePerTurn.toFixed(1)}
    </span>
  </button>
{/snippet}

{#snippet endTurnButton(extraClass: string)}
  <button class="primary {extraClass}" onclick={onEndTurn} disabled={loading}>
    End Turn ({turn})
  </button>
{/snippet}

<header>
  <h1>Multiplayer Orion Online</h1>
  <div class="header-controls">
    {@render creditsButton('mobile-credits-btn')}
    {@render endTurnButton('mobile-end-turn')}
    <div class="buttons">
      <button
        onclick={() => onToggleSettings(true)}
        disabled={loading}
        aria-label="Settings"
        title="Settings"
        class="settings-btn"><Icon icon={Settings} size="1em" /></button
      >
      <button onclick={() => onOpenPlayers()} disabled={loading}>
        <span class="btn-icon"><Icon icon={Users} size="1em" /></span>
        <span class="btn-label">Players</span>
      </button>
      <button onclick={() => onOpenResearch()} disabled={loading}>
        <span class="btn-icon"><Icon icon={Microscope} size="1em" /></span>
        <span class="btn-label">Research</span>
      </button>
      <button onclick={() => onOpenPlanets()} disabled={loading}>
        <span class="btn-icon"><Icon icon={Orbit} size="1em" /></span>
        <span class="btn-label">Planets</span>
      </button>
      <button onclick={() => onOpenShips()} disabled={loading}>
        <span class="btn-icon"><Icon icon={Rocket} size="1em" /></span>
        <span class="btn-label">Ships</span>
      </button>
      <button class="battles-btn {battles.length > 0 ? 'has-battles' : ''}" onclick={onOpenBattles}>
        Battles
        {#if unreadBattleCount > 0}
          <span class="battle-count">{unreadBattleCount}</span>
        {/if}
      </button>
      <span class="empire-focus-header-btn">
        <span class="empire-focus-label">Empire focus: </span>
        <span class="empire-focus-value">
          {getEmpireChoiceLabel(currentPlayerData)}
        </span>
        <select
          class="empire-focus-select"
          data-empire-focus-control="true"
          aria-label="Empire focus and governor"
          value={getEmpireChoiceValue(currentPlayerData)}
          disabled={loading || empireFocusSaving}
          onchange={(e) => changeEmpireChoice((e.target as HTMLSelectElement).value)}
        >
          {#if (currentPlayerData?.governors_enabled ?? 0) > 0}
            <optgroup label="No governor (manual focus)">
              {#each EMPIRE_FOCUS_OPTIONS as option}
                <option value={option.value}>{option.label}</option>
              {/each}
            </optgroup>
            <optgroup label="Governors">
              {#each GOVERNOR_TYPES as governor}
                <option value={governorChoiceValue(governor)}>{GOVERNOR_LABELS[governor]}</option>
              {/each}
            </optgroup>
          {:else}
            {#each EMPIRE_FOCUS_OPTIONS as option}
              <option value={option.value}>{option.label}</option>
            {/each}
          {/if}
        </select>
      </span>
      {#if (currentPlayerData?.governors_enabled ?? 0) > 0 && currentPlayerData?.empire_governor === 'defense'}
        <input
          class="empire-defense-target"
          type="number"
          min="0"
          step="1"
          title="Planetary defenses to build"
          aria-label="Empire defense target"
          value={currentPlayerData.empire_governor_defense_target ?? 1}
          disabled={loading || empireFocusSaving}
          onchange={(e) => changeDefenseTarget(Number((e.currentTarget as HTMLInputElement).value))}
        />
      {/if}
      {@render creditsButton('')}
      {@render endTurnButton('')}
    </div>
    <button
      class="hamburger-btn"
      onclick={() => onToggleMenu()}
      aria-label="Menu"
      aria-expanded={menuOpen}
    >
      <span></span>
      <span></span>
      <span></span>
    </button>
    {#if menuOpen}
      <!-- svelte-ignore a11y_no_noninteractive_element_interactions -->
      <div
        class="mobile-menu"
        role="navigation"
        onclick={(e) => e.stopPropagation()}
        onkeydown={(e) => e.stopPropagation()}
      >
        <button
          onclick={() => {
            onToggleSettings(true);
            onToggleMenu();
          }}><Icon icon={Settings} size="1em" /> Settings</button
        >
        <button
          onclick={() => {
            onOpenResearch();
            onToggleMenu();
          }}><Icon icon={Microscope} size="1em" /> Research</button
        >
        <button
          onclick={() => {
            onOpenPlayers();
            onToggleMenu();
          }}><Icon icon={Users} size="1em" /> Players</button
        >
        <button
          onclick={() => {
            onOpenPlanets();
            onToggleMenu();
          }}><Icon icon={Orbit} size="1em" /> Planets</button
        >
        <button
          onclick={() => {
            onOpenShips();
            onToggleMenu();
          }}><Icon icon={Rocket} size="1em" /> Ships</button
        >
        <button
          onclick={() => {
            onOpenFinances();
            onToggleMenu();
          }}>Finances</button
        >
        <button
          onclick={() => {
            onOpenBattles();
            onToggleMenu();
          }}
        >
          Battles
          {#if unreadBattleCount > 0}
            <span class="battle-count">{unreadBattleCount}</span>
          {/if}
        </button>
        <button
          onclick={() => {
            onToggleMenu();
          }}
        >
          Empire Focus
        </button>
      </div>
    {/if}
  </div>
</header>

<style>
  header {
    display: flex;
    align-items: center;
    justify-content: space-between;
    padding: 0.5rem 1rem;
    background: #0d1117;
    border-bottom: 1px solid #30363d;
    gap: 1rem;
  }

  h1 {
    display: flex;
    align-items: center;
    margin: 0;
    font-size: 1.1rem;
    color: #e6edf3;
    flex: 0 0 16%;
    min-width: 0;
    white-space: normal;
  }

  .header-controls {
    display: flex;
    align-items: center;
    gap: 1rem;
    flex: 0 0 84%;
    justify-content: flex-end;
    min-width: 0;
    overflow-x: auto;
    overflow-y: hidden;
    -webkit-overflow-scrolling: touch;
    scrollbar-width: none;
  }

  .header-controls::-webkit-scrollbar {
    display: none;
  }

  .buttons {
    display: flex;
    gap: 0.5rem;
    min-width: 0;
  }

  .buttons button,
  .buttons .empire-focus-header-btn {
    flex-shrink: 1;
    min-width: 0;
    white-space: normal;
    text-align: center;
    line-height: 1.2;
  }

  .settings-btn {
    font-size: 1.7rem;
    line-height: 0.8;
    padding: 0rem 0.8rem;
  }

  .credits-btn {
    display: inline-flex;
    align-items: center;
    gap: 0.3rem;
    padding: 0.35rem 0.7rem;
    background: #1c1a10;
    border: 1px solid #e3b341;
    border-radius: 4px;
    color: #e3b341;
    font-weight: 600;
    font-family: monospace;
    font-size: 0.8rem;
    cursor: pointer;
    transition: all 0.15s;
  }

  .credits-btn:hover:not(:disabled) {
    background: #2a2400;
  }

  .credits-btn:disabled {
    opacity: 0.5;
    cursor: not-allowed;
  }

  .coin-icon {
    font-size: 1rem;
  }

  .credits-income {
    font-size: 0.75rem;
    margin-left: 0.3rem;
    font-weight: 500;
  }

  .credits-income.income-positive {
    color: #3fb950;
  }

  .credits-income.income-negative {
    color: #f85149;
  }

  .credits-value.emergency-active {
    color: #f85149;
  }

  .empire-focus-header-btn {
    display: inline-block;
    position: relative;
    background: #102a43;
    border: 1px solid #58a6ff;
    border-radius: 4px;
    color: #58a6ff;
    font-weight: 600;
    padding: 0.6rem 1rem;
    font-family: monospace;
    font-size: 0.8rem;
    cursor: pointer;
  }

  .empire-focus-label {
    color: #58a6ff;
    opacity: 0.8;
  }

  .empire-defense-target {
    background: #102a43;
    border: 1px solid #58a6ff;
    border-radius: 4px;
    color: #58a6ff;
    font-family: monospace;
    font-size: 0.75rem;
    padding: 0.45rem 0.35rem;
    width: 4.5rem;
  }

  .empire-focus-select {
    position: absolute;
    inset: 0;
    opacity: 0;
    width: 100%;
    height: 100%;
    margin: 0;
    cursor: pointer;
  }

  .empire-focus-select:disabled {
    cursor: not-allowed;
  }

  .empire-focus-header-btn:has(.empire-focus-select:disabled) {
    opacity: 0.5;
    cursor: not-allowed;
  }

  .empire-focus-header-btn:hover {
    background: #163a5f;
  }

  .empire-focus-header-btn:has(.empire-focus-select:disabled):hover {
    background: #102a43;
  }

  .mobile-end-turn {
    display: none;
  }

  .mobile-credits-btn {
    display: none;
  }

  .hamburger-btn {
    display: none;
    flex-direction: column;
    justify-content: center;
    align-items: center;
    gap: 4px;
    width: 32px;
    height: 32px;
    padding: 0;
    background: transparent;
    border: none;
    cursor: pointer;
  }

  .hamburger-btn span {
    display: block;
    width: 20px;
    height: 2px;
    background: #c9d1d9;
    border-radius: 1px;
  }

  .mobile-menu {
    display: none;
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

  .battles-btn {
    position: relative;
    background: #0d1a2d;
    border: 1px solid #1e3a5f;
    color: #4a9eff;
    padding: 0.6rem 1rem;
    border-radius: 6px;
    cursor: pointer;
    font-size: 0.8rem;
    font-weight: 600;
  }

  .battles-btn.has-battles {
    border-color: #d29922;
    background: #1c1308;
    color: #d29922;
  }

  .battles-btn:hover {
    background: #1a2d4d;
  }

  .battle-count {
    display: inline-flex;
    align-items: center;
    justify-content: center;
    min-width: 1.1rem;
    height: 1.1rem;
    padding: 0 0.3rem;
    margin-left: 0.3rem;
    background: #c9443a;
    color: #fff;
    font-size: 0.65rem;
    font-weight: 700;
    border-radius: 10px;
    vertical-align: middle;
  }

  /* Narrower sidebar for medium-width screens, icons-only buttons. */
  @media (max-width: 1200px) {
    .buttons .btn-label {
      display: none;
    }

    .buttons .btn-icon {
      font-size: 1.7rem;
    }
  }

  @media (max-width: 900px) {
    header {
      flex-wrap: wrap;
      gap: 0.5rem;
      padding: 0.4rem 0.5rem;
      position: relative;
    }

    h1 {
      flex: unset;
      font-size: 0.95rem;
    }

    .header-controls {
      flex: unset;
      flex-wrap: wrap;
      gap: 0.4rem;
      position: relative;
      overflow: visible;
    }

    .buttons {
      display: none;
    }

    .header-player-info {
      display: none;
    }

    .hamburger-btn {
      display: flex;
    }

    .mobile-end-turn {
      display: inline-flex;
    }

    .mobile-credits-btn {
      display: inline-flex;
    }

    .mobile-menu {
      display: flex;
      flex-direction: column;
      position: absolute;
      top: 100%;
      right: 0;
      background: #0d1117;
      border: 1px solid #30363d;
      border-radius: 6px;
      padding: 0.5rem;
      gap: 0.3rem;
      z-index: 950;
      min-width: 180px;
    }

    .mobile-menu button {
      width: 100%;
      text-align: left;
      padding: 0.5rem 0.75rem;
      font-size: 0.85rem;
      border-radius: 4px;
    }

    .mobile-menu button:hover:not(:disabled) {
      background: #30363d;
    }
  }

  @media (max-width: 600px) {
    h1 {
      font-size: 0.85rem;
    }

    .header-controls {
      gap: 0.3rem;
    }

    .buttons {
      gap: 0.2rem;
    }

    .buttons button {
      padding: 0.25rem 0.4rem;
      font-size: 0.7rem;
    }
  }
</style>
