"""Self-play training loop for the RL agent.

Uses a simple PPO-style policy gradient optimized against the deterministic
heuristic AI (which runs via the game server).

Training flow:
  1. Launch N game server subprocesses (N = TRAINING_WORKERS)
  2. Play N games in parallel per epoch: agent controls currentPlayer,
     heuristic AI controls opponents
  3. Collect trajectories (state, action, reward)
  4. Policy gradient update
  5. Save checkpoint
  6. Repeat
  7. Shut down servers and clean up DB files
"""

import os
import shutil
import subprocess
import sys
import time
from concurrent.futures import ThreadPoolExecutor, as_completed

import torch
import torch.nn.functional as F
import torch.optim as optim
from torch.utils.tensorboard import SummaryWriter
import numpy as np

from .config import (
    LEARNING_RATE, GAMES_PER_EPOCH, MAX_EPOCHS,
    GAMMA, GAE_LAMBDA, PPO_CLIP, ENTROPY_COEFF, VALUE_COEFF, MAX_GRAD_NORM,
    MODEL_DIR, TRAINING_WORKERS, TRAINING_BASE_PORT,
)
from .state_encoder import PLANET_FEAT_DIM
from .model import SliderModel


class PPOAgent:
    def __init__(self):
        self.model = SliderModel(PLANET_FEAT_DIM)
        self.optimizer = optim.Adam(self.model.parameters(), lr=LEARNING_RATE, eps=1e-5)
        self.scheduler = optim.lr_scheduler.CosineAnnealingLR(self.optimizer, T_max=MAX_EPOCHS, eta_min=1e-6)

    def act(self, planet_feats, num_planets, device='cpu'):
        """Forward pass: return slider_logits and value."""
        planet_t = torch.from_numpy(planet_feats).unsqueeze(0).to(device)
        num_t = torch.tensor([num_planets], dtype=torch.long, device=device)
        logits, value = self.model(planet_t, num_t)
        return logits, value

    def save(self, path):
        os.makedirs(os.path.dirname(path), exist_ok=True)
        torch.save({'model_state_dict': self.model.state_dict()}, path)


def _wait_for_health(url: str, timeout: float = 30.0) -> bool:
    """Poll /api/health until it responds or timeout."""
    import urllib.request
    deadline = time.time() + timeout
    while time.time() < deadline:
        try:
            with urllib.request.urlopen(f'{url}/api/health', timeout=2) as resp:
                if resp.status == 200:
                    return True
        except Exception:
            pass
        time.sleep(0.2)
    return False


def start_servers(workers: int, base_port: int):
    """Launch N Fastify server subprocesses, each with its own DB.

    Returns (processes, urls, db_dir) after all servers pass health check.
    """
    ai_rl_pkg = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
    packages_dir = os.path.dirname(ai_rl_pkg)
    server_dir = os.path.join(packages_dir, 'server')
    training_dir = os.path.join(ai_rl_pkg, 'training_dbs')
    db_dir = training_dir
    os.makedirs(db_dir, exist_ok=True)

    # Find tsx as an absolute path so subprocess can locate it
    try:
        tsx_path = subprocess.check_output(
            ['npx', '--version'],
            stderr=subprocess.DEVNULL,
        )
        npx_cmd = 'npx'
    except (FileNotFoundError, subprocess.CalledProcessError):
        npx_cmd = shutil.which('npx') or 'npx'

    entry = os.path.join(server_dir, 'src', 'index.ts')

    processes = []
    urls = []
    err_logs = []

    for i in range(workers):
        port = base_port + i
        db_file = os.path.join(db_dir, f'train_{port}.db')
        url = f'http://localhost:{port}'
        urls.append(url)

        env = os.environ.copy()
        env['PORT'] = str(port)
        env['SQLITE_FILE'] = db_file
        env['DB_DRIVER'] = 'sqlite'

        err_log = os.path.join(db_dir, f'server_err_{port}.log')
        err_logs.append(err_log)
        err_fh = open(err_log, 'w')

        proc = subprocess.Popen(
            [npx_cmd, 'tsx', entry],
            env=env,
            cwd=server_dir,
            stdout=subprocess.DEVNULL,
            stderr=err_fh,
        )
        err_fh.close()
        processes.append(proc)

    # Wait for all to become healthy
    for i, url in enumerate(urls):
        ok = _wait_for_health(url)
        if not ok:
            err_content = ''
            if err_logs[i] and os.path.exists(err_logs[i]):
                with open(err_logs[i]) as f:
                    err_content = f.read()[-500:]
            print(f"Server {url} failed health check:\n{err_content}")
            stop_servers(processes)
            sys.exit(1)

    return processes, urls, db_dir


def stop_servers(processes):
    """SIGTERM all server subprocesses, wait, then SIGKILL stragglers."""
    for proc in processes:
        if proc.poll() is None:
            proc.terminate()

    for proc in processes:
        try:
            proc.wait(timeout=5)
        except subprocess.TimeoutExpired:
            proc.kill()

    for proc in processes:
        proc.wait()


def cleanup_dbs(db_dir: str):
    """Remove the training DB directory."""
    if os.path.isdir(db_dir):
        shutil.rmtree(db_dir, ignore_errors=True)


def _play_one_game(agent, server_url: str, device: str):
    """Play a single game and return its trajectory and bootstrap value."""
    from .game_env import GameEnv
    env = GameEnv(server_url=server_url)

    obs, _ = env.reset()
    player_feats, planet_feats, enemy_feats, num_planets = obs

    episode_states = []
    episode_actions = []
    episode_rewards = []
    episode_values = []
    episode_num_p = []
    episode_log_probs = []
    episode_done_flags = []
    terminated = False
    truncated = False

    while not (terminated or truncated):
        episode_states.append(planet_feats.copy())
        episode_num_p.append(num_planets)

        logits, value = agent.act(planet_feats, num_planets, device)
        logits_np = logits[0].detach().cpu().numpy()

        actions = []
        action_log_prob = 0.0
        for i in range(num_planets):
            row = logits_np[i]
            shifted = row - np.max(row)
            exp = np.exp(shifted)
            probs = exp / np.sum(exp)
            actions.append(probs)
            log_probs = shifted - np.log(np.sum(exp))
            action_log_prob += float(np.sum(probs * log_probs))
        actions_np = np.array(actions, dtype=np.float32)

        episode_actions.append(actions_np)
        episode_values.append(value.item())
        episode_log_probs.append(action_log_prob)

        try:
            next_obs, reward, terminated, truncated, info = env.step(actions_np)
        except Exception:
            terminated = True
            truncated = False
            reward = -5.0
            next_obs = (obs[0], planet_feats, enemy_feats, num_planets)

        episode_rewards.append(reward)
        episode_done_flags.append(1.0 if terminated else 0.0)
        planet_feats = next_obs[1]
        num_planets = next_obs[3]

    bootstrap_value = 0.0
    if truncated and not terminated:
        _, final_value = agent.act(planet_feats, num_planets, device)
        bootstrap_value = final_value.item()

    return (episode_states, episode_actions, episode_rewards,
            episode_values, episode_num_p, episode_log_probs,
            episode_done_flags, bootstrap_value)


def collect_trajectories_parallel(agent, server_urls, num_games, device):
    """Collect game trajectories by playing N games across worker servers.

    Each server handles exactly one game at a time to avoid state stomping.
    num_games must be <= len(server_urls).
    """
    max_games = min(num_games, len(server_urls))

    def worker(i):
        return _play_one_game(agent, server_urls[i], device)

    all_states = [None] * max_games
    all_actions = [None] * max_games
    all_rewards = [None] * max_games
    all_values = [None] * max_games
    all_num_p = [None] * max_games
    all_log_probs = [None] * max_games
    all_done_flags = [None] * max_games
    all_bootstrap = [None] * max_games

    with ThreadPoolExecutor(max_workers=max_games) as executor:
        futures = {executor.submit(worker, i): i for i in range(max_games)}
        for future in as_completed(futures):
            idx = futures[future]
            (states, actions, rewards, values, num_p, log_probs,
             done_flags, bootstrap) = future.result()
            all_states[idx] = states
            all_actions[idx] = actions
            all_rewards[idx] = rewards
            all_values[idx] = values
            all_num_p[idx] = num_p
            all_log_probs[idx] = log_probs
            all_done_flags[idx] = done_flags
            all_bootstrap[idx] = bootstrap

    return (all_states, all_actions, all_rewards, all_values,
            all_num_p, all_log_probs, all_done_flags, all_bootstrap)


def compute_gae(rewards, values, gamma, lambda_, done_flags, bootstrap_value=0.0):
    """Compute Generalized Advantage Estimation with truncation bootstrap."""
    advantages = []
    Returns = []
    gae = 0
    for t in reversed(range(len(rewards))):
        if t == len(rewards) - 1:
            next_value = bootstrap_value
        else:
            next_value = values[t + 1]
        next_non_terminal = 1 - done_flags[t]

        delta = rewards[t] + gamma * next_value * next_non_terminal - values[t]
        gae = delta + gamma * lambda_ * next_non_terminal * gae
        advantages.insert(0, gae)
        Returns.insert(0, gae + values[t])

    return np.array(advantages), np.array(Returns)


def train_step(agent, states, actions, advantages, returns, num_planets_list,
               old_log_probs, device='cpu', ppo_epochs=4):
    """Run clipped PPO epochs over the collected trajectories."""
    total_policy_loss = 0.0
    total_value_loss = 0.0
    total_entropy = 0.0

    for _ in range(ppo_epochs):
        agent.optimizer.zero_grad()
        epoch_policy_loss = 0.0
        epoch_value_loss = 0.0
        epoch_entropy = 0.0

        for t in range(len(states)):
            planet_feats = states[t]
            n_p = num_planets_list[t]
            action_probs = actions[t][:n_p]
            action_t = torch.tensor(action_probs, dtype=torch.float32, device=device)

            logits, value = agent.act(planet_feats, n_p, device)
            logits = logits[0, :n_p]
            log_probs = torch.log_softmax(logits, dim=-1)
            new_log_prob = torch.sum(log_probs * action_t) if n_p > 0 else torch.tensor(0.0, device=device)
            old_log_prob = torch.tensor(old_log_probs[t], dtype=torch.float32, device=device)
            ratio = torch.exp(new_log_prob - old_log_prob)
            entropy = torch.sum(-torch.softmax(logits, dim=-1) * log_probs, dim=-1).mean() if n_p > 0 else torch.tensor(0.0, device=device)

            adv = torch.tensor(advantages[t], dtype=torch.float32, device=device)
            ret = torch.tensor(returns[t], dtype=torch.float32, device=device)

            surrogate1 = ratio * adv
            surrogate2 = torch.clamp(ratio, 1.0 - PPO_CLIP, 1.0 + PPO_CLIP) * adv
            policy_loss = -torch.min(surrogate1, surrogate2)
            value_loss = F.mse_loss(value.squeeze(), ret)

            loss = policy_loss + VALUE_COEFF * value_loss - ENTROPY_COEFF * entropy
            loss.backward()

            epoch_policy_loss += policy_loss.item()
            epoch_value_loss += value_loss.item()
            epoch_entropy += entropy.item()

        torch.nn.utils.clip_grad_norm_(agent.model.parameters(), MAX_GRAD_NORM)
        agent.optimizer.step()
        total_policy_loss += epoch_policy_loss
        total_value_loss += epoch_value_loss
        total_entropy += epoch_entropy

    denom = max(1, len(states) * ppo_epochs)
    return total_policy_loss / denom, total_value_loss / denom, total_entropy / denom


def main():
    device = 'mps' if torch.backends.mps.is_available() else ('cuda' if torch.cuda.is_available() else 'cpu')
    print(f"Training on device: {device} with {TRAINING_WORKERS} workers")

    os.makedirs(MODEL_DIR, exist_ok=True)
    agent = PPOAgent()
    agent.model.to(device)

    # Launch training servers
    print(f"Starting {TRAINING_WORKERS} game servers on ports {TRAINING_BASE_PORT}-{TRAINING_BASE_PORT + TRAINING_WORKERS - 1}...")
    server_processes, server_urls, db_dir = start_servers(TRAINING_WORKERS, TRAINING_BASE_PORT)
    print(f"All servers ready.")

    writer = SummaryWriter(log_dir='logs/training')

    try:
        for epoch in range(MAX_EPOCHS):
            start = time.time()

            # Collect trajectories across parallel servers
            (states, actions, rewards, values, num_p_list, log_probs,
             done_flags, bootstrap_values) = collect_trajectories_parallel(
                agent, server_urls, GAMES_PER_EPOCH, device
            )

            # Flatten advantage computation per episode
            flat_states = []
            flat_actions = []
            flat_advantages = []
            flat_returns = []
            flat_num_p = []
            flat_log_probs = []

            for ep_i in range(len(rewards)):
                advs, returns = compute_gae(
                    rewards[ep_i], values[ep_i], GAMMA, GAE_LAMBDA,
                    done_flags[ep_i], bootstrap_values[ep_i],
                )
                for t in range(len(rewards[ep_i])):
                    flat_states.append(states[ep_i][t])
                    flat_actions.append(actions[ep_i][t])
                    flat_advantages.append(advs[t])
                    flat_returns.append(returns[t])
                    flat_num_p.append(num_p_list[ep_i][t])
                    flat_log_probs.append(log_probs[ep_i][t])

            # Normalize advantages
            adv_arr = np.array(flat_advantages)
            if adv_arr.std() > 1e-8:
                adv_arr = (adv_arr - adv_arr.mean()) / adv_arr.std()
            flat_advantages = adv_arr.tolist()

            # Train
            p_loss, v_loss, entropy = train_step(
                agent, flat_states, flat_actions,
                flat_advantages, flat_returns, flat_num_p,
                flat_log_probs, device,
            )
            agent.scheduler.step()

            elapsed = time.time() - start
            avg_reward = np.mean([sum(r) for r in rewards]) if rewards else 0

            # Log
            writer.add_scalar('Loss/policy', p_loss, epoch)
            writer.add_scalar('Loss/value', v_loss, epoch)
            writer.add_scalar('Loss/entropy', entropy, epoch)
            writer.add_scalar('Reward/avg', avg_reward, epoch)
            writer.add_scalar('Reward/std', np.std([sum(r) for r in rewards]) if rewards else 0, epoch)

            print(f"Epoch {epoch+1}/{MAX_EPOCHS} | "
                  f"P-loss={p_loss:.3f} V-loss={v_loss:.3f} Ent={entropy:.3f} | "
                  f"Avg reward={avg_reward:.2f} | {elapsed:.1f}s")

            # Save checkpoint every 10 epochs
            if (epoch + 1) % 10 == 0:
                agent.save(os.path.join(MODEL_DIR, f'checkpoint_epoch_{epoch+1}.pt'))

        agent.save(os.path.join(MODEL_DIR, 'final_model.pt'))
        print("Training complete.")
    finally:
        print("Stopping servers and cleaning up...")
        stop_servers(server_processes)
        cleanup_dbs(db_dir)
        writer.close()


if __name__ == '__main__':
    main()