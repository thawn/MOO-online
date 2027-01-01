export interface AgreementFlags {
  tradeActive?: boolean | null;
  jointResearchActive?: boolean | null;
}

export interface AgreementPair {
  player1Id: number;
  player2Id: number;
}

function pairFor(playerId: number, opponentId: number): AgreementPair {
  return {
    player1Id: Math.min(playerId, opponentId),
    player2Id: Math.max(playerId, opponentId),
  };
}

export function buildTradePairs(
  playerId: number,
  treaties: ReadonlyMap<number, AgreementFlags>
): AgreementPair[] {
  return [...treaties.entries()]
    .filter(([, treaty]) => treaty.tradeActive)
    .map(([opponentId]) => pairFor(playerId, opponentId));
}

export function buildJointResearchPairs(
  playerId: number,
  treaties: ReadonlyMap<number, AgreementFlags>
): AgreementPair[] {
  return [...treaties.entries()]
    .filter(([, treaty]) => treaty.jointResearchActive)
    .map(([opponentId]) => pairFor(playerId, opponentId));
}

export function buildTradePairsFromAll(
  treaties: ReadonlyArray<AgreementFlags & { player1Id: number; player2Id: number }>
): AgreementPair[] {
  return treaties
    .filter((treaty) => treaty.tradeActive)
    .map(({ player1Id, player2Id }) => ({ player1Id, player2Id }));
}

export function buildJointResearchPairsFromAll(
  treaties: ReadonlyArray<AgreementFlags & { player1Id: number; player2Id: number }>
): AgreementPair[] {
  return treaties
    .filter((treaty) => treaty.jointResearchActive)
    .map(({ player1Id, player2Id }) => ({ player1Id, player2Id }));
}
