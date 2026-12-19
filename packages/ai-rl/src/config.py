"""Hyperparameters and configuration for the RL agent."""

import os

# -- Architecture --
EMBED_DIM: int = 64       # Input embedding per planet token
HIDDEN_DIM: int = 128     # Transformer hidden dimension
NUM_HEADS: int = 4        # Multi-head attention heads
NUM_LAYERS: int = 2       # Transformer encoder layers
MAX_PLANETS: int = 40     # Max owned planets (padding beyond this)

# -- Planet slider action space --
SLIDER_KEYS = (
    "shipResources",
    "defenseResources",
    "industryResources",
    "ecoResources",
    "researchResources",
)
SLIDER_DIM: int = len(SLIDER_KEYS)

# -- Training --
LEARNING_RATE: float = 1e-4
GAMES_PER_EPOCH: int = 10
MAX_EPOCHS: int = 500
GAMMA: float = 0.99       # Discount factor
GAE_LAMBDA: float = 0.95  # Generalized Advantage Estimation
PPO_CLIP: float = 0.2     # PPO clipping range
ENTROPY_COEFF: float = 0.01
VALUE_COEFF: float = 0.5
MAX_GRAD_NORM: float = 0.5
TRAINING_WORKERS: int = 10
TRAINING_BASE_PORT: int = 4000

# -- Environment --
GAME_SERVER_URL: str = os.environ.get("GAME_SERVER_URL", "http://localhost:3000")
TRUNCATION_TURNS: int = 200
DEFAULT_NUM_STARS: int = 50

# -- Model persistence --
MODEL_DIR: str = "models"
