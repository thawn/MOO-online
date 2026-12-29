import type { ProposerAssets, TreatySweeteners, TreatyType } from '@mooo/shared';
import {
  computeSweetenerValue,
  normalizeSweeteners,
  treatyAcceptanceWithSweeteners,
} from '@mooo/shared';

export function emptySweeteners(): TreatySweeteners {
  return { credits: 0, techIds: [], planetIds: [] };
}

export function cloneSweeteners(
  sweeteners: Partial<TreatySweeteners> | null | undefined
): TreatySweeteners {
  return normalizeSweeteners(sweeteners);
}

export function isZeroSweeteners(sweeteners: TreatySweeteners): boolean {
  return (
    sweeteners.credits === 0 && sweeteners.techIds.length === 0 && sweeteners.planetIds.length === 0
  );
}

export function clampSweetenersToAssets(
  assets: ProposerAssets,
  sweeteners: Partial<TreatySweeteners> | null | undefined
): TreatySweeteners {
  const normalized = normalizeSweeteners(sweeteners);
  const techIds = new Set(assets.techs.map((t) => t.id));
  const planetIds = new Set(assets.planets.map((p) => p.id));
  return {
    credits: Math.max(0, Math.min(assets.credits, Math.floor(normalized.credits))),
    techIds: normalized.techIds.filter((id) => techIds.has(id)),
    planetIds: normalized.planetIds.filter((id) => planetIds.has(id)),
  };
}

export function toggleSweetenerTech(
  sweeteners: TreatySweeteners,
  techId: number
): TreatySweeteners {
  return {
    ...sweeteners,
    techIds: sweeteners.techIds.includes(techId)
      ? sweeteners.techIds.filter((id) => id !== techId)
      : [...sweeteners.techIds, techId],
  };
}

export function toggleSweetenerPlanet(
  sweeteners: TreatySweeteners,
  planetId: number
): TreatySweeteners {
  return {
    ...sweeteners,
    planetIds: sweeteners.planetIds.includes(planetId)
      ? sweeteners.planetIds.filter((id) => id !== planetId)
      : [...sweeteners.planetIds, planetId],
  };
}

export function sweetenerItems(
  assets: ProposerAssets,
  sweeteners: Partial<TreatySweeteners> | null | undefined
): string[] {
  const normalized = normalizeSweeteners(sweeteners);
  const items: string[] = [];
  if (normalized.credits > 0) items.push(`${normalized.credits} credits`);
  for (const techId of normalized.techIds) {
    const tech = assets.techs.find((t) => t.id === techId);
    items.push(`Technology: ${tech?.name ?? `#${techId}`}`);
  }
  for (const planetId of normalized.planetIds) {
    const planet = assets.planets.find((p) => p.id === planetId);
    items.push(`Planet: ${planet?.name ?? `#${planetId}`}`);
  }
  return items;
}

export function sweetenerValue(
  assets: ProposerAssets,
  sweeteners: Partial<TreatySweeteners> | null | undefined
): number {
  return computeSweetenerValue(assets, normalizeSweeteners(sweeteners));
}

export function offerAcceptanceChance(
  standing: number,
  treatyType: TreatyType,
  thresholdFactor: number,
  offeredValue: number
): number {
  return treatyAcceptanceWithSweeteners(standing, treatyType, offeredValue, thresholdFactor);
}

export function toPercent(chance: number): number {
  return Math.round(chance * 100);
}
