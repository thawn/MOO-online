<script lang="ts">
  import BattleModal from './BattleModal.svelte';
  import BattleReportsModal from './BattleReportsModal.svelte';
  import type { BattleReport, Player, PlayerPublic } from '@mooo/shared';
  import { buildPlayerNameMap } from './appLogic.js';

  interface Props {
    battlesListOpen: boolean;
    selectedBattle: BattleReport | null;
    battles: BattleReport[];
    currentPlayerData: Player | null;
    opponents: PlayerPublic[];
    onOpenBattle: (battle: BattleReport) => void;
    onOpenPartialBattle: (battle: BattleReport) => void;
    onCloseBattlesList: () => void;
    onCloseBattle: () => void;
  }

  let {
    battlesListOpen,
    selectedBattle,
    battles,
    currentPlayerData,
    opponents,
    onOpenBattle,
    onOpenPartialBattle,
    onCloseBattlesList,
    onCloseBattle,
  }: Props = $props();

  const playerNames = $derived(
    currentPlayerData ? buildPlayerNameMap(currentPlayerData, opponents) : {}
  );
</script>

{#if battlesListOpen}
  <BattleReportsModal
    {battles}
    {playerNames}
    onclose={onCloseBattlesList}
    onselect={onOpenBattle}
    onpartialselect={onOpenPartialBattle}
  />
{/if}

{#if selectedBattle}
  <BattleModal
    battle={selectedBattle}
    {playerNames}
    onclose={onCloseBattle}
    {battles}
    onnavigate={onOpenBattle}
  />
{/if}
