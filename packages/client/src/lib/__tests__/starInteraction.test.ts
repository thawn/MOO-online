import { describe, it, expect } from 'vitest';
import type { Star } from '@mooo/shared';
import { createStarInteractionHandlers, starColor } from '../gameMap/starInteraction.js';
import type { StarInteractionCtx } from '../gameMap/starInteraction.js';

function makeKeyboardEvent(key: string): KeyboardEvent {
  return { key, defaultPrevented: false, preventDefault: () => {} } as unknown as KeyboardEvent;
}

function makeMouseEvent(): MouseEvent {
  return {} as unknown as MouseEvent;
}

function makeStar(id: number, x: number, y: number, name = `Star ${id}`): Star {
  return {
    id,
    x,
    y,
    name,
    type: 'yellow',
    defend_only_owners: '',
    deployment_target_star_id: null,
    system_focus: null,
  };
}

describe('starColor', () => {
  it('returns correct color for known star types', () => {
    expect(starColor('red-dwarf')).toBe('#aa2222');
    expect(starColor('red')).toBe('#ff4444');
    expect(starColor('orange')).toBe('#ffaa44');
    expect(starColor('yellow')).toBe('#ffee44');
    expect(starColor('white')).toBe('#ffffff');
    expect(starColor('blue')).toBe('#6699ff');
    expect(starColor('neutron')).toBe('#cc88ff');
    expect(starColor('blackhole')).toBe('#444466');
  });

  it('returns white for unknown type', () => {
    expect(starColor('unknown')).toBe('#ffffff');
  });
});

describe('createStarInteractionHandlers', () => {
  function makeCtx(extra: Partial<StarInteractionCtx> = {}): StarInteractionCtx {
    return {
      targetSelectionMode: false,
      deploymentMode: false,
      getOriginStarId: () => null,
      getOriginPosition: () => null,
      getMovingShipId: () => null,
      getDeploymentSourceStarId: () => null,
      getHoveredDestStarId: () => null,
      setHoveredDestStarId: () => {},
      starsById: {},
      getFtlSpeed: () => 0.01,
      ...extra,
    };
  }

  describe('handleStarClick', () => {
    it('calls onselectstar when not in target selection mode', () => {
      let selectedId: number | null = null;
      const handlers = createStarInteractionHandlers({
        ...makeCtx({
          onselectstar: (id: number) => {
            selectedId = id;
          },
        }),
      });
      handlers.handleStarClick(42);
      expect(selectedId).toBe(42);
    });

    it('calls onmovetostar when in move mode and star is not origin', () => {
      let moveToId: number | null = null;
      const handlers = createStarInteractionHandlers({
        ...makeCtx({
          targetSelectionMode: true,
          getMovingShipId: () => 5,
          getOriginStarId: () => 10,
          onmovetostar: (id: number) => {
            moveToId = id;
          },
        }),
      });
      handlers.handleStarClick(20);
      expect(moveToId).toBe(20);
    });

    it('does nothing when clicking origin in move mode', () => {
      let called = false;
      const handlers = createStarInteractionHandlers({
        ...makeCtx({
          targetSelectionMode: true,
          getMovingShipId: () => 5,
          getOriginStarId: () => 10,
          onmovetostar: () => {
            called = true;
          },
        }),
      });
      handlers.handleStarClick(10);
      expect(called).toBe(false);
    });

    it('calls ondeploytostar when in deployment mode', () => {
      let deployToId: number | null = null;
      const handlers = createStarInteractionHandlers({
        ...makeCtx({
          targetSelectionMode: true,
          deploymentMode: true,
          getDeploymentSourceStarId: () => 10,
          ondeploytostar: (id: number | null) => {
            deployToId = id ?? null;
          },
        }),
      });
      handlers.handleStarClick(30);
      expect(deployToId).toBe(30);
    });
  });

  describe('handleStarKeydown', () => {
    it('triggers handleStarClick on Enter', () => {
      let clicked = false;
      const handlers = createStarInteractionHandlers({
        ...makeCtx({
          onselectstar: () => {
            clicked = true;
          },
        }),
      });
      handlers.handleStarKeydown(makeKeyboardEvent('Enter'), 42);
      expect(clicked).toBe(true);
    });

    it('triggers handleStarClick on Space', () => {
      let clicked = false;
      const handlers = createStarInteractionHandlers({
        ...makeCtx({
          onselectstar: () => {
            clicked = true;
          },
        }),
      });
      handlers.handleStarKeydown(makeKeyboardEvent(' '), 42);
      expect(clicked).toBe(true);
    });

    it('does nothing for other keys', () => {
      let clicked = false;
      const handlers = createStarInteractionHandlers({
        ...makeCtx({
          onselectstar: () => {
            clicked = true;
          },
        }),
      });
      handlers.handleStarKeydown(makeKeyboardEvent('a'), 42);
      expect(clicked).toBe(false);
    });
  });

  describe('handleBackgroundClick', () => {
    it('calls onmovecancel when in move mode and not dragging', () => {
      let cancelled = false;
      const handlers = createStarInteractionHandlers({
        ...makeCtx({
          targetSelectionMode: true,
          getMovingShipId: () => 5,
          onmovecancel: () => {
            cancelled = true;
          },
        }),
      });
      handlers.handleBackgroundClick(makeMouseEvent(), false);
      expect(cancelled).toBe(true);
    });

    it('does nothing when dragging', () => {
      let cancelled = false;
      const handlers = createStarInteractionHandlers({
        ...makeCtx({
          targetSelectionMode: true,
          getMovingShipId: () => 5,
          onmovecancel: () => {
            cancelled = true;
          },
        }),
      });
      handlers.handleBackgroundClick(makeMouseEvent(), true);
      expect(cancelled).toBe(false);
    });

    it('does nothing when not in target selection mode', () => {
      let cancelled = false;
      const handlers = createStarInteractionHandlers({
        ...makeCtx({
          targetSelectionMode: false,
          getMovingShipId: () => 5,
          onmovecancel: () => {
            cancelled = true;
          },
        }),
      });
      handlers.handleBackgroundClick(makeMouseEvent(), false);
      expect(cancelled).toBe(false);
    });
  });

  describe('handleMapKeydown', () => {
    it('cancels move mode on Escape', () => {
      let cancelled = false;
      const handlers = createStarInteractionHandlers({
        ...makeCtx({
          targetSelectionMode: true,
          getMovingShipId: () => 5,
          onmovecancel: () => {
            cancelled = true;
          },
        }),
      });
      handlers.handleMapKeydown(makeKeyboardEvent('Escape'));
      expect(cancelled).toBe(true);
    });

    it('cancels deployment mode on Escape', () => {
      let cancelled = false;
      const handlers = createStarInteractionHandlers({
        ...makeCtx({
          targetSelectionMode: true,
          getDeploymentSourceStarId: () => 10,
          ondeploycancel: () => {
            cancelled = true;
          },
        }),
      });
      handlers.handleMapKeydown(makeKeyboardEvent('Escape'));
      expect(cancelled).toBe(true);
    });

    it('does nothing on Escape when not in target selection mode', () => {
      let cancelled = false;
      const handlers = createStarInteractionHandlers({
        ...makeCtx({
          targetSelectionMode: false,
          onmovecancel: () => {
            cancelled = true;
          },
        }),
      });
      handlers.handleMapKeydown(makeKeyboardEvent('Escape'));
      expect(cancelled).toBe(false);
    });
  });

  describe('etaToStar', () => {
    it('returns 0 for zero distance', () => {
      const star = makeStar(10, 0.5, 0.5);
      const handlers = createStarInteractionHandlers({
        ...makeCtx({
          getOriginStarId: () => 10,
          getOriginPosition: () => ({ x: 0.5, y: 0.5 }),
          starsById: { 10: star },
          getFtlSpeed: () => 0.01,
        }),
      });
      expect(handlers.etaToStar(10)).toBe(0);
    });

    it('returns ceil(dist / ftlSpeed) for non-zero distance', () => {
      const origin = makeStar(1, 0, 0);
      const dest = makeStar(2, 0.1, 0);
      const handlers = createStarInteractionHandlers({
        ...makeCtx({
          getOriginStarId: () => 1,
          getOriginPosition: () => ({ x: origin.x, y: origin.y }),
          starsById: { 1: origin, 2: dest },
          getFtlSpeed: () => 0.01,
        }),
      });
      expect(handlers.etaToStar(2)).toBe(10);
    });

    it('measures ETA from current position, not origin star', () => {
      const origin = makeStar(1, 0, 0);
      const dest = makeStar(2, 0.1, 0);
      const handlers = createStarInteractionHandlers({
        ...makeCtx({
          getOriginStarId: () => 1,
          getOriginPosition: () => ({ x: 0.05, y: 0 }),
          starsById: { 1: origin, 2: dest },
          getFtlSpeed: () => 0.01,
        }),
      });
      expect(handlers.etaToStar(2)).toBe(5);
    });

    it('returns null when origin position is not set', () => {
      const handlers = createStarInteractionHandlers(makeCtx({}));
      expect(handlers.etaToStar(10)).toBe(null);
    });

    it('returns null when dest star not found', () => {
      const origin = makeStar(1, 0, 0);
      const handlers = createStarInteractionHandlers({
        ...makeCtx({
          getOriginStarId: () => 1,
          getOriginPosition: () => ({ x: origin.x, y: origin.y }),
          starsById: { 1: origin },
          getFtlSpeed: () => 0.01,
        }),
      });
      expect(handlers.etaToStar(999)).toBe(null);
    });
  });
});
