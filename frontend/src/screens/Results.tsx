import { Fragment, useCallback, useMemo, useState } from 'react';
import { CONCERNS, MAX_CONCERNS, type ConcernKey, type DiagnoseStep, type Profile } from '../concerns.mjs';
import { cautions, MIN_RENT_SAMPLES, MIN_STORES, type ScreenResult } from '../matching.mjs';
import { ResultsMap, type MapPoint } from '../Maps';
import { MAX_CANDIDATES } from '../selection.mjs';
import type { Area } from '../types';
import { concernShort, InsightRow, MatchBar, matchValue, missingFirst, shownConcerns } from './shared';

const PAGE = 10;

function PriorityEditor({ profile, onProfile }: { profile: Profile; onProfile: (profile: Profile) => void }) {
  const concerns = profile.concerns;
  const set = (next: ConcernKey[]) => onProfile({ ...profile, concerns: next });
  return <div className="priority-editor" aria-label="고민 우선순위">
    {concerns.map((key, index) => <span className="priority-chip" key={key}>
      <b>{index + 1}</b>{concernShort(key)}
      {index > 0 && <button type="button" aria-label={`${concernShort(key)} 우선순위 올리기`}
        onClick={() => set([...concerns.slice(0, index - 1), key, concerns[index - 1], ...concerns.slice(index + 1)])}>↑</button>}
      {concerns.length > 1 && <button type="button" aria-label={`${concernShort(key)} 빼기`} onClick={() => set(concerns.filter(k => k !== key))}>×</button>}
    </span>)}
    {concerns.length < MAX_CONCERNS && CONCERNS.filter(c => !concerns.includes(c.key)).map(c =>
      <button type="button" className="priority-add" key={c.key} onClick={() => set([...concerns, c.key])}>+ {c.short}</button>)}
  </div>;
}

function ResultCard({ result, rank, area, profile, quarter, picked, active, onTogglePick, onOpen, onHover }: {
  result: ScreenResult; rank: number; area: Area; profile: Profile; quarter: string; picked: boolean; active: boolean;
  onTogglePick: () => void; onOpen: () => void; onHover: (hovered: boolean) => void;
}) {
  const caution = cautions(result, profile)[0];
  return <li className={`result-card${active ? ' active' : ''}`} data-code={result.code}
    onMouseEnter={() => onHover(true)} onMouseLeave={() => onHover(false)}>
    <span className="result-rank" aria-label={`${rank}번째`}>{rank}</span>
    <div className="result-body">
      <div className="result-head">
        <div><h2><button type="button" onClick={onOpen}>{area.name}</button></h2><p>{area.district} · {area.administrative_dong} · 카페 {result.item.store_count}곳</p></div>
        {matchValue(result, profile) != null && <MatchBar value={matchValue(result, profile)!} />}
      </div>
      <ul className="insights">{shownConcerns(profile).map((key, i) =>
        <InsightRow key={key} concern={key} result={result} profile={profile} quarter={quarter} rank={profile.concerns.length ? i + 1 : undefined} />)}
      </ul>
      {caution && <p className="caution">{caution}</p>}
      <div className="result-actions">
        <button type="button" aria-pressed={picked} onClick={onTogglePick}>{picked ? '비교함에서 빼기' : '비교함에 담기'}</button>
        <button type="button" className="primary" onClick={onOpen}>자세히 보기</button>
      </div>
    </div>
  </li>;
}

export default function Results({ ranked, poolSize, excludedCount, profile, areaByCode, quarter, picks, isDemo,
  onTogglePick, onOpen, onEdit, onProfile, onCompare }: {
  ranked: ScreenResult[]; poolSize: number; excludedCount: number; profile: Profile; areaByCode: Map<string, Area>;
  quarter: string; picks: string[]; isDemo: boolean;
  onTogglePick: (code: string) => void; onOpen: (code: string) => void; onEdit: (step: DiagnoseStep) => void; onProfile: (profile: Profile) => void;
  onCompare: (codes: string[]) => void;
}) {
  const [limit, setLimit] = useState(PAGE);
  const [active, setActive] = useState('');
  const visible = ranked.slice(0, limit);
  const regionLabel = profile.districts.length ? profile.districts.join('·') : '서울 전체';
  const picked = profile.areas.length;
  const concernText = profile.concerns.map(concernShort).join('·');
  const points = useMemo(() => {
    const toPoint = (result: ScreenResult, rank?: number): MapPoint | null => {
      const area = areaByCode.get(result.code);
      return area ? { code: area.code, name: area.name, latitude: area.latitude, longitude: area.longitude, rank } : null;
    };
    return {
      ranked: ranked.slice(0, limit).map((r, i) => toPoint(r, i + 1)).filter((p): p is MapPoint => p != null),
      others: ranked.slice(limit).map(r => toPoint(r)).filter((p): p is MapPoint => p != null),
    };
  }, [ranked, limit, areaByCode]);
  const selectOnMap = useCallback((code: string) => {
    setActive(code);
    document.querySelector(`.result-card[data-code="${CSS.escape(code)}"]`)?.scrollIntoView({ behavior: 'smooth', block: 'center' });
    const index = ranked.findIndex(r => r.code === code);
    if (index >= 0) setLimit(current => Math.max(current, Math.ceil((index + 1) / PAGE) * PAGE));
  }, [ranked]);

  return <div className="results">
    <header className="results-head">
      {picked ? <>
        <p className="eyebrow">직접 고른 상권 {picked}곳</p>
        <h1><em>{concernText}</em> 고민으로 본 고른 상권 순서</h1>
        <p className="muted">고르신 상권을 카페가 {MIN_STORES}곳 이상인 서울 상권 {poolSize.toLocaleString('ko-KR')}곳과 같은 기준으로 계산해
          내 조건에 맞는 순서로 보여드려요. 추천이 아니라 먼저 살펴볼 순서예요.
          {picked > ranked.length && ` 고르신 상권 중 ${picked - ranked.length}곳은 이번 분기 자료가 부족해 순서에서 빠졌어요.`}</p>
        {ranked.length > 1 && <button type="button" className="primary compare-picked"
          onClick={() => onCompare(ranked.slice(0, MAX_CANDIDATES).map(r => r.code))}>
          {ranked.length > MAX_CANDIDATES ? `순서대로 ${MAX_CANDIDATES}곳 바로 비교하기` : `고른 ${ranked.length}곳 바로 비교하기`}</button>}
      </> : <>
        <p className="eyebrow">{regionLabel}에서 찾은 결과</p>
        <h1><em>{concernText}</em> 고민에 맞춰 찾은 상권</h1>
        <p className="muted">카페가 {MIN_STORES}곳 이상인 서울 상권 {poolSize.toLocaleString('ko-KR')}곳의 데이터를 비교해 {regionLabel} {ranked.length.toLocaleString('ko-KR')}곳을
          내 조건에 맞는 순서로 보여드려요. 추천이 아니라 먼저 살펴볼 순서예요.</p>
      </>}
      <div className="results-tools">
        <PriorityEditor profile={profile} onProfile={onProfile} />
        <button type="button" className="link" onClick={() => onEdit('region')}>{picked ? '상권 다시 고르기' : '지역 바꾸기'}</button>
        {profile.concerns.includes('demand') && <button type="button" className="link" onClick={() => onEdit('customers')}>손님 조건 바꾸기</button>}
        {profile.concerns.includes('rent') && <button type="button" className="link" onClick={() => onEdit('budget')}>평수·예산 바꾸기</button>}
      </div>
      {isDemo && <p className="notice">개발용 가상 자료 5개 상권으로 계산한 결과예요. 실제 서울 전체 결과는 Supabase 연결 시 확인할 수 있어요.</p>}
    </header>

    {ranked.length ? <div className="results-layout">
      <div>
        <ol className="result-list">{visible.map((result, index) => {
          const area = areaByCode.get(result.code);
          const divider = missingFirst(result, profile) && (index === 0 || !missingFirst(visible[index - 1], profile));
          return area && <Fragment key={result.code}>
            {divider && <li className="result-divider">여기부터는 1순위 고민({concernShort(profile.concerns[0])}) 자료가 없는 상권이에요.
              나머지 고민만으로 정렬했기 때문에 맞춤도를 표시하지 않아요.</li>}
            <ResultCard result={result} rank={index + 1} area={area} profile={profile} quarter={quarter}
              picked={picks.includes(result.code)} active={active === result.code}
              onTogglePick={() => onTogglePick(result.code)} onOpen={() => onOpen(result.code)}
              onHover={hovered => setActive(hovered ? result.code : '')} />
          </Fragment>;
        })}</ol>
        {limit < ranked.length && <button type="button" className="more" onClick={() => setLimit(limit + PAGE)}>다음 {Math.min(PAGE, ranked.length - limit)}곳 더 보기</button>}
      </div>
      <ResultsMap ranked={points.ranked} others={points.others} active={active} onSelect={selectOnMap} />
    </div> : <div className="empty panel">
      <h2>조건에 맞는 상권이 없어요</h2>
      <p>고르신 {picked ? '상권' : '지역'}에 카페가 {MIN_STORES}곳 이상이면서 이번 분기 자료가 있는 상권이 없어요.</p>
      <button type="button" className="primary" onClick={() => onProfile({ ...profile, districts: [], areas: [] })}>서울 전체로 넓히기</button>
    </div>}

    <details className="panel method">
      <summary>순서는 이렇게 계산했어요</summary>
      <ol>
        <li>이번 분기 카페 통계가 있고 카페가 {MIN_STORES}곳 이상인 서울 상권만 비교해요. 카페가 1~2곳이면 평균이 한 가게의 실적이 되기 때문이에요. 이번에 제외된 상권은 {excludedCount.toLocaleString('ko-KR')}곳이에요.</li>
        <li>각 지표를 서울 전체 대상 상권 안에서 백분위(0~100)로 바꿔요. 월세 부담과 폐업률은 낮을수록 높은 점수예요.</li>
        <li>매출 = 카페 한 곳 평균 매출 70% + 그 1년 변화 30%. 경쟁 = 한 곳당 매출 1년 변화 50% + 폐업률 50%. 손님 = 한 곳당 결제 수 50% + 고른 손님 조건 50%. 임대료 = 월평균 매출 대비 예상 월세. 전망 = 다음 두 분기 한 곳당 매출 예측 변화.</li>
        <li>고민 우선순위에 3:2:1 가중치를 줘서 평균해요. 자료가 없는 고민은 0점으로 채우지 않고 빼고 계산해요. 1순위 고민의 자료가 없는 상권은 뒤로 보내요.</li>
        <li>예상 월세는 면적과 월세가 확인된 매물이 {MIN_RENT_SAMPLES}건 이상일 때만, 매물별 면적당 월세의 중앙값으로 계산해요. 보증금과 관리비는 빠져 있어요.</li>
      </ol>
      <p className="muted">상권 평균과 예측은 개별 가게의 매출이나 창업 성공을 보장하지 않아요.</p>
    </details>
  </div>;
}
