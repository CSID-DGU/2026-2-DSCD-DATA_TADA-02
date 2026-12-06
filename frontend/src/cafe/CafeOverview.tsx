import { useEffect, useState, type ReactNode } from 'react';
import { api } from '../api';
import { METRICS, type Concern } from '../cafeMetrics';
import { LoadingIndicator } from '../ExplanationPanel';

export type OverviewTarget = Concern | 'rent';
type Link = { target: OverviewTarget; label: string };
type Content = { concern_answers: { concern: Concern; text: string }[]; paragraphs: string[]; links: Link[] };
type Response = {
  status: 'completed' | 'running' | 'disabled' | 'unavailable' | 'failed';
  content?: Content;
  retry_after_seconds?: number;
};

export function focusOverviewTarget(id: string) {
  const element = document.getElementById(id);
  if (!element) return;
  element.focus({ preventScroll: true });
  element.scrollIntoView({ block: 'start' });
}

function PendingOverview() {
  const [startedAt] = useState(() => performance.now());
  return <LoadingIndicator startedAt={startedAt}>AI 해설을 생성하고 있어요.</LoadingIndicator>;
}

export default function CafeOverview({ enabled, scope, codes, concerns, quarter, fallback, onNavigate }: {
  enabled: boolean; scope: 'comparison' | 'detail'; codes: string[]; concerns: Concern[]; quarter: string;
  fallback: ReactNode; onNavigate: (target: OverviewTarget) => void;
}) {
  const body = JSON.stringify({ scope, section: 'cafe_overview', area_codes: [...codes].sort(), concerns, quarter });
  const [attempt, setAttempt] = useState(0);
  const [load, setLoad] = useState<{ key: string; data: Response }>();
  const key = `${body}:${attempt}`;
  useEffect(() => {
    if (!enabled) return;
    const controller = new AbortController();
    let timer: number | undefined;
    let retries = 0;
    async function request() {
      try {
        const data = await api<Response>('/explanations', { method: 'POST', body, signal: controller.signal });
        if (controller.signal.aborted) return;
        if (data.status === 'running' && retries < 60) {
          retries += 1;
          timer = window.setTimeout(request, (data.retry_after_seconds ?? 2) * 1000);
          return;
        }
        setLoad({ key, data: data.status === 'running' ? { status: 'failed' } : data });
      } catch {
        if (!controller.signal.aborted) setLoad({ key, data: { status: 'failed' } });
      }
    }
    void request();
    return () => { controller.abort(); window.clearTimeout(timer); };
  }, [body, enabled, key]);

  const data = load?.key === key ? load.data : undefined;
  if (!enabled) return fallback;
  if (!data) return <PendingOverview key={key} />;
  if (data.status !== 'completed' || !data.content) return <>
    {fallback}
    {data.status === 'failed' && <p className="muted small" role="status">
      AI 해설을 불러오지 못했어요.{' '}
      <button type="button" className="link" onClick={() => setAttempt(value => value + 1)}>다시 시도</button>
    </p>}
  </>;

  const answers = data.content.concern_answers ?? [];
  return <div className="cafe-ai-overview">
    {answers.length > 0 && <ol className="cafe-concern-answers" aria-label="고민 순위별 해설">
      {answers.map(({ concern, text }, index) => <li key={concern}>
        <strong>{index + 1}순위 {METRICS[concern].label}</strong>
        <p>{text}</p>
      </li>)}
    </ol>}
    <div className="cafe-ai-copy">{data.content.paragraphs.map((paragraph, index) => <p key={index}>{paragraph}</p>)}</div>
    <div className="cafe-ai-links" role="group" aria-label="해설 근거 바로가기">
      {data.content.links.map(({ target, label }) => <button key={target} type="button" className="link"
        onClick={() => onNavigate(target)}>{label} <span aria-hidden="true">↓</span></button>)}
    </div>
  </div>;
}
