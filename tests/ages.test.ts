import { describe, expect, it } from 'vitest';
import { agingRate, childRate, threeAgeGroups, toTenYearBands } from '../src/lib/ages.ts';
import { uniformAges } from './fixtures.ts';

describe('toTenYearBands', () => {
  it('merges pairs of five-year bands and puts 90+ (90–94, 95–99, 100+) in the last band', () => {
    const ages5 = Array.from({ length: 21 }, (_, index) => index + 1); // 1..21
    const bands = toTenYearBands(ages5);
    expect(bands.map((band) => band.label)).toEqual([
      '0–9歳', '10–19歳', '20–29歳', '30–39歳', '40–49歳',
      '50–59歳', '60–69歳', '70–79歳', '80–89歳', '90歳以上',
    ]);
    expect(bands.map((band) => band.population)).toEqual([3, 7, 11, 15, 19, 23, 27, 31, 35, 19 + 20 + 21]);
  });

  it('keeps the total and makes percentages add up to 100', () => {
    const bands = toTenYearBands(uniformAges(50));
    expect(bands.reduce((sum, band) => sum + band.population, 0)).toBe(1050);
    expect(bands.reduce((sum, band) => sum + band.percent, 0)).toBeCloseTo(100, 10);
  });

  it('returns 0% instead of NaN when the population is zero', () => {
    expect(toTenYearBands(uniformAges(0)).every((band) => band.percent === 0)).toBe(true);
  });

  it('rejects input that does not have 21 five-year bands', () => {
    expect(() => toTenYearBands([1, 2, 3])).toThrow(RangeError);
  });
});

describe('three age groups', () => {
  it('splits 0–14 / 15–64 / 65+ on five-year boundaries', () => {
    expect(threeAgeGroups(uniformAges(10))).toEqual({ under15: 30, working: 100, elderly: 80 });
  });

  it('computes aging and child rates as percentages of the total', () => {
    expect(agingRate(uniformAges(10))).toBeCloseTo((80 / 210) * 100);
    expect(childRate(uniformAges(10))).toBeCloseTo((30 / 210) * 100);
    expect(agingRate(uniformAges(0))).toBe(0);
  });
});
