import { useEffect, useMemo, useState } from 'react';
import { measure } from '../cafeMetrics';
import type { Rental } from '../types';

type Position = { latitude: number; longitude: number };
export type WalkOrigin = Position & { id: string; name: string; type: 'station' | 'exit' };
export type WalkRoute = { points: [number, number][]; meters: number; seconds: number };

const maxExitDistance = 800;
const maxStationDistance = 2_000;
const successCache = new Map<string, WalkRoute>();
let nextRouteRequest = 0;

function straightDistance(start: Position, end: Position) {
  const radians = Math.PI / 180;
  const lat = (end.latitude - start.latitude) * radians;
  const lon = (end.longitude - start.longitude) * radians;
  const chord = Math.sin(lat / 2) ** 2
    + Math.cos(start.latitude * radians) * Math.cos(end.latitude * radians) * Math.sin(lon / 2) ** 2;
  return 12_742_000 * Math.asin(Math.sqrt(Math.min(1, chord)));
}

async function loadOrigins(end: Position) {
  const { default: snapshot } = await import('./seoul-visit-transit.json');
  const candidates = snapshot.points.map(([id, name, lat, lon, type]) => ({
    id: String(id), name: String(name), latitude: Number(lat), longitude: Number(lon),
    type: type === 'exit' ? 'exit' as const : 'station' as const,
  })).map(point => ({ ...point, distance: straightDistance(point, end) }))
    .sort((a, b) => a.distance - b.distance);
  const exits = candidates.filter(point => point.type === 'exit' && point.distance <= maxExitDistance).slice(0, 4);
  const stations = [...new Map(candidates.filter(point => point.type === 'station' && point.distance <= maxStationDistance)
    .reverse().map(point => [point.name, point])).values()].sort((a, b) => a.distance - b.distance).slice(0, 2);
  return [...exits, ...stations];
}

async function fetchWalk(start: WalkOrigin, end: Position, signal: AbortSignal): Promise<WalkRoute> {
  const segment = [start, end].map(point => `${point.longitude},${point.latitude}`).join(';');
  const cached = successCache.get(segment);
  if (cached) return cached;
  if (Date.now() < nextRouteRequest) throw new Error('잠시 후 도보 경로를 다시 요청해 주세요.');
  nextRouteRequest = Date.now() + 1_000;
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
      : !origin ? <p className="muted">등록된 출입구 800m, 역 중심 2km 안에서 출발점을 찾지 못했어요.</p>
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
        <p className="muted small">출입구와 역 중심은 각각 매물까지의 직선거리 순이에요. 도보 경로의 도착점은 광고에 등록된 위치예요.</p>
      </>}
    {!rental.is_demo && <p className="visit-map-source small">
      <a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noreferrer">© OpenStreetMap contributors</a>
      {' / '}<a href="https://routing.openstreetmap.de/about.html" target="_blank" rel="noreferrer">도보 경로 FOSSGIS</a>
      {origin && <> / <a href={`https://www.openstreetmap.org/fixthemap?lat=${origin.latitude}&lon=${origin.longitude}&zoom=18`}
        target="_blank" rel="noreferrer">지도 오류 제보</a></>}
    </p>}
  </section>;
}
