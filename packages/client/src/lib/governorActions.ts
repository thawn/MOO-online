import { api } from '../api/client.js';
import { gameStore } from '../stores/gameStore.js';

export async function setPlanetGovernor(
  currentPlayer: number,
  planetId: number,
  governor: string
): Promise<void> {
  await api.storeUserInput({
    currentPlayer,
    planets: { [planetId]: { governor } },
  });
  await gameStore.load(currentPlayer);
}

export async function setSystemGovernor(
  currentPlayer: number,
  starId: number,
  governor: string
): Promise<void> {
  await api.storeUserInput({
    currentPlayer,
    stars: { [starId]: { governor } },
  });
  await gameStore.load(currentPlayer);
}

export async function setEmpireGovernor(currentPlayer: number, governor: string): Promise<void> {
  await api.storeUserInput({
    currentPlayer,
    players: { [currentPlayer]: { empire_governor: governor } },
  });
  await gameStore.load(currentPlayer);
}
