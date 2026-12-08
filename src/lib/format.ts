/** 数値・日付の表示形式 */

const integerFormat = new Intl.NumberFormat('ja-JP', { maximumFractionDigits: 0 });
const oneDecimalFormat = new Intl.NumberFormat('ja-JP', {
  minimumFractionDigits: 1,
  maximumFractionDigits: 1,
});
const twoDecimalFormat = new Intl.NumberFormat('ja-JP', {
  minimumFractionDigits: 2,
  maximumFractionDigits: 2,
});

export function formatPeople(count: number): string {
  return `${integerFormat.format(count)}人`;
}

export function formatHouseholds(count: number): string {
  return `${integerFormat.format(count)}世帯`;
}

export function formatDensity(peoplePerKm2: number): string {
  return `${integerFormat.format(peoplePerKm2)}人/km²`;
}

export function formatArea(areaKm2: number): string {
  return `${twoDecimalFormat.format(areaKm2)}km²`;
}

export function formatPercent(percent: number): string {
  return `${oneDecimalFormat.format(percent)}%`;
}

export function formatPersonsPerHousehold(value: number): string {
  return `${twoDecimalFormat.format(value)}人`;
}

/** 符号付きの百分率: -0.4528 → "−0.45%"、丸めて0なら "±0.00%" */
export function formatSignedPercent(percent: number): string {
  const rounded = Math.round(percent * 100) / 100;
  if (rounded === 0) return '±0.00%';
  const sign = rounded > 0 ? '+' : '−';
  return `${sign}${twoDecimalFormat.format(Math.abs(rounded))}%`;
}

/** "2026-01-01" → "2026年1月1日" */
export function formatIsoDate(isoDate: string): string {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(isoDate);
  if (!match) throw new RangeError(`Invalid ISO date: ${isoDate}`);
  return `${Number(match[1])}年${Number(match[2])}月${Number(match[3])}日`;
}
