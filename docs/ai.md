# AI opponents

Computer opponents can be controlled by either a deterministic heuristic
strategy or a reinforcement learning (RL) agent.

## How it works

When a human player ends their turn (`POST /api/next_turn`), the server
iterates over all other (AI) players. For each AI player it:

1. Builds an `AiGameState` — a fog-of-war-limited snapshot of everything the
   player can see (owned planets, explored planets, detected enemy ships,
   research state, ship designs)
2. Calls `AiStrategy.chooseActions(state)` to get a list of `AiAction[]`
3. Applies those actions to the database via `applyAiActions()`
4. Proceeds with planet simulation, ship production, movement, and combat

## Strategies

The strategy is selected per-player by the `AI_STRATEGY` environment variable:

| Value                 | Strategy      | Description                                                                                                    |
| --------------------- | ------------- | -------------------------------------------------------------------------------------------------------------- |
| `heuristic` (default) | `@mooo/ai`    | Scoring-based deterministic AI — sees the fog-of-war-limited AI state, scores possible actions, picks the best |
| `rl`                  | `@mooo/ai-rl` | RL agent via HTTP — transformer model outputs planet slider allocations, then heuristic handles research/ships |

### Deterministic heuristic (`@mooo/ai`)

A pure TypeScript module with no server dependencies. Three independent
strategies run in sequence:

| Strategy | Module                | Controls                                                                                                       |
| -------- | --------------------- | -------------------------------------------------------------------------------------------------------------- |
| Planet   | `planetStrategy.ts`   | Slider allocation per planet (grid-search optimizer, considers pollution, industry level, threats, game phase) |
| Research | `researchStrategy.ts` | Tech selection, allocation percentages, research focus                                                         |
| Ship     | `shipStrategy.ts`     | Custom ship designs, build queue, movement, colonization, land colonists                                       |

The scoring function is deterministic — no randomness in the AI layer.

### RL agent (`@mooo/ai-rl`)

A Python/PyTorch model served over HTTP. Controls planet sliders only. The
remaining decisions (research, ships) fall through to the heuristic strategy,
so the RL agent always produces a complete game turn.

To enable:

```bash
# Start the RL inference server
cd packages/ai-rl && uv sync && mooo-rl-serve

# Set the server to use RL (or export in the server's env)
AI_STRATEGY=rl npm run dev -w packages/server
```

Train against the heuristic:

```bash
# With the game server running on :3000 and RL server on :8080
mooo-rl-train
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
