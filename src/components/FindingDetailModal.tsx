'use client';

import { Finding } from '@/types/domain';
import { AlertTriangle, ShieldCheck, FileCode, Check, ShieldAlert, Sparkles, Terminal, Copy, X, Wrench } from 'lucide-react';
import { useState, useEffect } from 'react';
import { useRegisterModal } from '@/lib/modalState';

export function FindingDetailModal({
  finding,
  reviewId,
  onClose,
  onStatusChange,
  onRequestFix,
  statusLocked = false,
}: {
  finding: Finding | null;
  reviewId: string;
  onClose: () => void;
  onStatusChange: (findingId: string, newStatus: Finding['status']) => void;
  onRequestFix?: (finding: Finding) => void;
  /** True while the review is still running: the final results would overwrite a change. */
  statusLocked?: boolean;
}) {
  const [updating, setUpdating] = useState(false);
  const [copied, setCopied] = useState(false);

  useRegisterModal(!!finding);

  useEffect(() => {
    if (finding) {
      document.body.style.overflow = 'hidden';
    } else {
      document.body.style.overflow = '';
    }
    return () => {
      document.body.style.overflow = '';
    };
  }, [finding]);

  if (!finding) return null;

  async function handleStatusUpdate(status: Finding['status']) {
    if (!finding) return;
    setUpdating(true);
    try {
      const res = await fetch(`/api/reviews/${reviewId}/findings`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ findingId: finding.id, status }),
      });
      if (res.ok) {
        onStatusChange(finding.id, status);
      }
    } finally {
      setUpdating(false);
    }
  }

  const copyEvidence = () => {
    if (!finding?.evidence) return;
    navigator.clipboard.writeText(finding.evidence);
    setCopied(true);
    setTimeout(() => setCopied(false), 2000);
  };

  const getSeverityBadge = (severity: Finding['severity']) => {
    switch (severity) {
      case 'critical':
        return 'bg-rose-500/20 text-rose-300 border-rose-500/40';
      case 'high':
        return 'bg-orange-500/20 text-orange-300 border-orange-500/40';
      case 'medium':
        return 'bg-amber-500/20 text-amber-300 border-amber-500/40';
      case 'low':
        return 'bg-blue-500/20 text-blue-300 border-blue-500/40';
      default:
        return 'bg-zinc-500/20 text-zinc-300 border-zinc-500/40';
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 p-2 sm:p-6 animate-in fade-in duration-200">
      <div className="relative w-full max-w-4xl max-h-[92dvh] sm:max-h-[90vh] flex flex-col rounded-xl border border-zinc-700/60 bg-zinc-900 overflow-hidden">
        {/* Glow backdrop */}

        {/* Fixed Modal Header */}
        <div className="relative flex items-start justify-between gap-3 border-b border-zinc-800/80 p-4 sm:p-7 sm:pb-5 shrink-0 bg-zinc-900/80 z-10">
          <div className="space-y-3 max-w-2xl min-w-0">
            <div className="flex flex-wrap items-center gap-2.5">
              <span className={`px-3 py-1 rounded-full text-xs font-semibold border ${getSeverityBadge(finding.severity)}`}>
                {finding.severity}
              </span>
              <span className="px-3 py-1 rounded-full text-xs font-semibold bg-indigo-500/15 text-indigo-300 border border-indigo-500/30">
                {finding.category}
              </span>
              <span className="px-3 py-1 rounded-full text-xs font-medium bg-zinc-950 text-zinc-300 border border-zinc-800 font-mono">
                Confidence {(finding.confidence * 100).toFixed(0)}%
              </span>
              {finding.introduced_by_commit && (
                <span className="px-3 py-1 rounded-full text-xs font-medium bg-indigo-500/15 text-indigo-300 border border-indigo-500/30">
                  Commit Diff Regression
                </span>
              )}
            </div>
            <h2 className="text-lg sm:text-2xl font-semibold text-zinc-50 tracking-tight break-words">{finding.title}</h2>
            <div className="flex items-center gap-2 text-xs font-mono text-zinc-400 bg-zinc-950/60 px-3 py-1.5 rounded-md border border-zinc-800 max-w-full">
              <FileCode className="h-4 w-4 shrink-0 text-indigo-400" />
              <span className="break-all">
                {finding.file}:{finding.start_line}-{finding.end_line}
              </span>
            </div>
          </div>

          <button
            onClick={onClose}
            className="flex h-10 w-10 sm:h-11 sm:w-11 items-center justify-center rounded-lg bg-zinc-800/80 text-zinc-400 hover:bg-zinc-700 hover:text-zinc-50 transition-all cursor-pointer shrink-0"
            title="Close Inspector"
          >
            <X className="h-6 w-6" />
          </button>
        </div>

        {/* Scrollable Modal Body */}
        <div className="flex-1 overflow-y-auto p-4 sm:p-7 space-y-5 sm:space-y-6 z-0">
          {/* Code Snippet Box */}
          <div>
            <div className="flex items-center justify-between mb-2">
              <h4 className="text-xs font-medium text-zinc-400 flex items-center gap-2">
                <Terminal className="h-4 w-4 text-indigo-400" />
                Evidence
              </h4>
              <button
                onClick={copyEvidence}
                className="flex items-center gap-1.5 text-xs text-indigo-400 hover:text-indigo-300 transition-colors cursor-pointer"
              >
                {copied ? <Check className="h-3.5 w-3.5 text-emerald-400" /> : <Copy className="h-3.5 w-3.5" />}
                {copied ? 'Copied' : 'Copy'}
              </button>
            </div>
            <div className="relative rounded-lg border border-zinc-800 bg-zinc-950 p-4 font-mono text-xs text-rose-300 overflow-x-auto">
              <div className="flex items-center gap-2 mb-3 pb-2 border-b border-zinc-800 text-xs text-zinc-500">
                <span className="font-mono">{finding.file}</span>
              </div>
              <pre>
                <code>{finding.evidence || 'No evidence snippet captured.'}</code>
              </pre>
            </div>
          </div>

          {/* Explanation & Impact Grid */}
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            <div className="rounded-lg border border-zinc-800 bg-zinc-950/60 p-4 space-y-2">
              <h4 className="text-xs font-medium text-zinc-400 flex items-center gap-2">
                <AlertTriangle className="h-4 w-4 text-amber-400" />
                What&apos;s wrong
              </h4>
              <p className="text-xs text-zinc-300 leading-relaxed">{finding.explanation}</p>
            </div>

            <div className="rounded-lg border border-zinc-800 bg-zinc-950/60 p-4 space-y-2">
              <h4 className="text-xs font-medium text-zinc-400 flex items-center gap-2">
                <ShieldAlert className="h-4 w-4 text-rose-400" />
                Impact
              </h4>
              <p className="text-xs text-zinc-300 leading-relaxed">
                {finding.attack_scenario || finding.impact || 'Not assessed for this finding.'}
              </p>
            </div>
          </div>

          {/* Verification Agent Reasoning */}
          <div className="rounded-lg border border-zinc-800 bg-zinc-900 p-4 space-y-3">
            <h4 className="text-sm font-medium text-zinc-200 flex items-center gap-2">
              <ShieldCheck className="h-4 w-4 text-indigo-400" />
              How this was verified
            </h4>
            <div className="space-y-1.5 text-xs text-zinc-300 font-mono break-words">
              <div>
                <span className="text-zinc-400">Checks: </span>
                <span className="text-zinc-100">{finding.verification.checks_performed.join(', ') || 'Pattern match only'}</span>
              </div>
              <div>
                <span className="text-zinc-400">Reviewer notes: </span>
                <span className="text-zinc-300">
                  {finding.verification.counter_evidence_considered.length > 0
                    ? finding.verification.counter_evidence_considered.join('; ')
                    : 'None found by the checks that ran.'}
                </span>
              </div>
            </div>
          </div>

          {/* Recommended Fix */}
          <div>
            <h4 className="text-xs font-medium text-zinc-400 mb-2 flex items-center gap-2">
              <Wrench className="h-4 w-4 text-zinc-500" />
              Recommended fix
            </h4>
            <div className="rounded-lg border border-zinc-800 bg-zinc-900 p-4 text-sm leading-relaxed text-zinc-200 break-words whitespace-pre-wrap">
              {finding.recommended_fix}
            </div>
            {finding.fix && finding.status !== 'fixed' && onRequestFix && (
              <button
                onClick={() => onRequestFix(finding)}
                className="mt-3 flex items-center gap-2 rounded-md bg-emerald-600 px-4 py-2 text-xs font-medium text-white hover:bg-emerald-500 cursor-pointer"
              >
                <Wrench className="h-4 w-4" />
                Preview &amp; apply fix
              </button>
            )}
          </div>
        </div>

        {/* Fixed Footer Actions */}
        <div className="relative flex flex-col sm:flex-row sm:items-center justify-between gap-3 border-t border-zinc-800/80 p-4 sm:px-7 shrink-0 bg-zinc-900 z-10">
          <div className="flex flex-wrap items-center gap-2">
            <span className="text-xs font-medium text-zinc-400">Status:</span>
            {(['confirmed', 'accepted', 'false_positive', 'fixed'] as Finding['status'][]).map((st) => (
              <button
                key={st}
                disabled={updating || statusLocked}
                title={statusLocked ? 'Available when the review finishes' : undefined}
                onClick={() => handleStatusUpdate(st)}
                className={`rounded-md px-3.5 py-2 sm:py-1.5 text-xs font-medium capitalize border transition-all cursor-pointer disabled:cursor-not-allowed disabled:opacity-50 ${
                  finding.status === st
                    ? 'border-indigo-500 bg-indigo-500/20 text-indigo-300'
                    : 'border-zinc-800 bg-zinc-950 text-zinc-400 hover:border-zinc-700 hover:text-zinc-50'
                }`}
              >
                {st.replace('_', ' ')}
              </button>
            ))}
          </div>
        </div>
      </div>
    </div>
  );
}
