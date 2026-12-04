import { useState } from 'react';
import { CONCERNS, PYEONG_M2, type ConcernKey, type Profile } from '../concerns.mjs';
import ExplanationPanel from '../ExplanationPanel';
import { bestByConcern, concernInsight, quarterDays, type ScreenResult } from '../matching.mjs';
import { useComparisonCommentary } from '../useComparisonCommentary';
import type { Area, Config, MarketArea } from '../types';
import { concernShort, GradeBadge, MatchBar, matchValue, shownConcerns, wonRange } from './shared';

const number = (value: number | null | undefined, digits = 0) => value == null ? '자료 없음' : value.toLocaleString('ko-KR', { maximumFractionDigits: digits });
const signed = (value: number | null | undefined) => value == null ? '자료 없음' : `${value > 0 ? '+' : ''}${number(value, 1)}%`;

export default function Compare({ codes, byCode, areaByCode, marketByCode, profile, quarter, config, onOpen, onRemove, onBack }: {
  codes: string[]; byCode: Map<string, ScreenResult>; areaByCode: Map<string, Area>; marketByCode: Map<string, MarketArea>;
  profile: Profile; quarter: string; config: Config;
  onOpen: (code: string) => void; onRemove: (code: string) => void; onBack: () => void;
}) {
  const [showOthers, setShowOthers] = useState(false);
  const [aiRequested, setAiRequested] = useState(false);
  const areas = codes.map(code => areaByCode.get(code)).filter((a): a is Area => a != null);
  const results = areas.map(area => byCode.get(area.code));
  const valid = results.filter((r): r is ScreenResult => r != null);
  const primary = shownConcerns(profile);
  const others = CONCERNS.map(c => c.key).filter(key => !primary.includes(key));
  const best = bestByConcern(valid, primary);
  const winners = new Set(best.map(b => b.code).filter(Boolean));
  const commentary = useComparisonCommentary({
    active: aiRequested && areas.length > 0, areaKey: [...codes].sort().join(','), quarter,
    rentalArea: profile.pyeong * PYEONG_M2, rentalFloor: '', accessToken: '', authRequired: config.llm_auth_required,
  });
  const overview = commentary.entryFor('competition');

  if (areas.length < 2) {
    return <div className="compare">
      <h1>후보를 2곳 이상 담아 주세요</h1>
      <p className="muted">맞춤 후보나 상권 리포트에서 '비교함에 담기'를 누르면 최대 5곳까지 나란히 비교할 수 있어요.</p>
      <button type="button" className="primary" onClick={onBack}>맞춤 후보로 돌아가기</button>
    </div>;
  }

  const row = (key: ConcernKey) => {
    const top = best.find(b => b.key === key)?.code ?? bestByConcern(valid, [key])[0].code;
    return <tr key={key}>
      <th scope="row">{concernShort(key)}</th>
      {areas.map((area, i) => {
        const result = results[i];
        if (!result) return <td key={area.code} className="muted">비교 자료 부족</td>;
        const insight = concernInsight(key, result, profile, quarter);
        return <td key={area.code} className={top === area.code ? 'best' : ''}>
          <div className="cell-head"><GradeBadge score={result.scores[key]} />{top === area.code && <span className="best-tag">가장 나음</span>}</div>
          <strong>{insight.value}</strong>
          <p>{insight.text}</p>
        </td>;
      })}
    </tr>;
  };

  return <div className="compare">
    <header className="compare-head">
      <button type="button" className="link" onClick={onBack}>← 맞춤 후보로</button>
      <h1>후보 {areas.length}곳 비교</h1>
      <p className="muted">{profile.concerns.length ? '고르신 고민 순서대로 줄을 세웠어요.' : '다섯 가지 고민을 모두 같은 무게로 비교했어요.'}</p>
    </header>

    <section className="panel conclusion" aria-label="비교 요약">
      <h2>고민별로 가장 나은 후보</h2>
      {winners.size === 1 && valid.length > 1
        ? <p className="conclusion-single"><strong>{areaByCode.get([...winners][0]!)?.name}</strong> 상권이 고르신 고민 모두에서 가장 앞서요.</p>
        : <ul>{best.map(({ key, code }, i) => <li key={key}>
          <b>{profile.concerns.length ? `${i + 1}순위` : ''} {concernShort(key)}</b>
          <span>{code ? areaByCode.get(code)?.name : '비교 자료 부족'}</span>
        </li>)}</ul>}
      <p className="muted">한 상권이 모든 면에서 좋기는 어려워요. 1순위 고민에서 앞서는 후보를 중심으로 다른 고민의 '주의' 표시를 확인해 보세요.</p>
    </section>

    <div className="table-scroll panel compare-table-wrap">
      <table className="compare-table">
        <thead><tr><th scope="col"><span className="sr-only">항목</span></th>{areas.map((area, i) => <th scope="col" key={area.code}>
          <button type="button" className="compare-name" onClick={() => onOpen(area.code)}>{area.name}</button>
          <small>{area.district} · {area.administrative_dong}</small>
          {matchValue(results[i], profile) != null && <MatchBar value={matchValue(results[i], profile)!} />}
          <div className="compare-col-actions">
            <button type="button" className="link" onClick={() => onOpen(area.code)}>리포트 보기</button>
            <button type="button" className="link" onClick={() => onRemove(area.code)}>빼기</button>
          </div>
        </th>)}</tr></thead>
        <tbody>
          {primary.map(row)}
          {showOthers && others.map(row)}
        </tbody>
      </table>
      {others.length > 0 && <button type="button" className="more" onClick={() => setShowOthers(!showOthers)}>
        {showOthers ? '다른 항목 접기' : `고르지 않은 항목(${others.map(concernShort).join('·')})도 보기`}</button>}
    </div>

    <details className="panel basic-metrics">
      <summary>기본 지표 숫자로 보기</summary>
      <div className="table-scroll"><table>
        <thead><tr><th scope="col">지표</th>{areas.map(area => <th scope="col" key={area.code}>{area.name}</th>)}</tr></thead>
        <tbody>{([
          ['카페 수', (m: MarketArea) => `${number(m.store_count)}곳`],
          ['카페 수 1년 변화', (m: MarketArea) => signed(m.stores_yoy_pct)],
          ['상권 카페 매출 1년 변화', (m: MarketArea) => signed(m.sales_yoy_pct)],
          ['카페 한 곳 3개월 평균 매출', (m: MarketArea) => m.average_sales_krw == null ? '자료 없음' : `${number(m.average_sales_krw / 10000)}만 원`],
          ['카페 한 곳 앞으로 1년 매출 (80% 범위)', (m: MarketArea) => m.annual_outlook ? wonRange(m.annual_outlook.average_low_krw, m.annual_outlook.average_high_krw) : '자료 없음'],
          ['상권 카페 앞으로 1년 매출 (80% 범위)', (m: MarketArea) => m.annual_outlook ? wonRange(m.annual_outlook.sales_low_krw, m.annual_outlook.sales_high_krw) : '자료 없음'],
          ['카페 한 곳 하루 결제 수', (m: MarketArea) => m.transactions_per_store == null ? '자료 없음' : `${number(m.transactions_per_store / quarterDays(quarter))}건`],
          ['건당 평균 결제금액', (m: MarketArea) => m.average_payment_krw == null ? '자료 없음' : `${number(m.average_payment_krw)}원`],
          ['이번 분기 개업 / 폐업', (m: MarketArea) => m.opened_store_count == null ? '자료 없음' : `${m.opened_store_count}곳 / ${m.closed_store_count}곳`],
          ['프랜차이즈 비중', (m: MarketArea) => m.franchise_store_count == null || !m.store_count ? '자료 없음' : `${number(m.franchise_store_count / m.store_count * 100)}%`],
        ] as const).map(([label, format]) => <tr key={label}><th scope="row">{label}</th>
          {areas.map(area => { const m = marketByCode.get(area.code); return <td key={area.code}>{m ? format(m) : '자료 없음'}</td>; })}</tr>)}
        </tbody>
      </table></div>
    </details>

    {config.llm_enabled && (aiRequested
      ? <ExplanationPanel request={commentary.requestFor('competition')} config={config} result={overview?.result} error={overview?.error}
          startedAt={overview?.startedAt} requestNeedsAuth={commentary.requestNeedsAuth} onRetry={() => commentary.retry('competition')} />
      : <button type="button" className="ai-request" onClick={() => setAiRequested(true)}>AI에게 후보 간 차이 설명 듣기 <small>20~40초 걸려요</small></button>)}
  </div>;
}
