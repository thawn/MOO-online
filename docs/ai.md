# AI opponents

Computer opponents can be controlled by either a deterministic heuristic
strategy or a reinforcement learning (RL) agent.

## How it works

When a human player ends their turn (`POST /api/next_turn`), the server
iterates over all other (AI) players. For each AI player it:

1. Builds an `AiGameState` — a fog-of-war-limited snapshot of everything the
   player can see (owned planets, explored planets, detected enemy ships,
   research state, ship designs, diplomacy)
2. Calls `AiStrategy.chooseActions(state)` to get a list of `AiAction[]`
3. Applies those actions to the database via the AI applier
4. Proceeds with planet simulation, ship production, movement, and combat

## Strategies

The strategy is selected by the `AI_STRATEGY` environment variable:

| Value                 | Strategy      | Description                                                                                                    |
| --------------------- | ------------- | -------------------------------------------------------------------------------------------------------------- |
| `heuristic` (default) | `@mooo/ai`    | Scoring-based deterministic AI — sees the fog-of-war-limited AI state, scores possible actions, picks the best |
| `rl`                  | `@mooo/ai-rl` | RL agent via HTTP — transformer model outputs planet slider allocations                                        |
| `mixed`               | both          | Even player IDs use the heuristic strategy, odd player IDs use the RL strategy                                 |

The RL server URL defaults to `http://localhost:8080` and can be overridden with
`AI_RL_URL`.

### Deterministic heuristic (`@mooo/ai`)

A pure TypeScript module with no server dependencies. Four independent
strategies run in sequence:

| Strategy  | Module                 | Controls                                                                                                       |
| --------- | ---------------------- | -------------------------------------------------------------------------------------------------------------- |
| Planet    | `planetStrategy.ts`    | Slider allocation per planet (grid-search optimizer, considers pollution, industry level, threats, game phase) |
| Research  | `researchStrategy.ts`  | Tech selection, allocation percentages, research focus                                                         |
| Ship      | `shipStrategy.ts`      | Custom ship designs, build queue, movement, colonization, land colonists                                       |
| Diplomacy | `diplomacyStrategy.ts` | Treaty offers/breaks, tribute, trade, and tech/credit sharing                                                  |

`combatEstimate.ts` provides invasion feasibility and threat-level estimates
used by the strategies. The scoring function is deterministic — no randomness in
the AI layer.

### RL agent (`@mooo/ai-rl`)

A Python/PyTorch model served over HTTP. It encodes the player's planets into a
transformer and decodes per-planet slider allocations (`setPlanetSliders`
actions) only. In `AI_STRATEGY=rl` mode the server applies those slider actions
as returned by the RL server — research, ship, and diplomacy actions are not
generated automatically. Use `AI_STRATEGY=mixed` to alternate heuristic and RL
players.

To enable:

```bash
# Start the RL inference server (default port 8080, override with AI_RL_PORT;
# optional checkpoint via RL_MODEL_CHECKPOINT)
cd packages/ai-rl && uv sync && uv run mooo-rl-serve

# Point the game server at the RL server
AI_STRATEGY=rl AI_RL_URL=http://localhost:8080 npm run dev -w packages/server
```

Train against the heuristic (training spawns its own game-server subprocesses on
ports starting at 4000, so no externally running server is required):

```bash
cd packages/ai-rl
uv run mooo-rl-train
```

Evaluate a checkpoint against the heuristic (requires a running game server,
default `GAME_SERVER_URL=http://localhost:3000`):

```bash
cd packages/ai-rl
uv run mooo-rl-eval --model models/<checkpoint>.pt --games 10
```

## Pluggable architecture

The server's `resolveStrategy()` function returns an `AiStrategy` instance.
The interface is:

```ts
interface AiStrategy {
  chooseActions(state: AiGameState): Promise<AiAction[]>;
}
```

New strategies can be added by implementing this interface and registering it
in the resolver.
