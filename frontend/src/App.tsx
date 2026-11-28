import { useCallback, useEffect, useMemo, useState } from 'react';
import { api } from './api';
import AnalysisIcon from './AnalysisIcon';
import { customerLabel, DEFAULT_PROFILE, parseState, serializeState, type AppState, type DiagnoseStep, type Profile } from './concerns.mjs';
import { screenAreas } from './matching.mjs';
import { toggleCandidate } from './selection.mjs';
import Compare from './screens/Compare';
import Diagnose from './screens/Diagnose';
import Report from './screens/Report';
import Results from './screens/Results';
import Start from './screens/Start';
import { concernShort, quarterLabel } from './screens/shared';
import type { Area, Config, MarketArea, MarketOverview } from './types';

const FALLBACK_QUARTER = '2026Q2';

function ProfileBar({ profile, onEdit }: { profile: Profile; onEdit: (step: DiagnoseStep) => void }) {
  const customers = customerLabel(profile);
  return <div className="profile-bar" aria-label="내 고민 요약">
    <span className="profile-title">내 고민</span>
    {profile.concerns.map((key, i) => <span className="profile-chip" key={key}><b>{i + 1}</b>{concernShort(key)}</span>)}
    <span className="profile-chip plain">{profile.areas.length ? `직접 고른 상권 ${profile.areas.length}곳`
      : profile.districts.length ? profile.districts.join('·') : '서울 전체'}</span>
    {profile.concerns.includes('demand') && customers && <span className="profile-chip plain">{customers}</span>}
    {profile.concerns.includes('rent') && <span className="profile-chip plain">{profile.pyeong}평{profile.rentCap ? ` · 월 ${profile.rentCap}만 원 이하` : ''}</span>}
    <button type="button" className="link" onClick={() => onEdit('concerns')}>고민 바꾸기</button>
  </div>;
}

export default function App() {
  const [state, setState] = useState<AppState>(() => parseState(location.hash));
  const [config, setConfig] = useState<Config | null>(null);
  const [areas, setAreas] = useState<Area[]>([]);
  const [market, setMarket] = useState<MarketOverview | null>(null);
  const [error, setError] = useState('');
  const [loadVersion, setLoadVersion] = useState(0);
  const [returnView, setReturnView] = useState<'results' | 'compare'>('results');
  const [notice, setNotice] = useState('');

  useEffect(() => {
    let active = true;
    setError('');
    Promise.all([api<Config>('/config'), api<{ items: Area[] }>('/areas')])
      .then(([settings, catalog]) => {
        if (!active) return;
        setConfig(settings); setAreas(catalog.items);
        return api<MarketOverview>(`/market/overview?quarter=${settings.quarters[0] ?? FALLBACK_QUARTER}`);
      })
      .then(overview => { if (active && overview) setMarket(overview); })
      .catch(err => { if (active) setError(err.message); });
    return () => { active = false; };
  }, [loadVersion]);

  useEffect(() => {
    const sync = () => setState(parseState(location.hash));
    window.addEventListener('popstate', sync);
    return () => window.removeEventListener('popstate', sync);
  }, []);

  const go = useCallback((next: AppState, replace = false) => {
    if (replace) history.replaceState(null, '', serializeState(next));
    else { history.pushState(null, '', serializeState(next)); window.scrollTo(0, 0); }
    setState(next);
  }, []);
  const navigate = (patch: Partial<AppState>) => go({ ...state, ...patch });
  const updateProfile = useCallback((profile: Profile) => go({ ...state, profile }, true), [go, state]);

  const quarter = config?.quarters[0] ?? FALLBACK_QUARTER;
  const areaByCode = useMemo(() => new Map(areas.map(area => [area.code, area])), [areas]);
  const districtByCode = useMemo(() => new Map(areas.map(area => [area.code, area.district])), [areas]);
  const districts = useMemo(() => [...new Set(areas.map(area => area.district))].sort((a, b) => a.localeCompare(b, 'ko')), [areas]);
  const marketByCode = useMemo(() => new Map<string, MarketArea>((market?.items ?? []).map(item => [item.area_code, item])), [market]);
  const screening = useMemo(() => screenAreas(market?.items ?? [], state.profile, districtByCode), [market, state.profile, districtByCode]);

  const togglePick = (code: string) => {
    try { setNotice(''); go({ ...state, picks: toggleCandidate(state.picks, code) }, true); }
    catch (err) { setNotice((err as Error).message); }
  };
  const openReport = (code: string) => {
    if (state.view === 'results' || state.view === 'compare') setReturnView(state.view);
    navigate({ view: 'report', area: code });
  };
  const editProfile = (step: DiagnoseStep) => navigate({ view: 'diagnose', step });

  if (!config) {
    return <main className="startup">
      <h1>카페 상권 길잡이</h1>
      {error ? <><p role="alert">서버에 연결하지 못했어요: {error}</p><button onClick={() => setLoadVersion(v => v + 1)}>다시 연결</button></>
        : <p className="loading" role="status"><span className="dot-loader" aria-hidden="true"><i /><i /><i /></span>상권 자료를 불러오고 있어요.</p>}
    </main>;
  }

  const isDemo = config.data_mode === 'demo';
  const reportArea = areaByCode.get(state.area);
  const showProfile = state.profile.concerns.length > 0 && (state.view === 'results' || state.view === 'compare' || state.view === 'report');
  const marketLoading = !market && !error;

  return <>
    <a className="skip-link" href="#main" onClick={event => { event.preventDefault(); document.getElementById('main')?.focus(); }}>본문으로 이동</a>
    <header className="topbar">
      <div className="topbar-inner">
        <button className="brand" onClick={() => navigate({ view: 'start' })}><AnalysisIcon name="pin" /> 카페 상권 길잡이 <small>DATA TADA</small></button>
        <span className="topbar-meta">{isDemo ? '개발용 가상 자료' : `서울시 상권 통계 · ${quarterLabel(quarter)}`}</span>
        {state.picks.length > 0 && state.view !== 'compare' && <button className="basket-button" onClick={() => navigate({ view: 'compare' })}>
          비교함 <b>{state.picks.length}</b></button>}
      </div>
      {showProfile && <div className="topbar-inner"><ProfileBar profile={state.profile} onEdit={editProfile} /></div>}
    </header>

    <main id="main" className={`page page-${state.view}`} tabIndex={-1}>
      {error && <div role="alert" className="notice alert">{error} <button onClick={() => setLoadVersion(v => v + 1)}>다시 시도</button></div>}
      {notice && <div role="alert" className="notice alert toast">{notice} <button className="link" onClick={() => setNotice('')}>닫기</button></div>}
      {state.view === 'start' && <Start areas={areas} quarter={quarter}
        onStart={() => navigate({ view: 'diagnose', step: 'concerns' })} onOpenArea={code => navigate({ view: 'report', area: code })} />}
      {state.view === 'diagnose' && <Diagnose step={state.step} profile={state.profile} districts={districts} areas={areas} byCode={screening.byCode}
        onChange={updateProfile} onStep={step => navigate({ step })} onFinish={() => navigate({ view: 'results' })}
        onExit={() => navigate({ view: 'start' })} />}
      {state.view === 'results' && (marketLoading ? <p role="status" className="panel">서울 상권 데이터를 비교하고 있어요.</p>
        : !state.profile.concerns.length ? <div className="panel empty"><h2>먼저 고민을 알려주세요</h2>
          <button className="primary" onClick={() => navigate({ view: 'diagnose', step: 'concerns', profile: DEFAULT_PROFILE })}>고민 고르기</button></div>
        : <Results ranked={screening.ranked} poolSize={screening.poolSize} excludedCount={screening.excludedCount}
          profile={state.profile} areaByCode={areaByCode} quarter={quarter} picks={state.picks} isDemo={isDemo}
          onTogglePick={togglePick} onOpen={openReport} onEdit={editProfile} onProfile={updateProfile}
          onCompare={codes => navigate({ view: 'compare', picks: codes })} />)}
      {state.view === 'compare' && (marketLoading ? <p role="status" className="panel">서울 상권 데이터를 비교하고 있어요.</p>
        : <Compare codes={state.picks} byCode={screening.byCode} areaByCode={areaByCode} marketByCode={marketByCode}
          profile={state.profile} quarter={quarter} config={config} onOpen={openReport}
          onRemove={code => togglePick(code)} onBack={() => navigate({ view: state.profile.concerns.length ? 'results' : 'start' })} />)}
      {state.view === 'report' && (reportArea
        ? <Report key={reportArea.code} area={reportArea} result={screening.byCode.get(reportArea.code)} market={marketByCode.get(reportArea.code)}
          profile={state.profile} quarter={quarter} config={config} picked={state.picks.includes(reportArea.code)}
          onTogglePick={() => togglePick(reportArea.code)}
          onBack={() => navigate({ view: state.profile.concerns.length ? returnView : 'start' })}
          backLabel={!state.profile.concerns.length ? '처음으로' : returnView === 'compare' ? '후보 비교로' : '맞춤 후보로'} />
        : <div className="panel empty"><h2>상권을 찾을 수 없어요</h2><button onClick={() => navigate({ view: 'start' })}>처음으로</button></div>)}
    </main>
    <footer className="site-footer">상권 평균과 예측은 개별 가게의 매출이나 창업 성공을 보장하지 않아요. 실제 결정 전에는 현장 확인과 전문가 상담이 필요해요.
      {isDemo && ' 지금은 개발용 가상 자료로 표시하고 있어요.'}</footer>
  </>;
}
