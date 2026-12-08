import { describe, expect, it } from 'vitest';
import {
  isPrefectureAreaCode,
  normalizeAreaCode,
  parseAgeTable,
  parseAreaCsv,
  parseCsv,
  parsePopulationTable,
  SourceFormatError,
  type Row,
} from '../scripts/lib/parse.ts';

const prefectureCodes = Array.from({ length: 47 }, (_, i) => `${String(i + 1).padStart(2, '0')}0006`);

/** 住民基本台帳「人口・世帯数、人口動態」と同じ見出し構成の小さな表 */
function populationRows(extra: Row[] = []): Row[] {
  const groups = ['人口', '人口', '人口', '世帯数', '増減数(Ａ)-(Ｂ)', '増減率', '自然増減数', '自然増減率', '社会増減数', '社会増減率'];
  const items = ['男', '女', '計', '世帯数', '増減数(Ａ)-(Ｂ)', '増減率', '自然増減数', '自然増減率', '社会増減数', '社会増減率'];
  const row = (code: string, pref: string, city: string, total: number): Row =>
    [code, pref, city, total / 2, total / 2, total, total / 2, -1, -0.5, -2, -0.8, 1, 0.3];
  return [
    ['表題'],
    [null, null, null, ...groups],
    [null, null, null, ...items],
    ['団体コード', '都道府県名', '市区町村名', '人', '人', '人', '世帯', '人', '％', '人', '％', '人', '％'],
    row('-', '合計', '-', 1000),
    ...prefectureCodes.map((code) => row(code, `県${code.slice(0, 2)}`, '-', 100)),
    ['011002', '北海道', '札幌市', 40, 60, 100, 50, 1, 0.1, -1, -0.2, 2, 0.3],
    ...extra,
  ];
}

describe('normalizeAreaCode', () => {
  it('normalizes codes from all three sources to five digits', () => {
    expect(normalizeAreaCode('011002')).toBe('01100'); // 住民基本台帳(検査数字付き)
    expect(normalizeAreaCode('1100')).toBe('01100'); // 面積調(先頭0なし)
    expect(normalizeAreaCode('13101')).toBe('13101'); // 国土数値情報
  });

  it('rejects non-codes', () => {
    for (const value of ['-', '', null, '合計', '123']) expect(normalizeAreaCode(value)).toBeNull();
  });

  it('recognizes prefecture-level codes', () => {
    expect(isPrefectureAreaCode('13000')).toBe(true);
    expect(isPrefectureAreaCode('13101')).toBe(false);
    expect(isPrefectureAreaCode('48000')).toBe(false);
  });
});

describe('parsePopulationTable', () => {
  it('reads national, prefecture and municipality rows using the multi-row header', () => {
    const table = parsePopulationTable(populationRows());
    expect(table.national).toMatchObject({ code: '00000', total: 1000, growthRatePercent: -0.5 });
    expect(table.areas.get('13000')).toMatchObject({ prefectureName: '県13', municipalityName: null });
    expect(table.areas.get('01100')).toMatchObject({
      municipalityName: '札幌市',
      male: 40,
      female: 60,
      total: 100,
      households: 50,
      growthRatePercent: 0.1,
      naturalRatePercent: -0.2,
      socialRatePercent: 0.3,
    });
  });

  it('fails loudly when a prefecture is missing', () => {
    const rows = populationRows().filter((row) => row[0] !== '130006');
    expect(() => parsePopulationTable(rows)).toThrow(/missing prefectures 13/);
  });

  it('fails loudly on a non-numeric value', () => {
    const rows = populationRows([['131016', '東京都', '千代田区', 'x', 1, 2, 1, 0, 0, 0, 0, 0, 0]]);
    expect(() => parsePopulationTable(rows)).toThrow(SourceFormatError);
  });

  it('skips wards abolished by a reorganization, whose population is "***"', () => {
    const rows = populationRows([
      ['221317', '静岡県', '浜松市中区（再編前）', '***', '***', '***', '***', 10, 0.1, -5, -0.1, 15, 0.2],
    ]);
    expect(parsePopulationTable(rows).areas.has('22131')).toBe(false);
  });

  it('keeps a new ward without previous-year rates and drops the 再編後 suffix from its name', () => {
    const rows = populationRows([
      ['221384', '静岡県', '浜松市中央区（再編後）', 100, 110, 210, 90, '***', '***', '***', '***', '***', '***'],
    ]);
    expect(parsePopulationTable(rows).areas.get('22138')).toMatchObject({
      municipalityName: '浜松市中央区',
      total: 210,
      growthRatePercent: null,
      naturalRatePercent: null,
      socialRatePercent: null,
    });
  });
});

describe('parseAgeTable', () => {
  const bandLabels = [
    '0歳～4歳', ...Array.from({ length: 19 }, (_, i) => `${(i + 1) * 5}歳～${(i + 1) * 5 + 4}歳`), '100歳以上',
  ];
  const ageRow = (code: string, sex: string, total: number, bands: number[]): Row => [code, 'x', '-', sex, total, ...bands];
  const ones = Array.from({ length: 21 }, () => 1);
  const header: Row[] = [
    ['表題'],
    [null, null, null, null, '総数', ...bandLabels],
    ['団体コード', '都道府県名', '市区町村名', '性別', '人'],
  ];

  it('reads the 男女計 rows and allows a total that includes age-unknown people', () => {
    const rows = [
      ...header,
      [...ageRow('-', '計', 23, ones)].map((cell, i) => (i === 1 ? '合計' : cell)),
      ...prefectureCodes.map((code) => ageRow(code, '計', 21, ones)),
      ageRow('131016', '男', 99, ones),
    ];
    const table = parseAgeTable(rows);
    expect(table.national).toHaveLength(21);
    expect(table.areas.get('01000')).toEqual(ones);
    expect(table.areas.has('13101')).toBe(false); // 男の行は読まない
  });

  it('rejects rows whose bands add up to more than the total', () => {
    const rows = [
      ...header,
      [...ageRow('-', '計', 21, ones)].map((cell, i) => (i === 1 ? '合計' : cell)),
      ...prefectureCodes.map((code) => ageRow(code, '計', 20, ones)),
    ];
    expect(() => parseAgeTable(rows)).toThrow(/more than total/);
  });
});

describe('CSV and area table', () => {
  it('parses quoted fields, escaped quotes and CRLF', () => {
    expect(parseCsv('﻿a,"b,c","d""e"\r\n1,2,3')).toEqual([['a', 'b,c', 'd"e'], ['1', '2', '3']]);
  });

  it('reads the selected date column, the national total and reference-value notes', () => {
    const lines = [
      '全国都道府県市区町村別面積調,,,,,,,',
      '標準地域コード,都道府県,郡･支庁･振興局等,市区町村,令和8年4月1日(k㎡),令和8年4月1日備考,令和8年1月1日(k㎡),令和8年1月1日備考',
      '全国面積,,,,377974.87,,377979.74,',
      ...Array.from({ length: 47 }, (_, i) => `${(i + 1) * 1000},県,,,1,,${i + 1}00.5,`),
      '13101,東京都,,千代田区,11.66,（参考値）,11.66,（参考値）',
    ];
    const table = parseAreaCsv(lines.join('\n'), '令和8年1月1日(k㎡)');
    expect(table.nationalKm2).toBe(377979.74);
    expect(table.areas.get('01000')).toEqual({ areaKm2: 100.5, isReferenceValue: false });
    expect(table.areas.get('13101')).toEqual({ areaKm2: 11.66, isReferenceValue: true });
  });

  it('throws when the requested date column does not exist', () => {
    expect(() => parseAreaCsv('標準地域コード,都道府県\n', '令和9年1月1日(k㎡)')).toThrow(SourceFormatError);
  });
});
