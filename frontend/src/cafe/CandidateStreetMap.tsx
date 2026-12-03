import { useEffect, useMemo, useRef, useState } from 'react';
import {
  LngLatBounds, Map as StreetMap, Marker, NavigationControl, Popup, ScaleControl,
  type GeoJSONSource, type MapMouseEvent, type MapGeoJSONFeature, type StyleSpecification,
} from 'maplibre-gl';
import type { Feature, FeatureCollection, MultiPolygon, Point, Position } from 'geojson';
import 'maplibre-gl/dist/maplibre-gl.css';
import { OPEN_STREET_MAP } from '../mapTiles';
import type { Area } from '../types';
import outlines from './commercial-area-outlines.json';
import districts from './seoul-districts.json';

const STREET_STYLE: StyleSpecification = {
  version: 8,
  sources: {
    'street-basemap': {
      type: 'raster', tiles: [OPEN_STREET_MAP.url], tileSize: 256,
      maxzoom: OPEN_STREET_MAP.maxZoom, attribution: OPEN_STREET_MAP.attribution,
    },
  },
  layers: [{ id: 'street-basemap', type: 'raster', source: 'street-basemap' }],
};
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

const AREA_COLORS = [
  { fill: '#65b7ca', stroke: '#12586c' },
  { fill: '#b399d7', stroke: '#56397e' },
  { fill: '#efba67', stroke: '#82500b' },
  { fill: '#82bd8a', stroke: '#265b37' },
  { fill: '#e2a1af', stroke: '#87384d' },
];

type CandidateProperties = { name: string; dong: string; fill: string; stroke: string };
type CandidateFeature = Feature<MultiPolygon | Point, CandidateProperties>;
type Candidates = FeatureCollection<MultiPolygon | Point, CandidateProperties>;

function candidateFeature(area: Area): CandidateFeature {
  const outline = outlineByCode[area.code];
  return {
    type: 'Feature',
    id: area.code,
    properties: { name: area.name, dong: area.administrative_dong, ...AREA_COLORS[0] },
    geometry: outline ? boundary(outline) : { type: 'Point', coordinates: [area.longitude, area.latitude] },
  };
}

function colorCandidates(areas: Area[]): CandidateFeature[] {
  const previous: { bounds: LngLatBounds; color: number }[] = [];
  return [...areas].sort((a, b) => a.code.localeCompare(b.code)).map(area => {
    const feature = candidateFeature(area);
    const bounds = new LngLatBounds();
    for (const [lon, lat] of coordinates(feature.geometry)) bounds.extend([lon, lat]);
    const nearbyColors = AREA_COLORS.map(() => 0);
    for (const neighbor of previous) {
      if (bounds.getWest() <= neighbor.bounds.getEast() + .0003 &&
          bounds.getEast() >= neighbor.bounds.getWest() - .0003 &&
          bounds.getSouth() <= neighbor.bounds.getNorth() + .0003 &&
          bounds.getNorth() >= neighbor.bounds.getSouth() - .0003) {
        nearbyColors[neighbor.color]++;
      }
    }
    const color = nearbyColors.indexOf(Math.min(...nearbyColors));
    previous.push({ bounds, color });
    Object.assign(feature.properties, AREA_COLORS[color]);
    return feature;
  });
}

const highlight = ['boolean', ['feature-state', 'active'], false] as const;
const selected = ['boolean', ['feature-state', 'selected'], false] as const;

const DISTRICT_FILTER = (name: string): ['==', ['get', string], string] => ['==', ['get', 'name'], name];

function addLayers(map: StreetMap, district: string) {
  map.addSource('districts', { type: 'geojson', data: districtFeatures });
  map.addSource('candidates', { type: 'geojson', data: { type: 'FeatureCollection', features: [] } });
  map.addLayer({
    id: 'district-context', type: 'fill', source: 'districts',
    paint: { 'fill-color': '#fff', 'fill-opacity': 0 },
  });
  map.addLayer({
    id: 'district-veil', type: 'fill', source: 'districts', filter: DISTRICT_FILTER(district),
    paint: { 'fill-color': '#fff', 'fill-opacity': 0.55 },
  });
  map.addLayer({
    id: 'district-outline', type: 'line', source: 'districts',
    paint: { 'line-color': '#829fba', 'line-width': 1.4, 'line-dasharray': [3, 2] },
  });
  map.addLayer({
    id: 'candidate-fill', type: 'fill', source: 'candidates', filter: ['==', '$type', 'Polygon'],
    paint: {
      'fill-color': ['case', [...highlight], '#37b8a4', [...selected], '#3a85ed', ['get', 'fill']],
      'fill-opacity': ['case', [...highlight], 0.69, [...selected], 0.63, 0.51],
    },
  });
  map.addLayer({
    id: 'candidate-casing', type: 'line', source: 'candidates', filter: ['==', '$type', 'Polygon'],
    layout: { 'line-join': 'round' },
    paint: { 'line-color': '#fff', 'line-opacity': .96, 'line-width': ['case', [...highlight], 6, [...selected], 6, 3.8] },
  });
  map.addLayer({
    id: 'candidate-line', type: 'line', source: 'candidates', filter: ['==', '$type', 'Polygon'],
    layout: { 'line-join': 'round' },
    paint: {
      'line-color': ['case', [...highlight], '#075f57', [...selected], '#103e82', ['get', 'stroke']],
      'line-width': ['case', [...highlight], 3.1, [...selected], 3, 1.65],
    },
  });
  map.addLayer({
    id: 'district-hover-casing', type: 'line', source: 'districts', filter: DISTRICT_FILTER(''),
    paint: { 'line-color': '#fff', 'line-width': 6 },
  });
  map.addLayer({
    id: 'district-hover-line', type: 'line', source: 'districts', filter: DISTRICT_FILTER(''),
    paint: { 'line-color': '#154d75', 'line-width': 3 },
  });
  map.addLayer({
    id: 'candidate-point', type: 'circle', source: 'candidates', filter: ['==', '$type', 'Point'],
    paint: {
      'circle-color': ['case', [...selected], '#1b63c5', ['get', 'stroke']],
      'circle-radius': ['case', [...highlight], 7, 5],
      'circle-stroke-color': '#fff', 'circle-stroke-width': 1,
    },
  });
}

function coordinates(geometry: MultiPolygon | Point) {
  return geometry.type === 'Point' ? [geometry.coordinates] : geometry.coordinates.flat(2);
}

function districtAt(map: StreetMap, point: MapMouseEvent['point'] | [number, number]): string {
  return map.queryRenderedFeatures(point, { layers: ['district-context'] })[0]?.properties?.name ?? '';
}

function placeDistrictLabels(map: StreetMap, selectedDistrict: string) {
  const canvas = map.getCanvas();
  const { clientWidth: width, clientHeight: height } = canvas;
  const centers = new Map(districtFeatures.features.map(feature => {
    const ring = feature.geometry.coordinates[0][0];
    const [lon, lat] = ring.reduce(([x, y], point) => [x + point[0], y + point[1]], [0, 0]);
    return [String(feature.properties?.name), map.project([lon / ring.length, lat / ring.length])];
  }));
  const positions = new Map<string, { point: [number, number]; distance: number }>();
  function consider(name: string, point: [number, number]) {
    const center = centers.get(name);
    if (!center || name === selectedDistrict) return;
    const distance = Math.hypot(center.x - point[0], center.y - point[1]);
    if ((positions.get(name)?.distance ?? Infinity) > distance) positions.set(name, { point, distance });
  }
  for (const [name, { x, y }] of centers) {
    if (x < 36 || y < 28 || x > width - 36 || y > height - 36) continue;
    if (districtAt(map, [x, y]) === name) consider(name, [x, y]);
  }
  for (let y = 36; y < height - 32; y += 46) {
    for (let x = 38; x < width - 36; x += 58) consider(districtAt(map, [x, y]), [x, y]);
  }
  const placed: { name: string; point: [number, number] }[] = [];
  for (const [name, { point }] of [...positions].sort((a, b) => a[1].distance - b[1].distance)) {
    const [x, y] = point;
    if (placed.some(({ point: [px, py] }) => Math.abs(px - x) < 75 && Math.abs(py - y) < 30)) continue;
    placed.push({ name, point });
  }
  return placed;
}

function hitCandidate(map: StreetMap, event: MapMouseEvent): MapGeoJSONFeature | undefined {
  const { x, y } = event.point;
  return map.queryRenderedFeatures(event.point, { layers: ['candidate-fill', 'candidate-point'] })[0]
    ?? map.queryRenderedFeatures([[x - 4, y - 4], [x + 4, y + 4]], { layers: ['candidate-line'] })[0];
}

function BoundaryMap({ features, bounds, picks, active, onActive, onToggle }: {
  features: Candidates; bounds: LngLatBounds; picks: string[]; active: string | null;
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
      const defaultStyle = !picks.includes(code) && active !== code ? { fill: properties.fill, stroke: properties.stroke } : undefined;
      return <g key={code} className={className} style={defaultStyle} onClick={() => onToggle(code)}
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
  const districtCandidates = useMemo(() => colorCandidates(areas), [areas]);
  const features = useMemo<Candidates>(() => ({
    type: 'FeatureCollection',
    features: dong ? districtCandidates.filter(feature => feature.properties.dong === dong) : districtCandidates,
  }), [districtCandidates, dong]);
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
        minZoom: 9, maxZoom: OPEN_STREET_MAP.maxZoom, dragRotate: false, pitchWithRotate: false,
      });
    } catch {
      setStatus('fallback');
      return;
    }
    mapRef.current = map;
    map.addControl(new NavigationControl({ showCompass: false }), 'top-right');
    map.addControl(new ScaleControl({ unit: 'metric' }), 'bottom-left');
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
      addLayers(map, actions.current.district);
      ready = true;
      window.clearTimeout(timer);
      setStatus('ready');
      scheduleLabels();
    });
    map.on('error', () => {
      if (!ready) setStatus('fallback');
    });
    let hoveredCode: string | null = null;
    let hoveredDistrict = '';
    const labels: Marker[] = [];
    function highlightDistrict(name: string) {
      if (!ready || hoveredDistrict === name) return;
      hoveredDistrict = name;
      for (const id of ['district-hover-line', 'district-hover-casing']) map.setFilter(id, DISTRICT_FILTER(name));
    }
    function refreshLabels() {
      labels.splice(0).forEach(label => label.remove());
      if (!ready || !node?.clientWidth) return;
      for (const { name, point } of placeDistrictLabels(map, actions.current.district)) {
        const button = document.createElement('button');
        button.type = 'button';
        button.className = 'neighbor-district-label';
        button.textContent = name;
        button.setAttribute('aria-label', name + ' 상권 보기');
        button.addEventListener('pointerenter', () => highlightDistrict(name));
        button.addEventListener('pointerleave', () => highlightDistrict(''));
        button.addEventListener('focus', () => highlightDistrict(name));
        button.addEventListener('blur', () => highlightDistrict(''));
        button.addEventListener('click', event => { event.stopPropagation(); actions.current.onDistrict(name); });
        labels.push(new Marker({ element: button }).setLngLat(map.unproject(point)).addTo(map));
      }
    }
    function scheduleLabels() {
      map.off('idle', refreshLabels);
      map.once('idle', refreshLabels);
    }
    map.on('moveend', scheduleLabels);
    map.on('resize', scheduleLabels);
    map.on('mousemove', event => {
      if (!ready) return;
      const feature = hitCandidate(map, event);
      const districtName = feature ? '' : districtAt(map, event.point);
      const other = districtName !== actions.current.district ? districtName : '';
      const code = feature ? String(feature.id) : null;
      if (hoveredCode !== code || hoveredDistrict !== other) {
        hoveredCode = code;
        actions.current.onActive(code);
        const name = feature?.properties.name ?? other;
        if (name) popup.setText(name);
        highlightDistrict(other);
      }
      map.getCanvas().style.cursor = feature || other ? 'pointer' : '';
      if (feature || other) {
        popup.setLngLat(event.lngLat);
        if (!popup.isOpen()) popup.addTo(map);
      } else popup.remove();
    });
    map.getCanvas().addEventListener('mouseleave', clearHover);
    map.on('movestart', clearHover);
    function clearHover() {
      hoveredCode = null;
      actions.current.onActive(null);
      highlightDistrict('');
      popup.remove();
    }
    map.on('click', event => {
      if (!ready) return;
      const feature = hitCandidate(map, event);
      if (feature) {
        actions.current.onToggle(String(feature.id));
        return;
      }
      const other = districtAt(map, event.point);
      if (other && other !== actions.current.district) actions.current.onDistrict(other);
    });

    return () => {
      window.clearTimeout(timer);
      observer.disconnect();
      map.getCanvas().removeEventListener('mouseleave', clearHover);
      popup.remove();
      labels.forEach(label => label.remove());
      map.remove();
      mapRef.current = null;
    };
  }, []);

  useEffect(() => {
    const map = mapRef.current;
    if (!map || status !== 'ready') return;
    map.setFilter('district-veil', DISTRICT_FILTER(district));
    map.getSource<GeoJSONSource>('candidates')?.setData(features);
    if (!bounds.isEmpty()) map.fitBounds(bounds, { padding: 36, maxZoom: 16.5, duration: 0 });
  }, [features, bounds, district, status]);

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
