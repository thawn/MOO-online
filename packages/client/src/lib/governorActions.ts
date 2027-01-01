import { api } from '../api/client.js';
import { reloadGameData } from './app/gameController.js';
import { decodeEmpireChoice, decodeSystemChoice } from './governorFocus.js';

export async function setPlanetGovernor(
  currentPlayer: number,
  planetId: number,
  governor: string
): Promise<void> {
  await api.storeUserInput({
    currentPlayer,
    planets: { [planetId]: { governor } },
  });
  await reloadGameData(currentPlayer);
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
  await reloadGameData(currentPlayer);
}

export async function setSystemFocusOrGovernor(
  currentPlayer: number,
  starId: number,
  value: string
): Promise<void> {
  await api.storeUserInput({
    currentPlayer,
    stars: { [starId]: decodeSystemChoice(value) },
  });
  await reloadGameData(currentPlayer);
}

export async function setEmpireGovernor(currentPlayer: number, governor: string): Promise<void> {
  await api.storeUserInput({
    currentPlayer,
    players: { [currentPlayer]: { empire_governor: governor } },
  });
  await reloadGameData(currentPlayer);
}

export async function setEmpireFocusOrGovernor(
  currentPlayer: number,
  value: string
): Promise<void> {
  await api.storeUserInput({
    currentPlayer,
    players: { [currentPlayer]: decodeEmpireChoice(value) },
  });
  await reloadGameData(currentPlayer);
}

export async function setPlanetDefenseTarget(
  currentPlayer: number,
  planetId: number,
  target: number
): Promise<void> {
  await api.storeUserInput({
    currentPlayer,
    planets: { [planetId]: { governor_defense_target: target } },
  });
  await reloadGameData(currentPlayer);
}

export async function setSystemDefenseTarget(
  currentPlayer: number,
  starId: number,
  target: number
): Promise<void> {
  await api.storeUserInput({
    currentPlayer,
    stars: { [starId]: { governor_defense_target: target } },
  });
  await reloadGameData(currentPlayer);
}

export async function setEmpireDefenseTarget(currentPlayer: number, target: number): Promise<void> {
  await api.storeUserInput({
    currentPlayer,
    players: { [currentPlayer]: { empire_governor_defense_target: target } },
  });
  await reloadGameData(currentPlayer);
}
