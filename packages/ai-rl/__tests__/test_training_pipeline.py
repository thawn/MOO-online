"""Quick smoke test for the training pipeline.

Runs 2 parallel games on 2 temporary game servers (1 epoch) and verifies:
  - Servers start and respond to /api/health
  - Agent can collect trajectories from both games
  - Full GAE + train_step works end-to-end
  - Servers shut down and DB files are cleaned up

Run:  cd packages/ai-rl && uv run pytest __tests__/test_training_pipeline.py
or:   uv run python __tests__/test_training_pipeline.py
"""

import os
import sys

import torch

# Wire up imports regardless of cwd
sys.path.insert(0, os.path.join(os.path.dirname(__file__), '..', 'src'))

from src.config import TRAINING_BASE_PORT
from src.train import (
    start_servers,
    stop_servers,
    cleanup_dbs,
    _play_one_game,
    collect_trajectories_parallel,
    compute_gae,
    train_step,
    PPOAgent,
)


WORKERS = 2
GAMES = 2


def test_servers_start():
    """Servers should start and pass health check."""
    procs, urls, db_dir = start_servers(WORKERS, TRAINING_BASE_PORT)
    assert len(urls) == WORKERS
    assert urls[0] == f"http://localhost:{TRAINING_BASE_PORT}"
    try:
        import urllib.request
        for url in urls:
            with urllib.request.urlopen(f"{url}/api/health", timeout=5) as resp:
                assert resp.status == 200
    finally:
        stop_servers(procs)
        cleanup_dbs(db_dir)


def test_full_pipeline():
    """Collect 2 parallel games, run GAE, and do one train step on MPS/CPU."""
    device = "mps" if torch.backends.mps.is_available() else "cpu"

    agent = PPOAgent()
    agent.model.to(device)

    procs, urls, db_dir = start_servers(WORKERS, TRAINING_BASE_PORT)
    try:
        # Collect trajectories
        (states, actions, rewards, values, num_p, log_probs,
         done_flags, bootstrap_values) = collect_trajectories_parallel(
            agent, urls, GAMES, device
        )
        assert len(states) == GAMES, f"Expected {GAMES} games, got {len(states)}"

        # Each game produced some turns
        for i, s in enumerate(states):
            assert len(s) > 0, f"Game {i} has no turns"

        # Flatten
        flat_states, flat_actions, flat_adv, flat_ret, flat_np = [], [], [], [], []
        flat_log_probs = []
        for ep_i in range(len(rewards)):
            advs, returns = compute_gae(
                rewards[ep_i], values[ep_i], 0.99, 0.95,
                done_flags[ep_i], bootstrap_values[ep_i],
            )
            for t in range(len(rewards[ep_i])):
                flat_states.append(states[ep_i][t])
                flat_actions.append(actions[ep_i][t])
                flat_adv.append(advs[t])
                flat_ret.append(returns[t])
                flat_np.append(num_p[ep_i][t])
                flat_log_probs.append(log_probs[ep_i][t])

        assert len(flat_states) > 0, "No timesteps collected"

        # Train step
        p_loss, v_loss, entropy = train_step(
            agent, flat_states, flat_actions, flat_adv, flat_ret, flat_np,
            flat_log_probs, device,
        )
        assert isinstance(p_loss, float), "Policy loss should be a float"
        assert isinstance(v_loss, float), "Value loss should be a float"
        assert isinstance(entropy, float), "Entropy should be a float"

    finally:
        stop_servers(procs)
        cleanup_dbs(db_dir)


if __name__ == "__main__":
    print("test_servers_start ... ", end="", flush=True)
    test_servers_start()
    print("OK", flush=True)

    print("test_full_pipeline ... ", end="", flush=True)
    test_full_pipeline()
    print("OK", flush=True)

    print("\nAll tests passed.", flush=True)
