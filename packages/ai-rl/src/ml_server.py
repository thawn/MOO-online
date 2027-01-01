"""Flask HTTP server for the RL agent.

Exposes a single endpoint:
  POST /api/ai_turn — receives AiGameState JSON, returns AiAction[] JSON
"""

import os

import torch
from flask import Flask, request, jsonify

from .config import MODEL_DIR
from .state_encoder import encode_state
from .observation import PLANET_FEAT_DIM, validate_observation_state
from .action_decoder import decode_actions
from .model import SliderModel


app = Flask(__name__)

# Global model instance
model = None
device: str = 'cpu'


def load_model(checkpoint_path: str = None) -> None:
    """Load or initialize the model."""
    global model, device
    device = 'cuda' if torch.cuda.is_available() else 'cpu'

    m = SliderModel(PLANET_FEAT_DIM).to(device)

    if checkpoint_path:
        ckpt = torch.load(checkpoint_path, map_location=device, weights_only=True)
        m.load_state_dict(ckpt['model_state_dict'])
        print(f"Loaded model from {checkpoint_path}")
    else:
        # Try loading latest checkpoint
        if os.path.isdir(MODEL_DIR):
            checkpoints = sorted(
                [f for f in os.listdir(MODEL_DIR) if f.endswith('.pt')],
                reverse=True,
            )
            if checkpoints:
                path = os.path.join(MODEL_DIR, checkpoints[0])
                ckpt = torch.load(path, map_location=device, weights_only=True)
                m.load_state_dict(ckpt['model_state_dict'])
                print(f"Loaded latest model from {path}")

    m.eval()
    model = m
    return model


@app.route('/api/ai_turn', methods=['POST'])
def ai_turn():
    """Receive AiGameState, run inference, return AiAction[]."""
    try:
        state = request.get_json(force=True)
        if not state:
            return jsonify([]), 200
        validate_observation_state(state)

        # Encode
        player_feats, planet_feats, enemy_feats, num_planets = encode_state(state)

        # Add batch dimension
        planet_tensor = torch.from_numpy(planet_feats).unsqueeze(0).to(device)
        num_tensor = torch.tensor([num_planets], dtype=torch.long, device=device)

        # Inference
        with torch.no_grad():
            slider_logits, _ = model(planet_tensor, num_tensor)

        # Decode
        logits_np = slider_logits[0].cpu().numpy()
        actions = decode_actions(logits_np, state.get('planets', {}))

        return jsonify(actions), 200

    except Exception as e:
        print(f"RL error: {e}")
        import traceback
        traceback.print_exc()
        return jsonify([]), 500


@app.route('/api/health', methods=['GET'])
def health():
    return jsonify({'status': 'ok', 'device': device}), 200


def cli():
    """Entry point for mooo-rl-serve."""
    checkpoint = os.environ.get('RL_MODEL_CHECKPOINT')
    load_model(checkpoint)
    port = int(os.environ.get('AI_RL_PORT', 8080))
    print(f"RL server starting on port {port} (device: {device})")
    app.run(host='0.0.0.0', port=port)


if __name__ == '__main__':
    cli()
