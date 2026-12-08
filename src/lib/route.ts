/**
 * URL の # で選択状態を表す。
 * "#13" = 東京都、"#13101" = 千代田区、"#14100" = 横浜市(区の地図)、"#14101" = 横浜市鶴見区。
 * 最新年以外は先頭に年を付ける: "#2024" = 2024年の全国、"#2024/13101" = 2024年の千代田区。
 * 5桁のコードが市町村・政令市・区のどれかは、県のデータを読んでから決める。
 */

export interface Route {
  /** 表示する年(null は最新年) */
  readonly year: number | null;
  /** 2桁の都道府県コード */
  readonly prefecture: string | null;
  /** 5桁の地域コード(市町村・政令市・区) */
  readonly area: string | null;
}

export const EMPTY_ROUTE: Route = { year: null, prefecture: null, area: null };

function parsePlace(value: string): Pick<Route, 'prefecture' | 'area'> {
  const prefectureNumber = Number(value.slice(0, 2));
  const validPrefecture = /^\d{2}(\d{3})?$/.test(value) && prefectureNumber >= 1 && prefectureNumber <= 47;
  if (!validPrefecture) return { prefecture: null, area: null };
  const area = value.length === 5 && !value.endsWith('000') ? value : null;
  return { prefecture: value.slice(0, 2), area };
}

export function parseRoute(hash: string): Route {
  const value = hash.replace(/^#/, '');
  const withYear = /^(\d{4})(?:\/(.*))?$/.exec(value);
  if (withYear) return { year: Number(withYear[1]), ...parsePlace(withYear[2] ?? '') };
  return { year: null, ...parsePlace(value) };
}

/** latestYear と同じ年は URL に書かない(最新年の URL を短く保つ) */
export function formatRoute(route: Route, latestYear: number): string {
  const place = route.area ?? route.prefecture ?? '';
  if (route.year === null || route.year === latestYear) return place === '' ? '' : `#${place}`;
  return place === '' ? `#${route.year}` : `#${route.year}/${place}`;
}

/** 使える年に丸める(未知の年・未指定は最新年) */
export function resolveYear(year: number | null, availableYears: readonly number[], latestYear: number): number {
  return year !== null && availableYears.includes(year) ? year : latestYear;
}
