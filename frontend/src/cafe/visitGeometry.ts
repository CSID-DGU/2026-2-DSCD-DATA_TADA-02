export type Position = { latitude: number; longitude: number };
export type WalkPath = [number, number][];

export const VISIT_RENTAL_RADIUS = 100;
export const VISIT_ROUTE_RADIUS = 50;
const METERS_PER_LATITUDE = 111_195;

function localCoordinates(reference: Position) {
  const metersPerLongitude = METERS_PER_LATITUDE * Math.cos(reference.latitude * Math.PI / 180);
  return (position: Position): [number, number] => [
    (position.longitude - reference.longitude) * metersPerLongitude,
    (position.latitude - reference.latitude) * METERS_PER_LATITUDE,
  ];
}

export function visitDistance(a: Position, b: Position) {
  return Math.hypot(...localCoordinates(a)(b));
}

export function cafesAlongRoute<T extends Position>(cafes: T[], path: WalkPath) {
  if (path.length < 2) return [];
  const [latitude, longitude] = path[0];
  const project = localCoordinates({ latitude, longitude });
  const points = path.map(([lat, lon]) => project({ latitude: lat, longitude: lon }));
  let traveled = 0;
  const segments = points.slice(1).map(([endX, endY], index) => {
    const [x, y] = points[index];
    const dx = endX - x;
    const dy = endY - y;
    const length = Math.hypot(dx, dy);
    const segment = { x, y, dx, dy, length, start: traveled };
    traveled += length;
    return segment;
  }).filter(segment => segment.length > 0);

  return cafes.flatMap(cafe => {
    const [x, y] = project(cafe);
    let closest = { distance: Infinity, along: 0 };
    for (const segment of segments) {
      const fraction = ((x - segment.x) * segment.dx + (y - segment.y) * segment.dy) / segment.length ** 2;
      const portion = Math.min(1, Math.max(0, fraction));
      const distance = Math.hypot(x - segment.x - portion * segment.dx, y - segment.y - portion * segment.dy);
      if (distance < closest.distance) closest = { distance, along: segment.start + portion * segment.length };
    }
    return closest.distance <= VISIT_ROUTE_RADIUS ? [{ cafe, ...closest }] : [];
  }).sort((a, b) => a.along - b.along || a.distance - b.distance);
}
