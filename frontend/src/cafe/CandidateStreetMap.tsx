import { useEffect, useMemo, useRef, useState } from 'react';
import {
  LngLatBounds, Map as StreetMap, NavigationControl, Popup,
  type GeoJSONSource, type MapMouseEvent, type MapGeoJSONFeature,
} from 'maplibre-gl';
import type { Feature, FeatureCollection, MultiPolygon, Point, Position } from 'geojson';
import 'maplibre-gl/dist/maplibre-gl.css';
import type { Area } from '../types';
import outlines from './commercial-area-outlines.json';
import districts from './seoul-districts.json';

const STREET_STYLE = 'https://tiles.openfreemap.org/styles/positron';
const OUTLINE_X_SCALE = 2000 * Math.cos(37.56 * Math.PI / 180);
const outlineByCode: Record<string, string> = outlines;
const districtFeatures: FeatureCollection<MultiPolygon> = {
  type: 'FeatureCollection',
  features: districts.map(({ name, rings }) => ({
    type: 'Feature', properties: { name },
    geometry: { type: 'MultiPolygon', coordinates: rings.map(ring => [closeRing(ring)]) },
  })),
};

function closeRing(ring: Position[]): Position[] {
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

function candidateFeature(area: Area): Feature<MultiPolygon | Point> {
  const outline = outlineByCode[area.code];
  return {
    type: 'Feature',
    id: area.code,
    properties: { name: area.name },
    geometry: outline ? boundary(outline) : { type: 'Point', coordinates: [area.longitude, area.latitude] },
  };
}

const highlight = ['boolean', ['feature-state', 'active'], false] as const;
const selected = ['boolean', ['feature-state', 'selected'], false] as const;

function addLayers(map: StreetMap) {
  map.addSource('districts', { type: 'geojson', data: districtFeatures });
  map.addSource('candidates', { type: 'geojson', data: { type: 'FeatureCollection', features: [] } });
  const before = map.getStyle().layers.find(layer => layer.type === 'symbol')?.id;
  map.addLayer({
    id: 'district-context', type: 'fill', source: 'districts',
    paint: { 'fill-color': '#829fba', 'fill-opacity': 0.04 },
  }, before);
  map.addLayer({
    id: 'district-outline', type: 'line', source: 'districts',
    paint: { 'line-color': '#829fba', 'line-width': 1.4, 'line-dasharray': [3, 2] },
  }, before);
  map.addLayer({
    id: 'candidate-fill', type: 'fill', source: 'candidates', filter: ['==', '$type', 'Polygon'],
    paint: {
      'fill-color': ['case', [...highlight], '#0d8a7b', [...selected], '#1b63c5', '#387bc6'],
      'fill-opacity': ['case', [...highlight], 0.42, [...selected], 0.33, 0.16],
    },
  }, before);
  map.addLayer({
    id: 'candidate-line', type: 'line', source: 'candidates', filter: ['==', '$type', 'Polygon'],
    paint: {
      'line-color': ['case', [...highlight], '#087168', [...selected], '#1552a6', '#3776b7'],
      'line-width': ['case', [...highlight], 3, [...selected], 2, 1.1],
    },
  }, before);
  map.addLayer({
    id: 'candidate-point', type: 'circle', source: 'candidates', filter: ['==', '$type', 'Point'],
    paint: {
      'circle-color': ['case', [...selected], '#1b63c5', '#607d98'],
      'circle-radius': ['case', [...highlight], 7, 5],
      'circle-stroke-color': '#fff', 'circle-stroke-width': 1,
    },
  }, before);
}

function coordinates(geometry: MultiPolygon | Point) {
  return geometry.type === 'Point' ? [geometry.coordinates] : geometry.coordinates.flat(2);
}

function hitCandidate(map: StreetMap, event: MapMouseEvent): MapGeoJSONFeature | undefined {
  const { x, y } = event.point;
  return map.queryRenderedFeatures(event.point, { layers: ['candidate-fill', 'candidate-point'] })[0]
    ?? map.queryRenderedFeatures([[x - 4, y - 4], [x + 4, y + 4]], { layers: ['candidate-line'] })[0];
}

function BoundaryMap({ features, bounds, picks, active, onActive, onToggle }: {
  features: FeatureCollection<MultiPolygon | Point>; bounds: LngLatBounds; picks: string[]; active: string | null;
  onActive: (code: string | null) => void; onToggle: (code: string) => void;
}) {
  const scale = Math.min(600 / Math.max((bounds.getEast() - bounds.getWest()) * .79, .001),
    400 / Math.max(bounds.getNorth() - bounds.getSouth(), .001));
  const center = bounds.getCenter();
  const project = ([lon, lat]: Position) => [320 + (lon - center.lng) * scale * .79, 220 - (lat - center.lat) * scale];
  return <svg className="seoul-svg candidate-boundaries" viewBox="0 0 640 440" aria-label="상권 경계 지도">
    {features.features.map(({ id, properties, geometry }) => {
      const code = String(id);
      const className = 'candidate-boundary' + (picks.includes(code) ? ' selected' : '') + (active === code ? ' active' : '');
      return <g key={code} className={className} onClick={() => onToggle(code)}
        onPointerEnter={() => onActive(code)} onPointerLeave={() => onActive(null)}>
        {geometry.type === 'Point'
          ? <circle cx={project(geometry.coordinates)[0]} cy={project(geometry.coordinates)[1]} r={5} />
          : <path vectorEffect="non-scaling-stroke" fillRule="evenodd" d={geometry.coordinates.flat()
              .map(ring => 'M' + ring.map(point => project(point).join(',')).join('L') + 'Z').join(' ')} />}
        <title>{properties?.name}</title>
      </g>;
    })}
  </svg>;
}

export default function CandidateStreetMap({ district, dong, areas, picks, active, onActive, onDistrict, onToggle }: {
  district: string; dong: string; areas: Area[]; picks: string[]; active: string | null;
  onActive: (code: string | null) => void; onDistrict: (name: string) => void; onToggle: (code: string) => void;
}) {
  const container = useRef<HTMLDivElement>(null);
  const mapRef = useRef<StreetMap | null>(null);
  const actions = useRef({ district, onActive, onDistrict, onToggle });
  const [status, setStatus] = useState<'loading' | 'ready' | 'fallback'>('loading');
  const features = useMemo<FeatureCollection<MultiPolygon | Point>>(() => ({
    type: 'FeatureCollection', features: areas.map(candidateFeature),
  }), [areas]);
  const bounds = useMemo(() => {
    const next = new LngLatBounds();
    const districtFeature = districtFeatures.features.find(feature => feature.properties?.name === district);
    if (districtFeature && (!dong || !features.features.length)) {
      for (const [lon, lat] of coordinates(districtFeature.geometry)) next.extend([lon, lat]);
    }
    for (const feature of features.features) {
      for (const [lon, lat] of coordinates(feature.geometry)) next.extend([lon, lat]);
    }
    return next;
  }, [district, dong, features]);

  useEffect(() => {
    actions.current = { district, onActive, onDistrict, onToggle };
  }, [district, onActive, onDistrict, onToggle]);

  useEffect(() => {
    const node = container.current;
    if (!node) return;
    let map: StreetMap;
    try {
      map = new StreetMap({
        container: node, style: STREET_STYLE, center: [126.98, 37.56], zoom: 12,
        localIdeographFontFamily: '"Malgun Gothic", "Noto Sans KR", sans-serif',
        minZoom: 9, maxZoom: 19, dragRotate: false, pitchWithRotate: false,
      });
    } catch {
      setStatus('fallback');
      return;
    }
    mapRef.current = map;
    map.addControl(new NavigationControl({ showCompass: false }), 'top-right');
    let ready = false;
    const timer = window.setTimeout(() => {
      if (!ready) setStatus('fallback');
    }, 8500);
    const popup = new Popup({ closeButton: false, closeOnClick: false, focusAfterOpen: false, offset: 10 });
    const observer = new ResizeObserver(() => {
      if (node.clientWidth) map.resize();
    });
    observer.observe(node);

    map.once('style.load', () => {
      addLayers(map);
      ready = true;
      window.clearTimeout(timer);
      setStatus('ready');
    });
    map.on('error', () => {
      if (!ready) setStatus('fallback');
    });
    let hoveredCode: string | null = null;
    map.on('mousemove', event => {
      if (!ready) return;
      const feature = hitCandidate(map, event);
      map.getCanvas().style.cursor = feature ? 'pointer' : '';
      const code = feature ? String(feature.id) : null;
      if (hoveredCode !== code) {
        hoveredCode = code;
        actions.current.onActive(code);
        if (feature) popup.setText(feature.properties.name);
      }
      if (feature) {
        popup.setLngLat(event.lngLat);
        if (!popup.isOpen()) popup.addTo(map);
      } else popup.remove();
    });
    map.getCanvas().addEventListener('mouseleave', clearHover);
    map.on('movestart', clearHover);
    function clearHover() {
      hoveredCode = null;
      actions.current.onActive(null);
      popup.remove();
    }
    map.on('click', event => {
      if (!ready) return;
      const feature = hitCandidate(map, event);
      if (feature) {
        actions.current.onToggle(String(feature.id));
        return;
      }
      const other = map.queryRenderedFeatures(event.point, { layers: ['district-context'] })[0]?.properties?.name;
      if (other && other !== actions.current.district) actions.current.onDistrict(other);
    });

    return () => {
      window.clearTimeout(timer);
      observer.disconnect();
      map.getCanvas().removeEventListener('mouseleave', clearHover);
      popup.remove();
      map.remove();
      mapRef.current = null;
    };
  }, []);

  useEffect(() => {
    const map = mapRef.current;
    if (!map || status !== 'ready') return;
    map.getSource<GeoJSONSource>('candidates')?.setData(features);
    if (!bounds.isEmpty()) map.fitBounds(bounds, { padding: 36, maxZoom: 16.5, duration: 0 });
  }, [features, bounds, status]);

  useEffect(() => {
    const map = mapRef.current;
    if (!map || status !== 'ready') return;
    for (const { id } of features.features) {
      const code = String(id);
      map.setFeatureState({ source: 'candidates', id: code }, { active: code === active, selected: picks.includes(code) });
    }
  }, [features, active, picks, status]);

  return <div className="candidate-street-frame">
    <div ref={container} className="candidate-street-map" role="region" aria-label={district + ' 상세 상권 지도'} aria-hidden={status !== 'ready'} />
    {status !== 'ready' && !bounds.isEmpty() && <BoundaryMap features={features} bounds={bounds} picks={picks}
      active={active} onActive={onActive} onToggle={onToggle} />}
    {status === 'fallback' && <p className="candidate-map-status" role="status">도로 지도를 불러오지 못했어요. 상권 경계는 선택할 수 있어요.</p>}
  </div>;
}
