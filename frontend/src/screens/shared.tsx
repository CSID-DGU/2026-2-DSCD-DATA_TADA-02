import { useId, useState } from 'react';
import { CONCERNS, type ConcernKey, type Profile } from '../concerns.mjs';
import { concernInsight, grade, GRADE_LABELS, type ScreenResult } from '../matching.mjs';
import type { Area } from '../types';

export const quarterLabel = (quarter: string) => `${quarter.slice(0, 4)}년 ${quarter.slice(-1)}분기`;
export const concernShort = (key: ConcernKey) => CONCERNS.find(concern => concern.key === key)!.short;
export const shownConcerns = (profile: Profile): ConcernKey[] => profile.concerns.length ? profile.concerns : CONCERNS.map(c => c.key);
export const missingFirst = (result: ScreenResult, profile: Profile) => profile.concerns.length > 0 && result.scores[profile.concerns[0]] == null;
export const regionLabel = (profile: Profile, districtOf: (code: string) => string | undefined) => profile.districts.length
  ? profile.districts.map(district => {
    const picked = profile.areas.filter(code => districtOf(code) === district).length;
    return picked ? `${district} ${picked}곳` : district;
  }).join('·')
  : '서울 전체';
export const matchValue = (result: ScreenResult | undefined, profile: Profile) => result && !missingFirst(result, profile) ? result.total : null;
const shortWon = (krw: number) => krw >= 1e8 ? `${(krw / 1e8).toLocaleString('ko-KR', { maximumFractionDigits: 1 })}억` : `${Math.round(krw / 1e4).toLocaleString('ko-KR')}만`;
export const wonRange = (low: number, high: number) => `${shortWon(low)}~${shortWon(high)} 원`;
export const wonShort = (krw: number) => `${shortWon(krw)} 원`;

export function GradeBadge({ score }: { score: number | null }) {
  const value = grade(score);
  return <span className={`grade grade-${value}`}>{GRADE_LABELS[value]}</span>;
}

export function InsightRow({ concern, result, profile, quarter, rank }: {
  concern: ConcernKey; result: ScreenResult; profile: Profile; quarter: string; rank?: number;
}) {
  const insight = concernInsight(concern, result, profile, quarter);
  return <li className="insight">
    <span className="insight-label">{rank != null && <b>{rank}</b>}{concernShort(concern)}</span>
    <GradeBadge score={result.scores[concern]} />
    <strong className="insight-value">{insight.value}</strong>
    <span className="insight-text">{insight.text}</span>
  </li>;
}

export function MatchBar({ value }: { value: number }) {
  return <div className="match" title="고르신 고민의 점수를 우선순위 3:2:1로 평균한 값">
    <span>내 조건 맞춤도</span>
    <div className="match-track" aria-hidden="true"><i style={{ width: `${Math.max(3, value)}%` }} /></div>
    <strong>{Math.round(value)}</strong>
  </div>;
}

export function AreaSearch({ areas, onPick, label, placeholder }: {
  areas: Area[]; onPick: (code: string) => void; label: string; placeholder: string;
}) {
  const id = useId();
  const [query, setQuery] = useState('');
  const text = query.trim();
  const matches = text ? areas.filter(a => `${a.name} ${a.district} ${a.administrative_dong}`.includes(text)).slice(0, 8) : [];
  return <div className="area-search">
    <label htmlFor={id}>{label}</label>
    <input id={id} value={query} placeholder={placeholder} autoComplete="off" onChange={event => setQuery(event.target.value)} />
    {text && <ul className="area-search-results">
      {matches.map(area => <li key={area.code}><button type="button" onClick={() => onPick(area.code)}>
        <strong>{area.name}</strong><small>{area.district} · {area.administrative_dong}</small>
      </button></li>)}
      {!matches.length && <li className="muted">일치하는 상권이 없어요.</li>}
    </ul>}
  </div>;
}
