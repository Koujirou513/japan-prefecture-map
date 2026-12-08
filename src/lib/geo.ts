/** GeoJSON を SVG に描くための純粋関数群 */
import type { Geometry, LonLat, Ring } from './types.ts';

export interface Bounds {
  readonly minLon: number;
  readonly maxLon: number;
  readonly minLat: number;
  readonly maxLat: number;
}

export interface Projection {
  readonly project: (point: LonLat) => readonly [number, number];
  readonly width: number;
  readonly height: number;
}

const DEGREES_TO_RADIANS = Math.PI / 180;

function mercatorY(lat: number): number {
  return Math.log(Math.tan(Math.PI / 4 + (lat * DEGREES_TO_RADIANS) / 2)) / DEGREES_TO_RADIANS;
}

/** 範囲が幅 width に収まるメルカトル図法(北が上)。高さは縦横比から決まる */
export function createMercatorProjection(bounds: Bounds, width: number, padding = 0): Projection {
  if (bounds.maxLon <= bounds.minLon || bounds.maxLat <= bounds.minLat) {
    throw new RangeError('Bounds must have positive width and height');
  }
  if (width <= padding * 2) throw new RangeError('Width must be larger than the padding');
  const top = mercatorY(bounds.maxLat);
  const bottom = mercatorY(bounds.minLat);
  const scale = (width - padding * 2) / (bounds.maxLon - bounds.minLon);
  return {
    width,
    height: (top - bottom) * scale + padding * 2,
    project: ([lon, lat]) => [
      (lon - bounds.minLon) * scale + padding,
      (top - mercatorY(lat)) * scale + padding,
    ],
  };
}

function polygonsOf(geometry: Geometry): Geometry['coordinates'][] {
  return geometry.type === 'Polygon'
    ? [geometry.coordinates]
    : (geometry.coordinates as Geometry['coordinates'][]);
}

function outerRings(geometry: Geometry): Ring[] {
  return geometry.type === 'Polygon'
    ? geometry.coordinates.slice(0, 1)
    : geometry.coordinates.flatMap((polygon) => polygon.slice(0, 1));
}

function formatCoordinate(value: number): string {
  return String(Math.round(value * 10) / 10);
}

/** Polygon / MultiPolygon を1つの SVG path 文字列にする(穴は fill-rule="evenodd" で抜く) */
export function geometryToPath(geometry: Geometry, projection: Projection): string {
  const parts: string[] = [];
  for (const polygon of polygonsOf(geometry)) {
    for (const ring of polygon as readonly Ring[]) {
      if (ring.length === 0) continue;
      const commands = ring.map((point, index) => {
        const [x, y] = projection.project(point);
        return `${index === 0 ? 'M' : 'L'}${formatCoordinate(x)},${formatCoordinate(y)}`;
      });
      parts.push(commands.join('') + 'Z');
    }
  }
  return parts.join('');
}

export function boundsOfGeometry(geometry: Geometry): Bounds | null {
  let minLon = Infinity;
  let maxLon = -Infinity;
  let minLat = Infinity;
  let maxLat = -Infinity;
  for (const ring of outerRings(geometry)) {
    for (const [lon, lat] of ring) {
      minLon = Math.min(minLon, lon);
      maxLon = Math.max(maxLon, lon);
      minLat = Math.min(minLat, lat);
      maxLat = Math.max(maxLat, lat);
    }
  }
  return Number.isFinite(minLon) ? { minLon, maxLon, minLat, maxLat } : null;
}

export function mergeBounds(boundsList: readonly (Bounds | null)[]): Bounds | null {
  const valid = boundsList.filter((bounds): bounds is Bounds => bounds !== null);
  if (valid.length === 0) return null;
  return {
    minLon: Math.min(...valid.map((b) => b.minLon)),
    maxLon: Math.max(...valid.map((b) => b.maxLon)),
    minLat: Math.min(...valid.map((b) => b.minLat)),
    maxLat: Math.max(...valid.map((b) => b.maxLat)),
  };
}

/**
 * 人口の多い順に地域を足していき、人口の share 以上を占めるまでの地域の範囲を求め、
 * その範囲に接する地域も含めて返す。
 * 東京都の小笠原諸島のように、人口の少ない遠隔の島で本土が小さくなりすぎるのを防ぐ。
 * 人口の分からない・いない地域(weight が null または 0)は含めない。
 */
export function populatedCoreBounds(
  areas: readonly { readonly bounds: Bounds | null; readonly weight: number | null }[],
  share: number,
): Bounds | null {
  const weighted = areas
    .filter((area): area is { bounds: Bounds | null; weight: number } => area.weight !== null && area.weight > 0)
    .sort((a, b) => b.weight - a.weight);
  const total = weighted.reduce((accumulator, area) => accumulator + area.weight, 0);
  if (total === 0) return mergeBounds(areas.map((area) => area.bounds));
  const included: (Bounds | null)[] = [];
  let accumulated = 0;
  for (const area of weighted) {
    included.push(area.bounds);
    accumulated += area.weight;
    if (accumulated / total >= share) break;
  }
  const core = mergeBounds(included);
  return core === null ? null : expandToTouching(core, weighted.map((area) => area.bounds));
}

function intersects(a: Bounds, b: Bounds): boolean {
  return a.minLon <= b.maxLon && b.minLon <= a.maxLon && a.minLat <= b.maxLat && b.minLat <= a.maxLat;
}

/**
 * 範囲に接する(重なる)地域を範囲に含める。人口の少ない山間部が画面の端で切れないようにするため。
 * 離れた島は接しないので含めない。
 */
function expandToTouching(core: Bounds, candidates: readonly (Bounds | null)[]): Bounds {
  const MAX_ROUNDS = 5;
  let current = core;
  for (let round = 0; round < MAX_ROUNDS; round += 1) {
    const touching = candidates.filter(
      (bounds): bounds is Bounds => bounds !== null && intersects(bounds, current),
    );
    const next = mergeBounds([current, ...touching]) ?? current;
    const unchanged =
      next.minLon === current.minLon &&
      next.maxLon === current.maxLon &&
      next.minLat === current.minLat &&
      next.maxLat === current.maxLat;
    current = next;
    if (unchanged) break;
  }
  return current;
}

/** 範囲の四方に比率 ratio の余白を足す */
export function padBounds(bounds: Bounds, ratio: number): Bounds {
  const lonPad = (bounds.maxLon - bounds.minLon) * ratio;
  const latPad = (bounds.maxLat - bounds.minLat) * ratio;
  return {
    minLon: bounds.minLon - lonPad,
    maxLon: bounds.maxLon + lonPad,
    minLat: bounds.minLat - latPad,
    maxLat: bounds.maxLat + latPad,
  };
}
