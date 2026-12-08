/** 生成済み静的JSONの型。scripts/build-data.ts が生成する */

export interface AreaStats {
  /** 地方公共団体コード(5桁、都道府県は "13000" の形) */
  readonly code: string;
  readonly name: string;
  readonly population: number;
  readonly male: number;
  readonly female: number;
  readonly households: number;
  /** 5歳階級別人口(0–4歳 … 95–99歳、100歳以上の21階級)。年齢不詳は含まない */
  readonly ages5: readonly number[];
  /** 前年1年間の人口増減率(%)。前年に存在しなかった団体(再編後の区など)は null */
  readonly growthRatePercent: number | null;
  readonly naturalRatePercent: number | null;
  readonly socialRatePercent: number | null;
  /** 面積(km²)。面積調に該当がなければ null */
  readonly areaKm2: number | null;
  /** 面積が境界未定部を含む参考値か */
  readonly areaIsReferenceValue: boolean;
}

export interface DataSource {
  readonly title: string;
  readonly publisher: string;
  readonly url: string;
  readonly license: string;
  readonly note: string;
}

export interface DatasetMeta {
  /** 人口・世帯数・年齢の基準日(ISO 8601) */
  readonly populationAsOf: string;
  /** 増減率の対象期間 */
  readonly changePeriod: string;
  /** 面積・境界の基準日(ISO 8601) */
  readonly areaAsOf: string;
  readonly sources: readonly DataSource[];
}

/** 1年分(各年1月1日現在)の全国・都道府県の統計 */
export interface YearDataset {
  readonly year: number;
  readonly meta: DatasetMeta;
  readonly national: AreaStats;
  readonly prefectures: readonly AreaStats[];
}

/** src/data/national.json */
export interface NationalDataset {
  readonly latestYear: number;
  /** 古い年から順 */
  readonly years: readonly YearDataset[];
}

/** public/data/<年>/<2桁コード>.json: 1年分の県内の統計 */
export interface PrefectureStatsFile {
  readonly prefectureCode: string;
  /** public/data/geometry/ 以下の境界ファイル名(市区町村の構成が同じ年どうしで共有する) */
  readonly geometryFile: string;
  /** 市町村(東京23区を含む)ごとの統計。政令指定都市は市全体で1件 */
  readonly municipalities: readonly AreaStats[];
  readonly cities: readonly { readonly code: string; readonly name: string; readonly wards: readonly AreaStats[] }[];
}

/** public/data/geometry/<2桁コード>-<境界の年>.json */
export interface PrefectureGeometryFile {
  readonly units: FeatureCollection;
  /** 政令指定都市の区の境界 */
  readonly cities: readonly { readonly code: string; readonly geometry: FeatureCollection }[];
}

/** 統計と境界を合わせた、画面で使う県のデータ */
export interface PrefectureDetail {
  readonly prefectureCode: string;
  /** 市町村(東京23区を含む)ごとの統計。政令指定都市は市全体で1件 */
  readonly municipalities: readonly AreaStats[];
  readonly geometry: FeatureCollection;
  /** 県内の政令指定都市と、その区 */
  readonly cities: readonly DesignatedCity[];
}

export interface DesignatedCity {
  /** 市のコード(例: 横浜市 "14100") */
  readonly code: string;
  readonly name: string;
  readonly wards: readonly AreaStats[];
  readonly geometry: FeatureCollection;
}

export type LonLat = readonly [number, number];
export type Ring = readonly LonLat[];
export type Polygon = readonly Ring[];

export type Geometry =
  | { readonly type: 'Polygon'; readonly coordinates: Polygon }
  | { readonly type: 'MultiPolygon'; readonly coordinates: readonly Polygon[] };

export interface AreaFeature {
  readonly type: 'Feature';
  readonly properties: { readonly code: string; readonly name: string };
  readonly geometry: Geometry;
}

export interface FeatureCollection {
  readonly type: 'FeatureCollection';
  readonly features: readonly AreaFeature[];
}
