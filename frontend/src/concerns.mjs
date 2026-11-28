export const CONCERNS = [
  { key: 'sales', short: '매출', title: '매출이 충분히 나올까?', description: '카페 한 곳이 버는 평균 매출과 1년 사이 변화를 봐요.' },
  { key: 'competition', short: '경쟁', title: '경쟁 카페가 너무 많지 않을까?', description: '카페 수와 매출이 함께 어떻게 변하는지, 문 닫는 카페가 많은지 봐요.' },
  { key: 'demand', short: '손님', title: '손님이 꾸준히 있을까?', description: '카페 한 곳당 결제 수와 원하는 손님이 많은 곳인지 봐요.' },
  { key: 'rent', short: '임대료', title: '임대료를 감당할 수 있을까?', description: '같은 평수 기준 예상 월세와 매출 대비 부담을 봐요.' },
  { key: 'outlook', short: '전망', title: '앞으로도 괜찮을까?', description: '다음 두 분기 매출 예측으로 지금 흐름이 이어질지 봐요.' },
];
export const CONCERN_KEYS = CONCERNS.map(concern => concern.key);
export const MAX_CONCERNS = 3;

// Indexes follow the transaction share order of the API: age[6], time[6], weekday[7].
export const AGE_OPTIONS = ['10대', '20대', '30대', '40대', '50대', '60대 이상'];
export const TIME_OPTIONS = [
  { index: 1, label: '아침', range: '06~11시' },
  { index: 2, label: '점심', range: '11~14시' },
  { index: 3, label: '오후', range: '14~17시' },
  { index: 4, label: '저녁', range: '17~21시' },
  { index: 5, label: '밤', range: '21~24시' },
];
export const DAY_OPTIONS = [
  { key: 'any', label: '상관없어요' },
  { key: 'weekday', label: '평일 손님' },
  { key: 'weekend', label: '주말 손님' },
];
export const PEOPLE_OPTIONS = [
  { key: 'any', label: '상관없어요' },
  { key: 'workers', label: '직장인이 많은 곳' },
  { key: 'residents', label: '주민이 많은 곳' },
];
export const PYEONG_M2 = 3.305785;
export const VIEWS = ['start', 'diagnose', 'results', 'compare', 'report'];
export const DEFAULT_PYEONG = 20;
export const MIN_PICKED_AREAS = 2;
export const DEFAULT_PROFILE = { concerns: [], districts: [], areas: [], ages: [], times: [], days: 'any', people: 'any', pyeong: DEFAULT_PYEONG, rentCap: null };

export function toggleConcern(concerns, key) {
  if (concerns.includes(key)) return concerns.filter(value => value !== key);
  return concerns.length >= MAX_CONCERNS ? concerns : [...concerns, key];
}

export function diagnoseSteps(profile) {
  return ['concerns', 'region',
    ...(profile.concerns.includes('demand') ? ['customers'] : []),
    ...(profile.concerns.includes('rent') ? ['budget'] : [])];
}

const list = value => (value || '').split(',').filter(Boolean);
const indexes = (value, size) => [...new Set(list(value).map(Number))].filter(n => Number.isInteger(n) && n >= 0 && n < size).sort((a, b) => a - b);
const positive = value => { const n = Number(value); return Number.isFinite(n) && n > 0 ? n : null; };

export function parseState(hash) {
  const params = new URLSearchParams(hash.replace(/^#/, ''));
  const view = params.get('v');
  const days = params.get('w');
  const people = params.get('p');
  return {
    view: VIEWS.includes(view) ? view : 'start',
    step: params.get('s') || 'concerns',
    profile: {
      concerns: [...new Set(list(params.get('c')).filter(key => CONCERN_KEYS.includes(key)))].slice(0, MAX_CONCERNS),
      districts: [...new Set(list(params.get('d')))],
      areas: [...new Set(list(params.get('ar')))],
      ages: indexes(params.get('a'), AGE_OPTIONS.length),
      times: indexes(params.get('t'), 6).filter(index => TIME_OPTIONS.some(option => option.index === index)),
      days: DAY_OPTIONS.some(option => option.key === days) ? days : 'any',
      people: PEOPLE_OPTIONS.some(option => option.key === people) ? people : 'any',
      pyeong: Math.min(60, positive(params.get('py')) ?? DEFAULT_PYEONG),
      rentCap: positive(params.get('cap')),
    },
    picks: [...new Set(list(params.get('pick')))].slice(0, 5),
    area: params.get('area') || '',
  };
}

export function serializeState({ view, step, profile, picks, area }) {
  const params = new URLSearchParams({ v: view });
  if (view === 'diagnose') params.set('s', step);
  if (profile.concerns.length) params.set('c', profile.concerns.join(','));
  if (profile.districts.length) params.set('d', profile.districts.join(','));
  if (profile.areas.length) params.set('ar', profile.areas.join(','));
  if (profile.ages.length) params.set('a', profile.ages.join(','));
  if (profile.times.length) params.set('t', profile.times.join(','));
  if (profile.days !== 'any') params.set('w', profile.days);
  if (profile.people !== 'any') params.set('p', profile.people);
  if (profile.pyeong !== DEFAULT_PYEONG) params.set('py', String(profile.pyeong));
  if (profile.rentCap) params.set('cap', String(profile.rentCap));
  if (picks.length) params.set('pick', picks.join(','));
  if (area) params.set('area', area);
  return `#${params}`;
}

export function customerLabel(profile) {
  const parts = [
    ...profile.ages.map(index => AGE_OPTIONS[index]),
    ...profile.times.map(index => TIME_OPTIONS.find(option => option.index === index)?.label),
    profile.days === 'weekday' ? '평일' : profile.days === 'weekend' ? '주말' : null,
    profile.people === 'workers' ? '직장인' : profile.people === 'residents' ? '주민' : null,
  ].filter(Boolean);
  return parts.join('·');
}
