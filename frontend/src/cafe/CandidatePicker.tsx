import { useMemo, useState } from 'react';
import type { Area, MarketArea } from '../types';
import { measure, MISSING } from '../cafeMetrics';
import districts from './seoul-districts.json';
import SelectionProgress from './SelectionProgress';

const MIN = 2;
const WIDTH = 640;
const HEIGHT = 440;
const PADDING = 20;

type District = typeof districts[number];

// Position names in the wider parts of districts with irregular boundaries.
const DISTRICT_LABEL_ANCHORS: Partial<Record<string, [number, number]>> = {
  강북구: [127.00730, 37.63857],
  구로구: [126.85447, 37.49396],
  금천구: [126.90801, 37.45099],
  도봉구: [127.03493, 37.66926],
  동대문구: [127.05392, 37.57581],
  마포구: [126.90801, 37.55671],
  서대문구: [126.93477, 37.57377],
  서초구: [127.02802, 37.46736],
  성동구: [127.03924, 37.54785],
  양천구: [126.85620, 37.51852],
  영등포구: [126.91232, 37.51920],
  종로구: [126.98140, 37.58263],
};

function project(district?: District) {
  const rings = district ? district.rings : districts.flatMap(item => item.rings);
  const points = rings.flat();
  const x = points.map(([lon]) => lon);
  const y = points.map(([, lat]) => lat);
  const west = Math.min(...x), east = Math.max(...x);
  const south = Math.min(...y), north = Math.max(...y);
  const scale = Math.min((WIDTH - 2 * PADDING) / ((east - west) * .79), (HEIGHT - 2 * PADDING) / (north - south));
  return (lon: number, lat: number) => [
    WIDTH / 2 + (lon - (east + west) / 2) * scale * .79,
    HEIGHT / 2 - (lat - (north + south) / 2) * scale,
  ];
}

function DistrictMap({ district, hoveredDistrict, areas, market, picks, active, onActive, onDistrict, onToggle }: {
  district: string; hoveredDistrict: string | null; areas: Area[]; market: Map<string, MarketArea>; picks: string[]; active: string | null;
  onActive: (code: string | null) => void; onDistrict: (name: string) => void; onToggle: (code: string) => void;
}) {
  const mapDistrict = hoveredDistrict && hoveredDistrict !== district ? '' : district;
  const locate = useMemo(() => project(districts.find(item => item.name === mapDistrict)), [mapDistrict]);
  const shapes = useMemo(() => districts.map(({ name, rings }) => {
    const [ring] = rings;
    const center = DISTRICT_LABEL_ANCHORS[name] ??
      ring.reduce<[number, number]>(([lon, lat], [x, y]) => [lon + x / ring.length, lat + y / ring.length], [0, 0]);
    const [x, y] = locate(...center);
    const path = rings.map(points => `M${points.map(([lon, lat]) => locate(lon, lat).join(',')).join('L')}Z`).join(' ');
    return { name, path, x, y };
  }), [locate]);
  const [dong, setDong] = useState('');
  const current = mapDistrict ? areas.filter(area => !dong || area.administrative_dong === dong) : [];
  const groups = new Map<string, Area[]>();
  if (mapDistrict && !dong) {
    for (const area of areas) {
      const key = area.administrative_dong;
      const group = groups.get(key) ?? [];
      group.push(area);
      groups.set(key, group);
    }
  }
  function chooseDistrict(name: string) { setDong(''); onDistrict(name); }
  const searchArea = current.find(area => area.code === active);

  return <div className="panel pick-map">
    <div className="map-toolbar">
      <strong>{district || '서울 전체'}{dong && <span className="crumb"> / {dong}</span>}</strong>
      {district ? <button className="link" onClick={() => dong ? setDong('') : chooseDistrict('')}>← {dong ? `${district} 전체 보기` : '서울 전체 보기'}</button>
        : <span className="muted small">지도를 누르거나 목록에서 구를 골라 주세요.</span>}
    </div>
    <svg className="seoul-svg" viewBox={`0 0 ${WIDTH} ${HEIGHT}`} aria-label={mapDistrict ? `${mapDistrict} 상권 지도` : '서울 자치구 지도'}>
      {shapes.map(({ name, path }) => (
        <path key={name} className={`gu ${mapDistrict === name ? 'on' : mapDistrict ? 'off' : ''} ${hoveredDistrict === name ? 'preview' : ''}`}
          d={path} fillRule="evenodd" vectorEffect="non-scaling-stroke" onClick={() => chooseDistrict(name)}><title>{name}</title></path>
      ))}
      <g>
        {shapes.filter(({ name }) => name !== mapDistrict).map(({ name, x, y }) => (
          <text key={name} className={hoveredDistrict === name ? 'gu-label preview' : 'gu-label'} x={x} y={y}
            textAnchor="middle" dominantBaseline="central" onClick={() => chooseDistrict(name)}>{name}</text>
        ))}
      </g>
      {current.map(area => {
        const [x, y] = locate(area.longitude, area.latitude);
        const chosen = picks.includes(area.code);
        const marked = active === area.code || chosen;
        return <g key={area.code} className={marked ? 'spot-picked' : undefined}
          onPointerEnter={() => onActive(area.code)} onPointerLeave={() => onActive(null)} onClick={() => onToggle(area.code)}>
          {marked && <circle className="halo" cx={x} cy={y} r={10} />}
          <circle className={`spot ${market.get(area.code)?.average_sales_krw == null ? 'thin' : ''}`} cx={x} cy={y} r={marked ? 6 : 4}>
            <title>{area.name}</title>
          </circle>
        </g>;
      })}
      {!dong && [...groups].map(([name, group]) => {
        if (!name) return null;
        const lon = group.reduce((sum, area) => sum + area.longitude, 0) / group.length;
        const lat = group.reduce((sum, area) => sum + area.latitude, 0) / group.length;
        const [x, y] = locate(lon, lat);
        return <g className="dong-bubble" key={name} transform={`translate(${x},${y})`} onClick={() => setDong(name)}>
          <circle r={12} /><text className="dong-count" y={3.5} textAnchor="middle">{group.length}</text>
          <text className="dong-name" y={24} textAnchor="middle">{name}</text>
          <title>{name} 상권 {group.length}곳</title>
        </g>;
      })}
    </svg>
    <p className="muted small map-hint" aria-live="polite">{searchArea ? searchArea.name : district
      ? '상권 점을 누르면 후보에 담을 수 있어요. 동 이름을 누르면 그 동으로 좁혀 볼 수 있어요.' : '관심 있는 구를 선택해 주세요.'}</p>
    <div className="pick-legend small"><span><i className="dot" />매출 자료 있음</span><span><i className="dot thin" />매출 자료 없음</span><span><i className="dot on" />고른 후보</span></div>
  </div>;
}

export default function CandidatePicker({ areas, market, picks, onToggle, onBack, onNext }: {
  areas: Map<string, Area>; market: Map<string, MarketArea>; picks: string[];
  onToggle: (code: string) => void; onBack: () => void; onNext: () => void;
}) {
  const [district, setDistrict] = useState(() => areas.get(picks.at(-1) ?? '')?.district ?? '');
  const [query, setQuery] = useState('');
  const [hoveredDistrict, setHoveredDistrict] = useState<string | null>(null);
  const [active, setActive] = useState<string | null>(null);
  const all = useMemo(() => [...areas.values()], [areas]);
  const districtAreas = useMemo(() => all.filter(area => area.district === district), [all, district]);
  const districtNames = useMemo(() => [...new Set(all.map(area => area.district).filter(Boolean))].sort((a, b) => a.localeCompare(b, 'ko')), [all]);
  const search = query.trim().toLocaleLowerCase('ko-KR');
  const results = (search ? all.filter(area => `${area.name} ${area.district} ${area.administrative_dong}`.toLocaleLowerCase('ko-KR').includes(search)) : [...districtAreas])
    .sort((a, b) => (market.get(b.code)?.store_count ?? -1) - (market.get(a.code)?.store_count ?? -1) || a.name.localeCompare(b.name, 'ko'));

  return <div className="flow wide-flow">
    <SelectionProgress step={2} />
    <h1>고민 중인 후보 상권을 골라 주세요</h1>
    <p className="muted pick-intro">2~5곳을 고를 수 있어요. 지도에서 구를 고르거나 상권 이름으로 찾아보세요.</p>
    <div className="pick-layout">
      <div className="pick-side">
        <div className="panel district-picker">
          <h3>구를 골라 상권 목록 보기</h3>
          <div className="chip-row district-chips">{districtNames.map(name => <button className="chip" key={name}
            aria-pressed={name === district}
            onPointerEnter={event => { if (event.pointerType !== 'touch') setHoveredDistrict(name); }}
            onPointerLeave={() => setHoveredDistrict(null)} onClick={() => { setDistrict(name === district ? '' : name); setQuery(''); }}>{name}</button>)}</div>
          <div className="district-list">
            <div className="district-list-head">
              <strong>{search ? '검색 결과' : district || '상권 검색'}{(search || district) && ` ${results.length}곳`}</strong>
              <input type="search" aria-label="상권 이름 검색" placeholder="상권명 또는 동 이름" value={query} onChange={event => setQuery(event.target.value)} />
            </div>
            {results.length > 0 && <ul>{results.map(area => {
              const row = market.get(area.code);
              return <li key={area.code}><button className={`district-row ${picks.includes(area.code) ? 'on' : ''}`}
                aria-pressed={picks.includes(area.code)} onPointerEnter={() => setActive(area.code)} onPointerLeave={() => setActive(null)}
                onClick={() => { if (search) setDistrict(area.district); onToggle(area.code); }}>
                <span><strong>{area.name}</strong><small>{area.district} / {area.administrative_dong}</small></span>
                <small className={row?.average_sales_krw == null ? 'warn' : undefined}>
                  {row ? `카페 ${measure(row.store_count, '곳')}` : MISSING}
                </small>
              </button></li>;
            })}</ul>}
            {(search || district) && !results.length && <p className="muted small">조건에 맞는 상권이 없어요.</p>}
          </div>
        </div>
      </div>
      <div className="pick-main">
        <DistrictMap key={district} district={district} hoveredDistrict={hoveredDistrict} areas={districtAreas} market={market} picks={picks}
          active={active} onActive={setActive} onDistrict={name => { setDistrict(name); setQuery(''); }} onToggle={onToggle} />
        <div className={`panel picked-panel ${picks.length ? 'has-picks' : ''}`}>
          <h2>고른 후보 <span className={`pick-count ${picks.length >= MIN ? 'ok' : ''}`}>{picks.length}곳</span></h2>
          <ul className="picked-list">{picks.map((code, index) => {
            const area = areas.get(code)!;
            const row = market.get(code);
            return <li key={code}><b aria-hidden="true">{index + 1}</b><span><strong>{area.name}</strong><small>{area.district} / {row ? `카페 ${measure(row.store_count, '곳')}` : MISSING}</small></span>
              <button className="link" aria-label={`${area.name} 빼기`} onClick={() => onToggle(code)}>빼기</button></li>;
          })}{picks.length < MIN && <li className="empty"><b>{picks.length ? '후보를 하나 더 골라 주세요' : '최소 두 곳을 골라 주세요'}</b></li>}</ul>
        </div>
      </div>
    </div>
    <div className="diagnose-nav"><button onClick={onBack}>이전</button><button className="primary" disabled={picks.length < MIN} onClick={onNext}>비교 결과 보기</button></div>
  </div>;
}
