import { agingRate, childRate, toTenYearBands, type AgeBand } from './ages.ts';
import {
  formatArea,
  formatDensity,
  formatHouseholds,
  formatPeople,
  formatPercent,
  formatPersonsPerHousehold,
  formatSignedPercent,
} from './format.ts';
import type { AreaStats } from './types.ts';

/** 人口密度(人/km²)。面積がない、または住民がいない地域(北方領土の村など)は null */
export function populationDensity(stats: AreaStats): number | null {
  if (stats.population === 0 || stats.areaKm2 === null || !(stats.areaKm2 > 0)) return null;
  return stats.population / stats.areaKm2;
}

/** 人口がいない地域(北方領土の村など)では割合を出せないので null */
function shareOf(stats: AreaStats, rate: (ages5: readonly number[]) => number): number | null {
  return stats.population > 0 ? rate(stats.ages5) : null;
}

export function personsPerHousehold(stats: AreaStats): number | null {
  return stats.households > 0 ? stats.population / stats.households : null;
}

export type MetricId =
  | 'population'
  | 'density'
  | 'aging'
  | 'children'
  | 'growth'
  | 'natural'
  | 'social'
  | 'male'
  | 'female'
  | 'households'
  | 'householdSize'
  | 'area';

/** データパネルで ON/OFF できる表示項目のまとまり */
export type SectionId =
  | 'population'
  | 'density'
  | 'ages'
  | 'change'
  | 'sex'
  | 'households'
  | 'area'
  | 'comparison'
  | 'ranking';

export interface Metric {
  readonly id: MetricId;
  readonly label: string;
  /** 指標の意味。凡例と「指標の説明」に表示する */
  readonly description: string;
  readonly section: SectionId;
  /** 地図の色分けに使えるか */
  readonly mappable: boolean;
  readonly valueOf: (stats: AreaStats) => number | null;
  readonly format: (value: number) => string;
}

export const METRICS: readonly Metric[] = [
  { id: 'population', label: '総人口', description: '住民基本台帳に登録されている人の数(日本人と外国人の合計)。選んだ年の1月1日現在。', section: 'population', mappable: true, valueOf: (s) => s.population, format: formatPeople },
  { id: 'density', label: '人口密度', description: '1km²あたりに住む人の数(総人口 ÷ 面積)。高いほど人が密集して住んでいる。', section: 'density', mappable: true, valueOf: populationDensity, format: formatDensity },
  { id: 'aging', label: '高齢化率(65歳以上)', description: '総人口のうち65歳以上の人の割合。高いほど高齢者が多い。', section: 'ages', mappable: true, valueOf: (s) => shareOf(s, agingRate), format: formatPercent },
  { id: 'children', label: '年少人口割合(15歳未満)', description: '総人口のうち15歳未満の子どもの割合。高いほど子どもが多い。', section: 'ages', mappable: true, valueOf: (s) => shareOf(s, childRate), format: formatPercent },
  { id: 'growth', label: '人口増減率', description: '選んだ年の前年1年間で人口が何%増えたか(マイナスは減少)。前年1月1日の人口に対する割合で、おおむね自然増減率と社会増減率の合計になる。', section: 'change', mappable: true, valueOf: (s) => (s.population > 0 ? s.growthRatePercent : null), format: formatSignedPercent },
  { id: 'natural', label: '自然増減率', description: '生まれた人の数から亡くなった人の数を引いた増減の割合(前年1年間)。マイナスは亡くなった人のほうが多いことを表す。', section: 'change', mappable: true, valueOf: (s) => (s.population > 0 ? s.naturalRatePercent : null), format: formatSignedPercent },
  { id: 'social', label: '社会増減率', description: '引っ越してきた人(転入)から出ていった人(転出)を引いた増減の割合(前年1年間)。プラスは人が流入している、マイナスは流出していることを表す。', section: 'change', mappable: true, valueOf: (s) => (s.population > 0 ? s.socialRatePercent : null), format: formatSignedPercent },
  { id: 'male', label: '男性', description: '男性の人数。性別が記録されていない外国人住民がいるため、男女の合計が総人口と一致しない場合がある。', section: 'sex', mappable: false, valueOf: (s) => s.male, format: formatPeople },
  { id: 'female', label: '女性', description: '女性の人数。性別が記録されていない外国人住民がいるため、男女の合計が総人口と一致しない場合がある。', section: 'sex', mappable: false, valueOf: (s) => s.female, format: formatPeople },
  { id: 'households', label: '世帯数', description: '住民票上の世帯の数。', section: 'households', mappable: false, valueOf: (s) => s.households, format: formatHouseholds },
  { id: 'householdSize', label: '1世帯あたり人員', description: '1世帯に平均何人住んでいるか(総人口 ÷ 世帯数)。小さいほど一人暮らしや少人数の世帯が多い。', section: 'households', mappable: true, valueOf: personsPerHousehold, format: formatPersonsPerHousehold },
  { id: 'area', label: '面積', description: '国土地理院が公表する、選んだ年の1月1日時点の面積。', section: 'area', mappable: false, valueOf: (s) => s.areaKm2, format: formatArea },
];

export const MAPPABLE_METRICS: readonly Metric[] = METRICS.filter((metric) => metric.mappable);

export const SECTIONS: readonly { readonly id: SectionId; readonly label: string }[] = [
  { id: 'population', label: '総人口' },
  { id: 'density', label: '人口密度' },
  { id: 'ages', label: '年齢構成' },
  { id: 'change', label: '人口増減' },
  { id: 'sex', label: '男女別' },
  { id: 'households', label: '世帯' },
  { id: 'area', label: '面積' },
  { id: 'comparison', label: '比較・順位' },
  { id: 'ranking', label: 'ランキング' },
];

export function findMetric(id: string): Metric {
  const metric = METRICS.find((candidate) => candidate.id === id);
  if (!metric) throw new RangeError(`Unknown metric: ${id}`);
  return metric;
}

/**
 * 値の大きい順の順位(同値は同順位、1,2,2,4 方式)。値のない要素は順位なし
 */
export function rankBy<T>(
  items: readonly T[],
  valueOf: (item: T) => number | null,
  keyOf: (item: T) => string,
): Map<string, number> {
  const valued = items
    .map((item) => ({ key: keyOf(item), value: valueOf(item) }))
    .filter((entry): entry is { key: string; value: number } => entry.value !== null)
    .sort((a, b) => b.value - a.value);
  const ranks = new Map<string, number>();
  valued.forEach((entry, index) => {
    const previous = valued[index - 1];
    const rank =
      previous !== undefined && previous.value === entry.value
        ? (ranks.get(previous.key) ?? index + 1)
        : index + 1;
    ranks.set(entry.key, rank);
  });
  return ranks;
}

export interface SummaryItem {
  readonly metricId: MetricId;
  readonly section: SectionId;
  readonly label: string;
  readonly description: string;
  readonly value: string;
  /** 比較対象(全国 or 都道府県)の値 */
  readonly parentValue: string;
  readonly rank: number | null;
}

export interface AreaSummary {
  readonly code: string;
  readonly name: string;
  readonly items: readonly SummaryItem[];
  readonly ageBands: readonly AgeBand[];
  readonly areaIsReferenceValue: boolean;
  readonly parentName: string;
  /** 順位の母数(比較対象の団体数) */
  readonly peerCount: number;
}

const MISSING = '—';

/**
 * データパネル用の表示データを作る。
 * @param peers 順位を付ける集団(全国ビューなら47都道府県、県ビューなら県内の市区町村)
 * @param parent 比較対象(全国 or 都道府県)
 */
export function buildAreaSummary(
  target: AreaStats,
  peers: readonly AreaStats[],
  parent: AreaStats,
): AreaSummary {
  const items = METRICS.map((metric): SummaryItem => {
    const value = metric.valueOf(target);
    const parentValue = metric.valueOf(parent);
    const ranks = rankBy(peers, metric.valueOf, (peer) => peer.code);
    return {
      metricId: metric.id,
      section: metric.section,
      label: metric.label,
      description: metric.description,
      value: value === null ? MISSING : metric.format(value),
      parentValue: parentValue === null ? MISSING : metric.format(parentValue),
      rank: ranks.get(target.code) ?? null,
    };
  });
  return {
    code: target.code,
    name: target.name,
    items,
    ageBands: toTenYearBands(target.ages5),
    areaIsReferenceValue: target.areaIsReferenceValue,
    parentName: parent.name,
    peerCount: peers.length,
  };
}

export interface RankingEntry {
  readonly code: string;
  readonly name: string;
  /** 値がない地域は null(一覧の最後に並べる) */
  readonly rank: number | null;
  readonly value: string;
  /** 棒グラフの長さ(0–1)。最小値〜最大値の範囲での位置 */
  readonly barRatio: number;
}

export type RankingOrder = 'descending' | 'ascending';

/**
 * 指標の値で地域を並べたランキング。順位は常に「値の大きい順」で付け、order は並び順だけを変える。
 * 値のない地域は並び順にかかわらず最後に置く。
 */
export function buildRanking(
  units: readonly AreaStats[],
  metric: Metric,
  order: RankingOrder = 'descending',
): RankingEntry[] {
  const ranks = rankBy(units, metric.valueOf, (unit) => unit.code);
  const valued = units
    .map((unit) => ({ unit, value: metric.valueOf(unit) }))
    .filter((entry): entry is { unit: AreaStats; value: number } => entry.value !== null);
  const missing = units.filter((unit) => metric.valueOf(unit) === null);
  const values = valued.map((entry) => entry.value);
  const min = Math.min(0, ...values);
  const max = Math.max(0, ...values);
  const span = max - min;
  valued.sort((a, b) =>
    order === 'descending' ? b.value - a.value : a.value - b.value,
  );
  return [
    ...valued.map(({ unit, value }) => ({
      code: unit.code,
      name: unit.name,
      rank: ranks.get(unit.code) ?? null,
      value: metric.format(value),
      barRatio: span === 0 ? 0 : (value - min) / span,
    })),
    ...missing.map((unit) => ({ code: unit.code, name: unit.name, rank: null, value: MISSING, barRatio: 0 })),
  ];
}
