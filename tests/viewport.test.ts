import { describe, expect, it } from 'vitest';
import { containsBox, fitViewBox, panViewBox, wheelZoomFactor, zoomViewBox } from '../src/lib/viewport.ts';

describe('viewport', () => {
  it('fits a box into the requested aspect ratio around the same center', () => {
    expect(fitViewBox({ x: 0, y: 0, width: 100, height: 100 }, 2)).toEqual({ x: -50, y: 0, width: 200, height: 100 });
    expect(fitViewBox({ x: 0, y: 0, width: 100, height: 10 }, 2)).toEqual({ x: 0, y: -20, width: 100, height: 50 });
  });

  it('zooms around the focus point, keeping it fixed', () => {
    const view = zoomViewBox({ x: 0, y: 0, width: 100, height: 50 }, 2, { x: 100, y: 50 }, { minWidth: 1, maxWidth: 1000 });
    expect(view).toEqual({ x: 50, y: 25, width: 50, height: 25 });
  });

  it('clamps zoom to the width limits', () => {
    const view = zoomViewBox({ x: 0, y: 0, width: 100, height: 50 }, 100, { x: 0, y: 0 }, { minWidth: 20, maxWidth: 200 });
    expect(view.width).toBe(20);
    expect(view.height).toBe(10);
  });

  it('pans and checks containment', () => {
    const view = panViewBox({ x: 0, y: 0, width: 10, height: 10 }, 5, -5);
    expect(view).toEqual({ x: 5, y: -5, width: 10, height: 10 });
    expect(containsBox(view, { x: 6, y: -4, width: 2, height: 2 })).toBe(true);
    expect(containsBox(view, { x: 0, y: 0, width: 2, height: 2 })).toBe(false);
  });
});

describe('wheelZoomFactor', () => {
  it('zooms in when scrolling up and out when scrolling down', () => {
    expect(wheelZoomFactor(-10, 0)).toBeGreaterThan(1);
    expect(wheelZoomFactor(10, 0)).toBeLessThan(1);
    expect(wheelZoomFactor(0, 0)).toBe(1);
  });

  it('changes only slightly for a small trackpad movement', () => {
    expect(wheelZoomFactor(-4, 0)).toBeCloseTo(1.0048, 3);
  });

  it('caps a single mouse-wheel notch', () => {
    expect(wheelZoomFactor(-100, 0)).toBeCloseTo(1.1275, 3);
    expect(wheelZoomFactor(-1000, 0)).toBe(1.15);
    expect(wheelZoomFactor(1000, 0)).toBeCloseTo(1 / 1.15);
  });

  it('converts line and page delta modes to pixels', () => {
    expect(wheelZoomFactor(-3, 1)).toBeCloseTo(wheelZoomFactor(-48, 0));
    expect(wheelZoomFactor(-1, 2)).toBe(1.15);
  });
});
