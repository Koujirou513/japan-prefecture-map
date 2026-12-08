/**
 * 公的統計の生データ(Excel の行配列・CSV テキスト)を型付きレコードに変換する純粋関数群。
 * I/O を持たないので小さなフィクスチャでテストできる。
 */

export type Cell = string | number | null | undefined;
export type Row = readonly Cell[];

export class SourceFormatError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'SourceFormatError';
  }
}

export const PREFECTURE_COUNT = 47;
/** 住民基本台帳の年齢階級: 0–4歳 … 95–99歳、100歳以上 */
export const FIVE_YEAR_BAND_COUNT = 21;

function cellText(value: Cell): string {
  return String(value ?? '').trim();
}

/** 統計表で「該当なし」を表す記号("***" は再編前後の区、"-" は皆増) */
function isMissingMark(value: Cell): boolean {
  const text = cellText(value);
  return text === '***' || text === '-' || text === '';
}

/** 区の再編などで名前に付く「(再編後)」は団体名ではないので外す */
function municipalityNameOf(value: Cell): string | null {
  const name = cellText(value).replace(/[（(]再編[前後][）)]$/, '');
  return name === '' || name === '-' ? null : name;
}

function requireNumber(value: Cell, context: string): number {
  if (typeof value === 'number' && Number.isFinite(value)) return value;
  const parsed = typeof value === 'string' && value.trim() !== '' ? Number(value) : Number.NaN;
  if (!Number.isFinite(parsed)) {
    throw new SourceFormatError(`Expected a number for ${context}, got ${JSON.stringify(value)}`);
  }
  return parsed;
}

/**
 * 地方公共団体コードを5桁の文字列に正規化する。
 * - 住民基本台帳: 検査数字付き6桁("011002")
 * - 面積調: 先頭0なしの4〜5桁("1100")
 * - 国土数値情報: 5桁("01100")
 */
export function normalizeAreaCode(value: Cell): string | null {
  const text = cellText(value);
  if (/^\d{6}$/.test(text)) return text.slice(0, 5);
  if (/^\d{4,5}$/.test(text)) return text.padStart(5, '0');
  return null;
}

export function isPrefectureAreaCode(areaCode: string): boolean {
  const prefecture = Number(areaCode.slice(0, 2));
  return /^\d{5}$/.test(areaCode) && areaCode.endsWith('000') && prefecture >= 1 && prefecture <= PREFECTURE_COUNT;
}

function findHeaderRow(rows: readonly Row[], marker: string): number {
  const index = rows.findIndex((row) => row.some((cell) => cellText(cell) === marker));
  if (index === -1) throw new SourceFormatError(`Header row containing "${marker}" not found`);
  return index;
}

function requireColumn(header: Row, label: string): number {
  const index = header.findIndex((cell) => cellText(cell) === label);
  if (index === -1) throw new SourceFormatError(`Column "${label}" not found`);
  return index;
}

function assertAllPrefectures(records: ReadonlyMap<string, unknown>, tableName: string): void {
  const missing: number[] = [];
  for (let prefecture = 1; prefecture <= PREFECTURE_COUNT; prefecture += 1) {
    if (!records.has(`${String(prefecture).padStart(2, '0')}000`)) missing.push(prefecture);
  }
  if (missing.length > 0) {
    throw new SourceFormatError(`${tableName}: missing prefectures ${missing.join(', ')}`);
  }
}

/** 住民基本台帳の団体コード列を読む。全国(合計)の行は "00000" */
function readJukiCode(row: Row, codeColumn: number, prefectureColumn: number): string | null {
  const rawCode = cellText(row[codeColumn]);
  if (rawCode === '-' && cellText(row[prefectureColumn]) === '合計') return '00000';
  return normalizeAreaCode(rawCode);
}

export interface PopulationRecord {
  readonly code: string;
  readonly prefectureName: string;
  /** 市区町村名。都道府県・全国の行は null */
  readonly municipalityName: string | null;
  readonly male: number;
  readonly female: number;
  readonly total: number;
  readonly households: number;
  /** 前年1年間の人口増減率(%)。前年に存在しなかった団体(再編後の区など)は null */
  readonly growthRatePercent: number | null;
  readonly naturalRatePercent: number | null;
  readonly socialRatePercent: number | null;
}

export interface PopulationTable {
  readonly national: PopulationRecord;
  /** 5桁コード → レコード(都道府県・市区町村・政令市・区を含む) */
  readonly areas: Map<string, PopulationRecord>;
}

/**
 * 住民基本台帳「人口・世帯数、人口動態(市区町村別)」を読む。
 * 見出しが複数行に分かれているので、列は「大項目」行と「項目」行の組で探す。
 */
export function parsePopulationTable(rows: readonly Row[]): PopulationTable {
  const unitRowIndex = findHeaderRow(rows, '団体コード');
  const unitRow = rows[unitRowIndex] ?? [];
  const itemRow = rows[unitRowIndex - 1] ?? [];
  const groupRow = rows[unitRowIndex - 2] ?? [];
  const codeColumn = requireColumn(unitRow, '団体コード');
  const prefectureColumn = requireColumn(unitRow, '都道府県名');
  const municipalityColumn = requireColumn(unitRow, '市区町村名');

  const columnFor = (group: string, item: string): number => {
    const index = itemRow.findIndex(
      (cell, i) => cellText(cell) === item && cellText(groupRow[i]) === group,
    );
    if (index === -1) throw new SourceFormatError(`Population table: column ${group}/${item} not found`);
    return index;
  };
  const columns = {
    male: columnFor('人口', '男'),
    female: columnFor('人口', '女'),
    total: columnFor('人口', '計'),
    households: columnFor('世帯数', '世帯数'),
    growthRatePercent: columnFor('増減率', '増減率'),
    naturalRatePercent: columnFor('自然増減率', '自然増減率'),
    socialRatePercent: columnFor('社会増減率', '社会増減率'),
  };

  let national: PopulationRecord | null = null;
  const areas = new Map<string, PopulationRecord>();
  for (const row of rows.slice(unitRowIndex + 1)) {
    const code = readJukiCode(row, codeColumn, prefectureColumn);
    if (code === null) continue;
    // 基準日に存在しない団体(再編前の区)は人口が "***" になっている
    if (isMissingMark(row[columns.total])) continue;
    const read = (key: keyof typeof columns): number =>
      requireNumber(row[columns[key]], `population ${code} ${key}`);
    const readRate = (key: keyof typeof columns): number | null =>
      isMissingMark(row[columns[key]]) ? null : read(key);
    const record: PopulationRecord = {
      code,
      prefectureName: cellText(row[prefectureColumn]),
      municipalityName: municipalityNameOf(row[municipalityColumn]),
      male: read('male'),
      female: read('female'),
      total: read('total'),
      households: read('households'),
      growthRatePercent: readRate('growthRatePercent'),
      naturalRatePercent: readRate('naturalRatePercent'),
      socialRatePercent: readRate('socialRatePercent'),
    };
    if (code === '00000') {
      national = record;
    } else {
      areas.set(code, record);
    }
  }
  if (national === null) throw new SourceFormatError('Population table: national row not found');
  assertAllPrefectures(areas, 'Population table');
  return { national, areas };
}

export interface AgeTable {
  readonly national: readonly number[];
  /** 5桁コード → 5歳階級別人口(男女計、21階級) */
  readonly areas: Map<string, readonly number[]>;
}

/** 住民基本台帳「年齢階級別人口(市区町村別)」から男女計の行を読む */
export function parseAgeTable(rows: readonly Row[]): AgeTable {
  const unitRowIndex = findHeaderRow(rows, '団体コード');
  const unitRow = rows[unitRowIndex] ?? [];
  const bandRow = rows[unitRowIndex - 1] ?? [];
  const codeColumn = requireColumn(unitRow, '団体コード');
  const prefectureColumn = requireColumn(unitRow, '都道府県名');
  const sexColumn = requireColumn(unitRow, '性別');
  const totalColumn = requireColumn(bandRow, '総数');
  const firstBandColumn = requireColumn(bandRow, '0歳～4歳');
  const lastBandColumn = requireColumn(bandRow, '100歳以上');
  if (lastBandColumn - firstBandColumn + 1 !== FIVE_YEAR_BAND_COUNT) {
    throw new SourceFormatError('Age table: unexpected number of age bands');
  }

  let national: number[] | null = null;
  const areas = new Map<string, readonly number[]>();
  for (const row of rows.slice(unitRowIndex + 1)) {
    if (cellText(row[sexColumn]) !== '計') continue;
    const code = readJukiCode(row, codeColumn, prefectureColumn);
    if (code === null || isMissingMark(row[totalColumn])) continue;
    const bands: number[] = [];
    for (let column = firstBandColumn; column <= lastBandColumn; column += 1) {
      bands.push(requireNumber(row[column], `age ${code} column ${column}`));
    }
    const total = requireNumber(row[totalColumn], `age ${code} total`);
    const sum = bands.reduce((accumulator, value) => accumulator + value, 0);
    // 総数には年齢不詳が含まれることがあるので、階級の合計が総数を超えるときだけ誤りとする
    if (sum > total) {
      throw new SourceFormatError(`Age table: bands of ${code} sum to ${sum}, more than total ${total}`);
    }
    if (code === '00000') {
      national = bands;
    } else {
      areas.set(code, bands);
    }
  }
  if (national === null) throw new SourceFormatError('Age table: national row not found');
  assertAllPrefectures(areas, 'Age table');
  return { national, areas };
}

/** RFC 4180 程度の最小限の CSV パーサ(引用符・改行入りフィールドに対応) */
export function parseCsv(text: string): string[][] {
  const rows: string[][] = [];
  let row: string[] = [];
  let field = '';
  let inQuotes = false;
  const source = text.replace(/^﻿/, '');
  for (let i = 0; i < source.length; i += 1) {
    const char = source[i];
    if (inQuotes) {
      if (char === '"' && source[i + 1] === '"') {
        field += '"';
        i += 1;
      } else if (char === '"') {
        inQuotes = false;
      } else {
        field += char;
      }
      continue;
    }
    if (char === '"') {
      inQuotes = true;
    } else if (char === ',') {
      row.push(field);
      field = '';
    } else if (char === '\n' || char === '\r') {
      if (char === '\r' && source[i + 1] === '\n') i += 1;
      row.push(field);
      rows.push(row);
      row = [];
      field = '';
    } else {
      field += char;
    }
  }
  if (field !== '' || row.length > 0) {
    row.push(field);
    rows.push(row);
  }
  return rows;
}

export interface AreaRecord {
  readonly areaKm2: number;
  /** 境界未定部を含み、面積が参考値であるか */
  readonly isReferenceValue: boolean;
}

export interface AreaTable {
  readonly nationalKm2: number;
  /** 5桁コード → 面積 */
  readonly areas: Map<string, AreaRecord>;
}

/** 国土地理院「全国都道府県市区町村別面積調」CSV から指定時点の面積を読む */
export function parseAreaCsv(text: string, columnLabel: string): AreaTable {
  const rows = parseCsv(text);
  const headerIndex = findHeaderRow(rows, '標準地域コード');
  const header = rows[headerIndex] ?? [];
  const codeColumn = requireColumn(header, '標準地域コード');
  const valueColumn = requireColumn(header, columnLabel);
  const noteColumn = valueColumn + 1;

  let nationalKm2: number | null = null;
  const areas = new Map<string, AreaRecord>();
  for (const row of rows.slice(headerIndex + 1)) {
    const rawCode = cellText(row[codeColumn]);
    if (rawCode === '全国面積') {
      nationalKm2 = requireNumber(row[valueColumn], 'area national');
      continue;
    }
    const code = normalizeAreaCode(rawCode);
    if (code === null || areas.has(code)) continue;
    areas.set(code, {
      areaKm2: requireNumber(row[valueColumn], `area ${code}`),
      isReferenceValue: cellText(row[noteColumn]).includes('参考値'),
    });
  }
  if (nationalKm2 === null) throw new SourceFormatError('Area table: 全国面積 row not found');
  assertAllPrefectures(areas, 'Area table');
  return { nationalKm2, areas };
}
