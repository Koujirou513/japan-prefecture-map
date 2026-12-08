import { describe, expect, it } from 'vitest';
import {
  buildAreaSummary,
  buildRanking,
  findMetric,
  METRICS,
  personsPerHousehold,
  populationDensity,
  rankBy,
} from '../src/lib/stats.ts';
import { makeStats } from './fixtures.ts';

describe('derived values', () => {
  it('computes density from population and area', () => {
    expect(populationDensity(makeStats({ code: '13000', population: 1000, areaKm2: 4 }))).toBe(250);
  });

  it('returns null density when the area is unknown or zero', () => {
    expect(populationDensity(makeStats({ code: '01695', areaKm2: null }))).toBeNull();
    expect(populationDensity(makeStats({ code: '01695', areaKm2: 0 }))).toBeNull();
  });

  it('treats areas without residents as having no density or age shares', () => {
    const empty = makeStats({ code: '01695', population: 0, ages5: Array.from({ length: 21 }, () => 0) });
    expect(populationDensity(empty)).toBeNull();
    expect(findMetric('aging').valueOf(empty)).toBeNull();
    expect(findMetric('growth').valueOf(empty)).toBeNull();
  });

  it('computes persons per household and guards against zero households', () => {
    expect(personsPerHousehold(makeStats({ code: '1', population: 300, households: 120 }))).toBe(2.5);
    expect(personsPerHousehold(makeStats({ code: '1', households: 0 }))).toBeNull();
  });
});

describe('rankBy', () => {
  const items = [
    { key: 'a', value: 10 },
    { key: 'b', value: 30 },
    { key: 'c', value: 30 },
    { key: 'd', value: 5 },
    { key: 'e', value: null },
  ];

  it('ranks by descending value and gives ties the same rank', () => {
    const ranks = rankBy(items, (item) => item.value, (item) => item.key);
    expect(Object.fromEntries(ranks)).toEqual({ b: 1, c: 1, a: 3, d: 4 });
  });

  it('leaves items without a value unranked', () => {
    expect(rankBy(items, (item) => item.value, (item) => item.key).has('e')).toBe(false);
  });
});

describe('buildAreaSummary', () => {
  const national = makeStats({ code: '00000', name: '全国', population: 2000, areaKm2: 20 });
  const tokyo = makeStats({ code: '13000', name: '東京都', population: 1500, areaKm2: 5, growthRatePercent: 0.54 });
  const tottori = makeStats({ code: '31000', name: '鳥取県', population: 500, areaKm2: 15, growthRatePercent: -1.2 });

  it('formats each metric with the parent value and rank among peers', () => {
    const summary = buildAreaSummary(tottori, [tokyo, tottori], national);
    const byId = Object.fromEntries(summary.items.map((item) => [item.metricId, item]));
    expect(summary.name).toBe('鳥取県');
    expect(summary.parentName).toBe('全国');
    expect(summary.peerCount).toBe(2);
    expect(byId['population']).toMatchObject({ value: '500人', parentValue: '2,000人', rank: 2 });
    expect(byId['density']).toMatchObject({ value: '33人/km²', parentValue: '100人/km²', rank: 2 });
    expect(byId['growth']).toMatchObject({ value: '−1.20%', rank: 2 });
  });

  it('includes ten-year age bands of the selected area', () => {
    const summary = buildAreaSummary(tokyo, [tokyo, tottori], national);
    expect(summary.ageBands).toHaveLength(10);
  });

  it('shows a dash and no rank when a value is missing', () => {
    const noArea = makeStats({ code: '01695', areaKm2: null });
    const density = buildAreaSummary(noArea, [noArea, tokyo], national).items.find(
      (item) => item.metricId === 'density',
    );
    expect(density).toMatchObject({ value: '—', rank: null });
  });
});

describe('findMetric', () => {
  it('throws for an unknown metric id', () => {
    expect(() => findMetric('unknown')).toThrow(RangeError);
  });
});

describe('buildRanking', () => {
  const units = [
    makeStats({ code: 'a', name: 'A', population: 300 }),
    makeStats({ code: 'b', name: 'B', population: 100 }),
    makeStats({ code: 'c', name: 'C', population: 300 }),
    makeStats({ code: 'd', name: 'D', population: 0, ages5: Array.from({ length: 21 }, () => 0) }),
  ];

  it('lists units from the largest value with shared ranks for ties', () => {
    const ranking = buildRanking(units, findMetric('population'));
    expect(ranking.map((entry) => [entry.name, entry.rank, entry.value])).toEqual([
      ['A', 1, '300人'],
      ['C', 1, '300人'],
      ['B', 3, '100人'],
      ['D', 4, '0人'],
    ]);
    expect(ranking[0]!.barRatio).toBe(1);
    expect(ranking[3]!.barRatio).toBe(0);
  });

  it('reverses the order but keeps the descending rank numbers', () => {
    const ranking = buildRanking(units, findMetric('population'), 'ascending');
    expect(ranking.map((entry) => [entry.name, entry.rank])).toEqual([
      ['D', 4],
      ['B', 3],
      ['A', 1],
      ['C', 1],
    ]);
  });

  it('puts units without a value at the end in either order', () => {
    for (const order of ['descending', 'ascending'] as const) {
      const ranking = buildRanking(units, findMetric('aging'), order);
      expect(ranking.at(-1)).toMatchObject({ name: 'D', rank: null, value: '—', barRatio: 0 });
    }
  });

  it('measures bars from zero so negative rates point the other way', () => {
    const rates = [
      makeStats({ code: 'x', growthRatePercent: 1 }),
      makeStats({ code: 'y', growthRatePercent: -1 }),
    ];
    const ranking = buildRanking(rates, findMetric('growth'));
    expect(ranking.map((entry) => entry.barRatio)).toEqual([1, 0]);
  });
});

describe('metric descriptions', () => {
  it('gives every metric a description so its meaning can be shown to readers', () => {
    for (const metric of METRICS) {
      expect(metric.description.trim(), metric.id).not.toBe('');
    }
  });

  it('passes each description through to the area summary', () => {
    const stats = makeStats({ code: '13000' });
    const summary = buildAreaSummary(stats, [stats], stats);
    expect(summary.items.find((item) => item.metricId === 'social')?.description).toBe(
      findMetric('social').description,
    );
  });
});
