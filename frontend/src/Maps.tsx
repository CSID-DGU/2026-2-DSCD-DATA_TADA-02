import { useEffect, useRef, useState } from 'react';
import L from 'leaflet';
import 'leaflet/dist/leaflet.css';
import { MIN_STORES } from './matching.mjs';
import type { Area, Rental, Store } from './types';

const escape = (text: string) => text.replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]!));

function baseMap(element: HTMLDivElement, center: L.LatLngExpression, zoom: number) {
  const map = L.map(element, { preferCanvas: true }).setView(center, zoom);
  L.tileLayer('https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png', {
    maxZoom: 19, attribution: '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap contributors</a>',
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

const PICK_STYLE = {
  off: { radius: 6, color: '#FFFFFF', weight: 1.5, fillColor: '#6B7684', fillOpacity: .9 },
  on: { radius: 8, color: '#FFFFFF', weight: 2, fillColor: '#3182F6', fillOpacity: 1 },
};

export function PickMap({ points, selected, onToggle }: {
  points: MapPoint[]; selected: string[]; onToggle: (code: string) => void;
}) {
  const element = useRef<HTMLDivElement>(null);
  const mapRef = useRef<L.Map | null>(null);
  const layerRef = useRef<L.LayerGroup | null>(null);
  const markers = useRef(new Map<string, L.CircleMarker>());
  const toggle = useRef(onToggle);
  const [tileError, setTileError] = useState(false);

  useEffect(() => { toggle.current = onToggle; }, [onToggle]);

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
    for (const point of points) {
      markers.current.set(point.code, L.circleMarker([point.latitude, point.longitude], PICK_STYLE.off)
        .bindTooltip(escape(point.name)).on('click', () => toggle.current(point.code)).addTo(layer));
    }
    if (points.length) map.fitBounds(L.latLngBounds(points.map(p => [p.latitude, p.longitude])), { padding: [24, 24], maxZoom: 15 });
  }, [points]);

  useEffect(() => {
    for (const [code, marker] of markers.current) {
      const on = selected.includes(code);
      marker.setStyle(on ? PICK_STYLE.on : PICK_STYLE.off);
      if (on) marker.bringToFront();
    }
  }, [points, selected]);

  return <div className="map-shell pick-map">
    <div ref={element} className="map-canvas" role="region" aria-label="상권 고르기 지도" />
    <p className="map-caption">점을 누르면 고르거나 뺄 수 있어요. 파란 점이 고른 상권, 회색 점이 고를 수 있는 상권이에요. 카페가 {MIN_STORES}곳 이상이고 이번 분기 자료가 있는 상권만 보여요.</p>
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

export function LocationMap({ area, rentals, stores, selectedRentalId, selectedStoreId, hovered, radius, onSelectRental, onSelectStore, demo }: {
  area: Area; rentals: Rental[]; stores: Store[]; selectedRentalId: string; selectedStoreId: string;
  hovered: LocationPoint | null; radius?: number;
  onSelectRental: (id: string) => void; onSelectStore: (id: string) => void; demo: boolean;
}) {
  const element = useRef<HTMLDivElement>(null);
  const markers = useRef<Record<LocationPoint['kind'], Map<string, L.Marker>> | null>(null);
  const mapRef = useRef<L.Map | null>(null);
  const [tileError, setTileError] = useState(false);
  const selectedRental = rentals.find(rental => rental.id === selectedRentalId);
  const selectedStore = stores.find(store => store.id === selectedStoreId);
  const referenceRental = radius ? selectedRental : undefined;
  useEffect(() => {
    if (!element.current) return;
    const map = baseMap(element.current, [area.latitude, area.longitude], 16);
    mapRef.current = map;
    const layer = L.layerGroup().addTo(map);
    const byKind = { rental: new Map<string, L.Marker>(), store: new Map<string, L.Marker>() };
    markers.current = byKind;
    map.eachLayer(item => { if (item instanceof L.TileLayer) item.on('tileerror', () => setTileError(true)); });
    const ring = radius && referenceRental ? L.circle([referenceRental.latitude, referenceRental.longitude], { radius, color: '#3182F6', dashArray: '7 6', fillOpacity: .07 }).addTo(layer) : null;
    const addMarker = (point: Pick<Rental, 'id' | 'latitude' | 'longitude'>, kind: LocationPoint['kind'], name: string, select: (id: string) => void) => {
      const marker = L.marker([point.latitude, point.longitude], { icon: locationIcons[kind], riseOnHover: true })
        .bindTooltip(escape(name), { direction: 'top', offset: [0, -26] }).on('click', () => select(point.id)).addTo(layer);
      marker.getElement()?.setAttribute('aria-label', `${kind === 'rental' ? '임대 매물' : '카페'} ${name}`);
      byKind[kind].set(point.id, marker);
    };
    for (const rental of rentals) {
      addMarker(rental, 'rental', rental.title, onSelectRental);
    }
    for (const store of stores) {
      addMarker(store, 'store', store.name, onSelectStore);
    }
    if (ring) map.fitBounds(ring.getBounds(), { padding: [22, 22], maxZoom: 17 });
    else if (rentals.length + stores.length > 0) {
      map.fitBounds(L.latLngBounds([...rentals, ...stores].map(item => [item.latitude, item.longitude])), { padding: [24, 24], maxZoom: 17 });
    }
    const observer = new ResizeObserver(() => map.invalidateSize()); observer.observe(element.current);
    return () => { observer.disconnect(); markers.current = null; mapRef.current = null; map.remove(); };
  }, [area, rentals, stores, referenceRental, radius, onSelectRental, onSelectStore]);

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
  }, [area, rentals, stores, referenceRental, radius, onSelectRental, onSelectStore, selectedRentalId, selectedStoreId, hovered]);

  useEffect(() => {
    const selected = selectedStore ?? selectedRental;
    if (selected) mapRef.current?.panInside([selected.latitude, selected.longitude], { padding: [24, 24] });
  }, [selectedStore, selectedRental]);
  return <div className="map-shell"><div ref={element} className="map-canvas detail-map" role="region" aria-label="임대 매물과 카페 지도" /><p className="map-caption">{demo ? '개발용 예시 위치예요.' : '공개 자료에서 확보한 위치예요.'}</p>{tileError && <p role="status">배경지도를 불러오지 못했어요. 왼쪽 목록에서 위치와 조건을 볼 수 있어요.</p>}</div>;
}
