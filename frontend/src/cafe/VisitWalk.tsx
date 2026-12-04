import { useEffect, useMemo, useState } from 'react';
import { measure } from '../cafeMetrics';
import type { Rental } from '../types';
import { visitDistance, type Position, type WalkPath } from './visitGeometry';

export type WalkOrigin = Position & { id: string; name: string; type: 'station' | 'exit' };
export type WalkRoute = { points: WalkPath; meters: number; seconds: number };

const maxStationDistance = 2_000;
const successCache = new Map<string, WalkRoute>();
let nextRouteRequest = 0;

async function loadOrigins(end: Position) {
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

export function VisitWalk({ rental, onOrigin, onRoute }: {
  rental: Rental; onOrigin: (origin: WalkOrigin | undefined) => void; onRoute: (route: WalkRoute | undefined) => void;
}) {
  const [choices, setChoices] = useState<Awaited<ReturnType<typeof loadOrigins>>>();
  const [selected, setSelected] = useState('');
  const [failure, setFailure] = useState('');
  const [loadError, setLoadError] = useState(false);
  const [attempt, setAttempt] = useState(0);
  const [route, setRoute] = useState<WalkRoute>();
  const [request, setRequest] = useState<AbortController>();
  const origin = useMemo(() => choices?.find(point => point.id === selected) ?? choices?.[0], [choices, selected]);

  useEffect(() => {
    if (rental.is_demo) return;
    let cancelled = false;
    loadOrigins(rental).then(points => { if (!cancelled) setChoices(points); })
      .catch(() => { if (!cancelled) setLoadError(true); });
    return () => { cancelled = true; };
  }, [rental, attempt]);

  useEffect(() => { onOrigin(origin); }, [onOrigin, origin]);
  useEffect(() => () => request?.abort(), [request]);

  async function showWalk() {
    if (!origin || request) return;
    const controller = new AbortController();
    setRequest(controller);
    setFailure('');
    try {
      const result = await fetchWalk(origin, rental, controller.signal);
      if (!controller.signal.aborted) { setRoute(result); onRoute(result); }
    } catch (error) {
      if (!controller.signal.aborted) setFailure(error instanceof Error && /[가-힣]/.test(error.message)
        ? error.message : '도보 경로를 불러오지 못했어요. 아래 카카오맵에서도 길을 찾을 수 있어요.');
    } finally {
      if (!controller.signal.aborted) setRequest(undefined);
    }
  }

  return <section className="panel visit-walk" aria-labelledby="visit-walk-title">
    <h2 id="visit-walk-title">지하철에서 매물까지</h2>
    {rental.is_demo ? <p className="muted">가상 매물에는 실제 도보 경로를 제공하지 않아요.</p>
      : loadError ? <p role="alert">역과 출입구를 불러오지 못했어요. <button onClick={() => {
        setLoadError(false); setAttempt(value => value + 1);
      }}>다시 시도</button></p>
      : !choices ? <p role="status">가까운 역과 출입구를 찾고 있어요.</p>
      : !origin ? <p className="muted">매물 2km 안에서 출발점을 찾지 못했어요.</p>
      : <>
        <label className="visit-origin">출발점 <select value={origin.id} onChange={event => {
          request?.abort();
          setRequest(undefined); setSelected(event.target.value); setRoute(undefined); setFailure(''); onRoute(undefined);
        }}>{choices.map(point => <option key={point.id} value={point.id}>
          {point.name}{point.type === 'station' ? ' (역 중심)' : ''} / 직선 {Math.round(point.distance)}m
        </option>)}</select></label>
        <div className="visit-walk-actions">
          {!route && <button type="button" className="primary" disabled={!!request} onClick={showWalk}>
            {request ? '경로 찾는 중' : '지도에 도보 경로 표시'}
          </button>}
          <a href={`https://map.kakao.com/link/by/walk/${mapPlace(origin.name, origin)}/${mapPlace(rental.title, rental)}`}
            target="_blank" rel="noreferrer">카카오맵 길찾기 ↗</a>
        </div>
        {route && <p className="visit-walk-result" role="status">도보 {measure(Math.round(route.meters), 'm')} / 약 {Math.max(1, Math.round(route.seconds / 60))}분</p>}
        {failure && <p role="alert" className="notice alert">{failure}</p>}
        <p className="muted small">역마다 매물에 가장 가까운 등록 출구를 골랐어요. 출구 위치가 확인되지 않은 역은 역 중심을 사용해요.</p>
      </>}
    {!rental.is_demo && <p className="visit-map-source small">
      <a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noreferrer">© OpenStreetMap contributors</a>
      {' / '}<a href="https://routing.openstreetmap.de/about.html" target="_blank" rel="noreferrer">도보 경로 FOSSGIS</a>
      {origin && <> / <a href={`https://www.openstreetmap.org/fixthemap?lat=${origin.latitude}&lon=${origin.longitude}&zoom=18`}
        target="_blank" rel="noreferrer">지도 오류 제보</a></>}
    </p>}
  </section>;
}
