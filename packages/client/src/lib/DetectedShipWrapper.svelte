<script lang="ts">
  import DetectedShipModal from './DetectedShipModal.svelte';
  import type { Ship, Star, PlayerPublic } from '@mooo/shared';
  import { computeEnemyShipEta } from './appLogic.js';

  interface Props {
    ship: Ship;
    stars: Star[];
    opponents: PlayerPublic[];
    speciesFtlSpeeds: Record<string, number>;
    onClose: () => void;
  }

  let { ship, stars, opponents, speciesFtlSpeeds, onClose }: Props = $props();

  const ownerOpponent = $derived(opponents.find((o) => o.id === ship.owner_id) ?? null);
  const ownerName = $derived(ownerOpponent?.name ?? 'Unknown');
  const ownerColor = $derived(ownerOpponent?.color ?? '#888888');

  const starName = $derived(
    ship.location_type === 'transit' && ship.dest_star_id != null
      ? stars.find((s) => s.id === ship.dest_star_id)?.name
      : stars.find((s) => s.id === ship.location_id)?.name
  );

  const etaTurns = $derived(computeEnemyShipEta(ship, stars, opponents, speciesFtlSpeeds));
</script>

<DetectedShipModal
  {ship}
  {ownerName}
  {ownerColor}
  {starName}
  {etaTurns}
  onclose={onClose}
/>
