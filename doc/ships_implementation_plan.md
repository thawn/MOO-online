Full Implementation Plan
1. Database Schema additions
New seed tables (static config):
ship_hull_sizes   id, name, slots, base_cost, base_hp
ship_components   id, name, slot_cost, production_cost, min_hull_size (nullable), effects (JSON)
ship_designs      id, name, hull_size, components (JSON array of component names), 
                  is_predefined, owner_id (NULL = available to all)
New runtime tables:
ships             id, owner_id, design_id, name, 
                  location_type ENUM('star','planet','transit'),
                  location_id (star_id or planet_id),
                  origin_star_id, dest_star_id, transit_progress (0.0–1.0),
                  hp, max_hp, is_retreating
ship_build_queue  id, planet_id, design_id, production_points_invested, position
Species table additions:
detection_range        FLOAT DEFAULT 0.05   -- visibility radius around planets
ship_detection_range   FLOAT DEFAULT 0.01   -- visibility radius around own ships
2. Shared (packages/shared/src/)
New files:
- types/ship.ts — Ship, ShipDesign, ShipHullSize, ShipComponent, ShipBuildQueueItem, ShipPublic (enemy visible at 2× range — full detail), CombatResult
- types/api.ts — extend GameStateResponse with ships: { own: Ship[]; detected: Ship[]; visible: ShipPublic[] }; add BuildShipRequest, MoveShipRequest, RetreatShipsRequest
- config/shipComponents.ts — hull slot counts, component definitions, constraint validators (canAddComponent, computeShipCost, computeShipHP)
- game/shipProduction.ts — advanceBuildQueue(planet, shipResourcesOutput): { updated: ShipBuildQueueItem[]; completed: ShipDesign[] }
- game/shipMovement.ts — moveShip(ship, originStar, destStar): Ship (advances transit_progress += 0.01 / distance; arrives and sets location_type='star' when ≥ 1.0); intra-star moves always complete in 1 turn
- game/shipCombat.ts — resolveCombat(attackers: Ship[], defenders: Ship[]): CombatResult; each round: all ships roll attack (weapon count × attack_roll) vs defender rolls defense (armor count × defense_roll); damage applied; repeat until one side destroyed or retreated
- game/visibility.ts — computeVisibleShips(ownShips, allShips, ownPlanets, species, stars): { detected: Ship[]; spotted: ShipPublic[] }
Modified files:
- game/turnSimulation.ts — integrate ship production advance per planet; keep existing planet logic unchanged
- config/userWritableColumns.ts — add ships: ['name', 'is_retreating']
3. Server (packages/server/src/)
New repositories:
- db/repositories/ShipsRepo.ts — CRUD + getByOwner, getByLocation, getAtStar, updateTransit
- db/repositories/ShipBuildQueueRepo.ts — CRUD + getByPlanet, advanceAll
- db/repositories/ShipDesignsRepo.ts — getAll, getById, createCustom
Modified files:
- routes/nextTurn.ts — after planet turns: (1) advance all build queues → insert completed ships; (2) move all in-transit ships; (3) resolve combat at each contested location; (4) handle retreats
- routes/gameStateHelper.ts — include ships in response
- routes/userInput.ts — allow ship name + retreat flag changes
- routes/newGalaxy.ts — give each player a Scout at their homeworld star
New routes:
- POST /api/build_ship — { currentPlayer, planet_id, design_id } → validate ownership + design constraints → add to queue
- POST /api/move_ship — { currentPlayer, ship_id, dest_star_id? | dest_planet_id? } → validate FTL for inter-star; set destination
- POST /api/create_ship_design — { currentPlayer, name, hull_size, components[] } → validate constraints → insert into ship_designs with owner_id=currentPlayer
4. Client (packages/client/src/)
- stores/gameStore.ts — add ship state; buildShip(), moveShip(), retreatShips(), createDesign() actions
- lib/GameMap.svelte — render ship icons at stars/planets; show in-transit ships along FTL path at their progress fraction; dim/outline icons for spotted (2× range) ships
- lib/ShipPanel.svelte — new: selected ship detail (design, HP, location, destination picker); retreat toggle
- lib/PlanetPanel.svelte — add build queue tab: current queue, add-to-queue picker (design list), estimated turns to complete
- api/client.ts — buildShip, moveShip, createShipDesign, retreatShips
5. Codegen
Run npm run codegen after schema changes to regenerate types/generated.ts with:
ShipsRow, ShipBuildQueueRow, ShipDesignsRow, ShipHullSizesRow, ShipComponentsRow
6. Tests
packages/shared:
- game/__tests__/shipProduction.test.ts
- game/__tests__/shipMovement.test.ts
- game/__tests__/shipCombat.test.ts
- game/__tests__/visibility.test.ts
packages/server:
- src/__tests__/repos.ships.integration.test.ts
- src/__tests__/routes.ships.integration.test.ts
Implementation order
1. Schema + codegen
2. Shared types + config
3. Shared game logic (production, movement, combat, visibility)
4. Server repositories
5. Server route changes + new routes
6. Client store + API client
7. Client UI components
8. Tests throughout each layer