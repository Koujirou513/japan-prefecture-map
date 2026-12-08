/** 年齢階級の集計 */

export const FIVE_YEAR_BAND_COUNT = 21;

export interface AgeBand {
  readonly label: string;
  readonly population: number;
  /** 総数に対する割合(%) */
  readonly percent: number;
}

function sum(values: readonly number[]): number {
  return values.reduce((accumulator, value) => accumulator + value, 0);
}

function assertFiveYearBands(ages5: readonly number[]): void {
  if (ages5.length !== FIVE_YEAR_BAND_COUNT) {
    throw new RangeError(`Expected ${FIVE_YEAR_BAND_COUNT} five-year bands, got ${ages5.length}`);
  }
}

/**
 * 5歳階級(0–4 … 95–99、100+)を10歳階級(0–9 … 80–89、90歳以上)にまとめる。
 * 割合は総数(5歳階級の合計)に対する百分率。
 */
export function toTenYearBands(ages5: readonly number[]): AgeBand[] {
  assertFiveYearBands(ages5);
  const total = sum(ages5);
  const bands: { label: string; population: number }[] = [];
  for (let start = 0; start < 90; start += 10) {
    const index = start / 5;
    bands.push({
      label: `${start}–${start + 9}歳`,
      population: (ages5[index] ?? 0) + (ages5[index + 1] ?? 0),
    });
  }
  bands.push({ label: '90歳以上', population: sum(ages5.slice(18)) });
  return bands.map((band) => ({
    ...band,
    percent: total === 0 ? 0 : (band.population / total) * 100,
  }));
}

/** 年齢3区分(0–14歳 / 15–64歳 / 65歳以上)の人口 */
export function threeAgeGroups(ages5: readonly number[]): {
  under15: number;
  working: number;
  elderly: number;
} {
  assertFiveYearBands(ages5);
  return {
    under15: sum(ages5.slice(0, 3)),
    working: sum(ages5.slice(3, 13)),
    elderly: sum(ages5.slice(13)),
  };
}

function percentOf(part: number, total: number): number {
  return total === 0 ? 0 : (part / total) * 100;
}

/** 高齢化率(65歳以上の割合、%) */
export function agingRate(ages5: readonly number[]): number {
  return percentOf(threeAgeGroups(ages5).elderly, sum(ages5));
}

/** 年少人口割合(15歳未満の割合、%) */
export function childRate(ages5: readonly number[]): number {
  return percentOf(threeAgeGroups(ages5).under15, sum(ages5));
}
