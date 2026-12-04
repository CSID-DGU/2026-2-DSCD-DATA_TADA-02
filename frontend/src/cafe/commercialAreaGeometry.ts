import type { MultiPolygon, Position } from 'geojson';
import outlines from './commercial-area-outlines.json';

const OUTLINE_X_SCALE = 2000 * Math.cos(37.56 * Math.PI / 180);
const outlineByCode: Record<string, string> = outlines;

export function closeRing(ring: Position[]): Position[] {
  const first = ring[0];
  const last = ring[ring.length - 1];
  return first[0] === last[0] && first[1] === last[1] ? ring : [...ring, first];
}

function signedArea(ring: Position[]) {
  return ring.reduce((sum, [x, y], index) => {
    const [nextX, nextY] = ring[(index + 1) % ring.length];
    return sum + x * nextY - nextX * y;
  }, 0);
}

function boundary(outline: string): MultiPolygon {
  // Invert the SVG projection in jsw/12.02 주간보고서/상권_후보_선택_시안.html.
  const rings = [...outline.matchAll(/M([^Z]+)Z/g)].map(([, path]) => closeRing(path.split('L').map(point => {
    const [x, y] = point.split(',').map(Number);
    return [x / OUTLINE_X_SCALE + 126.76, 37.705 - y / 2000];
  })));
  const outerSign = Math.sign(signedArea(rings[0]));
  const polygons: Position[][][] = [];
  for (const ring of rings) {
    if (Math.sign(signedArea(ring)) === outerSign || !polygons.length) polygons.push([ring]);
    else polygons[polygons.length - 1].push(ring);
  }
  return { type: 'MultiPolygon', coordinates: polygons };
}


export function commercialAreaBoundary(code: string) {
  return Object.hasOwn(outlineByCode, code) ? boundary(outlineByCode[code]) : null;
}
