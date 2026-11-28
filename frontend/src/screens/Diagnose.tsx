import type { CSSProperties, ReactNode } from 'react';
import {
  AGE_OPTIONS, CONCERNS, DAY_OPTIONS, diagnoseSteps, MAX_CONCERNS, PEOPLE_OPTIONS, PYEONG_M2, TIME_OPTIONS, toggleConcern,
  type DiagnoseStep, type Profile,
} from '../concerns.mjs';

const QUESTIONS: Record<DiagnoseStep, { title: string; help: string }> = {
  concerns: { title: '카페 창업에서 가장 걱정되는 건 무엇인가요?', help: `최대 ${MAX_CONCERNS}개까지 고를 수 있어요. 먼저 누른 고민을 더 중요하게 반영해요.` },
  region: { title: '어느 지역에서 찾아볼까요?', help: '여러 구를 고를 수 있어요. 고르지 않으면 서울 전체에서 찾아요.' },
  customers: { title: '어떤 손님이 많은 곳이면 좋을까요?', help: '생각해 둔 손님이 없으면 그대로 넘어가도 돼요. 카페 결제 데이터와 인구 데이터로 찾아요.' },
  budget: { title: '가게 크기와 월세 예산은 어느 정도인가요?', help: '수집된 임대 매물의 면적당 월세로 같은 평수의 예상 월세를 계산해요.' },
};
const RENT_CAPS = [200, 300, 500, 800];

function toggle<T>(values: T[], value: T) {
  return values.includes(value) ? values.filter(v => v !== value) : [...values, value];
}

function Chip({ pressed, onClick, children }: { pressed: boolean; onClick: () => void; children: ReactNode }) {
  return <button type="button" className="chip" aria-pressed={pressed} onClick={onClick}>{children}</button>;
}

export default function Diagnose({ step, profile, districts, onChange, onStep, onFinish, onExit }: {
  step: string; profile: Profile; districts: string[];
  onChange: (profile: Profile) => void; onStep: (step: DiagnoseStep) => void; onFinish: () => void; onExit: () => void;
}) {
  const steps = diagnoseSteps(profile);
  const current = steps.find(value => value === step) ?? 'concerns';
  const index = steps.indexOf(current);
  const last = index === steps.length - 1;
  const set = (patch: Partial<Profile>) => onChange({ ...profile, ...patch });
  const question = QUESTIONS[current];

  return <div className="diagnose">
    <div className="progress" aria-label={`${steps.length}단계 중 ${index + 1}단계`}>
      {steps.map((value, i) => <span key={value} className={i <= index ? 'done' : ''} />)}
      <small>{index + 1} / {steps.length}</small>
    </div>
    <h1>{question.title}</h1>
    <p className="muted">{question.help}</p>

    {current === 'concerns' && <div className="concern-grid">
      {CONCERNS.map(concern => {
        const order = profile.concerns.indexOf(concern.key);
        const full = order < 0 && profile.concerns.length >= MAX_CONCERNS;
        return <button type="button" key={concern.key} className="concern-card" aria-pressed={order >= 0} disabled={full}
          onClick={() => set({ concerns: toggleConcern(profile.concerns, concern.key) })}>
          <span className="concern-order" aria-hidden="true">{order >= 0 ? order + 1 : ''}</span>
          <strong>{concern.title}</strong>
          <span>{concern.description}</span>
          {order >= 0 && <span className="sr-only">{order + 1}순위로 선택됨</span>}
        </button>;
      })}
    </div>}

    {current === 'region' && <div className="option-group">
      <Chip pressed={!profile.districts.length} onClick={() => set({ districts: [] })}>서울 전체</Chip>
      <div className="chip-grid">{districts.map(district =>
        <Chip key={district} pressed={profile.districts.includes(district)} onClick={() => set({ districts: toggle(profile.districts, district) })}>{district}</Chip>)}
      </div>
    </div>}

    {current === 'customers' && <div className="option-stack">
      <fieldset><legend>주로 받고 싶은 연령대 <small>여러 개 선택</small></legend><div className="chip-row">
        {AGE_OPTIONS.map((label, i) => <Chip key={label} pressed={profile.ages.includes(i)} onClick={() => set({ ages: toggle(profile.ages, i).sort((a, b) => a - b) })}>{label}</Chip>)}
      </div></fieldset>
      <fieldset><legend>장사가 잘 됐으면 하는 시간대 <small>여러 개 선택</small></legend><div className="chip-row">
        {TIME_OPTIONS.map(option => <Chip key={option.index} pressed={profile.times.includes(option.index)}
          onClick={() => set({ times: toggle(profile.times, option.index).sort((a, b) => a - b) })}>{option.label} <small>{option.range}</small></Chip>)}
      </div></fieldset>
      <fieldset><legend>평일과 주말 중에는</legend><div className="chip-row">
        {DAY_OPTIONS.map(option => <Chip key={option.key} pressed={profile.days === option.key} onClick={() => set({ days: option.key })}>{option.label}</Chip>)}
      </div></fieldset>
      <fieldset><legend>주변에 어떤 사람이 많으면 좋을까요</legend><div className="chip-row">
        {PEOPLE_OPTIONS.map(option => <Chip key={option.key} pressed={profile.people === option.key} onClick={() => set({ people: option.key })}>{option.label}</Chip>)}
      </div></fieldset>
    </div>}

    {current === 'budget' && <div className="option-stack">
      <fieldset><legend>생각하는 가게 크기</legend>
        <div className="range-field">
          <input type="range" min={10} max={50} step={5} value={profile.pyeong} aria-label="가게 크기(평)"
            style={{ '--fill': `${(profile.pyeong - 10) / 40 * 100}%` } as CSSProperties}
            aria-valuetext={`${profile.pyeong}평`} onChange={event => set({ pyeong: event.currentTarget.valueAsNumber })} />
          <output>{profile.pyeong}평 <small>({(profile.pyeong * PYEONG_M2).toFixed(1)}㎡)</small></output>
        </div>
      </fieldset>
      <fieldset><legend>월세 예산 상한 <small>보증금·관리비 제외</small></legend><div className="chip-row">
        <Chip pressed={!profile.rentCap} onClick={() => set({ rentCap: null })}>정하지 않았어요</Chip>
        {RENT_CAPS.map(cap => <Chip key={cap} pressed={profile.rentCap === cap} onClick={() => set({ rentCap: cap })}>{cap}만 원 이하</Chip>)}
      </div></fieldset>
    </div>}

    <div className="diagnose-nav">
      <button type="button" onClick={() => index ? onStep(steps[index - 1]) : onExit()}>{index ? '이전' : '처음으로'}</button>
      <button type="button" className="primary" disabled={!profile.concerns.length}
        onClick={() => last ? onFinish() : onStep(steps[index + 1])}>{last ? '맞춤 후보 보기' : '다음'}</button>
    </div>
  </div>;
}
