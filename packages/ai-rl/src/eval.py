"""Evaluation: play N games against the deterministic heuristic AI.

Usage:
  python eval.py [--models models/checkpoint_epoch_50.pt] [--games 10]

Loads the RL model, serves it on port 8080, then runs games against the
heuristic AI by setting AI_STRATEGY=rl and driving the game server.
"""

import argparse
import json
import os
import sys
import subprocess
import time
import urllib.request
import urllib.error

from config import MODEL_DIR, GAME_SERVER_URL


def query_health(server_url, timeout=1):
    try:
        req = urllib.request.Request(f'{server_url}/api/health')
        with urllib.request.urlopen(req, timeout=timeout) as resp:
            return json.loads(resp.read())['status'] == 'ok'
    except:
        return False


def wait_for_server(url, max_wait=30):
    for _ in range(max_wait * 10):
        if query_health(url, timeout=0.5):
            return True
        time.sleep(0.1)
    return False


def start_games(server_url, num_games, player_id=2):
    """Run multiple complete games and report stats."""
    total_reward = 0
    total_turns = 0
    wins = 0
    total = 0

    for g in range(num_games):
        try:
            # Start new galaxy
            body = json.dumps({
                'currentPlayer': player_id,
                'num_stars': 50,
                'num_players': 2,
            }).encode()
            req = urllib.request.Request(
                f'{server_url}/api/new_galaxy',
                data=body,
                headers={'Content-Type': 'application/json'},
                method='POST',
            )
            resp_data = None
            with urllib.request.urlopen(req, timeout=30) as resp:
                resp_data = json.loads(resp.read())

            turn = 0
            while turn < 200:
                body = json.dumps({'currentPlayer': player_id}).encode()
                req = urllib.request.Request(
                    f'{server_url}/api/next_turn',
                    data=body,
                    headers={'Content-Type': 'application/json'},
                    method='POST',
                )
                with urllib.request.urlopen(req, timeout=30) as resp:
                    data = json.loads(resp.read())

                turn = data.get('turn', turn + 1)

                # Check if player is wiped out
                owned = data.get('planets', {}).get('owned', {})
                if not owned:
                    break
                total += 1
                wins += len(owned) > 0

            total_reward += len(owned)
            total_turns += turn
            print(f"  Game {g+1}: {len(owned)} planets, {turn} turns")

        except Exception as e:
            print(f"  Game {g+1}: error — {e}")

    return {
        'games': num_games,
        'avg_planets': total_reward / max(1, num_games),
        'avg_turns': total_turns / max(1, num_games),
        'win_rate': wins / max(1, total) if total > 0 else 0,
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
    env['AI_STRATEGY'] = 'rl'
    env['AI_RL_URL'] = f'http://localhost:{args.rl_port}'

    proc = subprocess.Popen(
        ['python', os.path.join(os.path.dirname(__file__), 'ml_server.py')],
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
