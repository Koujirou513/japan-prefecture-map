/**
 * 順位に応じた連続的な色分け。
 * 表示中の地域の数(全国なら47、県なら県内の市区町村数)と同じ段階で、薄い色(低い)から濃い色(高い)へ変える。
 */
import { rankBy, type Metric } from './stats.ts';
import type { AreaStats } from './types.ts';

/** 薄い → 濃い。明度が単調に下がる青系。最も薄い色も海(--sea)と見分けられる濃さにする */
export const COLOR_STOPS: readonly string[] = ['#d4e4f3', '#b3cfe9', '#8dbbe2', '#5596cf', '#2a6db3', '#0d4384'];
export const NO_DATA_COLOR = '#d6d9de';

function parseHex(hex: string): [number, number, number] {
  const match = /^#([0-9a-f]{2})([0-9a-f]{2})([0-9a-f]{2})$/i.exec(hex);
  if (!match) throw new RangeError(`Invalid color: ${hex}`);
  return [parseInt(match[1]!, 16), parseInt(match[2]!, 16), parseInt(match[3]!, 16)];
}

function toHex(channel: number): string {
  return Math.round(channel).toString(16).padStart(2, '0');
}

/** t(0 = 最も薄い、1 = 最も濃い)の位置の色 */
export function colorAt(t: number): string {
  const clamped = Math.min(Math.max(t, 0), 1);
  const scaled = clamped * (COLOR_STOPS.length - 1);
  const index = Math.min(Math.floor(scaled), COLOR_STOPS.length - 2);
  const local = scaled - index;
  const from = parseHex(COLOR_STOPS[index]!);
  const to = parseHex(COLOR_STOPS[index + 1]!);
  return `#${from.map((channel, i) => toHex(channel + (to[i]! - channel) * local)).join('')}`;
}

export interface RankColoring {
  /** 地域コード → 色(値のない地域は NO_DATA_COLOR) */
  readonly colors: Map<string, string>;
  /** 地域コード → 色の位置(0 = 最下位、1 = 1位)。値のない地域は含まない */
  readonly positions: Map<string, number>;
  /** 色分けに使った地域の数(= 段階の数) */
  readonly steps: number;
  readonly min: number | null;
  readonly max: number | null;
  readonly median: number | null;
}

/**
 * 値の大きい順の順位で色を決める。1位が最も濃く、最下位が最も薄い。同順位は同じ色。
 * 値の偏り(東京だけ極端に大きい等)があっても、すべての段階の色が使われる。
 */
export function rankColoring(units: readonly AreaStats[], metric: Metric): RankColoring {
  const ranks = rankBy(units, metric.valueOf, (unit) => unit.code);
  const steps = ranks.size;
  const colors = new Map<string, string>();
  const positions = new Map<string, number>();
  for (const unit of units) {
    const rank = ranks.get(unit.code);
    if (rank === undefined) {
      colors.set(unit.code, NO_DATA_COLOR);
      continue;
    }
    const position = steps <= 1 ? 1 : (steps - rank) / (steps - 1);
    positions.set(unit.code, position);
    colors.set(unit.code, colorAt(position));
  }
  const values = units
    .map((unit) => metric.valueOf(unit))
    .filter((value): value is number => value !== null)
    .sort((a, b) => a - b);
  const middle = values.length / 2;
  const median =
    values.length === 0
      ? null
      : values.length % 2 === 1
        ? values[Math.floor(middle)]!
        : (values[middle - 1]! + values[middle]!) / 2;
  return { colors, positions, steps, min: values[0] ?? null, max: values.at(-1) ?? null, median };
}

/** 凡例用の CSS グラデーション(左が薄い=低い、右が濃い=高い) */
export function legendGradient(): string {
  const stops = COLOR_STOPS.map((color, index) => `${color} ${(index / (COLOR_STOPS.length - 1)) * 100}%`);
  return `linear-gradient(to right, ${stops.join(', ')})`;
}
