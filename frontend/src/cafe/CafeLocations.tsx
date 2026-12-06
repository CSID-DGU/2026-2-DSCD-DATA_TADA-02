import { useCallback, useEffect, useState } from 'react';
import { api } from '../api';
import { PYEONG_M2 } from '../concerns.mjs';
import { LocationCard, StoreCard } from '../LocationStores';
import { LocationMap, type LocationPoint } from '../Maps';
import { measure, metricValue, money, percent, rentSummary, usableMonthlyRent } from '../cafeMetrics';
import type { Detail, Rental, Store } from '../types';

const EMPTY_STORES: Store[] = [];

export default function CafeLocations({ detail, savedRentals, onToggleRental, onVisits }: {
  detail: Detail; savedRentals: Rental[]; onToggleRental: (rental: Rental) => void; onVisits: () => void;
}) {
  const { area, rentals, stores } = detail;
  const [view, setView] = useState<'rentals' | 'stores'>('rentals');
  const [listing, setListing] = useState('');
  const [selectedStore, setSelectedStore] = useState('');
  const [hover, setHover] = useState<LocationPoint | null>(null);
  const [radius, setRadius] = useState(300);
  const [nearby, setNearby] = useState<{ key: string; stores?: Store[]; error?: string }>();
  const [attempt, setAttempt] = useState(0);
  const selectRental = useCallback((id: string) => { setListing(id); setSelectedStore(''); }, []);
  const selectStore = useCallback((id: string) => {
    setSelectedStore(id);
    document.getElementById(`store-${id}`)?.scrollIntoView({ block: 'nearest' });
  }, []);
  const key = view === 'stores' && listing ? `${listing}:${radius}:${attempt}` : '';
  const summary = rentSummary(rentals);
  const monthly = metricValue('sales', detail.current, detail.meta.quarter);
  const rentShare = monthly && summary.medianTenPyeong != null ? summary.medianTenPyeong / monthly / 100 : null;

  useEffect(() => {
    if (!key) return;
    const controller = new AbortController();
    const query = new URLSearchParams({ listing_id: listing, radius_m: String(radius), quarter: detail.meta.quarter });
    api<Store[]>(`/areas/${area.code}/nearby-stores?${query}`, { signal: controller.signal })
      .then(data => setNearby({ key, stores: data }))
      .catch(error => { if (!controller.signal.aborted) setNearby({ key, error: error.message }); });
    return () => controller.abort();
  }, [key, area.code, detail.meta.quarter, listing, radius]);

  const loaded = nearby?.key === key ? nearby : undefined;
  const visibleStores = view === 'rentals' ? EMPTY_STORES : key ? loaded?.stores ?? EMPTY_STORES : stores;

  return <>
    <div className="stat-tiles">
      <div><span>10평 예상 월세</span><strong>{money(summary.medianTenPyeong)}</strong><small>유효 광고 {summary.sampleCount}건 / 3건 이상 필요</small></div>
      <div><span>㎡당 월세 중앙값</span><strong>{measure(summary.medianPerM2, '원')}</strong><small>계산에 쓴 매물 {summary.sampleCount}건</small></div>
      <div><span>매출 대비 월세</span><strong>{rentShare == null ? '자료 없음' : percent(rentShare).replace(/^\+/, '')}</strong><small>카페 한 곳 월평균 매출 기준</small></div>
      <div><span>상권 안에서 위치가 확인된 카페</span><strong>{measure(stores.length, '곳')}</strong><small>서울시 통계상 카페 {measure(detail.current?.store_count, '곳')}</small></div>
    </div>
    <div className="rental-actions-bar">
      <div className="segmented sub-tabs" role="group" aria-label="임대료와 주변 카페 보기">
        <button className={view === 'rentals' ? 'active' : ''} aria-pressed={view === 'rentals'} onClick={() => setView('rentals')}>임대 매물 {rentals.length}건</button>
        <button className={view === 'stores' ? 'active' : ''} aria-pressed={view === 'stores'} onClick={() => setView('stores')}>주변 카페와 메뉴</button>
      </div>
      {savedRentals.length > 0 && <button type="button" className="primary" onClick={onVisits}>답사 후보 보기 ({savedRentals.length})</button>}
    </div>
    {view === 'stores' && <div className="location-filter">
      <label>기준 위치 <select value={listing} onChange={event => selectRental(event.target.value)}>
        <option value="">상권 안 카페 전체</option>{rentals.map(rental => <option key={rental.id} value={rental.id}>{rental.title}</option>)}
      </select></label>
      {listing && <label>반경 <select value={radius} onChange={event => { setSelectedStore(''); setRadius(Number(event.target.value)); }}>
        {[100, 300, 500].map(value => <option key={value} value={value}>{value}m</option>)}
      </select></label>}
    </div>}
    <div className="location-layout report-location-layout">
      <div className="panel location-list">
        {view === 'rentals' ? <>
          <h3>임대 매물 {rentals.length}건</h3>
          {rentals.map(rental => {
            const isSaved = savedRentals.some(item => item.id === rental.id);
            const { monthly_rent_krw: rent, area_m2: size } = rental;
            const rentPerM2 = usableMonthlyRent(rent) && size != null && size > 0 ? rent / size : null;
            return <LocationCard key={rental.id} id={rental.id} className="rental-row" title={rental.title}
                selected={rental.id === listing} onSelect={() => selectRental(rental.id)} onHover={on => setHover(on ? { kind: 'rental', id: rental.id } : null)}>
                <strong className="rent-price">월세 {usableMonthlyRent(rental.monthly_rent_krw) ? money(rental.monthly_rent_krw) : '확인 필요'}</strong>
                <p className="muted small">보증금 {money(rental.deposit_krw)} / {measure(rental.area_m2, '㎡')} / {rental.floor ?? '층 미확보'}</p>
                {rentPerM2 != null && <p className="muted small">㎡당 {measure(rentPerM2, '원')} / 10평 환산 {money(rentPerM2 * PYEONG_M2 * 10)}</p>}
                <p className="muted small">{rental.source_name} {rental.observed_at.slice(0, 10)}{rental.is_transfer && ' / 권리금 매물'}</p>
                <div className="rental-card-actions">
                  <button type="button" aria-pressed={isSaved} aria-label={`답사 후보 담기: ${rental.title}`}
                    onClick={() => onToggleRental(rental)}>{isSaved ? '답사 후보에 담김' : '+ 답사 후보 담기'}</button>
                  <button type="button" onClick={() => { selectRental(rental.id); setView('stores'); }}>이 매물 주변 카페 보기</button>
                  {rental.source_url && <a href={rental.source_url} target="_blank" rel="noreferrer">광고 원문 보기 <span aria-hidden="true">↗</span></a>}
                </div>
            </LocationCard>;
          })}
          {!rentals.length && <p className="muted small">수집된 임대 매물이 없어요.</p>}
        </> : <>
          <h3>{key ? `반경 ${radius}m 카페` : '상권 안의 카페'}{(!key || loaded?.stores) && ` ${visibleStores.length}곳`}</h3>
          {key && !loaded && <p role="status" className="muted small">주변 카페를 불러오고 있어요.</p>}
          {loaded?.error && <p className="notice alert" role="alert">{loaded.error} <button onClick={() => setAttempt(n => n + 1)}>다시 시도</button></p>}
          {(!key || loaded?.stores) && !visibleStores.length && <p className="muted small">이 범위에서 수집된 카페가 없어요.</p>}
          {visibleStores.map(store => <div key={store.id} id={`store-${store.id}`}>
            <StoreCard store={store} selected={store.id === selectedStore} onSelect={() => selectStore(store.id)}
              onHover={on => setHover(on ? { kind: 'store', id: store.id } : null)} />
          </div>)}
        </>}
      </div>
      <LocationMap area={area} rentals={rentals} stores={visibleStores}
        selectedRentalId={listing} selectedStoreId={selectedStore} hovered={hover} radius={key ? radius : undefined}
        onSelectRental={selectRental} onSelectStore={selectStore} demo={detail.meta.data_mode === 'demo'} highlightArea />
    </div>
    <p className="muted small">10평 예상 월세는 유효 매물의 ㎡당 월세 중앙값을 환산했어요. 실제 계약 조건은 광고 원문에서 확인해 주세요.</p>
  </>;
}
