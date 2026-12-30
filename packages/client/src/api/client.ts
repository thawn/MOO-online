import type {
  GameStateResponse,
  StoreUserInputRequest,
  StoreUserInputResponse,
  BuildShipRequest,
  BuildShipResponse,
  RepeatQueueItemRequest,
  MoveShipRequest,
  MoveShipResponse,
  CreateShipDesignRequest,
  CreateShipDesignResponse,
  DeleteShipDesignRequest,
  DeleteShipDesignResponse,
  ColonizeRequest,
  ColonizeResponse,
  RemoveBuildQueueItemRequest,
  RemoveBuildQueueItemResponse,
  ReorderBuildQueueRequest,
  GameSnapshot,
  ReorderBuildQueueResponse,
  CancelShipTransitRequest,
  CancelShipTransitResponse,
  CancelOrbitRequest,
  CancelOrbitResponse,
  CancelSendsRequest,
  CancelSendsResponse,
  CancelDispatchedShipRequest,
  CancelDispatchedShipResponse,
  LandColonistsRequest,
  LandColonistsResponse,
  StoreResearchRequest,
  StoreResearchResponse,
  FleetRenameRequest,
  FleetRenameResponse,
  CombineShipsRequest,
  CombineShipsResponse,
  DisbandFleetRequest,
  DisbandFleetResponse,
  MergeFleetsRequest,
  MergeFleetsResponse,
  RemoveFromFleetRequest,
  RemoveFromFleetResponse,
  InterceptRequest,
  InterceptResponse as InterceptApiResponse,
  AssignToFleetRequest,
  AssignToFleetResponse,
  ToggleBlockadeRequest,
  ToggleBlockadeResponse,
  ToggleDefendOnlyRequest,
  ToggleDefendOnlyResponse,
  SetAttackTargetsRequest,
  SetAttackTargetsResponse,
  BuildTradeGoodsRequest,
  BuildTradeGoodsResponse,
  AllocateCreditsRequest,
  AllocateCreditsResponse,
  ScrapShipRequest,
  ScrapShipResponse,
  SetDeploymentTargetRequest,
  SetDeploymentTargetResponse,
  ChangeAllDeploymentTargetsRequest,
  ChangeAllDeploymentTargetsResponse,
  LandTroopsResponse,
  TransferTroopsRequest,
  TransferTroopsResponse,
  TransferAllTroopsRequest,
  TransferAllTroopsResponse,
  SendGiftRequest,
  SendGiftResponse,
  TradeTechRequest,
  TradeTechResponse,
  OfferTributeRequest,
  OfferTributeResponse,
  BreakTributeRequest,
  BreakTributeResponse,
  OfferTreatyRequest,
  OfferTreatyResponse,
  AcceptTreatyCounterOfferRequest,
  TreatyNegotiationContextRequest,
  TreatyNegotiationContext,
  BreakTreatyRequest,
  BreakTreatyResponse,
  ResolveTreatyOfferRequest,
} from '@mooo/shared';

const BASE = '/api';

export class ApiError extends Error {
  constructor(
    message: string,
    public status: number,
    public body: unknown
  ) {
    super(message);
  }
}

async function post<T>(path: string, body: unknown): Promise<T> {
  const res = await fetch(`${BASE}${path}`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  });
  if (!res.ok) {
    const text = await res.text();
    let response: unknown;
    try {
      response = JSON.parse(text);
    } catch {
      response = null;
    }
    throw new ApiError(`${path} failed (${res.status}): ${text}`, res.status, response);
  }
  return res.json() as Promise<T>;
}

export const api = {
  newGalaxy(
    numStars: number,
    numPlayers: number | undefined,
    currentPlayer: number,
    speciesNames?: string[],
    galaxyAge?: string,
    avgPlanetsPerStar?: number,
    difficulties?: string[],
    mode?: string
  ): Promise<GameStateResponse> {
    const body: Record<string, unknown> = {
      num_stars: numStars,
      currentPlayer,
    };
    if (numPlayers !== undefined) {
      body.num_players = numPlayers;
    }
    body.species_names = speciesNames;
    body.difficulties = difficulties;
    body.galaxy_age = galaxyAge;
    body.avg_planets_per_star = avgPlanetsPerStar;
    body.mode = mode;
    return post('/new_galaxy', body);
  },

  getPlayerGameData(currentPlayer: number): Promise<GameStateResponse> {
    return post('/get_player_game_data', { currentPlayer });
  },

  storeUserInput(data: StoreUserInputRequest): Promise<StoreUserInputResponse> {
    return post('/store_user_input', data);
  },

  nextTurn(currentPlayer: number): Promise<GameStateResponse> {
    return post('/next_turn', { currentPlayer });
  },

  buildShip(data: BuildShipRequest): Promise<BuildShipResponse> {
    return post('/build_ship', data);
  },

  repeatQueueItem(
    data: RepeatQueueItemRequest
  ): Promise<{ message: string; queue_item_id: number }> {
    return post('/repeat_queue_item', data);
  },

  buildTradeGoods(data: BuildTradeGoodsRequest): Promise<BuildTradeGoodsResponse> {
    return post('/build_trade_goods', data);
  },

  allocateCredits(data: AllocateCreditsRequest): Promise<AllocateCreditsResponse> {
    return post('/allocate_credits', data);
  },

  moveShip(data: MoveShipRequest): Promise<MoveShipResponse> {
    return post('/move_ship', data);
  },

  createShipDesign(data: CreateShipDesignRequest): Promise<CreateShipDesignResponse> {
    return post('/create_ship_design', data);
  },

  deleteShipDesign(data: DeleteShipDesignRequest): Promise<DeleteShipDesignResponse> {
    return post('/delete_ship_design', data);
  },

  colonize(data: ColonizeRequest): Promise<ColonizeResponse> {
    return post('/colonize', data);
  },

  removeBuildQueueItem(data: RemoveBuildQueueItemRequest): Promise<RemoveBuildQueueItemResponse> {
    return post('/remove_build_queue_item', data);
  },

  reorderBuildQueue(data: ReorderBuildQueueRequest): Promise<ReorderBuildQueueResponse> {
    return post('/reorder_build_queue', data);
  },

  cancelShipTransit(data: CancelShipTransitRequest): Promise<CancelShipTransitResponse> {
    return post('/cancel_ship_transit', data);
  },

  cancelDispatchedShip(data: CancelDispatchedShipRequest): Promise<CancelDispatchedShipResponse> {
    return post('/cancel_dispatched_ship', data);
  },

  landColonists(data: LandColonistsRequest): Promise<LandColonistsResponse> {
    return post('/land_colonists', data);
  },

  storeResearch(data: StoreResearchRequest): Promise<StoreResearchResponse> {
    return post('/store_research', data);
  },

  importGame(snapshot: GameSnapshot): Promise<{ ok: boolean }> {
    return post('/import_game', snapshot);
  },

  combineShips(data: CombineShipsRequest): Promise<CombineShipsResponse> {
    return post('/combine_ships', data);
  },

  disbandFleet(data: DisbandFleetRequest): Promise<DisbandFleetResponse> {
    return post('/disband_fleet', data);
  },

  removeFromFleet(data: RemoveFromFleetRequest): Promise<RemoveFromFleetResponse> {
    return post('/remove_from_fleet', data);
  },

  fleetRename(data: FleetRenameRequest): Promise<FleetRenameResponse> {
    return post('/fleet_rename', data);
  },

  intercept(data: InterceptRequest): Promise<InterceptApiResponse> {
    return post('/intercept', data);
  },

  assignToFleet(data: AssignToFleetRequest): Promise<AssignToFleetResponse> {
    return post('/assign_to_fleet', data);
  },

  toggleBlockade(data: ToggleBlockadeRequest): Promise<ToggleBlockadeResponse> {
    return post('/toggle_blockade', data);
  },

  toggleDefendOnly(data: ToggleDefendOnlyRequest): Promise<ToggleDefendOnlyResponse> {
    return post('/toggle_defend_only', data);
  },

  setAttackTargets(data: SetAttackTargetsRequest): Promise<SetAttackTargetsResponse> {
    return post('/set_attack_targets', data);
  },

  mergeFleets(data: MergeFleetsRequest): Promise<MergeFleetsResponse> {
    return post('/merge_fleets', data);
  },

  landTroops(data: {
    currentPlayer: number;
    ship_ids: number[];
    dest_planet_id: number;
    ignore_treaty?: boolean;
  }): Promise<LandTroopsResponse> {
    return post('/land_troops', data);
  },

  transferTroops(data: TransferTroopsRequest): Promise<TransferTroopsResponse> {
    return post('/transfer_troops', data);
  },
  transferAllTroops(data: TransferAllTroopsRequest): Promise<TransferAllTroopsResponse> {
    return post('/transfer_all_troops', data);
  },

  scrapShip(data: ScrapShipRequest): Promise<ScrapShipResponse> {
    return post('/scrap_ship', data);
  },

  cancelOrbit(data: CancelOrbitRequest): Promise<CancelOrbitResponse> {
    return post('/cancel_orbit', data);
  },

  cancelSends(data: CancelSendsRequest): Promise<CancelSendsResponse> {
    return post('/cancel_sends', data);
  },

  setDeploymentTarget(data: SetDeploymentTargetRequest): Promise<SetDeploymentTargetResponse> {
    return post('/set_deployment_target', data);
  },

  changeAllDeploymentTargets(
    data: ChangeAllDeploymentTargetsRequest
  ): Promise<ChangeAllDeploymentTargetsResponse> {
    return post('/change_all_deployment_targets', data);
  },

  sendGift(data: SendGiftRequest): Promise<SendGiftResponse> {
    return post('/send_gift', data);
  },

  tradeTech(data: TradeTechRequest): Promise<TradeTechResponse> {
    return post('/trade_tech', data);
  },

  offerTribute(data: OfferTributeRequest): Promise<OfferTributeResponse> {
    return post('/offer_tribute', data);
  },

  breakTribute(data: BreakTributeRequest): Promise<BreakTributeResponse> {
    return post('/break_tribute', data);
  },

  offerTreaty(data: OfferTreatyRequest): Promise<OfferTreatyResponse> {
    return post('/offer_treaty', data);
  },

  getTreatyNegotiationContext(
    data: TreatyNegotiationContextRequest
  ): Promise<TreatyNegotiationContext> {
    return post('/treaty_negotiation_context', data);
  },

  acceptTreatyCounterOffer(data: AcceptTreatyCounterOfferRequest): Promise<OfferTreatyResponse> {
    return post('/accept_treaty_counter_offer', data);
  },

  breakTreaty(data: BreakTreatyRequest): Promise<BreakTreatyResponse> {
    return post('/break_treaty', data);
  },

  resolveTreatyOffer(data: ResolveTreatyOfferRequest): Promise<GameStateResponse> {
    return post('/resolve_treaty_offer', data);
  },
};
