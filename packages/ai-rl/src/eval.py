"""Evaluation: play N games against the deterministic heuristic AI.

Usage:
  python eval.py [--models models/checkpoint_epoch_50.pt] [--games 10]

Loads the RL model, serves it on port 8080, then drives an already-running
game server configured with AI_STRATEGY=rl and AI_RL_URL pointing at the RL
server.
"""

import argparse
import json
import os
import sys
import subprocess
import time
import urllib.request

from .config import MODEL_DIR, GAME_SERVER_URL, TRUNCATION_TURNS, DEFAULT_NUM_STARS
from .game_env import explicit_difficulties


def _post_json(server_url, path, payload, timeout=30):
    body = json.dumps(payload).encode()
    req = urllib.request.Request(
        f'{server_url}{path}',
        data=body,
        headers={'Content-Type': 'application/json'},
        method='POST',
    )
    with urllib.request.urlopen(req, timeout=timeout) as resp:
        return json.loads(resp.read())


def _resolve_pending_offers(server_url, player_id, data):
    guard = 0
    while data.get('pendingTreatyOffers'):
        guard += 1
        if guard > 50:
            raise RuntimeError("Too many pending treaty offers")
        offer = data['pendingTreatyOffers'][0]
        action = 'acknowledge' if offer.get('informational') else 'decline'
        data = _post_json(
            server_url,
            '/api/resolve_treaty_offer',
            {'currentPlayer': player_id, 'offerId': offer['id'], 'action': action},
        )
    return data


def query_health(server_url, timeout=1):
    try:
        req = urllib.request.Request(f'{server_url}/api/health')
        with urllib.request.urlopen(req, timeout=timeout) as resp:
            return json.loads(resp.read())['status'] == 'ok'
    except Exception:
        return False


def wait_for_server(url, max_wait=30):
    for _ in range(max_wait * 10):
        if query_health(url, timeout=0.5):
            return True
        time.sleep(0.1)
    return False


def start_games(server_url, num_games, player_id=1):
    """Run multiple complete games and report stats per game."""
    total_planets = 0
    total_turns = 0
    wins = 0
    completed = 0

    for g in range(num_games):
        turn = 0
        owned = {}
        won = False
        try:
            data = _post_json(
                server_url,
                '/api/new_galaxy',
                {
                    'currentPlayer': player_id,
                    'num_stars': DEFAULT_NUM_STARS,
                    'num_players': 2,
                    'difficulties': explicit_difficulties(2, player_id),
                },
            )
            owned = data.get('planets', {}).get('owned', {})

            while turn < TRUNCATION_TURNS:
                previous_turn = turn
                data = _post_json(
                    server_url,
                    '/api/next_turn',
                    {'currentPlayer': player_id},
                )
                data = _resolve_pending_offers(server_url, player_id, data)
                turn = data.get('turn', turn)
                owned = data.get('planets', {}).get('owned', {})
                if data.get('gameOver'):
                    winner = data.get('winner')
                    won = isinstance(winner, dict) and winner.get('id') == player_id
                    break
                if turn <= previous_turn:
                    raise RuntimeError(
                        f"Turn did not advance after next_turn (stayed at turn {turn})"
                    )

            total_planets += len(owned)
            total_turns += turn
            completed += 1
            if won:
                wins += 1
            print(f"  Game {g+1}: {len(owned)} planets, {turn} turns")

        except Exception as e:
            print(f"  Game {g+1}: error — {e}")

    return {
        'games': num_games,
        'avg_planets': total_planets / max(1, num_games),
        'avg_turns': total_turns / max(1, num_games),
        'win_rate': wins / completed if completed > 0 else 0,
    }


def main():
    parser = argparse.ArgumentParser(description='Evaluate RL agent vs heuristic AI')
    parser.add_argument('--model', type=str, default=None, help='Path to model checkpoint')
    parser.add_argument('--games', type=int, default=10, help='Number of games to play')
    parser.add_argument('--server', type=str, default=GAME_SERVER_URL, help='Game server URL')
    parser.add_argument('--rl-port', type=int, default=8080, help='RL server port')
    args = parser.parse_args()

    if args.model is None:
        # Find latest checkpoint
        if os.path.isdir(MODEL_DIR):
            checkpoints = sorted(
                [f for f in os.listdir(MODEL_DIR) if f.endswith('.pt')],
                reverse=True,
            )
            if checkpoints:
                args.model = os.path.join(MODEL_DIR, checkpoints[0])
                print(f"Using latest model: {args.model}")
            else:
                print("No model checkpoints found. Run train.py first.")
                sys.exit(1)
        else:
            print(f"Model directory {MODEL_DIR} does not exist. Run train.py first.")
            sys.exit(1)

    # Start RL server in background
    print(f"Starting RL server with model: {args.model}")
    env = os.environ.copy()
    env['RL_MODEL_CHECKPOINT'] = args.model
    env['AI_RL_PORT'] = str(args.rl_port)

    proc = subprocess.Popen(
        [sys.executable, '-m', 'src.ml_server'],
        env=env,
        stdout=subprocess.PIPE,
        stderr=subprocess.PIPE,
    )
    time.sleep(2)  # Wait for server to start

    rl_url = f'http://localhost:{args.rl_port}'
    if not wait_for_server(rl_url):
        print("RL server failed to start. Check logs.")
        proc.kill()
        sys.exit(1)

    print(f"RL server ready at {rl_url}")
    print(f"Evaluating against game server at {args.server}")
    print("Ensure the game server was started with "
          f"AI_STRATEGY=rl and AI_RL_URL={rl_url}")
    print()

    try:
        results = start_games(args.server, args.games)
        print()
        print("=" * 50)
        print("RESULTS")
        print(f"  Games played:    {results['games']}")
        print(f"  Avg planets end:  {results['avg_planets']:.2f}")
        print(f"  Avg turns:        {results['avg_turns']:.1f}")
        print(f"  Win rate:         {results['win_rate']:.1%}")
        print("=" * 50)
    finally:
        proc.terminate()
        proc.wait(timeout=5)


if __name__ == '__main__':
    main()
