import type { AreaStats, DesignatedCity, PrefectureDetail } from './types.ts';

/** 県のデータの中で、地域コードが何を指すか */
export type AreaResolution =
  | { readonly kind: 'prefecture' }
  | { readonly kind: 'municipality'; readonly stats: AreaStats }
  | { readonly kind: 'city'; readonly city: DesignatedCity; readonly stats: AreaStats }
  | { readonly kind: 'ward'; readonly city: DesignatedCity; readonly cityStats: AreaStats; readonly stats: AreaStats };

/**
 * 地域コードを、県全体・市町村・政令市・政令市の区のどれかに解決する。
 * 見つからないコードは県全体として扱う。
 */
export function resolveArea(detail: PrefectureDetail, code: string | null): AreaResolution {
  if (code === null) return { kind: 'prefecture' };
  const city = detail.cities.find((candidate) => candidate.code === code);
  const cityStats = city ? detail.municipalities.find((stats) => stats.code === city.code) : undefined;
  if (city && cityStats) return { kind: 'city', city, stats: cityStats };
  for (const candidate of detail.cities) {
    const ward = candidate.wards.find((stats) => stats.code === code);
    const parent = detail.municipalities.find((stats) => stats.code === candidate.code);
    if (ward && parent) return { kind: 'ward', city: candidate, cityStats: parent, stats: ward };
  }
  const municipality = detail.municipalities.find((stats) => stats.code === code);
  if (municipality) return { kind: 'municipality', stats: municipality };
  return { kind: 'prefecture' };
}

/** 1つ上の階層の地域コード(区 → 政令市、政令市・市町村 → 県全体) */
export function parentAreaCode(resolution: AreaResolution): string | null {
  return resolution.kind === 'ward' ? resolution.city.code : null;
}

/** 区の名前から市名を省く: ("横浜市戸塚区", "横浜市") → "戸塚区" */
export function shortWardName(wardName: string, cityName: string): string {
  return wardName.startsWith(cityName) && wardName.length > cityName.length
    ? wardName.slice(cityName.length)
    : wardName;
}

export function isDesignatedCity(detail: PrefectureDetail, code: string): boolean {
  return detail.cities.some((city) => city.code === code);
}
