"""Hyperparameters and configuration for the RL agent."""

# -- Architecture --
EMBED_DIM: int = 64       # Input embedding per planet token
HIDDEN_DIM: int = 128     # Transformer hidden dimension
NUM_HEADS: int = 4        # Multi-head attention heads
NUM_LAYERS: int = 2       # Transformer encoder layers
MAX_PLANETS: int = 40     # Max owned planets (padding beyond this)

# -- Slider encoding --
SLIDER_BUCKETS: int = 21  # Discretized values 0-100 in steps of 5

# -- Training --
LEARNING_RATE: float = 3e-4
BATCH_SIZE: int = 32
GAMES_PER_EPOCH: int = 20
MAX_EPOCHS: int = 500
GAMMA: float = 0.99       # Discount factor
GAE_LAMBDA: float = 0.95  # Generalized Advantage Estimation
ENTROPY_COEFF: float = 0.01
VALUE_COEFF: float = 0.5
MAX_GRAD_NORM: float = 0.5

# -- Environment --
GAME_SERVER_URL: str = "http://localhost:3000"
MAX_TURNS: int = 200

# -- Model persistence --
MODEL_DIR: str = "models"
