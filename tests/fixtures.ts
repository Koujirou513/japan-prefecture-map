import type { AreaStats } from '../src/lib/types.ts';

/** 21階級すべてに同じ人数を入れた5歳階級 */
export function uniformAges(perBand: number): number[] {
  return Array.from({ length: 21 }, () => perBand);
}

export function makeStats(overrides: Partial<AreaStats> & Pick<AreaStats, 'code'>): AreaStats {
  const ages5 = overrides.ages5 ?? uniformAges(100);
  const population = overrides.population ?? ages5.reduce((a, b) => a + b, 0);
  return {
    name: `area-${overrides.code}`,
    population,
    male: Math.floor(population / 2),
    female: population - Math.floor(population / 2),
    households: Math.floor(population / 2),
    ages5,
    growthRatePercent: 0,
    naturalRatePercent: 0,
    socialRatePercent: 0,
    areaKm2: 100,
    areaIsReferenceValue: false,
    ...overrides,
  };
}
