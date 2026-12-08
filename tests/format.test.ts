import { describe, expect, it } from 'vitest';
import {
  formatArea,
  formatDensity,
  formatIsoDate,
  formatPeople,
  formatSignedPercent,
} from '../src/lib/format.ts';

describe('formatters', () => {
  it('groups people counts with commas', () => {
    expect(formatPeople(14077552)).toBe('14,077,552人');
  });

  it('rounds density to whole people per km²', () => {
    expect(formatDensity(6399.6)).toBe('6,400人/km²');
  });

  it('shows area with two decimals', () => {
    expect(formatArea(2199.9)).toBe('2,199.90km²');
  });

  it('formats signed percentages with a real minus sign and no negative zero', () => {
    expect(formatSignedPercent(0.5384)).toBe('+0.54%');
    expect(formatSignedPercent(-0.4528)).toBe('−0.45%');
    expect(formatSignedPercent(-0.001)).toBe('±0.00%');
  });

  it('formats ISO dates in Japanese and rejects other shapes', () => {
    expect(formatIsoDate('2026-01-01')).toBe('2026年1月1日');
    expect(() => formatIsoDate('2026/01/01')).toThrow(RangeError);
  });
});
