import { useEffect, useState } from 'react';
import { measure } from '../cafeMetrics';
import type { Rental } from '../types';
import { visitDistance, VISIT_RENTAL_RADIUS, type Position, type WalkPath } from './visitGeometry';

export type WalkOrigin = Position & { id: string; name: string };
export type WalkRoute = { points: WalkPath; meters: number; seconds: number };
export type ObservationRoute = { origin: WalkOrigin; route: WalkRoute };
type ObservationPoint = WalkOrigin & { distance: number; type: 'station' | 'exit' | 'facility' };

const maxStationDistance = 2_000;
const successCache = new Map<string, WalkRoute>();
let nextRouteRequest = 0;

async function loadStations(end: Position) {
  const { default: snapshot } = await import('./seoul-visit-transit.json');
  const candidates = snapshot.points.map(([id, name, lat, lon, type]) => ({
    id: String(id), name: String(name), latitude: Number(lat), longitude: Number(lon),
    type: type === 'exit' ? 'exit' as const : 'station' as const,
  })).map(point => ({ ...point, distance: visitDistance(point, end) }))
    .filter(point => point.distance <= maxStationDistance)
    .sort((a, b) => a.distance - b.distance);
  const byStation = new Map<string, typeof candidates[number]>();
  for (const point of candidates) {
    const station = point.type === 'station' ? point.name
      : point.name.match(/^(.+역) (?:[\dA-Za-z-]+번 출구|출입구)$/)?.[1];
    if (!station) continue;
    const existing = byStation.get(station);
    if (!existing || existing.type === 'station' && point.type === 'exit') byStation.set(station, point);
  }
  return [...byStation.values()].sort((a, b) => a.distance - b.distance).slice(0, 3);
}

async function loadFacilities(end: Position, signal: AbortSignal): Promise<ObservationPoint[]> {
  const response = await fetch(new URL('./seoul-visit-facilities.json', import.meta.url), { signal });
  if (!response.ok) throw new Error('Facility snapshot unavailable');
  const snapshot: { points: [string, string, number, number, string][] } = await response.json();
  const nearby = snapshot.points.map(([id, name, latitude, longitude]) => {
    const point = { id, name, latitude, longitude, type: 'facility' as const };
    return { ...point, distance: visitDistance(end, point) };
  }).filter(point => point.distance <= VISIT_RENTAL_RADIUS).sort((a, b) => a.distance - b.distance);
  const unique = new Map<string, ObservationPoint>();
  for (const point of nearby) {
    if (!unique.has(point.name)) unique.set(point.name, point);
    if (unique.size === 6) break;
  }
  return [...unique.values()];
}

async function fetchWalk(start: WalkOrigin, end: Position, signal: AbortSignal): Promise<WalkRoute> {
  const segment = [start, end].map(point => `${point.longitude},${point.latitude}`).join(';');
  const cached = successCache.get(segment);
  if (cached) return cached;
  const requestAt = Math.max(Date.now(), nextRouteRequest);
  nextRouteRequest = requestAt + 1_000;
  if (requestAt > Date.now()) await new Promise(resolve => setTimeout(resolve, requestAt - Date.now()));
  signal.throwIfAborted();
  const query = 'geometries=geojson&overview=full&generate_hints=false';
  const response = await fetch(`https://routing.openstreetmap.de/routed-foot/route/v1/driving/${segment}?${query}`, {
    signal: AbortSignal.any([signal, AbortSignal.timeout(12_000)]),
  });
  if (!response.ok) throw new Error('도보 경로를 불러오지 못했어요. 아래 카카오맵에서도 길을 찾을 수 있어요.');
  const result = await response.json();
  const match = result.routes?.[0];
  const coordinates: [number, number][] | undefined = match?.geometry?.coordinates;
  if (result.code !== 'Ok' || !Number.isFinite(match?.distance) || !Number.isFinite(match?.duration)
    || !Array.isArray(coordinates) || coordinates.length < 2
    || coordinates.some(point => !Array.isArray(point) || point.length !== 2 || !point.every(Number.isFinite))) {
    throw new Error('연결되는 보행 경로를 찾지 못했어요. 다른 출발점을 골라 보세요.');
  }
  const route = {
    points: coordinates.map(([lon, lat]): [number, number] => [lat, lon]), meters: match.distance, seconds: match.duration,
  };
  if (successCache.size >= 24) successCache.delete(successCache.keys().next().value!);
  successCache.set(segment, route);
  return route;
}

const mapPlace = (name: string, point: Position) => `${encodeURIComponent(name)},${point.latitude},${point.longitude}`;

export function VisitWalk({ rental, onRoute, competition = false }: {
  rental: Rental; onRoute: (route: ObservationRoute | undefined) => void; competition?: boolean;
}) {
  const [choices, setChoices] = useState<{ stations: ObservationPoint[]; facilities: ObservationPoint[]; failed: boolean }>();
  const [selected, setSelected] = useState('');
  const [failure, setFailure] = useState('');
  const [attempt, setAttempt] = useState(0);
  const [route, setRoute] = useState<WalkRoute>();
  const [request, setRequest] = useState<AbortController>();
  const points = choices ? [...choices.stations, ...choices.facilities] : [];
  const origin = points.find(point => point.id === selected) ?? points[0];

  useEffect(() => {
    if (rental.is_demo) return;
    const controller = new AbortController();
    Promise.allSettled([loadStations(rental), loadFacilities(rental, controller.signal)]).then(([stations, facilities]) => {
      if (controller.signal.aborted) return;
      setChoices({
        stations: stations.status === 'fulfilled' ? stations.value : [],
        facilities: facilities.status === 'fulfilled' ? facilities.value : [],
        failed: stations.status === 'rejected' || facilities.status === 'rejected',
      });
    });
    return () => controller.abort();
  }, [rental, attempt]);

  useEffect(() => () => request?.abort(), [request]);

  async function showWalk() {
    if (!origin || request) return;
    const controller = new AbortController();
    setRequest(controller);
    setFailure('');
    try {
      const result = await fetchWalk(origin, rental, controller.signal);
      if (!controller.signal.aborted) { setRoute(result); onRoute({ origin, route: result }); }
    } catch (error) {
      if (!controller.signal.aborted) setFailure(error instanceof Error && /[가-힣]/.test(error.message)
        ? error.message : '도보 경로를 불러오지 못했어요. 아래 카카오맵에서도 길을 찾을 수 있어요.');
    } finally {
      if (!controller.signal.aborted) setRequest(undefined);
    }
  }

  if (rental.is_demo) return null;
  return <section className="visit-walk" aria-labelledby="visit-walk-title">
    <h4 id="visit-walk-title">{competition ? '역이나 시설에서 매물로 걸어갈 길을 골라요' : '역이나 시설에서 나온 사람이 매물 앞을 지나는지 확인해요'}</h4>
    {!choices ? <p role="status">주변 역과 시설을 불러오고 있어요.</p>
      : !origin ? !choices.failed && <p className="muted">주변에 표시할 역이나 시설이 없어요. 매물 앞에서 사람들이 어느 길로 오는지 살펴보세요.</p>
      : <>
        <label className="visit-origin">살펴볼 장소 <select value={origin.id} onChange={event => {
          request?.abort();
          setRequest(undefined); setSelected(event.target.value); setRoute(undefined); setFailure(''); onRoute(undefined);
        }}>{points.map(point => <option key={point.id} value={point.id}>
          {point.name}{point.type === 'station' ? ' (역 중심)' : point.type === 'facility' ? ' (시설 위치)' : ''} / 직선 {Math.round(point.distance)}m
        </option>)}</select></label>
        <p>{origin.name}에서 {competition ? '매물까지 걸을 때 먼저 들어갈 만한 카페를 확인해 보세요.'
          : '나온 사람이 매물 앞을 지나는지, 다른 길로 빠지는지 살펴보세요.'}</p>
        <div className="visit-walk-actions">
          {!route && <button type="button" className="primary" disabled={!!request} onClick={showWalk}>
            {request ? '경로 찾는 중' : '매물까지 도보 경로 표시'}
          </button>}
          <a href={`https://map.kakao.com/link/by/walk/${mapPlace(origin.name, origin)}/${mapPlace(rental.title, rental)}`}
            target="_blank" rel="noreferrer">카카오맵 길찾기 ↗</a>
        </div>
        {route && <div className="visit-walk-actions">
          <span className="visit-walk-result" role="status">도보 {measure(Math.round(route.meters), 'm')} / 약 {Math.max(1, Math.round(route.seconds / 60))}분</span>
          <button type="button" className="link" onClick={() => document.getElementById('visit-context-map')?.scrollIntoView({ block: 'nearest' })}>
            지도에서 경로 보기
          </button>
        </div>}
        {failure && <p role="alert" className="notice alert">{failure}</p>}
        <p className="muted small">{origin.type === 'facility'
          ? '경로는 지도에 등록된 시설 위치를 기준으로 표시해요. 실제 출입구와 사람들이 오가는 길은 현장에서 확인해 보세요.'
          : '경로는 등록된 역 출구나 역 중심에서 걸어갈 수 있는 길이에요. 사람들이 실제로 어느 길을 쓰는지는 현장에서 확인해 보세요.'}</p>
      </>}
    {choices?.failed && <p role="alert">역이나 시설 자료 일부를 불러오지 못했어요. <button onClick={() => {
      request?.abort(); setRequest(undefined); setSelected(''); setRoute(undefined); onRoute(undefined);
      setFailure(''); setChoices(undefined); setAttempt(value => value + 1);
    }}>다시 시도</button></p>}
    {origin && <p className="visit-map-source small">
      <a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noreferrer">© OpenStreetMap contributors</a>
      {' / '}<a href="https://routing.openstreetmap.de/about.html" target="_blank" rel="noreferrer">도보 경로 FOSSGIS</a>
      {' / '}<a href={`https://www.openstreetmap.org/fixthemap?lat=${origin.latitude}&lon=${origin.longitude}&zoom=18`}
        target="_blank" rel="noreferrer">지도 오류 제보</a>
    </p>}
  </section>;
}
