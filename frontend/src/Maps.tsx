import { useEffect, useRef, useState } from 'react';
import L from 'leaflet';
import type { MultiPolygon } from 'geojson';
import 'leaflet/dist/leaflet.css';
import { OPEN_STREET_MAP } from './mapTiles';
import { MIN_STORES } from './matching.mjs';
import type { Area, Rental, Store } from './types';
import type { WalkOrigin, WalkRoute } from './cafe/VisitWalk';
import { VISIT_FACILITY_RADIUS, VISIT_ROUTE_RADIUS, type VisitFacility } from './cafe/visitGeometry';

const escape = (text: string) => text.replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]!));

function baseMap(element: HTMLDivElement, center: L.LatLngExpression, zoom: number, zoomAnimation = true) {
  const map = L.map(element, { preferCanvas: true, zoomAnimation }).setView(center, zoom);
  L.tileLayer(OPEN_STREET_MAP.url, {
    maxZoom: OPEN_STREET_MAP.maxZoom, attribution: OPEN_STREET_MAP.attribution,
  }).addTo(map);
  L.control.scale({ imperial: false }).addTo(map);
  return map;
}

export type MapPoint = { code: string; name: string; latitude: number; longitude: number; rank?: number };

export function ResultsMap({ ranked, others, active, onSelect }: {
  ranked: MapPoint[]; others: MapPoint[]; active: string; onSelect: (code: string) => void;
}) {
  const element = useRef<HTMLDivElement>(null);
  const mapRef = useRef<L.Map | null>(null);
  const layerRef = useRef<L.LayerGroup | null>(null);
  const markers = useRef(new Map<string, L.Marker>());
  const [tileError, setTileError] = useState(false);

  useEffect(() => {
    if (!element.current) return;
    const map = baseMap(element.current, [37.5665, 126.978], 11);
    mapRef.current = map;
    layerRef.current = L.layerGroup().addTo(map);
    map.eachLayer(layer => { if (layer instanceof L.TileLayer) layer.on('tileerror', () => setTileError(true)); });
    const resize = new ResizeObserver(() => map.invalidateSize());
    resize.observe(element.current);
    return () => { resize.disconnect(); map.remove(); mapRef.current = null; layerRef.current = null; };
  }, []);

  useEffect(() => {
    const map = mapRef.current, layer = layerRef.current;
    if (!map || !layer) return;
    layer.clearLayers();
    markers.current.clear();
    for (const point of others) {
      L.circleMarker([point.latitude, point.longitude], { radius: 4, color: '#B0B8C1', weight: 1, fillColor: '#D1D6DB', fillOpacity: .85 })
        .bindTooltip(escape(point.name)).on('click', () => onSelect(point.code)).addTo(layer);
    }
    for (const point of ranked) {
      const marker = L.marker([point.latitude, point.longitude], { riseOnHover: true, icon: L.divIcon({
        className: 'rank-marker', html: `<span>${point.rank ?? ''}</span>`, iconSize: [30, 30], iconAnchor: [15, 15],
      }) }).bindTooltip(escape(point.name), { direction: 'top', offset: [0, -14] }).on('click', () => onSelect(point.code)).addTo(layer);
      marker.getElement()?.setAttribute('aria-label', `${point.rank}번 후보 ${point.name}`);
      markers.current.set(point.code, marker);
    }
    if (ranked.length) map.fitBounds(L.latLngBounds(ranked.map(p => [p.latitude, p.longitude])), { padding: [40, 40], maxZoom: 14 });
  }, [ranked, others, onSelect]);

  useEffect(() => {
    for (const [code, marker] of markers.current) {
      marker.getElement()?.classList.toggle('rank-marker-active', code === active);
      marker.setZIndexOffset(code === active ? 1000 : 0);
    }
  }, [active, ranked]);

  return <div className="map-shell results-map">
    <div ref={element} className="map-canvas" role="region" aria-label="맞춤 후보 상권 지도" />
    <p className="map-caption">번호는 내 조건에 맞는 순서, 회색 점은 같은 지역의 다른 상권이에요. 표시 위치는 상권 중심점이에요.</p>
    {tileError && <p role="status">배경지도를 불러오지 못했어요. 왼쪽 목록에서 후보를 볼 수 있어요.</p>}
  </div>;
}

const ZONE_STYLE = {
  off: { color: '#6B7684', weight: 1, fillColor: '#8B95A1', fillOpacity: .18 },
  on: { color: '#3182F6', weight: 2, fillColor: '#3182F6', fillOpacity: .32 },
};
const CENTER_STYLE = {
  off: { radius: 3, stroke: false, fillColor: '#6B7684', fillOpacity: 1 },
  on: { radius: 4, stroke: false, fillColor: '#1B64DA', fillOpacity: 1 },
};

export type PickPoint = MapPoint & { radius: number; detail: string };
type Zone = { point: PickPoint; card: string; zone: L.Circle; center: L.CircleMarker };
const CARD = { className: 'zone-card', sticky: true };

export function PickMap({ points, selected, onToggle }: {
  points: PickPoint[]; selected: string[]; onToggle: (code: string) => void;
}) {
  const element = useRef<HTMLDivElement>(null);
  const mapRef = useRef<L.Map | null>(null);
  const layerRef = useRef<L.LayerGroup | null>(null);
  const zones = useRef(new Map<string, Zone>());
  const toggle = useRef(onToggle);
  const chosen = useRef(selected);
  const [tileError, setTileError] = useState(false);

  useEffect(() => { toggle.current = onToggle; chosen.current = selected; }, [onToggle, selected]);

  useEffect(() => {
    if (!element.current) return;
    const map = baseMap(element.current, [37.5665, 126.978], 11);
    mapRef.current = map;
    layerRef.current = L.layerGroup().addTo(map);
    map.eachLayer(layer => { if (layer instanceof L.TileLayer) layer.on('tileerror', () => setTileError(true)); });
    const resize = new ResizeObserver(() => map.invalidateSize());
    resize.observe(element.current);
    return () => { resize.disconnect(); map.remove(); mapRef.current = null; layerRef.current = null; };
  }, []);

  useEffect(() => {
    const map = mapRef.current, layer = layerRef.current;
    if (!map || !layer) return;
    layer.clearLayers();
    zones.current.clear();
    for (const point of points) {
      const latLng: L.LatLngExpression = [point.latitude, point.longitude];
      const card = `<strong>${escape(point.name)}</strong><span>${escape(point.detail)}</span>`;
      const pick = () => toggle.current(point.code);
      const zone = L.circle(latLng, { radius: point.radius, ...ZONE_STYLE.off }).bindTooltip(card, CARD);
      const center = L.circleMarker(latLng, CENTER_STYLE.off);
      zone.on('click', pick).on('mouseover', () => zone.setStyle({ weight: 3 }))
        .on('mouseout', () => zone.setStyle({ weight: chosen.current.includes(point.code) ? ZONE_STYLE.on.weight : ZONE_STYLE.off.weight }));
      center.on('click', pick);
      layer.addLayer(zone).addLayer(center);
      zones.current.set(point.code, { point, card, zone, center });
    }
    if (points.length) map.fitBounds(L.latLngBounds(points.map(p => [p.latitude, p.longitude])), { padding: [24, 24], maxZoom: 15 });
  }, [points]);

  useEffect(() => {
    for (const [code, { point, card, zone, center }] of zones.current) {
      const on = selected.includes(code);
      zone.setStyle(on ? ZONE_STYLE.on : ZONE_STYLE.off);
      center.setStyle(on ? CENTER_STYLE.on : CENTER_STYLE.off);
      center.unbindTooltip();
      if (on) {
        center.bindTooltip(escape(point.name), { permanent: true, direction: 'top', offset: [0, -6], className: 'zone-label' });
        zone.bringToFront(); center.bringToFront();
      } else center.bindTooltip(card, CARD);
    }
  }, [points, selected]);

  return <div className="map-shell pick-map">
    <div ref={element} className="map-canvas" role="region" aria-label="상권 고르기 지도" />
    <div className="map-caption pick-legend">
      <span><i className="zone-swatch on" />고른 상권</span><span><i className="zone-swatch" />고를 수 있는 상권</span>
      <p>원은 상권 넓이만큼 그린 대략적인 범위예요. 실제 경계와는 다를 수 있어요. 원을 누르면 고르거나 뺄 수 있어요.
        카페가 {MIN_STORES}곳 이상이고 이번 분기 자료가 있는 상권만 보여요.</p>
    </div>
    {tileError && <p role="status">배경지도를 불러오지 못했어요. 위 검색창으로 상권을 고를 수 있어요.</p>}
  </div>;
}

export type LocationPoint = { kind: 'rental' | 'store'; id: string };

const locationIcons = {
  rental: L.divIcon({ className: 'location-marker location-marker-rental', iconSize: [24, 24], iconAnchor: [12, 12],
    html: '<span class="location-marker-symbol" aria-hidden="true"><svg viewBox="0 0 24 24"><path d="M5 20h14M7 20V5h10v15M10 9h.1m3.9 0h.1M10 13h.1m3.9 0h.1M11 20v-3h2v3"/></svg></span>' }),
  store: L.divIcon({ className: 'location-marker location-marker-store', iconSize: [22, 22], iconAnchor: [11, 11],
    html: '<span class="location-marker-symbol" aria-hidden="true"><svg viewBox="0 0 24 24"><path d="M4 8h12v4a5 5 0 0 1-5 5H9a5 5 0 0 1-5-5V8Zm12 1h2a2 2 0 0 1 0 4h-2M3 20h15M8 5V3m4 2V3"/></svg></span>' }),
};
const facilityIcon = L.divIcon({ className: 'visit-facility-pin', html: '<span aria-hidden="true"></span>', iconSize: [22, 22], iconAnchor: [11, 11] });

type VisitOverlay = { facilities: VisitFacility[]; active?: VisitFacility; cafes: Set<string>; onSelect: (id: string) => void };

export function LocationMap({ area, rentals, stores, selectedRentalId, selectedStoreId, hovered, radius, onSelectRental, onSelectStore,
  demo, highlightArea = false, walkOrigin, walkRoute, visitOverlay }: {
  area: Area; rentals: Rental[]; stores: Store[]; selectedRentalId: string; selectedStoreId: string;
  hovered: LocationPoint | null; radius?: number;
  onSelectRental: (id: string) => void; onSelectStore: (id: string) => void; demo: boolean; highlightArea?: boolean;
  walkOrigin?: WalkOrigin; walkRoute?: WalkRoute;
  visitOverlay?: VisitOverlay;
}) {
  const element = useRef<HTMLDivElement>(null);
  const markers = useRef<Record<LocationPoint['kind'], Map<string, L.Marker>> | null>(null);
  const mapRef = useRef<L.Map | null>(null);
  const [tileError, setTileError] = useState(false);
  const [outline, setOutline] = useState<{ code: string; geometry: MultiPolygon | null }>();
  const boundary = highlightArea && outline?.code === area.code ? outline.geometry : null;
  useEffect(() => {
    if (!highlightArea) return;
    let cancelled = false;
    import('./cafe/commercialAreaGeometry').then(({ commercialAreaBoundary }) => {
      if (!cancelled) setOutline({ code: area.code, geometry: commercialAreaBoundary(area.code) });
    }).catch(() => {
      if (!cancelled) setOutline({ code: area.code, geometry: null });
    });
    return () => { cancelled = true; };
  }, [area.code, highlightArea]);
  const selectedRental = rentals.find(rental => rental.id === selectedRentalId);
  const selectedStore = stores.find(store => store.id === selectedStoreId);
  const referenceRental = radius ? selectedRental : undefined;
  useEffect(() => {
    if (!element.current) return;
    const map = baseMap(element.current, [area.latitude, area.longitude], 16, false);
    mapRef.current = map;
    const layer = L.layerGroup().addTo(map);
    const byKind = { rental: new Map<string, L.Marker>(), store: new Map<string, L.Marker>() };
    markers.current = byKind;
    map.eachLayer(item => { if (item instanceof L.TileLayer) item.on('tileerror', () => setTileError(true)); });
    let areaBounds: L.LatLngBounds | undefined;
    if (boundary) {
      const rings = boundary.coordinates.flat().map(ring => ring.map(([longitude, latitude]): L.LatLngTuple => [latitude, longitude]));
      L.polygon([[[-85, -180], [-85, 180], [85, 180], [85, -180]], ...rings], {
        fillRule: 'evenodd', stroke: false, fillColor: '#fff', fillOpacity: .78, interactive: false,
      }).addTo(layer);
      areaBounds = L.geoJSON(boundary, {
        interactive: false, style: { color: '#1458a8', weight: 3, fillColor: '#3182f6', fillOpacity: .05 },
      }).addTo(layer).getBounds();
    }

    if (walkRoute && visitOverlay) {
      const corridor = L.polyline(walkRoute.points, {
        color: '#7c3aed', opacity: .16, lineCap: 'round', interactive: false,
      }).addTo(layer);
      const sizeCorridor = () => {
        const center = map.getCenter();
        const meters = map.distance(center, map.containerPointToLatLng(map.latLngToContainerPoint(center).add([100, 0])));
        if (meters > 0) corridor.setStyle({ weight: VISIT_ROUTE_RADIUS * 200 / meters });
      };
      sizeCorridor();
      map.on('zoomend', sizeCorridor);
    }
    const ring = radius && referenceRental ? L.circle([referenceRental.latitude, referenceRental.longitude], { radius, color: '#3182F6', dashArray: '7 6', fillOpacity: .07 }).addTo(layer) : null;
    if (visitOverlay?.active) {
      const facility = visitOverlay.active;
      L.circle([facility.latitude, facility.longitude], {
        radius: VISIT_FACILITY_RADIUS, color: '#08765b', weight: 2, fillColor: '#10b981', fillOpacity: .24,
        interactive: false,
      }).addTo(layer);
    }
    const addMarker = (point: Pick<Rental, 'id' | 'latitude' | 'longitude'>, kind: LocationPoint['kind'], name: string, select: (id: string) => void) => {
      const marker = L.marker([point.latitude, point.longitude], { icon: locationIcons[kind], riseOnHover: true })
        .bindTooltip(escape(name), { direction: 'top', offset: [0, -26] }).on('click', () => select(point.id)).addTo(layer);
      marker.getElement()?.setAttribute('aria-label', `${kind === 'rental' ? '임대 매물' : '카페'} ${name}`);
      marker.getElement()?.classList.toggle('visit-cafe-match', kind === 'store' && !!visitOverlay?.cafes.has(point.id));
      byKind[kind].set(point.id, marker);
    };
    for (const rental of rentals) {
      addMarker(rental, 'rental', rental.title, onSelectRental);
    }
    for (const store of stores) {
      addMarker(store, 'store', store.name, onSelectStore);
    }
    if (walkRoute) L.polyline(walkRoute.points, {
      color: '#6d28d9', weight: 5, opacity: .9, interactive: false,
    }).addTo(layer);
    if (walkOrigin && !visitOverlay?.facilities.some(facility => facility.id === walkOrigin.id)) {
      const start = L.latLng(walkOrigin.latitude, walkOrigin.longitude);
      L.circleMarker(start, { radius: 9, fillColor: '#6d28d9', fillOpacity: 1, color: '#fff', weight: 2 })
        .bindTooltip(escape(walkOrigin.name)).addTo(layer);
    }
    for (const facility of visitOverlay?.facilities ?? []) {
      const active = visitOverlay?.active?.id === facility.id;
      const marker = L.marker([facility.latitude, facility.longitude], { icon: facilityIcon, riseOnHover: true, zIndexOffset: active ? 650 : 200 })
        .bindTooltip(escape(facility.name), { direction: 'top', offset: [0, -10] })
        .on('click', () => visitOverlay?.onSelect(facility.id)).addTo(layer);
      const node = marker.getElement();
      node?.setAttribute('aria-label', `시설 ${facility.name}`);
      node?.setAttribute('aria-pressed', String(active));
      node?.classList.toggle('visit-facility-active', active);
    }
    if (walkRoute && selectedRental) {
      const bounds = L.latLngBounds(walkRoute.points).extend([selectedRental.latitude, selectedRental.longitude]);
      if (walkOrigin) bounds.extend([walkOrigin.latitude, walkOrigin.longitude]);
      if (visitOverlay && ring) bounds.extend(ring.getBounds());
      map.fitBounds(bounds, { padding: [42, 42], maxZoom: 19, animate: false });
    } else if (ring) {
      const bounds = ring.getBounds();
      if (walkOrigin) bounds.extend([walkOrigin.latitude, walkOrigin.longitude]);
      map.fitBounds(bounds, { padding: [22, 22], maxZoom: 17, animate: false });
    }
    else if (areaBounds?.isValid()) map.fitBounds(areaBounds, { padding: [26, 26], maxZoom: 17, animate: false });
    else if (rentals.length + stores.length > 0) {
      map.fitBounds(L.latLngBounds([...rentals, ...stores].map(item => [item.latitude, item.longitude])),
        { padding: [24, 24], maxZoom: 17, animate: false });
    }
    const observer = new ResizeObserver(() => {
      if (mapRef.current === map) map.invalidateSize({ pan: false });
    });
    observer.observe(element.current);
    return () => { observer.disconnect(); markers.current = null; mapRef.current = null; map.remove(); };
  }, [area, boundary, rentals, stores, referenceRental, radius, onSelectRental, onSelectStore, walkOrigin, walkRoute, visitOverlay]);

  useEffect(() => {
    const byKind = markers.current;
    if (!byKind) return;
    for (const [kind, selectedId] of [['rental', selectedRentalId], ['store', selectedStoreId]] as const) {
      for (const [id, marker] of byKind[kind]) {
        const node = marker.getElement();
        const selected = id === selectedId;
        const pointed = hovered?.kind === kind && hovered.id === id;
        node?.classList.toggle('location-marker-selected', selected);
        node?.classList.toggle('location-marker-hovered', pointed);
        node?.setAttribute('aria-pressed', String(selected));
        marker.setZIndexOffset(pointed ? 1000 : selected ? 500 : 0);
      }
    }
  }, [area, boundary, rentals, stores, referenceRental, radius, onSelectRental, onSelectStore, selectedRentalId, selectedStoreId, hovered, walkOrigin, walkRoute, visitOverlay]);

  useEffect(() => {
    const selected = selectedStore ?? selectedRental;
    if (selected) mapRef.current?.panInside([selected.latitude, selected.longitude], { padding: [24, 24], animate: false });
  }, [selectedStore, selectedRental]);
  const mapCaption = boundary ? `파란 테두리는 ${area.name} 상권 경계예요.`
    : demo ? '개발용 예시 위치예요.'
    : radius ? `파란 원은 매물 반경 ${radius}m${walkRoute ? ` / 보라색은 도보 경로와 양옆 ${VISIT_ROUTE_RADIUS}m` : ''}${visitOverlay?.active ? ` / 초록 원은 선택 시설 주변 ${VISIT_FACILITY_RADIUS}m` : ''}`
    : '공개 자료에서 확보한 위치예요.';
  return <div className="map-shell"><div ref={element} className="map-canvas detail-map" role="region" aria-label="임대 매물과 카페 지도" />
    <p className="map-caption">{mapCaption}</p>
    {tileError && <p role="status">배경지도를 불러오지 못했어요. 목록에서 위치와 조건을 볼 수 있어요.</p>}
  </div>;
}
