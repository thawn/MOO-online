export interface StartingShipSpec {
  designName: string;
  count: number;
  displayName?: string;
}

export const STANDARD_STARTING_FLEET: readonly StartingShipSpec[] = [
  { designName: 'Scout', count: 2 },
  { designName: 'Colony Ship', count: 1 },
];

export const COMBAT_ARENA_STARTING_FLEET: readonly StartingShipSpec[] = [
  { designName: 'Destroyer', count: 2 },
  { designName: 'Crusader', count: 1 },
  { designName: 'Interstellar Troop Transport', count: 5 },
];

/** Credit refund fraction of production cost when scrapping a ship. */
export { SCRAP_REFUND_RATE } from './generatedConstants.js';
