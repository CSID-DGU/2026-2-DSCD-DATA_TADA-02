import { useEffect, useState } from 'react';
import AnalysisIcon from './AnalysisIcon';
import type { Config, Explanation } from './types';

function ElapsedTime({ startedAt }: { startedAt: number }) {
  const readSeconds = () => Math.floor((performance.now() - startedAt) / 1000);
  const [seconds, setSeconds] = useState(readSeconds);

  useEffect(() => {
    const interval = window.setInterval(() => {
      setSeconds(Math.floor((performance.now() - startedAt) / 1000));
    }, 250);
    return () => window.clearInterval(interval);
  }, [startedAt]);

  return <span className="explanation-elapsed" aria-live="off">{seconds}초 경과</span>;
}

export function LoadingIndicator({ children, startedAt }: { children: string; startedAt?: number }) {
  return <div className="explanation-loading" role="status">
    <span className="dot-loader" aria-hidden="true"><i /><i /><i /></span>
    <span>{children}</span>
    {startedAt !== undefined && <ElapsedTime key={startedAt} startedAt={startedAt} />}
  </div>;
}

export default function ExplanationPanel({ request, config, result, error, startedAt, requestNeedsAuth, waitingMessage, onRetry }: {
  request: Record<string, unknown>;
  config: Config;
  result?: Explanation;
  error?: string;
  startedAt?: number;
  requestNeedsAuth: boolean;
  waitingMessage?: string;
  onRetry?: () => void;
}) {
  const overview = request.scope === 'comparison' && request.section === 'competition';
  const salesDetail = request.scope === 'detail' && request.section === 'profitability';
  const reportLayout = overview || salesDetail;
  const displayedEvidence = JSON.stringify(result?.evidence || request, (key, value) =>
    key === 'model_version' || key === 'interval_method' ? undefined : value, 2);
  return <section className={reportLayout ? 'panel explanation report-explanation' : 'panel explanation'} aria-labelledby="explanation-title" aria-live="polite">
    <div className="section-title"><h2 id="explanation-title">{reportLayout ? <AnalysisIcon name="sparkle" /> : <span aria-hidden="true">✧</span>} {overview ? 'AI 종합 해설' : salesDetail ? 'AI 해설' : 'AI 상권 해설'}</h2></div>
    <div className="explanation-body">
      {requestNeedsAuth ? <p>서비스 접근 인증을 입력하면 해설을 볼 수 있어요.</p> : error ? <p role="alert">{error}</p> : !result ? (waitingMessage ? <p>{waitingMessage}</p> : config.llm_enabled ?
        <LoadingIndicator startedAt={startedAt}>AI 해설을 만들고 있어요</LoadingIndicator> : <p>AI 해설을 준비하고 있어요.</p>) : result.content ? <>
        <p className="explanation-summary">{result.content.summary}</p>
        {result.content.blocks.map((block, i) => <div className="explanation-row" key={i}><span className="number">{i + 1}</span><strong>{block.title}</strong><p>{block.text}</p></div>)}
        {result.content.caveats.map(text => <p className="muted" key={text}>{text}</p>)}
      </> : <p>{result.message}</p>}
      {onRetry && (error || result?.status === 'failed') && <button onClick={onRetry}>해설 다시 시도</button>}
      {result && <details><summary>해설에 전달하는 근거 보기</summary><p className="muted">선택한 화면의 지표와 조건이에요.</p><pre>{displayedEvidence}</pre></details>}
    </div>
  </section>;
}
