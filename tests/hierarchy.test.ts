import { describe, expect, it } from 'vitest';
import { isDesignatedCity, parentAreaCode, resolveArea, shortWardName } from '../src/lib/hierarchy.ts';
import type { PrefectureDetail } from '../src/lib/types.ts';
import { makeStats } from './fixtures.ts';

const emptyGeometry = { type: 'FeatureCollection', features: [] } as const;
const yokohama = makeStats({ code: '14100', name: '横浜市' });
const kamakura = makeStats({ code: '14204', name: '鎌倉市' });
const tsurumi = makeStats({ code: '14101', name: '横浜市鶴見区' });
const totsuka = makeStats({ code: '14110', name: '横浜市戸塚区' });

const detail: PrefectureDetail = {
  prefectureCode: '14000',
  municipalities: [yokohama, kamakura],
  geometry: emptyGeometry,
  cities: [{ code: '14100', name: '横浜市', wards: [tsurumi, totsuka], geometry: emptyGeometry }],
};

describe('resolveArea', () => {
  it('treats no code as the whole prefecture', () => {
    expect(resolveArea(detail, null)).toEqual({ kind: 'prefecture' });
  });

  it('recognizes an ordinary municipality', () => {
    expect(resolveArea(detail, '14204')).toEqual({ kind: 'municipality', stats: kamakura });
  });

  it('recognizes a designated city and returns its city-wide stats', () => {
    expect(resolveArea(detail, '14100')).toMatchObject({ kind: 'city', stats: yokohama, city: { name: '横浜市' } });
  });

  it('finds a ward by code even when the code looks like another city (横浜市戸塚区 = 14110)', () => {
    expect(resolveArea(detail, '14110')).toMatchObject({ kind: 'ward', stats: totsuka, cityStats: yokohama });
  });

  it('falls back to the prefecture for an unknown code', () => {
    expect(resolveArea(detail, '14999')).toEqual({ kind: 'prefecture' });
  });
});

describe('shortWardName', () => {
  it('drops the city name from a ward name', () => {
    expect(shortWardName('横浜市戸塚区', '横浜市')).toBe('戸塚区');
  });

  it('keeps names that do not start with the city name or would become empty', () => {
    expect(shortWardName('戸塚区', '横浜市')).toBe('戸塚区');
    expect(shortWardName('横浜市', '横浜市')).toBe('横浜市');
  });
});

describe('parentAreaCode and isDesignatedCity', () => {
  it('goes from a ward to its city, and from anything else to the prefecture', () => {
    expect(parentAreaCode(resolveArea(detail, '14101'))).toBe('14100');
    expect(parentAreaCode(resolveArea(detail, '14100'))).toBeNull();
    expect(parentAreaCode(resolveArea(detail, '14204'))).toBeNull();
  });

  it('tells designated cities apart from other municipalities', () => {
    expect(isDesignatedCity(detail, '14100')).toBe(true);
    expect(isDesignatedCity(detail, '14204')).toBe(false);
  });
});
