<script lang="ts">
  import { onDestroy } from 'svelte';
  import { gameStore, replayStore } from '../stores/gameStore.js';

  // Use standard Svelte 5 auto-subscription — $replayStore gives us the whole store value
  let intervalId: ReturnType<typeof setInterval> | null = null;

  // $: reactive declarations that auto-subscribe to $replayStore
  $: currentTurnIndex = $replayStore.currentTurnIndex;
  $: maxTurn = $replayStore.snapshots.length > 0 ? $replayStore.snapshots.length - 1 : 0;
  $: isPlaying = $replayStore.playing;
  $: viewPlayerId = $replayStore.viewPlayerId;
  $: speed = $replayStore.speed;
  $: currentTurn = currentTurnIndex + 1;
  $: playerRows = $replayStore.snapshots[0]?.players ?? [];

  async function loadTurn(idx: number) {
    const snapshot = $replayStore.snapshots[idx];
    if (!snapshot) return;
    replayStore.setPlaying(false);
    replayStore.goTo(idx);
    await gameStore.loadSnapshot(snapshot, viewPlayerId);
  }

  function step(dir: number) {
    const newIdx = Math.max(0, Math.min(maxTurn, currentTurnIndex + dir));
    if (newIdx !== currentTurnIndex) {
      loadTurn(newIdx);
    }
  }

  function togglePlay() {
    const willPlay = !isPlaying;
    replayStore.setPlaying(willPlay);
    if (willPlay && currentTurnIndex >= maxTurn) {
      replayStore.goTo(0);
      loadTurn(0);
    }
  }

  // Subscribe for autoplay interval
  {
    const { subscribe } = replayStore;
    subscribe((s: any) => {
      if (s.playing) {
        if (intervalId) clearInterval(intervalId);
        intervalId = setInterval(() => {
          const nextIdx = $replayStore.currentTurnIndex + 1;
          if (nextIdx >= $replayStore.snapshots.length) {
            replayStore.setPlaying(false);
            if (intervalId) clearInterval(intervalId);
            intervalId = null;
            return;
          }
          replayStore.goTo(nextIdx);
          loadTurn(nextIdx);
        }, 1000 / $replayStore.speed);
      } else if (intervalId) {
        clearInterval(intervalId);
        intervalId = null;
      }
    });
  }

  function onSpeedChange(e: Event) {
    const target = e.target as HTMLSelectElement;
    replayStore.setSpeed(Number(target.value));
  }

  function onPlayerChange(e: Event) {
    const target = e.target as HTMLSelectElement;
    const pid = Number(target.value);
    replayStore.setViewPlayer(pid);
    loadTurn(currentTurnIndex);
  }

  onDestroy(() => {
    if (intervalId) clearInterval(intervalId);
  });
</script>

<div class="replay-overlay" role="toolbar" aria-label="Replay controls">
  <div class="controls">
    <div class="player-select">
      <label for="replay-player">View:</label>
      <select
        id="replay-player"
        value={viewPlayerId}
        onchange={onPlayerChange}
        class="player-dropdown"
      >
        {#each playerRows as p (p.id)}
          <option value={p.id}>{p.name} (P{p.id})</option>
        {/each}
      </select>
    </div>

    <button class="btn" aria-label="First turn" onclick={() => loadTurn(0)}>&#9664;&#9664;</button>
    <button class="btn" aria-label="Previous turn" onclick={() => step(-1)}>&#9664;</button>

    <button class="btn play-btn" aria-label={isPlaying ? 'Pause' : 'Play'} onclick={togglePlay}>
      {isPlaying ? '⏸' : '▶'}
    </button>

    <button class="btn" aria-label="Next turn" onclick={() => step(1)}>&#9654;</button>
    <button class="btn" aria-label="Last turn" onclick={() => loadTurn(maxTurn)}>&#9654;&#9654;</button>

    <span class="turn-label">T{currentTurn} / {maxTurn}</span>

    <input
      type="range"
      class="seek-slider"
      min={0}
      max={maxTurn}
      step={1}
      value={currentTurnIndex}
      oninput={(e) => loadTurn(Number((e.target as HTMLInputElement).value))}
      aria-label="Seek to turn"
    />

    <div class="speed-control">
      <label for="replay-speed">Speed:</label>
      <select
        id="replay-speed"
        value={speed}
        onchange={onSpeedChange}
        class="speed-dropdown"
      >
        <option value={0.5}>0.5x</option>
        <option value={1}>1x</option>
        <option value={2}>2x</option>
        <option value={4}>4x</option>
      </select>
    </div>

    <button
      class="btn close-btn"
      aria-label="Exit replay"
      onclick={() => replayStore.deactivate()}
    >
      Exit Replay
    </button>
  </div>
</div>

<style>
  .replay-overlay {
    position: fixed;
    bottom: 0;
    left: 0;
    right: 0;
    z-index: 2001;
    background: #0d1117ee;
    border-top: 1px solid #30363d;
    backdrop-filter: blur(6px);
    padding: 0.4rem 1rem;
    display: flex;
    align-items: center;
  }

  .controls {
    display: flex;
    align-items: center;
    gap: 0.4rem;
    width: 100%;
    flex-wrap: nowrap;
  }

  .btn {
    background: #21262d;
    color: #c9d1d9;
    border: 1px solid #30363d;
    border-radius: 4px;
    padding: 0.2rem 0.5rem;
    cursor: pointer;
    font-size: 0.85rem;
    flex-shrink: 0;
    transition: background 0.15s;
  }

  .btn:hover {
    background: #30363d;
  }

  .play-btn {
    font-size: 1rem;
    padding: 0.15rem 0.7rem;
    background: #238636;
    border-color: #2ea043;
    color: #fff;
  }

  .play-btn:hover {
    background: #2ea043;
  }

  .close-btn {
    background: #21262d;
    border-color: #da3633;
    color: #f85149;
    margin-left: auto;
    font-weight: 600;
  }

  .close-btn:hover {
    background: #da3633;
    color: #fff;
  }

  .turn-label {
    color: #8b949e;
    font-size: 0.8rem;
    font-variant-numeric: tabular-nums;
    white-space: nowrap;
    min-width: 60px;
    text-align: center;
  }

  .seek-slider {
    flex: 1;
    min-width: 80px;
    max-width: 400px;
    height: 4px;
    -webkit-appearance: none;
    appearance: none;
    background: #30363d;
    border-radius: 2px;
    outline: none;
    touch-action: pan-down pan-up;
  }

  .seek-slider::-webkit-slider-thumb {
    -webkit-appearance: none;
    width: 14px;
    height: 14px;
    border-radius: 50%;
    background: #58a6ff;
    cursor: pointer;
    border: 2px solid #0d1117;
  }

  .seek-slider::-moz-range-thumb {
    width: 14px;
    height: 14px;
    border-radius: 50%;
    background: #58a6ff;
    cursor: pointer;
    border: 2px solid #0d1117;
  }

  .player-select, .speed-control {
    display: flex;
    align-items: center;
    gap: 0.25rem;
    flex-shrink: 0;
  }

  .player-select label, .speed-control label {
    color: #8b949e;
    font-size: 0.75rem;
    white-space: nowrap;
  }

  .player-dropdown, .speed-dropdown {
    background: #21262d;
    color: #c9d1d9;
    border: 1px solid #30363d;
    border-radius: 4px;
    padding: 0.15rem;
    font-size: 0.75rem;
  }
</style>
