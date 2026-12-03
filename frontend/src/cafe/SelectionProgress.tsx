export default function SelectionProgress({ step }: { step: 1 | 2 }) {
  return <div className="progress" aria-label={`2단계 중 ${step}단계`}>
    <span className="done" /><span className={step === 2 ? 'done' : ''} /><small>{step} / 2</small>
  </div>;
}
