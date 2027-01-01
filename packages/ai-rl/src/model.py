"""Neural network model for planet slider allocation.

Input: per-planet feature vectors + player aggregate features
Output: per-planet categorical logits over slider keys (5 values each)

Architecture:
  Planet features → Linear embed → Transformer encoder (with attention mask)
  → Per-planet linear head → slider logits
"""

import os
import torch
import torch.nn as nn
from typing import Tuple
import warnings

warnings.filterwarnings("ignore", message="enable_nested_tensor")
os.environ["PYTORCH_ENABLE_MPS_FALLBACK"] = "1"

from .config import EMBED_DIM, HIDDEN_DIM, NUM_HEADS, NUM_LAYERS
from .observation import MAX_PLANETS, SLIDER_DIM


class PositionalEncoding(nn.Module):
    """Sinusoidal positional encoding."""
    def __init__(self, d_model: int, max_len: int = 256):
        super().__init__()
        pe = torch.zeros(max_len, d_model)
        position = torch.arange(0, max_len, dtype=torch.float).unsqueeze(1)
        div_term = torch.exp(torch.arange(0, d_model, 2).float() * (-torch.log(torch.tensor(10000.0)) / d_model))
        pe[:, 0::2] = torch.sin(position * div_term)
        pe[:, 1::2] = torch.cos(position * div_term)
        pe = pe.unsqueeze(0)
        self.register_buffer('pe', pe)

    def forward(self, x: torch.Tensor) -> torch.Tensor:
        return x + self.pe[:, :x.size(1), :]


class SliderModel(nn.Module):
    def __init__(self, planet_feat_dim: int):
        super().__init__()

        # Embed planet features
        self.planet_embed = nn.Sequential(
            nn.LayerNorm(planet_feat_dim),
            nn.Linear(planet_feat_dim, EMBED_DIM),
            nn.GELU(),
        )

        # Positional encoding
        self.pos_enc = PositionalEncoding(EMBED_DIM, MAX_PLANETS)

        # Transformer encoder
        encoder_layer = nn.TransformerEncoderLayer(
            d_model=HIDDEN_DIM,
            nhead=NUM_HEADS,
            dim_feedforward=HIDDEN_DIM * 4,
            dropout=0.1,
            batch_first=True,
            norm_first=True,
        )
        self.encoder_proj = nn.Linear(EMBED_DIM, HIDDEN_DIM)
        self.encoder = nn.TransformerEncoder(encoder_layer, num_layers=NUM_LAYERS)

        # Per-planet output heads (slider-key logits)
        self.slider_head = nn.Sequential(
            nn.LayerNorm(HIDDEN_DIM),
            nn.Linear(HIDDEN_DIM, SLIDER_DIM),
        )

        # Value head (for PPO)
        self.value_head = nn.Sequential(
            nn.LayerNorm(HIDDEN_DIM),
            nn.Linear(HIDDEN_DIM, 1),
        )

    def forward(
        self,
        planet_feats: torch.Tensor,  # (batch, MAX_PLANETS, PLANET_FEAT_DIM)
        num_planets: torch.Tensor,    # (batch,) actual planet count per sample
    ) -> Tuple[torch.Tensor, torch.Tensor]:
        """
        Returns:
            slider_logits: (batch, MAX_PLANETS, SLIDER_DIM)
            values: (batch,) scalar value estimate per sample
        """
        batch_size = planet_feats.size(0)

        # Embed planets
        x = self.planet_embed(planet_feats)
        x = self.pos_enc(x)

        # Create attention mask: True = attend, False = mask out
        mask = torch.zeros(batch_size, MAX_PLANETS, dtype=torch.bool, device=planet_feats.device)
        for i, n in enumerate(num_planets):
            if n >= MAX_PLANETS:
                mask[i, :] = True
            else:
                mask[i, :n] = True
        key_padding_mask = ~mask

        # Project to hidden dim and encode
        x = self.encoder_proj(x)
        x = self.encoder(x, src_key_padding_mask=key_padding_mask)

        slider_logits = self.slider_head(x)  # (batch, MAX_PLANETS, SLIDER_DIM)

        # Value estimate: mean-pool over valid planets
        valid = mask.float().unsqueeze(-1)  # (batch, MAX_PLANETS, 1)
        sum_pool = (x * valid).sum(dim=1)   # (batch, HIDDEN_DIM)
        counts = valid.sum(dim=1).clamp(min=1)  # (batch, 1)
        mean_rep = sum_pool / counts
        values = self.value_head(mean_rep).squeeze(-1)  # (batch,)

        return slider_logits, values
