<script lang="ts">
  import { onDestroy, tick } from 'svelte';
  import Modal from './Modal.svelte';
  import {
    nextGovernorTutorialPhase,
    markGovernorTutorialSeen,
    type GovernorTutorialPhase,
  } from './governorTutorial.js';

  let {
    onDone,
    onEnsureSidebar,
    onOpenPlayers,
  }: {
    onDone: () => void;
    onEnsureSidebar: () => void;
    onOpenPlayers: (open: boolean) => void;
  } = $props();

  let phase = $state<GovernorTutorialPhase>('intro');
  let targetBox = $state<{
    top: number;
    left: number;
    width: number;
    height: number;
    tooltipTop: number;
    tooltipLeft: number;
  } | null>(null);
  let pollTimer: ReturnType<typeof setInterval> | null = null;

  const TOOLTIP_WIDTH = 320;
  const TOOLTIP_HEIGHT = 190;

  const content = $derived.by(() => {
    switch (phase) {
      case 'planet':
        return {
          title: 'Planet governor',
          text: "Click the blue governor label next to a planet's name to assign a governor just to that planet, or return it to manual sliders. The label shows its active governor, its defense target when applicable, or “No governor” when manual control is in effect.",
          step: '1 of 3',
          button: 'Next',
        };
      case 'system':
        return {
          title: 'System governor',
          text: 'This dropdown controls the whole system. Choose a governor, a manual focus with no governor, or inherit the empire default. Choosing Defense also shows a target input for the number of defenses to build.',
          step: '2 of 3',
          button: 'Next',
        };
      default:
        return {
          title: 'Empire governor',
          text: 'This dropdown applies a governor or manual focus to every planet without a planet or system override. Choosing Defense also shows an empire-wide defense target input.',
          step: '3 of 3',
          button: 'Done',
        };
    }
  });

  function findTarget(): HTMLElement | null {
    const selector = `[data-governor-chooser="${phase}"]`;
    const candidates = Array.from(document.querySelectorAll<HTMLElement>(selector));
    return (
      candidates.find((el) => {
        const rect = el.getBoundingClientRect();
        return rect.width > 0 && rect.height > 0;
      }) ?? null
    );
  }

  function measure() {
    if (phase === 'intro') {
      targetBox = null;
      return;
    }
    const el = findTarget();
    if (!el) return;
    if (pollTimer !== null) stopPolling();
    el.scrollIntoView({ block: 'center', inline: 'nearest' });
    const rect = el.getBoundingClientRect();
    const viewportW = window.innerWidth;
    const viewportH = window.innerHeight;
    const margin = 12;
    const tooltipLeft = Math.max(
      margin,
      Math.min(rect.left + rect.width / 2 - TOOLTIP_WIDTH / 2, viewportW - TOOLTIP_WIDTH - margin)
    );
    let tooltipTop = rect.bottom + 14;
    if (tooltipTop + TOOLTIP_HEIGHT > viewportH - margin) {
      tooltipTop = Math.max(margin, rect.top - TOOLTIP_HEIGHT - 14);
    }
    targetBox = {
      top: rect.top,
      left: rect.left,
      width: rect.width,
      height: rect.height,
      tooltipTop,
      tooltipLeft,
    };
  }

  function stopPolling() {
    if (pollTimer !== null) {
      clearInterval(pollTimer);
      pollTimer = null;
    }
  }

  async function goTo(next: GovernorTutorialPhase) {
    stopPolling();
    phase = next;
    targetBox = null;
    if (next === 'planet') {
      onEnsureSidebar();
    } else if (next === 'empire') {
      onOpenPlayers(true);
    }
    await tick();
    setTimeout(measure, 0);
    pollTimer = setInterval(measure, 200);
  }

  function finish() {
    stopPolling();
    if (phase === 'empire') onOpenPlayers(false);
    markGovernorTutorialSeen();
    onDone();
  }

  function advance() {
    const next = nextGovernorTutorialPhase(phase);
    if (next === 'done') {
      finish();
    } else {
      void goTo(next);
    }
  }

  function skip() {
    stopPolling();
    onOpenPlayers(false);
    markGovernorTutorialSeen();
    onDone();
  }

  window.addEventListener('resize', measure);
  window.addEventListener('scroll', measure, true);

  onDestroy(() => {
    stopPolling();
    window.removeEventListener('resize', measure);
    window.removeEventListener('scroll', measure, true);
  });
</script>

{#if phase === 'intro'}
  <Modal
    title="AI Governors"
    ariaLabel="AI Governors tutorial"
    width="min(560px, calc(100vw - 2rem))"
    zIndex={2100}
    onClose={skip}
  >
    <div class="intro-copy">
      <p>AI governors automatically adjust a planet's resource sliders every turn:</p>
      <ul>
        <li><strong>Ship</strong> — builds industry to its cap, then focuses ship production.</li>
        <li>
          <strong>Defense</strong> — builds toward a chosen number of defenses, then switches to ship
          production.
        </li>
        <li><strong>Research</strong> — grows population with ecology, then focuses research.</li>
        <li>
          <strong>Terraforming</strong> — alternates industry and ecology to improve the environment.
        </li>
      </ul>
      <p>
        Choose <strong>No governor</strong> to control the sliders manually. Assignments resolve planet
        → system → empire, so a planet can inherit from its system and an empire can set a default for
        all planets.
      </p>
      <div class="tutorial-actions">
        <button type="button" class="skip-btn" onclick={skip}>Skip tutorial</button>
        <button type="button" class="primary next-btn" onclick={advance}>Next</button>
      </div>
    </div>
  </Modal>
{:else}
  <div class="tutorial-layer" aria-live="polite">
    {#if targetBox}
      <div
        class="tutorial-highlight"
        style="top: {targetBox.top - 5}px; left: {targetBox.left - 5}px; width: {targetBox.width +
          10}px; height: {targetBox.height + 10}px;"
      ></div>
      <div
        class="tutorial-tooltip"
        role="dialog"
        aria-label={content.title}
        style="top: {targetBox.tooltipTop}px; left: {targetBox.tooltipLeft}px; width: {TOOLTIP_WIDTH}px;"
      >
        <span class="tutorial-step">{content.step}</span>
        <h3>{content.title}</h3>
        <p>{content.text}</p>
        <div class="tutorial-actions">
          <button type="button" class="skip-btn" onclick={skip}>Skip</button>
          <button type="button" class="primary next-btn" onclick={advance}>{content.button}</button>
        </div>
      </div>
    {:else}
      <div class="tutorial-tooltip tutorial-fallback" role="dialog" aria-label={content.title}>
        <span class="tutorial-step">{content.step}</span>
        <h3>{content.title}</h3>
        <p>{content.text}</p>
        <div class="tutorial-actions">
          <button type="button" class="skip-btn" onclick={skip}>Skip</button>
          <button type="button" class="primary next-btn" onclick={advance}>{content.button}</button>
        </div>
      </div>
    {/if}
  </div>
{/if}

<style>
  .intro-copy {
    color: #c9d1d9;
    font-size: 0.9rem;
    line-height: 1.5;
  }
  .intro-copy p {
    margin: 0 0 0.75rem;
  }
  .intro-copy ul {
    margin: 0 0 0.75rem;
    padding-left: 1.2rem;
  }
  .intro-copy li {
    margin-bottom: 0.35rem;
  }
  .tutorial-actions {
    display: flex;
    justify-content: space-between;
    gap: 0.75rem;
    margin-top: 1rem;
  }
  .skip-btn {
    background: transparent;
    border: 1px solid #30363d;
    border-radius: 4px;
    color: #8b949e;
    cursor: pointer;
    padding: 0.4rem 0.75rem;
  }
  .skip-btn:hover {
    color: #e6edf3;
    border-color: #58a6ff;
  }
  .next-btn {
    border: 1px solid #58a6ff;
    background: #1f6feb;
    color: #fff;
    border-radius: 4px;
    cursor: pointer;
    padding: 0.4rem 0.9rem;
  }
  .tutorial-layer {
    position: fixed;
    inset: 0;
    z-index: 2100;
    pointer-events: none;
  }
  .tutorial-highlight {
    position: fixed;
    border: 2px solid #58a6ff;
    border-radius: 5px;
    box-shadow: 0 0 0 9999px rgba(1, 4, 9, 0.55);
    pointer-events: none;
    z-index: 2101;
  }
  .tutorial-tooltip {
    position: fixed;
    box-sizing: border-box;
    background: #161b22;
    border: 1px solid #58a6ff;
    border-radius: 6px;
    color: #c9d1d9;
    padding: 0.9rem;
    box-shadow: 0 8px 30px rgba(0, 0, 0, 0.45);
    pointer-events: auto;
    z-index: 2102;
    font-size: 0.82rem;
    line-height: 1.45;
  }
  .tutorial-tooltip h3 {
    margin: 0.15rem 0 0.4rem;
    color: #e6edf3;
    font-size: 0.95rem;
  }
  .tutorial-tooltip p {
    margin: 0;
  }
  .tutorial-step {
    color: #58a6ff;
    font-size: 0.7rem;
    font-weight: 600;
    text-transform: uppercase;
    letter-spacing: 0.04em;
  }
  .tutorial-fallback {
    top: 50%;
    left: 50%;
    transform: translate(-50%, -50%);
    width: min(360px, calc(100vw - 2rem));
  }
</style>
