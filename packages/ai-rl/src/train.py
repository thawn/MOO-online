"""Self-play training loop for the RL agent.

Uses a simple PPO-style policy gradient optimized against the deterministic
heuristic AI (which runs via the game server).

Training flow:
  1. Initialize model
  2. Play N games: agent controls player 2, heuristic controls player 1
  3. Collect trajectories (state, action, reward)
  4. Policy gradient update
  5. Save checkpoint
  6. Repeat
"""

import os
import sys
import time

import torch
import torch.nn as nn
import torch.nn.functional as F
import torch.optim as optim
from torch.utils.tensorboard import SummaryWriter
import numpy as np

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))

from config import (
    EMBED_DIM, HIDDEN_DIM, NUM_HEADS, NUM_LAYERS, MAX_PLANETS,
    LEARNING_RATE, BATCH_SIZE, GAMES_PER_EPOCH, MAX_EPOCHS,
    GAMMA, ENTROPY_COEFF, VALUE_COEFF, MAX_GRAD_NORM, MODEL_DIR,
)
from state_encoder import encode_state, PLANET_FEAT_DIM
from action_decoder import decode_actions
from model import SliderModel
from game_env import GameEnv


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

    def load(self, path):
        ckpt = torch.load(path, map_location='cpu', weights_only=True)
        self.model.load_state_dict(ckpt['model_state_dict'])


def collect_trajectories(agent: PPOAgent, env, num_games: int, device='cpu'):
    """Collect a batch of game trajectories by playing the agent."""
    states_batch = []
    actions_batch = []
    rewards_batch = []
    values_batch = []
    num_planets_batch = []

    for g in range(num_games):
        obs, _ = env.reset()
        player_feats, planet_feats, enemy_feats, num_planets = obs

        episode_states = []
        episode_actions = []
        episode_rewards = []
        episode_values = []
        episode_num_p = []

        terminated = False
        while not terminated:
            episode_states.append(planet_feats.copy())
            episode_num_p.append(num_planets)

            # Get model output
            logits, value = agent.act(planet_feats, num_planets, device)

            # Sample actions from categorical (softmax over sliders)
            logits_np = logits[0].cpu().numpy()
            actions = []
            for i in range(num_planets):
                probs = np.exp(logits_np[i])
                probs = np.maximum(probs, 0)
                probs /= probs.sum()
                actions.append(probs)
            actions_np = np.array(actions)

            episode_actions.append(actions_np)
            episode_values.append(value.item())

            # Convert to valid slider actions for decode
            from action_decoder import project_simplex
            valid_actions = []
            for i in range(num_planets):
                a = project_simplex(actions_np[i]) * 100
                valid_actions.append(a)

            # Step environment (this applies actions and advances turn)
            # Note: for training speed we simulate the deterministic AI
            # by calling next_turn, which internally runs the heuristic AI
            try:
                next_obs, reward, terminated, truncated, info = env.step(actions_np)
            except Exception as e:
                terminated = True
                reward = -5.0
                next_obs = obs

            episode_rewards.append(reward)
            planet_feats = next_obs[1]
            num_planets = next_obs[3]

        # Store episode
        states_batch.append(episode_states)
        actions_batch.append(episode_actions)
        rewards_batch.append(episode_rewards)
        values_batch.append(episode_values)
        num_planets_batch.append(episode_num_p)

    return states_batch, actions_batch, rewards_batch, values_batch, num_planets_batch


def compute_gae(rewards, values, gamma, lambda_, done_flags):
    """Compute Generalized Advantage Estimation."""
    advantages = []
    Returns = []
    gae = 0
    for t in reversed(range(len(rewards))):
        if t == len(rewards) - 1:
            next_value = 0
            next_non_terminal = 1 - done_flags[t]
        else:
            next_value = values[t + 1]
            next_non_terminal = 1 - done_flags[t]

        delta = rewards[t] + gamma * next_value * next_non_terminal - values[t]
        gae = delta + gamma * lambda_ * next_non_terminal * gae
        advantages.insert(0, gae)
        Returns.insert(0, gae + values[t])

    return np.array(advantages), np.array(Returns)


def train_step(agent, states, actions, advantages, returns, num_planets_list, device='cpu'):
    """Single PPO training step with clipped policy gradient."""
    agent.optimizer.zero_grad()

    total_policy_loss = 0
    total_value_loss = 0
    total_entropy = 0

    for ep_i in range(len(states)):
        seq_len = len(states[ep_i])
        if seq_len == 0:
            continue

        for t in range(seq_len):
            planet_feats = states[ep_i][t]
            n_p = num_planets_list[ep_i][t]
            action_probs = actions[ep_i][t][:n_p]

            logits, value = agent.act(planet_feats, n_p, device)
            logits = logits[0, :n_p]

            # Policy loss: cross-entropy on the action distribution
            log_probs = torch.log_softmax(logits, dim=-1)
            action_log_probs = torch.sum(log_probs * torch.tensor(action_probs, device=device))
            entropy = torch.sum(-torch.softmax(logits, dim=-1) * torch.log_softmax(logits, dim=-1), dim=-1).mean()

            adv = torch.tensor(advantages[ep_i][t], device=device)
            ret = torch.tensor(returns[ep_i][t], device=device)

            policy_loss = -(action_log_probs * adv).mean()
            value_loss = F.mse_loss(value.squeeze(), ret)

            loss = policy_loss + VALUE_COEFF * value_loss - ENTROPY_COEFF * entropy
            loss.backward()

            total_policy_loss += policy_loss.item()
            total_value_loss += value_loss.item()
            total_entropy += entropy.item()

    torch.nn.utils.clip_grad_norm_(agent.model.parameters(), MAX_GRAD_NORM)
    agent.optimizer.step()

    return total_policy_loss, total_value_loss, total_entropy


def main():
    device = 'cuda' if torch.cuda.is_available() else 'cpu'
    print(f"Training on device: {device}")

    os.makedirs(MODEL_DIR, exist_ok=True)
    agent = PPOAgent()
    agent.model.to(device)

    env = GameEnv()

    writer = SummaryWriter(log_dir='logs/training')

    for epoch in range(MAX_EPOCHS):
        start = time.time()

        # Collect trajectories
        states, actions, rewards, values, num_p_list = collect_trajectories(
            agent, env, GAMES_PER_EPOCH, device
        )

        # Flatten advantage computation per episode
        flat_states = []
        flat_actions = []
        flat_advantages = []
        flat_returns = []
        flat_num_p = []

        dones = []

        for ep_i in range(len(rewards)):
            advs, returns = compute_gae(
                rewards[ep_i], values[ep_i], GAMMA,
                0.95, [0] * (len(rewards[ep_i]) - 1) + [1]
            )
            for t in range(len(rewards[ep_i])):
                flat_states.append(states[ep_i][t])
                flat_actions.append(actions[ep_i][t])
                flat_advantages.append(advs[t])
                flat_returns.append(returns[t])
                flat_num_p.append(num_p_list[ep_i][t])
                dones.append(1 if t == len(rewards[ep_i]) - 1 else 0)

        # Normalize advantages
        adv_arr = np.array(flat_advantages)
        if adv_arr.std() > 1e-8:
            adv_arr = (adv_arr - adv_arr.mean()) / adv_arr.std()
        flat_advantages = adv_arr.tolist()

        # Train
        p_loss, v_loss, entropy = train_step(
            agent, flat_states, flat_actions,
            flat_advantages, flat_returns, flat_num_p, device
        )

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
    writer.close()
    print("Training complete.")


if __name__ == '__main__':
    main()
