export interface RawSource {
  /** data-raw/ 以下の保存先 */
  readonly fileName: string;
  readonly url: string;
  /** zip の場合、展開するファイル */
  readonly extract?: readonly string[];
}

/** 1年分(各年1月1日現在)の住民基本台帳データと、それに合わせる面積 */
export interface YearSource {
  readonly year: number;
  /** e-Stat の statInfId(【総計】市区町村別人口、人口動態及び世帯数) */
  readonly populationId: string;
  /** e-Stat の statInfId(【総計】市区町村別年齢階級別人口) */
  readonly agesId: string;
  readonly areaCsv: AreaCsvKey;
  /** 面積調 CSV のうち、住民基本台帳の基準日に合わせて使う列 */
  readonly areaColumn: string;
}

/**
 * 2021年以降は毎年 xlsx で公開されている(2020年以前は xls)。
 * 2015年以降は同じ条件(1月1日現在・外国人を含む・前年1年間の増減)だが、xls を読む道具を入れていないので 2021年から。
 */
export const YEAR_SOURCES: readonly YearSource[] = [
  { year: 2021, populationId: '000040306659', agesId: '000040306661', areaCsv: 'R1_R5', areaColumn: '令和3年1月1日(k㎡)' },
  { year: 2022, populationId: '000032224636', agesId: '000032224637', areaCsv: 'R1_R5', areaColumn: '令和4年1月1日(k㎡)' },
  { year: 2023, populationId: '000040306647', agesId: '000040306648', areaCsv: 'R1_R5', areaColumn: '令和5年1月1日(k㎡)' },
  { year: 2024, populationId: '000040306672', agesId: '000040306674', areaCsv: 'R8_07', areaColumn: '令和6年1月1日(k㎡)' },
  { year: 2025, populationId: '000040306653', agesId: '000040306654', areaCsv: 'R8_07', areaColumn: '令和7年1月1日(k㎡)' },
  { year: 2026, populationId: '000040479049', agesId: '000040479050', areaCsv: 'R8_07', areaColumn: '令和8年1月1日(k㎡)' },
];

export const LATEST_YEAR = 2026;

const AREA_CSV_FILES = {
  /** 令和元年〜令和5年 */
  R1_R5: 'R1_R5_mencho.csv',
  /** 令和6年4月以降(浜松市の区再編以降。令和6年1月1日の列も含む) */
  R8_07: 'R8_07_mencho.csv',
} as const;
export type AreaCsvKey = keyof typeof AREA_CSV_FILES;

export function populationFile(year: number): string {
  return `juki-${year}-population.xlsx`;
}

export function agesFile(year: number): string {
  return `juki-${year}-ages.xlsx`;
}

export function areaFile(key: AreaCsvKey): string {
  return `gsi-mencho-${key}.csv`;
}

/** 国土数値情報(行政区域)の1年分。zip の中のファイル名と文字コードは年によって違う */
export interface BoundarySource {
  readonly year: number;
  /** zip 内のシェープファイルの拡張子を除いた名前 */
  readonly baseName: string;
  /** .cpg がない年は属性の文字コードを mapshaper に渡す */
  readonly encoding?: string;
}

/**
 * 境界は年ごとの国土数値情報を使う。ただし県内の市区町村の構成(コードの集合)が最新年と同じ年は
 * 最新年の境界を使い回すので、構成が変わった年の分だけあればよい(build-data が足りない年を知らせる)。
 * 2023年は浜松市の区再編(2024年1月1日)前の静岡県(2021〜2023年)のため。
 */
export const BOUNDARY_SOURCES: readonly BoundarySource[] = [
  { year: 2023, baseName: 'N03-23_230101', encoding: 'shift_jis' },
  { year: 2026, baseName: 'N03-20260101' },
];

export function boundaryShapefile(source: BoundarySource): string {
  return `n03/${source.baseName}.shp`;
}

function boundaryRawSource(source: BoundarySource): RawSource {
  const extensions = source.encoding ? ['shp', 'shx', 'dbf', 'prj'] : ['shp', 'shx', 'dbf', 'cpg', 'prj'];
  return {
    fileName: `n03/N03-${source.year}0101_GML.zip`,
    url: `https://nlftp.mlit.go.jp/ksj/gml/data/N03/N03-${source.year}/N03-${source.year}0101_GML.zip`,
    extract: extensions.map((extension) => `${source.baseName}.${extension}`),
  };
}

const E_STAT_DOWNLOAD = 'https://www.e-stat.go.jp/stat-search/file-download?fileKind=0&statInfId=';

export const RAW_SOURCES: readonly RawSource[] = [
  ...YEAR_SOURCES.flatMap((source) => [
    { fileName: populationFile(source.year), url: E_STAT_DOWNLOAD + source.populationId },
    { fileName: agesFile(source.year), url: E_STAT_DOWNLOAD + source.agesId },
  ]),
  ...Object.entries(AREA_CSV_FILES).map(([key, file]) => ({
    fileName: areaFile(key as AreaCsvKey),
    url: `https://www.gsi.go.jp/KOKUJYOHO/MENCHO/backnumber/${file}`,
  })),
  ...BOUNDARY_SOURCES.map(boundaryRawSource),
];
