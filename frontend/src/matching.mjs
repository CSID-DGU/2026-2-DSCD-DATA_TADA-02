import { AGE_OPTIONS, CONCERN_KEYS, PYEONG_M2, TIME_OPTIONS } from './concerns.mjs';

export const MIN_STORES = 3;
export const MIN_RENT_SAMPLES = 3;
export const PRIORITY_WEIGHTS = [3, 2, 1];
export const GRADE_LABELS = { good: '좋음', fair: '보통', caution: '주의', missing: '자료 없음' };
const WEEKDAYS = [0, 1, 2, 3, 4];
const WEEKEND = [5, 6];
const RANKED = ['averageSales', 'averageSalesChange', 'closureRate', 'dailyTransactions',
  'ageShare', 'timeShare', 'dayShare', 'people', 'rentRatio', 'outlook'];

export const won = krw => `${Math.round(krw / 10000).toLocaleString('ko-KR')}만 원`;
const rate = value => `${Math.abs(value).toLocaleString('ko-KR', { maximumFractionDigits: 1 })}%`;
export const topShare = percentile => Math.max(1, Math.round(100 - percentile));

export function quarterDays(quarter) {
  const year = Number(quarter.slice(0, 4));
  const month = (Number(quarter.at(-1)) - 1) * 3;
  return (Date.UTC(year, month + 3, 1) - Date.UTC(year, month, 1)) / 86400000;
}

// Percentile with ties sharing the midpoint: (lower + equal / 2) / n × 100.
export function ranker(values) {
  const sorted = values.filter(Number.isFinite).sort((a, b) => a - b);
  const bound = (value, strict) => {
    let low = 0, high = sorted.length;
    while (low < high) {
      const mid = (low + high) >> 1;
      if (strict ? sorted[mid] < value : sorted[mid] <= value) low = mid + 1; else high = mid;
    }
    return low;
  };
  return value => {
    if (!Number.isFinite(value) || !sorted.length) return null;
    const lower = bound(value, true);
    return (lower + (bound(value, false) - lower) / 2) / sorted.length * 100;
  };
}

export function grade(score) {
  return score == null ? 'missing' : score >= 67 ? 'good' : score >= 34 ? 'fair' : 'caution';
}

function shareSum(shares, picked) {
  if (!shares || !picked.length) return null;
  let total = 0;
  for (const index of picked) {
    if (shares[index] == null) return null;
    total += shares[index];
  }
  return total;
}

function mix(parts) {
  const valid = parts.filter(([value]) => value != null);
  const weight = valid.reduce((sum, [, w]) => sum + w, 0);
  return weight ? valid.reduce((sum, [value, w]) => sum + value * w, 0) / weight : null;
}

const invert = value => value == null ? null : 100 - value;

export function indicators(item, profile) {
  const shares = item.transaction_shares;
  const rentReady = item.rent_sample_count >= MIN_RENT_SAMPLES && item.rent_per_m2_krw != null;
  const monthlyRent = rentReady ? item.rent_per_m2_krw * profile.pyeong * PYEONG_M2 : null;
  const monthlySales = item.average_sales_krw == null ? null : item.average_sales_krw / 3;
  return {
    averageSales: item.average_sales_krw,
    averageSalesChange: item.average_sales_yoy_pct,
    closureRate: item.closed_store_count != null && item.store_count > 0 ? item.closed_store_count / item.store_count * 100 : null,
    dailyTransactions: item.transactions_per_store,
    ageShare: shareSum(shares?.age, profile.ages),
    timeShare: shareSum(shares?.time, profile.times),
    dayShare: profile.days === 'any' ? null : shareSum(shares?.weekday, profile.days === 'weekday' ? WEEKDAYS : WEEKEND),
    people: profile.people === 'workers' ? item.worker_count : profile.people === 'residents' ? item.resident_count : null,
    monthlyRent,
    rentRatio: monthlyRent != null && monthlySales > 0 ? monthlyRent / monthlySales * 100 : null,
    outlook: item.forecast_average_sales_change_pct,
  };
}

export function concernScores(percentiles) {
  const fitParts = [percentiles.ageShare, percentiles.timeShare, percentiles.dayShare, percentiles.people].filter(v => v != null);
  const fit = fitParts.length ? fitParts.reduce((sum, v) => sum + v, 0) / fitParts.length : null;
  return {
    sales: mix([[percentiles.averageSales, .7], [percentiles.averageSalesChange, .3]]),
    competition: mix([[percentiles.averageSalesChange, .5], [invert(percentiles.closureRate), .5]]),
    demand: mix([[percentiles.dailyTransactions, .5], [fit, .5]]),
    rent: invert(percentiles.rentRatio),
    outlook: percentiles.outlook,
  };
}

export function totalScore(scores, concerns) {
  const keys = concerns.length ? concerns : CONCERN_KEYS;
  return mix(keys.map((key, index) => [scores[key], concerns.length ? PRIORITY_WEIGHTS[index] : 1]));
}

/**
 * Percentiles use every Seoul area with at least MIN_STORES cafes so "상위 n%" keeps one meaning;
 * the region filter applies afterwards. A chosen district keeps all its areas unless some of them were picked,
 * then only the picked ones. Areas lacking data for the first concern follow the others.
 */
export function screenAreas(items, profile, districtByCode) {
  const narrowed = new Set(profile.areas.map(code => districtByCode.get(code)));
  const inScope = code => {
    if (!profile.districts.length) return true;
    const district = districtByCode.get(code);
    return profile.districts.includes(district) && (!narrowed.has(district) || profile.areas.includes(code));
  };
  const pool = items.filter(item => item.store_count >= MIN_STORES && item.average_sales_krw != null);
  const values = pool.map(item => indicators(item, profile));
  const ranks = Object.fromEntries(RANKED.map(key => [key, ranker(values.map(value => value[key]))]));
  const results = pool.map((item, index) => {
    const value = values[index];
    const percentiles = Object.fromEntries(RANKED.map(key => [key, ranks[key](value[key])]));
    const scores = concernScores(percentiles);
    return { code: item.area_code, item, values: value, percentiles, scores, total: totalScore(scores, profile.concerns) };
  });
  const first = profile.concerns[0];
  const ranked = results
    .filter(result => result.total != null && inScope(result.code))
    .sort((a, b) => Number(first != null && b.scores[first] != null) - Number(first != null && a.scores[first] != null)
      || b.total - a.total || b.values.averageSales - a.values.averageSales || a.code.localeCompare(b.code));
  return { poolSize: pool.length, excludedCount: items.length - pool.length, byCode: new Map(results.map(r => [r.code, r])), ranked };
}

const COMPETITION_TEXT = {
  시장확장형: ['상권이 함께 커져요', '카페 수와 상권 매출이 함께 늘고 있어요.'],
  매출개선형: ['한 곳당 몫이 커져요', '카페는 줄었는데 상권 매출은 늘었어요.'],
  시장축소형: ['상권이 줄고 있어요', '카페 수와 상권 매출이 함께 줄고 있어요.'],
  경쟁압박형: ['카페가 매출보다 빨리 늘어요', '카페는 늘었는데 상권 매출은 줄었어요.'],
};

function changeText(value, subject) {
  if (value == null) return `${subject} 1년 전과 비교할 자료가 없어요.`;
  if (value === 0) return `${subject} 1년 전과 같아요.`;
  return `${subject} 1년 전보다 ${rate(value)} ${value > 0 ? '늘었어요' : '줄었어요'}.`;
}

export function concernInsight(key, result, profile, quarter) {
  const { item, values, percentiles } = result;
  if (key === 'sales') {
    return { value: won(values.averageSales),
      text: `서울 상위 ${topShare(percentiles.averageSales)}%. ${changeText(values.averageSalesChange, '카페 한 곳 매출은')}` };
  }
  if (key === 'competition') {
    const [value, text] = COMPETITION_TEXT[item.competition_type] ?? ['1년 비교 자료 없음', '1년 전 같은 분기 자료가 없어 폐업률로만 판단했어요.'];
    const closed = item.closed_store_count == null ? '' : ` 이번 분기 문 닫은 카페는 ${item.closed_store_count}곳(전체 ${item.store_count}곳)이에요.`;
    return { value, text: text + closed };
  }
  if (key === 'demand') {
    const daily = values.dailyTransactions == null ? null : values.dailyTransactions / quarterDays(quarter);
    const fit = [
      values.ageShare != null && `${profile.ages.map(i => AGE_OPTIONS[i]).join('·')} 결제 비중 ${rate(values.ageShare)}`,
      values.timeShare != null && `${profile.times.map(i => TIME_OPTIONS.find(o => o.index === i)?.label).join('·')} 결제 비중 ${rate(values.timeShare)}`,
      values.dayShare != null && `${profile.days === 'weekday' ? '평일' : '주말'} 결제 비중 ${rate(values.dayShare)}`,
      percentiles.people != null && `${profile.people === 'workers' ? '직장 인구' : '상주 인구'} 서울 상위 ${topShare(percentiles.people)}%`,
    ].filter(Boolean);
    return { value: daily == null ? '자료 없음' : `하루 ${Math.round(daily).toLocaleString('ko-KR')}건`,
      text: `카페 한 곳당 결제 수 서울 상위 ${percentiles.dailyTransactions == null ? '-' : topShare(percentiles.dailyTransactions)}%.${fit.length ? ` ${fit.join(', ')}.` : ''}` };
  }
  if (key === 'rent') {
    if (values.monthlyRent == null) {
      return { value: '자료 부족', text: `면적과 월세가 확인된 임대 매물이 ${item.rent_sample_count}건이라 계산하지 않았어요.` };
    }
    const over = profile.rentCap && values.monthlyRent > profile.rentCap * 10000 ? ` 예산 ${profile.rentCap.toLocaleString('ko-KR')}만 원보다 높아요.` : '';
    return { value: `월 ${won(values.monthlyRent)}`,
      text: `${profile.pyeong}평 기준 예상 월세로, 카페 한 곳 월평균 매출의 ${rate(values.rentRatio)}예요.${over}` };
  }
  if (values.outlook == null) return { value: '예측 없음', text: '이 상권은 다음 분기 예측값이 없어요.' };
  return { value: `${values.outlook > 0 ? '+' : values.outlook < 0 ? '-' : ''}${rate(values.outlook)}`,
    text: `다음 두 분기 카페 한 곳 매출이 1년 전 같은 때보다 ${values.outlook >= 0 ? '늘' : '줄'} 것으로 예측돼요.` };
}

export function cautions(result, profile) {
  const { item, values, percentiles } = result;
  return [
    item.competition_type === '경쟁압박형' && '카페가 늘면서 상권 매출은 줄고 있어요',
    profile.rentCap && values.monthlyRent > profile.rentCap * 10000 && `예상 월세가 예산(${profile.rentCap.toLocaleString('ko-KR')}만 원)을 넘어요`,
    profile.concerns.includes('rent') && values.monthlyRent == null && '임대 매물 자료가 부족해 월세를 계산하지 못했어요',
    values.outlook != null && values.outlook < 0 && '다음 두 분기 한 곳당 매출 감소가 예측돼요',
    percentiles.closureRate != null && percentiles.closureRate >= 80 && '문 닫는 카페 비율이 높은 편이에요',
    values.averageSalesChange != null && values.averageSalesChange <= -10 && '1년 전보다 한 곳당 매출이 크게 줄었어요',
  ].filter(Boolean);
}

export function bestByConcern(results, keys) {
  return keys.map(key => {
    const best = results.filter(r => r.scores[key] != null).sort((a, b) => b.scores[key] - a.scores[key])[0];
    return { key, code: best?.code ?? null };
  });
}

function peak(bins) {
  const valid = (bins ?? []).filter(bin => bin.value != null);
  return valid.length ? valid.reduce((best, bin) => bin.value > best.value ? bin : best) : null;
}

export function fieldChecklist(detail, result, profile) {
  const transactions = detail.demand.transactions;
  const day = peak(transactions?.weekday);
  const time = peak(transactions?.time);
  const menus = detail.stores.filter(store => store.menu.some(item => item.price_krw != null));
  const americano = detail.stores.flatMap(store => store.menu)
    .filter(item => item.price_krw != null && item.name.replace(/\s/g, '').includes('아메리카노')).map(item => item.price_krw);
  const closed = result?.item.closed_store_count;
  return [
    day && time && `거래가 가장 많은 ${day.label}요일 ${time.label}에 가서 손님 흐름과 붐비는 카페를 직접 보세요.`,
    profile.times.length > 0 && `원하시는 ${profile.times.map(i => TIME_OPTIONS.find(o => o.index === i)?.label).join('·')} 시간대에도 방문해 실제 손님층을 확인하세요.`,
    detail.rentals.length
      ? `수집된 임대 매물 ${detail.rentals.length}건의 원문에서 보증금, 관리비, 권리금을 확인하세요. 예상 월세에는 보증금과 관리비가 빠져 있어요.`
      : '이 상권에서 수집된 임대 매물이 없어요. 근처 중개사무소에서 실제 시세를 확인하세요.',
    detail.stores.length > 0 && (americano.length >= 2
      ? `상권 안 카페 ${detail.stores.length}곳 중 ${menus.length}곳의 메뉴 가격을 확보했어요. 아메리카노는 ${Math.min(...americano).toLocaleString('ko-KR')}~${Math.max(...americano).toLocaleString('ko-KR')}원이에요.`
      : `위치가 수집된 상권 안 카페 ${detail.stores.length}곳을 돌아보며 가격대, 좌석 수, 주력 메뉴를 비교하세요.`),
    closed > 0 && `이번 분기 문 닫은 카페가 ${closed}곳 있어요. 빈 점포가 생긴 이유를 주변 상인에게 물어보세요.`,
    '상권 평균은 개별 점포의 매출과 달라요. 골목 안쪽인지 대로변인지, 몇 층인지 직접 확인하세요.',
  ].filter(Boolean);
}
