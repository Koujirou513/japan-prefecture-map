import { describe, expect, it } from 'vitest';
import { COLOR_STOPS, colorAt, legendGradient, NO_DATA_COLOR, rankColoring } from '../src/lib/colors.ts';
import { findMetric } from '../src/lib/stats.ts';
import { makeStats } from './fixtures.ts';

function lightness(hex: string): number {
  const [r, g, b] = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16));
  return 0.299 * r! + 0.587 * g! + 0.114 * b!;
}

describe('colorAt', () => {
  it('returns the first and last stops at the ends and clamps outside 0–1', () => {
    expect(colorAt(0)).toBe(COLOR_STOPS[0]);
    expect(colorAt(1)).toBe(COLOR_STOPS.at(-1));
    expect(colorAt(-1)).toBe(COLOR_STOPS[0]);
    expect(colorAt(2)).toBe(COLOR_STOPS.at(-1));
  });

  it('gets steadily darker from 0 to 1', () => {
    const shades = Array.from({ length: 50 }, (_, i) => lightness(colorAt(i / 49)));
    for (let i = 1; i < shades.length; i += 1) expect(shades[i]).toBeLessThan(shades[i - 1]!);
  });
});

describe('rankColoring', () => {
  const units = [10, 1000, 20, 30, 30].map((population, index) =>
    makeStats({ code: String(index), population }),
  );

  it('uses one step per area: rank 1 darkest, last rank lightest, ties share a color', () => {
    const coloring = rankColoring(units, findMetric('population'));
    expect(coloring.steps).toBe(5);
    expect(coloring.colors.get('1')).toBe(COLOR_STOPS.at(-1)); // 1000 → 1位
    expect(coloring.colors.get('0')).toBe(COLOR_STOPS[0]); // 10 → 5位
    expect(coloring.colors.get('3')).toBe(coloring.colors.get('4')); // 同順位
    expect(lightness(coloring.colors.get('3')!)).toBeLessThan(lightness(coloring.colors.get('2')!));
    expect(coloring.positions.get('1')).toBe(1);
    expect(coloring.positions.get('0')).toBe(0);
  });

  it('spreads colors evenly even when one value is extreme', () => {
    const coloring = rankColoring(units, findMetric('population'));
    expect(coloring.colors.get('2')).toBe(colorAt(1 / 4)); // 20 → 4位
  });

  it('reports the value range and median for the legend', () => {
    expect(rankColoring(units, findMetric('population'))).toMatchObject({ min: 10, max: 1000, median: 30 });
    expect(rankColoring(units.slice(0, 4), findMetric('population')).median).toBe(25);
  });

  it('gives areas without a value the no-data color and leaves them out of the steps', () => {
    const empty = makeStats({ code: 'x', population: 0, ages5: Array.from({ length: 21 }, () => 0) });
    const coloring = rankColoring([...units, empty], findMetric('aging'));
    expect(coloring.colors.get('x')).toBe(NO_DATA_COLOR);
    expect(coloring.steps).toBe(5);
    expect(coloring.positions.has('x')).toBe(false);
  });

  it('handles a single area and no areas', () => {
    expect(rankColoring(units.slice(0, 1), findMetric('population')).colors.get('0')).toBe(COLOR_STOPS.at(-1));
    expect(rankColoring([], findMetric('population'))).toMatchObject({ steps: 0, min: null, max: null, median: null });
  });
});

describe('legendGradient', () => {
  it('lists every stop from light to dark', () => {
    expect(legendGradient()).toBe(
      `linear-gradient(to right, ${COLOR_STOPS.map((c, i) => `${c} ${(i / (COLOR_STOPS.length - 1)) * 100}%`).join(', ')})`,
    );
  });
});
