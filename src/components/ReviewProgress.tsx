import { CheckCircle2, Clock, AlertCircle, Loader2, Square } from 'lucide-react';
import { ReviewStatus } from '@/types/domain';

const PIPELINE_STEPS = [
  { key: 'acquisiton', label: 'Acquisition', desc: 'Git checkout & SHA' },
  { key: 'static_analysis', label: 'Static analysis', desc: 'Pattern scan & code index' },
  { key: 'agent_review', label: 'Candidate detection', desc: 'Rule checks & discovery agent' },
  { key: 'verification', label: 'Model review', desc: 'Checks each finding in context' },
  { key: 'completed', label: 'Report', desc: 'Final results' },
];

export function ReviewProgress({
  status,
  progressPercent,
  currentPhase,
  error,
}: {
  status: ReviewStatus;
  progressPercent: number;
  currentPhase: string;
  error?: string;
}) {
  const getStepStatus = (stepKey: string) => {
    if (status === 'failed' || status === 'cancelled') {
      let failedStep = 'acquisiton';
      if (progressPercent > 80) failedStep = 'completed';
      else if (progressPercent > 60) failedStep = 'verification';
      else if (progressPercent > 30) failedStep = 'agent_review';
      else if (progressPercent > 10) failedStep = 'static_analysis';

      const stepOrder = ['acquisiton', 'static_analysis', 'agent_review', 'verification', 'completed'];
      const failedIdx = stepOrder.indexOf(failedStep);
      const currentIdx = stepOrder.indexOf(stepKey);

      if (currentIdx < failedIdx) return 'completed';
      if (currentIdx === failedIdx) return status === 'cancelled' ? 'cancelled' : 'failed';
      return 'pending';
    }

    const order = ['queued', 'acquisiton', 'static_analysis', 'agent_review', 'verification', 'completed'];
    const currentIndex = order.indexOf(status);
    const stepIndex = order.indexOf(stepKey);

    if (currentIndex > stepIndex || status === 'completed') return 'completed';
    if (currentIndex === stepIndex) return 'in_progress';
    return 'pending';
  };

  return (
    <div className="rounded-lg border border-zinc-800 bg-zinc-900 p-4 sm:p-5">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 mb-4">
        <div className="space-y-1">
          <div className="flex items-center gap-2">
            <h3 className="text-sm font-medium text-zinc-100">Pipeline</h3>
          </div>
          <p className="text-xs text-zinc-400 break-words">{currentPhase}</p>
        </div>

        <div className="flex items-center gap-3">
          <span
            className={`text-xs font-medium tabular-nums ${
              status === 'failed' ? 'text-rose-400' : status === 'completed' ? 'text-emerald-400' : status === 'cancelled' ? 'text-zinc-400' : 'text-zinc-300'
            }`}
          >
            {status === 'failed' ? 'Failed' : status === 'cancelled' ? 'Cancelled' : status === 'completed' ? 'Complete' : `${progressPercent}%`}
          </span>
        </div>
      </div>

      {/* Progress Bar Container */}
      <div className="w-full h-1.5 bg-zinc-800 rounded-full overflow-hidden mb-4">
        <div
          className={`h-full rounded-full transition-all duration-700 ease-out ${
            status === 'failed'
              ? 'bg-rose-500'
              : status === 'cancelled'
              ? 'bg-zinc-500'
              : 'bg-indigo-500'
          }`}
          style={{ width: `${Math.max(5, progressPercent)}%` }}
        />
      </div>

      {/* Timeline Nodes */}
      <div className="grid grid-cols-1 sm:grid-cols-3 lg:grid-cols-5 gap-3">
        {PIPELINE_STEPS.map((step, idx) => {
          const stepStatus = getStepStatus(step.key);
          return (
            <div
              key={step.key}
              className={`flex flex-col p-3 rounded-md border ${
                stepStatus === 'completed'
                  ? 'border-zinc-800 bg-zinc-950 text-zinc-200'
                  : stepStatus === 'in_progress'
                  ? 'border-indigo-500/60 bg-indigo-500/10 text-zinc-50'
                  : stepStatus === 'failed'
                  ? 'border-rose-500/50 bg-rose-500/10 text-rose-300'
                  : stepStatus === 'cancelled'
                  ? 'border-zinc-600 bg-zinc-800 text-zinc-300'
                  : 'border-zinc-800 text-zinc-500'
              }`}
            >
              <div className="flex items-center justify-between mb-1.5">
                <span className="text-xs text-zinc-500 tabular-nums">Step {idx + 1}</span>
                <div>
                  {stepStatus === 'completed' && <CheckCircle2 className="h-4 w-4 text-emerald-400" />}
                  {stepStatus === 'in_progress' && <Loader2 className="h-4 w-4 animate-spin text-indigo-400" />}
                  {stepStatus === 'pending' && <Clock className="h-4 w-4 text-zinc-600" />}
                  {stepStatus === 'failed' && <AlertCircle className="h-4 w-4 text-rose-400" />}
                  {stepStatus === 'cancelled' && <Square className="h-3.5 w-3.5 fill-current text-zinc-400" />}
                </div>
              </div>
              <span className="text-sm font-medium leading-snug">{step.label}</span>
              <span className="text-xs text-zinc-500 mt-0.5">{step.desc}</span>
            </div>
          );
        })}
      </div>

      {/* Inline Failure Callout */}
      {status === 'failed' && error && (
        <div className="mt-5 flex items-start gap-3 rounded-lg border border-rose-500/40 bg-rose-950/30 p-4 text-xs text-rose-200 animate-in fade-in">
          <AlertCircle className="h-5 w-5 text-rose-400 shrink-0 mt-0.5" />
          <div className="space-y-1">
            <p className="font-medium text-rose-300">Review failed</p>
            <p className="text-zinc-200 font-sans leading-relaxed break-words">{error}</p>
          </div>
        </div>
      )}
    </div>
  );
}
