"""Hyperparameters and configuration for the RL agent."""

import json
import os
from pathlib import Path

_OBS_CONFIG_PATH = Path(__file__).with_name("observation_config.json")
with _OBS_CONFIG_PATH.open() as _f:
    _OBS_CONFIG = json.load(_f)

# -- Architecture --
EMBED_DIM: int = 64       # Input embedding per planet token
HIDDEN_DIM: int = 128     # Transformer hidden dimension
NUM_HEADS: int = 4        # Multi-head attention heads
NUM_LAYERS: int = 2       # Transformer encoder layers
MAX_PLANETS: int = 40     # Max owned planets (padding beyond this)

# -- Planet slider action space and observation ordering --
# Generated from shared/schema codegen into observation_config.json.
SLIDER_KEYS = tuple(_OBS_CONFIG["sliderKeys"])
SLIDER_DIM: int = len(SLIDER_KEYS)
PLANET_ENVIRONMENTS = tuple(_OBS_CONFIG["planetEnvironments"])
PLANET_SIZES = tuple(_OBS_CONFIG["planetSizes"])
PLANET_SPECIALS = tuple(_OBS_CONFIG["planetSpecials"])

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
GAME_SERVER_URL: str = os.environ.get("GAME_SERVER_URL", "http://localhost:3100")
TRUNCATION_TURNS: int = 200
DEFAULT_NUM_STARS: int = 50

# -- Model persistence --
MODEL_DIR: str = "models"
