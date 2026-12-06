export type Position = { latitude: number; longitude: number };
export type WalkPath = [number, number][];

export const VISIT_RENTAL_RADIUS = 100;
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
