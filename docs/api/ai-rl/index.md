# @mooo/ai-rl

Reinforcement learning AI client. Python/PyTorch, communicates with the server
over HTTP. Trained via self-play against the deterministic heuristic AI.

## Architecture

The RL agent controls **planet slider allocation** only (the five resource
sliders: `shipResources`, `defenseResources`, `industryResources`,
`ecoResources`, `researchResources`). The RL server returns only
`setPlanetSliders` actions; research, ship and diplomacy actions are not
generated in `AI_STRATEGY=rl` mode. Use `AI_STRATEGY=mixed` to alternate
heuristic and RL players.

```text
@mooo/server (NextTurn route)
  │  AI_STRATEGY=rl
  │  RlStrategy.chooseActions(state)
  │  POST /api/ai_turn → http://localhost:8080
  ▼
Flask (ml_server.py)
  │  encode_state(state) → tensor
  │  model(tensor) → slider_logits
  │  decode_actions(logits) → AiAction[]
  ▼
JSON response → server applies actions to DB
```

## Python Modules

| Module              | Purpose                                                                                                               |
| ------------------- | --------------------------------------------------------------------------------------------------------------------- |
| `config.py`         | Hyperparameters, generated slider/planet ordering, training params, server URLs                                       |
| `observation.py`    | Shared observation DTO, feature names/dimensions, validation, generated config ordering contract                      |
| `state_encoder.py`  | `encode_state()` — observation DTO → fixed-size tensor (per-planet features, player aggregates, enemy summary)        |
| `model.py`          | `SliderModel` — Transformer encoder over planet tokens, outputs per-planet slider-key logits + value estimate for PPO |
| `action_decoder.py` | Categorical slider-key sampling/log-probs and shared index decoding to one-hot `AiAction[]` (sums to 100)             |
| `reward.py`         | `compute_reward()` — non-overlapping weighted component growth minus one pollution penalty                            |
| `ml_server.py`      | Flask HTTP server, `POST /api/ai_turn` endpoint, loads model checkpoint                                               |
| `game_env.py`       | Gymnasium-compatible environment wrapping the game server API                                                         |
| `train.py`          | PPO training loop: collect trajectories, GAE advantage, policy gradient update, TensorBoard logging                   |
| `eval.py`           | Evaluation: play N games vs heuristic AI, report win rate, avg planets, avg turns                                     |

## Model

Transformer encoder with planet-level attention:

- **Input:** per-planet feature vector (slider values, population, industry, pollution, GDP, stats, environment/size/special encoding)
- **Positional encoding:** sinusoidal, per-planet
- **Encoder:** 2-layer transformer, 4 attention heads, 128d hidden
- **Output:** 5-way categorical slider-key logits per planet; sampled indices decode to a one-hot 100% allocation
- **Value head:** mean-pool over planets → scalar value (used by PPO)

`observation_config.json` is generated from shared schema data and is the
single source of truth for slider keys and environment/size/special ordering.
Config rows returned by the server are mapped by name into this canonical
ordering, so a reordered database response produces the same encoding; missing
or unknown names fail with a deterministic validation error.
The environment and RL server share the same decoding path; training stores
sampled indices and old log-probabilities, while inference uses argmax indices
through that same decoder.

## Training episodes

Training terminates when the server reports `gameOver` or when the controlled
player has been eliminated (no owned planets remaining), even if other players
continue the multi-player game. Truncation still ends an ongoing episode after
the configured turn limit.

## Usage

```bash
cd packages/ai-rl

# Install dependencies and create venv
uv sync

# Entry points (installed by uv sync)
uv run mooo-rl-serve                                     # port 8080
RL_MODEL_CHECKPOINT=models/checkpoint_epoch_50.pt uv run mooo-rl-serve

# Train (spawns its own game-server subprocesses on ports 4000+)
uv run mooo-rl-train

# Evaluate (requires a running game server, default :3100)
uv run mooo-rl-eval --games 20
```

Alternatively, run without installing:

```bash
uv run python -m src.ml_server
uv run python -m src.train
uv run python -m src.eval --games 20
```

## Configuration

| Environment variable  | Default                 | Description                                            |
| --------------------- | ----------------------- | ------------------------------------------------------ |
| `AI_RL_URL`           | `http://localhost:8080` | URL of the RL server (used by `RlStrategy` in server)  |
| `AI_STRATEGY`         | `heuristic`             | `heuristic`, `rl`, or `mixed` (even heuristic, odd RL) |
| `AI_RL_PORT`          | `8080`                  | Port for the Flask inference server                    |
| `RL_MODEL_CHECKPOINT` | (latest in `models/`)   | Specific checkpoint to load                            |
| `GAME_SERVER_URL`     | `http://localhost:3100` | URL of the game server (used by training/eval)         |
