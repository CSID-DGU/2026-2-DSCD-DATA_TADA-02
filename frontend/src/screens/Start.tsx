import { CONCERNS } from '../concerns.mjs';
import type { Area } from '../types';
import { AreaSearch, quarterLabel } from './shared';

const STEPS = [
  { title: '고민 고르기', text: '매출, 경쟁, 손님, 임대료, 전망 중 걱정되는 것을 우선순위대로 골라요.' },
  { title: '맞춤 후보 보기', text: '고민 기준으로 정렬한 후보 상권과 이유를 쉬운 말로 보여드려요.' },
  { title: '비교하고 현장 준비', text: '최대 5곳을 나란히 비교하고, 현장에서 확인할 것을 정리해 드려요.' },
];

export default function Start({ areas, quarter, onStart, onOpenArea }: {
  areas: Area[]; quarter: string; onStart: () => void; onOpenArea: (code: string) => void;
}) {
  return <div className="start">
    <section className="hero">
      <p className="eyebrow">서울 카페 예비 창업자를 위한 상권 길잡이</p>
      <h1>카페 차릴 동네,<br />고민에 맞게 찾아드려요</h1>
      <p className="lead">가장 걱정되는 것을 알려주시면 서울 {areas.length.toLocaleString('ko-KR')}개 상권의 매출·경쟁·손님·임대료·전망 데이터를
        대신 비교해, <strong>먼저 살펴볼 후보와 그 이유</strong>를 보여드려요.</p>
      <div className="hero-actions">
        <button className="primary big" onClick={onStart}>내 고민으로 후보 찾기</button>
        <span className="muted">질문 2~4개 · 1분이면 끝나요</span>
      </div>
      <div className="hero-search">
        <AreaSearch areas={areas} onPick={onOpenArea} label="이미 생각해 둔 상권이 있나요?" placeholder="상권 이름이나 동네로 검색 (예: 성수역, 연남동)" />
        <p className="hero-search-hint">마음에 둔 상권이 여러 곳이면 <button type="button" className="link" onClick={onStart}>고민을 고른 뒤</button> 지역
          단계에서 '상권 직접 고르기'로 그 상권들만 내 조건에 맞는 순서로 비교할 수 있어요.</p>
      </div>
    </section>

    <section className="start-concerns" aria-labelledby="start-concerns-title">
      <h2 id="start-concerns-title">이런 고민에 답해 드려요</h2>
      <ul>{CONCERNS.map(concern => <li key={concern.key}><strong>"{concern.title}"</strong><span>{concern.description}</span></li>)}</ul>
    </section>

    <section className="start-steps" aria-labelledby="start-steps-title">
      <h2 id="start-steps-title">이렇게 진행돼요</h2>
      <ol>{STEPS.map((step, index) => <li key={step.title}><b>{index + 1}</b><strong>{step.title}</strong><span>{step.text}</span></li>)}</ol>
    </section>

    <section className="start-difference">
      <div><h3>다른 상권 분석 서비스</h3><p>지역을 하나씩 골라 매출, 점포 수, 유동인구 같은 지표를 <b>직접 해석</b>하고 비교해야 해요.</p></div>
      <div className="ours"><h3>DATA TADA</h3><p>고민을 먼저 듣고 <b>필요한 데이터만 골라 결론부터</b> 보여드려요. 계산 기준은 언제든 펼쳐 볼 수 있어요.</p></div>
    </section>
    <div className="start-cta">
      <button className="primary big" onClick={onStart}>내 고민으로 후보 찾기</button>
      <span className="muted">질문 2~4개 · 1분이면 끝나요</span>
    </div>
    <p className="start-source muted">서울시 상권분석 통계 {quarterLabel(quarter)} 기준 · 임대 매물과 카페 메뉴는 공개 자료를 수집한 시점 기준</p>
  </div>;
}
