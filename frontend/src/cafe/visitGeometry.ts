export type Position = { latitude: number; longitude: number };
export type WalkPath = [number, number][];
export type VisitFacility = Position & { id: string; name: string; kind: string };

export const VISIT_RENTAL_RADIUS = 100;
export const VISIT_ROUTE_RADIUS = 50;
export const VISIT_FACILITY_RADIUS = 50;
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

export function facilitiesInVisit(facilities: VisitFacility[], rental: Position, path: WalkPath | undefined) {
  const project = localCoordinates(rental);
  const points = path?.map(([latitude, longitude]) => project({ latitude, longitude })) ?? [];
  const segments = points.slice(1).map(([endX, endY], index) => {
    const [x, y] = points[index];
    const dx = endX - x, dy = endY - y;
    return { x, y, dx, dy, lengthSq: dx * dx + dy * dy };
  });
  const limitX = Math.max(VISIT_RENTAL_RADIUS, Math.max(...points.map(([x]) => Math.abs(x))) + VISIT_ROUTE_RADIUS);
  const limitY = Math.max(VISIT_RENTAL_RADIUS, Math.max(...points.map(([, y]) => Math.abs(y))) + VISIT_ROUTE_RADIUS);
  const nearby = facilities.flatMap(facility => {
    const [x, y] = project(facility);
    if (Math.abs(x) > limitX || Math.abs(y) > limitY) return [];
    const toRental = Math.hypot(x, y);
    const toPath = segments.reduce((best, segment) => {
      const dx = x - segment.x, dy = y - segment.y;
      const fraction = segment.lengthSq ? (dx * segment.dx + dy * segment.dy) / segment.lengthSq : 0;
      const at = Math.min(1, Math.max(0, fraction));
      return Math.min(best, Math.hypot(dx - at * segment.dx, dy - at * segment.dy));
    }, Infinity);
    return toRental <= VISIT_RENTAL_RADIUS || toPath <= VISIT_ROUTE_RADIUS ? [{ facility, toRental, toPath }] : [];
  });
  nearby.sort((a, b) => (a.toPath === b.toPath ? 0 : a.toPath - b.toPath) || a.toRental - b.toRental);
  const displayed: VisitFacility[] = [];
  for (const { facility } of nearby) {
    if (displayed.some(prior => prior.name === facility.name && visitDistance(prior, facility) <= 100)) continue;
    displayed.push(facility);
    if (displayed.length === 6) break;
  }
  return displayed;
}
