import { describe, expect, it } from 'vitest';
import { EMPTY_ROUTE, formatRoute, parseRoute, resolveYear } from '../src/lib/route.ts';
import { DEFAULT_SETTINGS, parseSettings, toggleSection, visibleSectionsOf } from '../src/lib/settings.ts';

const LATEST = 2026;

describe('route', () => {
  it('parses a prefecture and a municipality from the hash', () => {
    expect(parseRoute('#13')).toEqual({ year: null, prefecture: '13', area: null });
    expect(parseRoute('#13101')).toEqual({ year: null, prefecture: '13', area: '13101' });
  });

  it('treats a prefecture-level 5-digit code as just the prefecture', () => {
    expect(parseRoute('#13000')).toEqual({ year: null, prefecture: '13', area: null });
  });

  it('reads a leading year, with or without a place', () => {
    expect(parseRoute('#2024')).toEqual({ year: 2024, prefecture: null, area: null });
    expect(parseRoute('#2024/13')).toEqual({ year: 2024, prefecture: '13', area: null });
    expect(parseRoute('#2023/22131')).toEqual({ year: 2023, prefecture: '22', area: '22131' });
  });

  it('keeps the year but drops an invalid place after it', () => {
    expect(parseRoute('#2024/99')).toEqual({ year: 2024, prefecture: null, area: null });
  });

  it('ignores invalid hashes', () => {
    for (const hash of ['', '#', '#48', '#00', '#1', '#abc', '#131010', '#202/13']) {
      expect(parseRoute(hash)).toEqual(EMPTY_ROUTE);
    }
  });

  it('round-trips through formatRoute', () => {
    for (const hash of ['#01', '#27127', '', '#2024', '#2021/13', '#2023/22131']) {
      expect(formatRoute(parseRoute(hash), LATEST)).toBe(hash);
    }
  });

  it('leaves the latest year out of the URL', () => {
    expect(formatRoute({ year: LATEST, prefecture: '13', area: '13101' }, LATEST)).toBe('#13101');
    expect(formatRoute({ year: LATEST, prefecture: null, area: null }, LATEST)).toBe('');
  });

  it('falls back to the latest year for a missing or unknown year', () => {
    const years = [2021, 2022, 2026];
    expect(resolveYear(null, years, LATEST)).toBe(LATEST);
    expect(resolveYear(1999, years, LATEST)).toBe(LATEST);
    expect(resolveYear(2022, years, LATEST)).toBe(2022);
  });
});

describe('settings', () => {
  it('uses defaults for missing or broken storage', () => {
    expect(parseSettings(null)).toEqual(DEFAULT_SETTINGS);
    expect(parseSettings('{not json')).toEqual(DEFAULT_SETTINGS);
    expect(parseSettings('42')).toEqual(DEFAULT_SETTINGS);
  });

  it('keeps known hidden sections in canonical order and drops unknown ones', () => {
    const settings = parseSettings(JSON.stringify({ hiddenSections: ['area', 'bogus', 'population'], mapMetric: 'aging' }));
    expect(settings).toEqual({ hiddenSections: ['population', 'area'], mapMetric: 'aging' });
  });

  it('shows every section that was not hidden, including ones added later', () => {
    const visible = visibleSectionsOf(parseSettings(JSON.stringify({ hiddenSections: ['ages'] })));
    expect(visible.has('ages')).toBe(false);
    expect(visible.has('ranking')).toBe(true);
  });

  it('falls back to the default metric when the stored one cannot be mapped', () => {
    expect(parseSettings(JSON.stringify({ mapMetric: 'area' })).mapMetric).toBe(DEFAULT_SETTINGS.mapMetric);
  });

  it('toggles sections on and off', () => {
    const hidden = toggleSection(DEFAULT_SETTINGS, 'ranking', false);
    expect(visibleSectionsOf(hidden).has('ranking')).toBe(false);
    expect(toggleSection(hidden, 'ranking', true)).toEqual(DEFAULT_SETTINGS);
  });
});
