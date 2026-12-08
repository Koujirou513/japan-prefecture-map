import { describe, expect, it } from 'vitest';
import {
  boundsOfGeometry,
  createMercatorProjection,
  geometryToPath,
  padBounds,
  populatedCoreBounds,
} from '../src/lib/geo.ts';
import type { Geometry } from '../src/lib/types.ts';

const square = (lon: number, lat: number, size: number): Geometry => ({
  type: 'Polygon',
  coordinates: [[[lon, lat], [lon + size, lat], [lon + size, lat + size], [lon, lat + size], [lon, lat]]],
});

describe('createMercatorProjection', () => {
  const projection = createMercatorProjection({ minLon: 130, maxLon: 140, minLat: 30, maxLat: 40 }, 100);

  it('maps the north-west corner to the origin and the east edge to the width', () => {
    expect(projection.project([130, 40])).toEqual([0, 0]);
    expect(projection.project([140, 40])[0]).toBeCloseTo(100);
    expect(projection.project([130, 30])[1]).toBeCloseTo(projection.height);
  });

  it('stretches latitude like Mercator (taller than wide for equal degrees at 30–40°N)', () => {
    expect(projection.height).toBeGreaterThan(100);
  });

  it('rejects empty bounds', () => {
    expect(() => createMercatorProjection({ minLon: 1, maxLon: 1, minLat: 0, maxLat: 1 }, 100)).toThrow(RangeError);
  });
});

describe('geometryToPath', () => {
  it('draws every ring of a MultiPolygon as a closed sub-path', () => {
    const projection = createMercatorProjection({ minLon: 0, maxLon: 10, minLat: 0, maxLat: 10 }, 100);
    const multi: Geometry = {
      type: 'MultiPolygon',
      coordinates: [square(0, 0, 1).coordinates as never, square(5, 5, 1).coordinates as never],
    };
    const path = geometryToPath(multi, projection);
    expect(path.match(/M/g)).toHaveLength(2);
    expect(path.match(/Z/g)).toHaveLength(2);
    expect(path.startsWith('M0,100')).toBe(true);
  });
});

describe('bounds', () => {
  it('computes geometry bounds', () => {
    expect(boundsOfGeometry(square(139, 35, 0.5))).toEqual({ minLon: 139, maxLon: 139.5, minLat: 35, maxLat: 35.5 });
  });

  it('keeps only the most populated areas that reach the share (drops remote, sparsely populated islands)', () => {
    const mainland = { bounds: boundsOfGeometry(square(139, 35, 1)), weight: 990 };
    const island = { bounds: boundsOfGeometry(square(142, 27, 0.1)), weight: 5 };
    const unknown = { bounds: boundsOfGeometry(square(150, 20, 0.1)), weight: null };
    expect(populatedCoreBounds([island, mainland, unknown], 0.99)).toEqual(mainland.bounds);
    expect(populatedCoreBounds([island, mainland], 1)).toEqual({ minLon: 139, maxLon: 142.1, minLat: 27, maxLat: 36 });
  });

  it('adds sparsely populated areas that touch the core but not remote islands', () => {
    const city = { bounds: boundsOfGeometry(square(139.5, 35.5, 0.5)), weight: 1000 };
    const mountains = { bounds: boundsOfGeometry(square(139.0, 35.6, 0.5)), weight: 2 };
    const farMountains = { bounds: boundsOfGeometry(square(138.6, 35.6, 0.41)), weight: 1 };
    const island = { bounds: boundsOfGeometry(square(139.3, 34.6, 0.2)), weight: 3 };
    const uninhabited = { bounds: boundsOfGeometry(square(139.9, 35.6, 0.5)), weight: 0 };
    expect(populatedCoreBounds([city, mountains, farMountains, island, uninhabited], 0.99)).toEqual({
      minLon: 138.6, maxLon: 140, minLat: 35.5, maxLat: 36.1,
    });
  });

  it('falls back to all bounds when no area has a population', () => {
    const a = { bounds: boundsOfGeometry(square(0, 0, 1)), weight: null };
    expect(populatedCoreBounds([a], 0.99)).toEqual(a.bounds);
  });

  it('pads bounds proportionally', () => {
    expect(padBounds({ minLon: 0, maxLon: 10, minLat: 0, maxLat: 20 }, 0.1)).toEqual({
      minLon: -1, maxLon: 11, minLat: -2, maxLat: 22,
    });
  });
});
