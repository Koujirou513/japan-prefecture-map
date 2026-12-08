/**
 * data-raw/ の公的データから、アプリが読む静的 JSON を生成する。
 * - src/data/national.json              年ごとの全国・47都道府県の統計
 * - src/data/prefectures.geo.json       都道府県の境界(最新年)
 * - public/data/<年>/NN.json            年ごとの県内の市町村・政令市・区の統計
 * - public/data/geometry/NN-<年>.json   県内の境界。市区町村の構成が同じ年どうしで共有する
 */
import { execFile } from 'node:child_process';
import { mkdir, readFile, rm, writeFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { promisify } from 'node:util';
import ExcelJS from 'exceljs';
import type { CellValue } from 'exceljs';
import type {
  AreaFeature,
  AreaStats,
  DataSource,
  FeatureCollection,
  Geometry,
  NationalDataset,
  PrefectureGeometryFile,
  PrefectureStatsFile,
  YearDataset,
} from '../src/lib/types.ts';
import {
  isPrefectureAreaCode,
  normalizeAreaCode,
  parseAgeTable,
  parseAreaCsv,
  parsePopulationTable,
  PREFECTURE_COUNT,
  SourceFormatError,
  type AgeTable,
  type AreaRecord,
  type AreaTable,
  type Cell,
  type PopulationRecord,
  type PopulationTable,
  type Row,
} from './lib/parse.ts';
import {
  agesFile,
  areaFile,
  BOUNDARY_SOURCES,
  boundaryShapefile,
  LATEST_YEAR,
  populationFile,
  YEAR_SOURCES,
  type BoundarySource,
  type YearSource,
} from './sources.ts';

const root = fileURLToPath(new URL('../', import.meta.url));
const rawDir = `${root}data-raw/`;
const workDir = `${rawDir}work/`;
const srcDataDir = `${root}src/data/`;
const publicDataDir = `${root}public/data/`;
const geometryDir = `${publicDataDir}geometry/`;

/** 線を間引く間隔(m)。市区町村は県を拡大表示しても角張らない程度、都道府県は全国表示用 */
const MUNICIPALITY_SIMPLIFY_INTERVAL_M = 80;
const PREFECTURE_SIMPLIFY_INTERVAL_M = 600;

function reiwa(year: number): string {
  return `令和${year - 2018}年`;
}

function sourcesFor(source: YearSource, boundaryYears: readonly number[]): DataSource[] {
  const { year } = source;
  return [
    {
      title: `住民基本台帳に基づく人口、人口動態及び世帯数(${reiwa(year)}1月1日現在)`,
      publisher: '総務省',
      url: 'https://www.e-stat.go.jp/stat-search/files?toukei=00200241&tstat=000001039591',
      license: '公共データ利用規約(第1.0版)',
      note: `「住民基本台帳に基づく人口、人口動態及び世帯数」(総務省)を加工して作成。人口・世帯数・年齢は${year}年1月1日現在、増減率は${year - 1}年1月1日〜12月31日。年齢は5歳階級を10歳階級に合算`,
    },
    {
      title: `全国都道府県市区町村別面積調(${reiwa(year)}1月1日時点)`,
      publisher: '国土地理院',
      url: 'https://www.gsi.go.jp/KOKUJYOHO/OLD-MENCHO-title.htm',
      license: '公共データ利用規約(第1.0版)',
      note: '「全国都道府県市区町村別面積調」(国土地理院)を加工して作成。人口密度は人口÷面積で本アプリが算出',
    },
    {
      title: `国土数値情報(行政区域データ)${boundaryYears.map((boundaryYear) => `${boundaryYear}年`).join('・')}1月1日時点`,
      publisher: '国土交通省',
      url: 'https://nlftp.mlit.go.jp/ksj/gml/datalist/KsjTmplt-N03-2026.html',
      license: 'CC BY 4.0',
      note: '「国土数値情報(行政区域データ)」(国土交通省)を加工して作成。形状を簡略化し、都道府県は市区町村を統合して作成。市区町村の構成が変わっていない県は最新年の境界を使用',
    },
  ];
}

function toCell(value: CellValue): Cell {
  if (value === null || value === undefined) return null;
  if (typeof value === 'string' || typeof value === 'number') return value;
  if (typeof value === 'object' && 'result' in value) return toCell(value.result as CellValue);
  if (typeof value === 'object' && 'richText' in value) {
    return value.richText.map((part) => part.text).join('');
  }
  return String(value);
}

async function readSheetRows(fileName: string): Promise<Row[]> {
  const workbook = new ExcelJS.Workbook();
  await workbook.xlsx.readFile(rawDir + fileName);
  const sheet = workbook.worksheets[0];
  if (!sheet) throw new SourceFormatError(`${fileName}: no worksheet`);
  const rows: Row[] = [];
  sheet.eachRow({ includeEmpty: true }, (row, rowNumber) => {
    const cells: Cell[] = [];
    row.eachCell({ includeEmpty: true }, (cell, columnNumber) => {
      cells[columnNumber - 1] = toCell(cell.value);
    });
    rows[rowNumber - 1] = cells;
  });
  return Array.from(rows, (row) => row ?? []);
}

/** 面積調 CSV は年によって UTF-8 と Shift_JIS がある */
async function readTextFile(fileName: string): Promise<string> {
  const bytes = await readFile(rawDir + fileName);
  try {
    return new TextDecoder('utf-8', { fatal: true }).decode(bytes);
  } catch {
    return new TextDecoder('shift_jis').decode(bytes);
  }
}

/**
 * mapshaper で境界を簡略化し、次の GeoJSON を作る。
 * - wards.geojson: 最小単位(市町村・東京23区・政令市の区)
 * - units.geojson: 市町村単位(政令市の区を市にまとめる)。unit 属性は市町村コード、政令市は "県名/市名"
 * - prefectures.geojson: 都道府県単位(最新年だけ使う)
 */
async function simplifyBoundaries(source: BoundarySource): Promise<string> {
  const outDir = `${workDir}${source.year}/`;
  await mkdir(outDir, { recursive: true });
  const args = [
    '-i', rawDir + boundaryShapefile(source), ...(source.encoding ? [`encoding=${source.encoding}`] : []),
    // 所属未定地などコードのない区域は除く
    '-filter', 'N03_007 != null && N03_007 != ""',
    '-dissolve', 'N03_007', 'copy-fields=N03_001,N03_003,N03_004,N03_005',
    // 政令市名。2024年以降の版は N03_005 に区名・N03_004 に市名、それより前の版は N03_003 に市名・N03_004 に「市名+区名」
    '-each', 'city = N03_005 ? N03_004 : (/市$/.test(N03_003 || "") ? N03_003 : "")',
    '-simplify', `interval=${MUNICIPALITY_SIMPLIFY_INTERVAL_M}`, 'keep-shapes',
    '-each', 'pref=N03_007.slice(0,2)',
    '-o', `${outDir}wards.geojson`, 'format=geojson', 'precision=0.0001',
    // 政令市の区は市ごとにまとめる。区のコードからは市のコードを計算できないので名前で束ねる
    '-each', 'unit = city ? N03_001 + "/" + city : N03_007',
    '-dissolve', 'unit', 'copy-fields=N03_001,N03_003,N03_004,pref',
    '-o', `${outDir}units.geojson`, 'format=geojson', 'precision=0.0001',
    '-dissolve', 'pref',
    '-simplify', `interval=${PREFECTURE_SIMPLIFY_INTERVAL_M}`, 'keep-shapes',
    '-o', `${outDir}prefectures.geojson`, 'format=geojson', 'precision=0.001',
  ];
  const mapshaper = `${root}node_modules/.bin/mapshaper`;
  await promisify(execFile)(mapshaper, args, {
    env: { ...process.env, NODE_OPTIONS: '--max-old-space-size=8192' },
    maxBuffer: 1024 * 1024 * 16,
  });
  return outDir;
}

interface RawFeature {
  readonly properties: Record<string, unknown>;
  readonly geometry: Geometry | null;
}

async function readFeatures(path: string): Promise<RawFeature[]> {
  const parsed = JSON.parse(await readFile(path, 'utf8')) as { features: RawFeature[] };
  return parsed.features;
}

function requireGeometry(feature: RawFeature, code: string): Geometry {
  if (feature.geometry === null) throw new SourceFormatError(`Geometry missing for ${code}`);
  return feature.geometry;
}

function byCode<T extends { code: string }>(a: T, b: T): number {
  return a.code.localeCompare(b.code);
}

function featuresByCode(features: AreaFeature[]): FeatureCollection {
  return { type: 'FeatureCollection', features: features.sort((a, b) => a.properties.code.localeCompare(b.properties.code)) };
}

function prefectureCodeOf(prefecture: number): string {
  return `${String(prefecture).padStart(2, '0')}000`;
}

/** 郡・島しょの小計行は団体ではないので地図と突き合わせない */
function isSubtotalRow(record: PopulationRecord): boolean {
  return /(郡|島しょ)$/.test(record.municipalityName ?? '');
}

/** 県内の団体(市町村・政令市・区)のコード。境界の構成が同じかを比べるのに使う */
function municipalCodesOf(population: PopulationTable, prefix: string): string[] {
  return [...population.areas.values()]
    .filter((record) => record.code.startsWith(prefix) && !isPrefectureAreaCode(record.code) && !isSubtotalRow(record))
    .map((record) => record.code)
    .sort();
}

/** 住民基本台帳から「県名・市名」で政令市の行を探す */
function findCityCode(population: PopulationTable, prefectureName: string, cityName: string): string {
  const matches = [...population.areas.values()].filter(
    (record) => record.prefectureName === prefectureName && record.municipalityName === cityName,
  );
  if (matches.length !== 1) {
    throw new SourceFormatError(`Designated city ${prefectureName}${cityName}: found ${matches.length} population rows`);
  }
  return matches[0]!.code;
}

function nameFromFeature(feature: RawFeature): string {
  return ['N03_003', 'N03_004', 'N03_005']
    .map((key) => String(feature.properties[key] ?? ''))
    .filter((part, index, parts) => part !== '' && part !== parts[index - 1])
    .join('');
}

/** ある年の境界から作った、県1つ分の地図 */
interface PrefectureLayout {
  readonly boundaryYear: number;
  readonly fileName: string;
  readonly geometry: PrefectureGeometryFile;
  /** 地図にある団体コード(市町村・政令市・区) */
  readonly codes: readonly string[];
}

/**
 * 境界の年の地物を県ごとにまとめる。政令市のコードは名前で引くので、同じ年の住民基本台帳を使う。
 */
async function buildLayouts(
  boundary: BoundarySource,
  population: PopulationTable,
  prefectureNames: ReadonlyMap<string, string>,
): Promise<{ layouts: Map<string, PrefectureLayout>; excluded: string[] }> {
  const boundaryYear = boundary.year;
  const outDir = await simplifyBoundaries(boundary);
  const wardFeatures = await readFeatures(`${outDir}wards.geojson`);
  const unitFeatures = await readFeatures(`${outDir}units.geojson`);
  const layouts = new Map<string, PrefectureLayout>();
  const excluded: string[] = [];

  for (const [prefix, prefectureName] of prefectureNames) {
    const units: AreaFeature[] = [];
    const cities: { code: string; geometry: FeatureCollection }[] = [];
    const codes: string[] = [];
    for (const feature of unitFeatures) {
      if (String(feature.properties['pref']) !== prefix) continue;
      const unit = String(feature.properties['unit']);
      if (unit.includes('/')) {
        const cityName = unit.split('/')[1]!;
        const cityCode = findCityCode(population, prefectureName, cityName);
        units.push({ type: 'Feature', properties: { code: cityCode, name: cityName }, geometry: requireGeometry(feature, cityCode) });
        codes.push(cityCode);
        const wards: AreaFeature[] = [];
        for (const wardFeature of wardFeatures) {
          if (wardFeature.properties['N03_001'] !== prefectureName || wardFeature.properties['city'] !== cityName) continue;
          const wardCode = normalizeAreaCode(wardFeature.properties['N03_007'] as Cell);
          if (wardCode === null) throw new SourceFormatError(`Bad ward code in ${cityName}`);
          wards.push({
            type: 'Feature',
            properties: { code: wardCode, name: nameFromFeature(wardFeature) },
            geometry: requireGeometry(wardFeature, wardCode),
          });
          codes.push(wardCode);
        }
        if (wards.length === 0) throw new SourceFormatError(`No wards found for ${prefectureName}${cityName}`);
        cities.push({ code: cityCode, geometry: featuresByCode(wards) });
        continue;
      }
      const code = normalizeAreaCode(unit);
      if (code === null) throw new SourceFormatError(`Bad municipality code ${unit}`);
      // 所属未定地は都道府県コード(古い版では市のコード)を持つ。市区町村ではないので県の地図にだけ含める
      if (isPrefectureAreaCode(code) || feature.properties['N03_004'] === '所属未定地') {
        excluded.push(`${boundaryYear} ${code} ${String(feature.properties['N03_004'] ?? '')}`);
        continue;
      }
      units.push({ type: 'Feature', properties: { code, name: nameFromFeature(feature) }, geometry: requireGeometry(feature, code) });
      codes.push(code);
    }
    layouts.set(prefix, {
      boundaryYear,
      fileName: `${prefix}-${boundaryYear}.json`,
      geometry: { units: featuresByCode(units), cities: cities.sort(byCode) },
      codes: codes.sort(),
    });
  }
  return { layouts, excluded };
}

interface YearTables {
  readonly source: YearSource;
  readonly population: PopulationTable;
  readonly ages: AgeTable;
  readonly area: AreaTable;
}

async function readYearTables(source: YearSource): Promise<YearTables> {
  return {
    source,
    population: parsePopulationTable(await readSheetRows(populationFile(source.year))),
    ages: parseAgeTable(await readSheetRows(agesFile(source.year))),
    area: parseAreaCsv(await readTextFile(areaFile(source.areaCsv)), source.areaColumn),
  };
}

function toAreaStats(
  tables: YearTables,
  code: string,
  name: string,
  population: PopulationRecord,
  area: AreaRecord | undefined,
): AreaStats {
  const ages5 = code === '00000' ? tables.ages.national : tables.ages.areas.get(code);
  if (ages5 === undefined) throw new SourceFormatError(`${tables.source.year}: age data missing for ${code}`);
  return {
    code,
    name,
    population: population.total,
    male: population.male,
    female: population.female,
    households: population.households,
    ages5,
    growthRatePercent: population.growthRatePercent,
    naturalRatePercent: population.naturalRatePercent,
    socialRatePercent: population.socialRatePercent,
    areaKm2: area?.areaKm2 ?? null,
    areaIsReferenceValue: area?.isReferenceValue ?? false,
  };
}

function statsFor(tables: YearTables, code: string): AreaStats {
  const record = tables.population.areas.get(code);
  if (!record) throw new SourceFormatError(`${tables.source.year}: population missing for ${code}`);
  const name = isPrefectureAreaCode(code) ? record.prefectureName : (record.municipalityName ?? code);
  return toAreaStats(tables, code, name, record, tables.area.areas.get(code));
}

// ---- 実行 ----

const yearTables: YearTables[] = [];
for (const source of YEAR_SOURCES) {
  console.log(`reading ${source.year} tables…`);
  yearTables.push(await readYearTables(source));
}
const tablesByYear = new Map(yearTables.map((tables) => [tables.source.year, tables]));
const latestTables = tablesByYear.get(LATEST_YEAR);
if (!latestTables) throw new SourceFormatError(`Latest year ${LATEST_YEAR} is not in YEAR_SOURCES`);

const prefectureNames = new Map<string, string>();
for (let prefecture = 1; prefecture <= PREFECTURE_COUNT; prefecture += 1) {
  const code = prefectureCodeOf(prefecture);
  prefectureNames.set(code.slice(0, 2), statsFor(latestTables, code).name);
}

// 境界の年ごとに県の地図を作る。新しい年から順に、構成が同じ年の地図として優先して使う
const layoutsByYear = new Map<number, Map<string, PrefectureLayout>>();
const excluded: string[] = [];
for (const boundary of [...BOUNDARY_SOURCES].sort((a, b) => b.year - a.year)) {
  const tables = tablesByYear.get(boundary.year);
  if (!tables) throw new SourceFormatError(`Boundary year ${boundary.year} needs population data of the same year`);
  console.log(`simplifying ${boundary.year} boundaries with mapshaper…`);
  const built = await buildLayouts(boundary, tables.population, prefectureNames);
  layoutsByYear.set(boundary.year, built.layouts);
  excluded.push(...built.excluded);
}

const prefectureFeatures: AreaFeature[] = (await readFeatures(`${workDir}${LATEST_YEAR}/prefectures.geojson`))
  .map((feature): AreaFeature => {
    const code = `${String(feature.properties['pref'])}000`;
    const name = prefectureNames.get(code.slice(0, 2));
    if (!name || !isPrefectureAreaCode(code)) throw new SourceFormatError(`Unknown prefecture feature ${code}`);
    return { type: 'Feature', properties: { code, name }, geometry: requireGeometry(feature, code) };
  })
  .sort((a, b) => a.properties.code.localeCompare(b.properties.code));
if (prefectureFeatures.length !== PREFECTURE_COUNT) {
  throw new SourceFormatError(`Expected ${PREFECTURE_COUNT} prefecture shapes, got ${prefectureFeatures.length}`);
}

await rm(publicDataDir, { recursive: true, force: true });
await mkdir(geometryDir, { recursive: true });

const writtenLayouts = new Set<string>();
const missingBoundaries: string[] = [];
const years: YearDataset[] = [];

for (const tables of yearTables) {
  const { year } = tables.source;
  const yearDir = `${publicDataDir}${year}/`;
  await mkdir(yearDir, { recursive: true });
  const usedBoundaryYears = new Set<number>();

  const prefectures: AreaStats[] = [];
  for (const [prefix] of prefectureNames) {
    prefectures.push(statsFor(tables, `${prefix}000`));
    const expected = municipalCodesOf(tables.population, prefix).join(',');
    // 新しい境界から順に、市区町村の構成が一致するものを使う(年をまたいで同じ境界ファイルを共有する)
    const layout = [...layoutsByYear.values()]
      .map((layouts) => layouts.get(prefix))
      .find((candidate) => candidate !== undefined && candidate.codes.join(',') === expected);
    if (!layout) {
      missingBoundaries.push(`${year} ${prefectureNames.get(prefix)}`);
      continue;
    }
    usedBoundaryYears.add(layout.boundaryYear);
    if (!writtenLayouts.has(layout.fileName)) {
      await writeFile(geometryDir + layout.fileName, JSON.stringify(layout.geometry));
      writtenLayouts.add(layout.fileName);
    }
    const file: PrefectureStatsFile = {
      prefectureCode: `${prefix}000`,
      geometryFile: layout.fileName,
      municipalities: layout.geometry.units.features.map((feature) => statsFor(tables, feature.properties.code)),
      cities: layout.geometry.cities.map((city) => ({
        code: city.code,
        name: statsFor(tables, city.code).name,
        wards: city.geometry.features.map((feature) => statsFor(tables, feature.properties.code)),
      })),
    };
    await writeFile(`${yearDir}${prefix}.json`, JSON.stringify(file));
  }

  years.push({
    year,
    meta: {
      populationAsOf: `${year}-01-01`,
      changePeriod: `${year - 1}年1月1日〜12月31日`,
      areaAsOf: `${year}-01-01`,
      sources: sourcesFor(tables.source, [...usedBoundaryYears].sort()),
    },
    national: toAreaStats(tables, '00000', '全国', tables.population.national, {
      areaKm2: tables.area.nationalKm2,
      isReferenceValue: false,
    }),
    prefectures,
  });
}

if (missingBoundaries.length > 0) {
  throw new SourceFormatError(
    `市区町村の構成が一致する境界がありません。scripts/sources.ts の BOUNDARY_SOURCES にその年を足して data:fetch してください: ${missingBoundaries.join(', ')}`,
  );
}

const dataset: NationalDataset = { latestYear: LATEST_YEAR, years };
const prefectureGeometry: FeatureCollection = { type: 'FeatureCollection', features: prefectureFeatures };
await mkdir(srcDataDir, { recursive: true });
await writeFile(`${srcDataDir}national.json`, JSON.stringify(dataset) + '\n');
await writeFile(`${srcDataDir}prefectures.geo.json`, JSON.stringify(prefectureGeometry) + '\n');

console.log(`years: ${years.map((entry) => entry.year).join(', ')}`);
console.log(`boundary files: ${[...writtenLayouts].sort().join(', ')}`);
console.log(`excluded non-municipal shapes: ${excluded.join(', ')}`);
