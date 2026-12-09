'use client';

import React, { useState, useEffect, useMemo, Suspense } from 'react';
import { useSearchParams } from 'next/navigation';
import { Navbar } from '@/components/Navbar';
import FileTree from '@/components/FileTree';
import { OptimizationReport, OptimizationSuggestion, FileTreeNode } from '@/types/domain';
import { Prism as SyntaxHighlighter } from 'react-syntax-highlighter';
import { vscDarkPlus, vs } from 'react-syntax-highlighter/dist/esm/styles/prism';
import { useTheme } from '@/lib/theme';
import {
  Zap,
  FolderGit2,
  GitBranch,
  Globe,
  HardDrive,
  Loader2,
  CheckCircle2,
  AlertTriangle,
  ArrowRight,
  RotateCcw,
  Sparkles,
  Copy,
  Check,
  Code2,
  TrendingUp,
  ShieldAlert,
  Layers,
} from 'lucide-react';
import { toast } from 'react-toastify';
import Link from 'next/link';

type WizardStep = 'input' | 'loading' | 'select-files' | 'analyzing' | 'report';
type Provider = 'github' | 'gitlab' | 'url' | 'local';

const PROVIDERS: { id: Provider; label: string; icon: typeof FolderGit2; field: string; placeholder: string; hint: string }[] = [
  { id: 'github', label: 'GitHub', icon: FolderGit2, field: 'Repository', placeholder: 'facebook/react', hint: 'Use owner/repo. Public repositories only.' },
  { id: 'gitlab', label: 'GitLab', icon: GitBranch, field: 'Repository', placeholder: 'gitlab-org/gitlab', hint: 'Use group/project. Public repositories only.' },
  { id: 'url', label: 'Git URL', icon: Globe, field: 'Repository URL', placeholder: 'https://github.com/expressjs/express.git', hint: 'Any public HTTPS Git URL.' },
  { id: 'local', label: 'Local', icon: HardDrive, field: 'Folder path', placeholder: '/home/me/projects/my-app', hint: 'Absolute path to a folder on the machine running this app.' },
];

function validateSource(provider: Provider, value: string): string | null {
  const v = value.trim();
  if (!v) return null;
  if ((provider === 'github' || provider === 'gitlab') && !/^[\w.-]+(\/[\w.-]+)+$/.test(v)) return 'Enter it as owner/repo, for example facebook/react.';
  if (provider === 'url' && !/^https:\/\/\S+$/.test(v)) return 'Enter a full https:// URL.';
  if (provider === 'local' && !/^(\/|[a-zA-Z]:[\\/])/.test(v)) return 'Use an absolute path, such as /home/me/my-app.';
  return null;
}

const STEPS = ['Repository', 'Files', 'Results'] as const;

function Stepper({ current }: { current: number }) {
  return (
    <ol className="flex items-center gap-2 text-sm" aria-label="Progress">
      {STEPS.map((label, i) => {
        const done = i < current;
        const active = i === current;
        return (
          <li key={label} className="flex items-center gap-2" aria-current={active ? 'step' : undefined}>
            <span
              className={`flex h-6 w-6 items-center justify-center rounded-full text-xs font-medium tabular-nums ${
                done ? 'bg-emerald-600 text-white' : active ? 'bg-indigo-600 text-white' : 'bg-zinc-800 text-zinc-400'
              }`}
            >
              {done ? <Check className="h-3.5 w-3.5" aria-hidden /> : i + 1}
            </span>
            <span className={active ? 'font-medium text-zinc-100' : done ? 'text-zinc-300' : 'text-zinc-500'}>{label}</span>
            {i < STEPS.length - 1 && <span className="mx-1 h-px w-8 bg-zinc-700 sm:w-12" aria-hidden />}
          </li>
        );
      })}
    </ol>
  );
}

function BusyCard({ title, detail, onCancel }: { title: string; detail: string; onCancel?: () => void }) {
  return (
    <div className="mx-auto max-w-xl rounded-lg border border-zinc-800 bg-zinc-900 px-6 py-10 text-center" role="status" aria-live="polite">
      <Loader2 className="mx-auto h-6 w-6 animate-spin text-zinc-400" aria-hidden />
      <h3 className="mt-4 text-base font-medium text-zinc-100">{title}</h3>
      <p className="mx-auto mt-1 max-w-sm text-sm text-zinc-400">{detail}</p>
      {onCancel && (
        <button onClick={onCancel} className="mt-5 rounded-md border border-zinc-700 px-3.5 py-1.5 text-sm text-zinc-300 transition-colors hover:bg-zinc-800">
          Cancel
        </button>
      )}
    </div>
  );
}

function OptimizerContent() {
  const codeTheme = useTheme();
  const searchParams = useSearchParams();

  const urlReviewId = searchParams.get('reviewId');
  const urlRepo = searchParams.get('repo');
  const urlProvider = (searchParams.get('provider') as Provider) || 'github';

  const [step, setStep] = useState<WizardStep>('input');
  const [provider, setProvider] = useState<Provider>(urlProvider);
  const [repoSource, setRepoSource] = useState<string>(urlRepo || '');
  const [optimizationId, setOptimizationId] = useState<string | null>(null);

  const [treeNodes, setTreeNodes] = useState<FileTreeNode[]>([]);
  const [selectedPaths, setSelectedPaths] = useState<Set<string>>(new Set());

  const [report, setReport] = useState<OptimizationReport | null>(null);
  const [loadingStatus, setLoadingStatus] = useState<string>('Initializing repo scanner...');
  const [copiedId, setCopiedId] = useState<string | null>(null);

  useEffect(() => {
    if (urlRepo) setRepoSource(urlRepo);
    if (urlProvider) setProvider(urlProvider);
  }, [urlRepo, urlProvider]);

  // Submit initial repo optimization job
  const handleStartOptimization = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!repoSource.trim()) {
      toast.error('Please enter a repository source');
      return;
    }

    setStep('loading');
    setLoadingStatus('Cloning repository and building snapshot...');

    try {
      const url = urlReviewId
        ? `/api/optimize?reviewId=${urlReviewId}`
        : '/api/optimize';

      const res = await fetch(url, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ repositorySource: repoSource, provider }),
      });

      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Failed to start optimization');

      setOptimizationId(data.optimizationId);
    } catch (err) {
      toast.error((err as NodeJS.ErrnoException).message || 'Failed to start optimization');
      setStep('input');
    }
  };

  // Poll for job status during 'loading' step
  useEffect(() => {
    if (step !== 'loading' || !optimizationId) return;

    const interval = setInterval(async () => {
      try {
        const res = await fetch(`/api/optimize/${optimizationId}`);
        if (res.ok) {
          const rep: OptimizationReport = await res.json();
          if (rep.status === 'analyzing' || rep.status === 'completed') {
            clearInterval(interval);
            // Fetch file tree
            const filesRes = await fetch(`/api/optimize/${optimizationId}/files`);
            if (filesRes.ok) {
              const { tree } = await filesRes.json();
              setTreeNodes(tree);
              setStep('select-files');
            }
          } else if (rep.status === 'failed') {
            clearInterval(interval);
            toast.error(`Repository acquisition failed: ${rep.error}`);
            setStep('input');
          } else if (rep.status === 'acquiring') {
            setLoadingStatus('Acquiring repository files into workspace...');
          }
        }
      } catch (err) {
        console.error('Polling error:', err);
      }
    }, 2000);

    return () => clearInterval(interval);
  }, [step, optimizationId]);

  // Handle file selection submit -> analyze
  const handleAnalyzeSelected = async () => {
    if (selectedPaths.size === 0) {
      toast.error('Please select at least 1 file to analyze');
      return;
    }

    setStep('analyzing');

    try {
      const res = await fetch(`/api/optimize/${optimizationId}/analyze`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ selectedPaths: Array.from(selectedPaths) }),
      });

      if (!res.ok) {
        const data = await res.json();
        throw new Error(data.error || 'Failed to trigger analysis');
      }
    } catch (err) {
      toast.error((err as NodeJS.ErrnoException).message || 'Analysis trigger failed');
      setStep('select-files');
    }
  };

  // Poll for report completion during 'analyzing' step
  useEffect(() => {
    if (step !== 'analyzing' || !optimizationId) return;

    const interval = setInterval(async () => {
      try {
        const res = await fetch(`/api/optimize/${optimizationId}`);
        if (res.ok) {
          const rep: OptimizationReport = await res.json();
          if (rep.status === 'completed') {
            clearInterval(interval);
            setReport(rep);
            setStep('report');
            toast.success('Optimization report ready');
          } else if (rep.status === 'failed') {
            clearInterval(interval);
            toast.error(`Analysis failed: ${rep.error}`);
            setStep('select-files');
          }
        }
      } catch (err) {
        console.error('Polling error:', err);
      }
    }, 3000);

    return () => clearInterval(interval);
  }, [step, optimizationId]);

  const handleCopyCode = (id: string, code?: string) => {
    if (!code) return;
    navigator.clipboard.writeText(code);
    setCopiedId(id);
    toast.info('Fix code copied to clipboard!');
    setTimeout(() => setCopiedId(null), 2000);
  };

  const sortedSuggestions = useMemo(() => {
    if (!report?.suggestions) return [];
    const priorityOrder: Record<string, number> = { 'quick-win': 1, 'medium-effort': 2, 'refactor': 3 };
    return [...report.suggestions].sort(
      (a, b) => (priorityOrder[a.priority] || 9) - (priorityOrder[b.priority] || 9)
    );
  }, [report]);

  return (
    <div className="min-h-screen bg-zinc-950 text-zinc-100 flex flex-col font-sans">
      <Navbar />

      <main className="flex-1 max-w-[90rem] w-full mx-auto px-4 sm:px-6 lg:px-8 py-6 sm:py-8 space-y-6">
        {/* Page Header */}
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 ">
          <div className="min-w-0">
            <h1 className="text-2xl font-semibold tracking-tight text-zinc-50">Optimizer</h1>
            <p className="mt-1 text-sm text-zinc-400">
              Find performance, type-safety and readability improvements and apply them as patches.
            </p>
          </div>

          {step !== 'input' && step !== 'loading' && (
            <button
              onClick={() => {
                setStep('input');
                setOptimizationId(null);
                setReport(null);
              }}
              className="flex items-center justify-center gap-2 px-4 py-2.5 sm:py-2 shrink-0 text-xs font-medium text-zinc-300 bg-zinc-900 border border-zinc-800 rounded-md hover:bg-zinc-800 transition-colors"
            >
              <RotateCcw className="w-3.5 h-3.5" />
              Start over
            </button>
          )}
        </div>

        <Stepper current={step === 'input' || step === 'loading' ? 0 : step === 'report' ? 2 : 1} />

        {/* STEP 1: INPUT FORM */}
        {step === 'input' && (() => {
          const active = PROVIDERS.find((p) => p.id === provider)!;
          const sourceError = validateSource(provider, repoSource);
          const canSubmit = repoSource.trim().length > 0 && !sourceError;
          return (
            <div className="grid items-start gap-6 lg:grid-cols-[minmax(0,1fr)_20rem]">
              <form onSubmit={handleStartOptimization} className="space-y-6 rounded-lg border border-zinc-800 bg-zinc-900 p-5 sm:p-6">
                <div>
                  <h2 className="text-base font-semibold text-zinc-100">Choose a repository</h2>
                  <p className="mt-1 text-sm text-zinc-400">Pick where the code lives, then select which files to analyze.</p>
                </div>

                <div role="radiogroup" aria-label="Repository source" className="grid grid-cols-2 gap-1 rounded-lg border border-zinc-800 bg-zinc-950 p-1 sm:grid-cols-4">
                  {PROVIDERS.map((tab) => (
                    <button
                      key={tab.id}
                      type="button"
                      role="radio"
                      aria-checked={provider === tab.id}
                      onClick={() => setProvider(tab.id)}
                      className={`flex items-center justify-center gap-2 rounded-md py-2 text-sm transition-colors ${
                        provider === tab.id ? 'bg-zinc-800 font-medium text-zinc-50 shadow-sm' : 'text-zinc-400 hover:text-zinc-100'
                      }`}
                    >
                      <tab.icon className="h-4 w-4" aria-hidden />
                      {tab.label}
                    </button>
                  ))}
                </div>

                <div className="space-y-1.5">
                  <label htmlFor="repo-source" className="text-sm font-medium text-zinc-200">
                    {active.field}
                  </label>
                  <div className="relative">
                    <active.icon className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-zinc-500" aria-hidden />
                    <input
                      id="repo-source"
                      type="text"
                      value={repoSource}
                      onChange={(e) => setRepoSource(e.target.value)}
                      placeholder={active.placeholder}
                      autoComplete="off"
                      spellCheck={false}
                      aria-invalid={!!sourceError}
                      aria-describedby="repo-source-hint"
                      className={`w-full rounded-md border bg-zinc-950 py-2.5 pl-10 pr-3 font-mono text-sm text-zinc-100 placeholder-zinc-600 focus:outline-none focus-visible:outline-none focus:ring-1 ${
                        sourceError ? 'border-rose-500 focus:border-rose-500 focus:ring-rose-500' : 'border-zinc-800 focus:border-indigo-500 focus:ring-indigo-500'
                      }`}
                    />
                  </div>
                  <p id="repo-source-hint" className={`text-xs ${sourceError ? 'text-rose-400' : 'text-zinc-500'}`}>
                    {sourceError || active.hint}
                  </p>
                </div>

                {urlReviewId && (
                  <p className="rounded-md border border-zinc-800 bg-zinc-950 px-3 py-2 text-xs text-zinc-400">
                    Reusing the snapshot from review <span className="font-mono text-zinc-200">{urlReviewId.slice(0, 8)}</span>, so no new download is needed.
                  </p>
                )}

                <div className="flex justify-end">
                  <button
                    type="submit"
                    disabled={!canSubmit}
                    className="inline-flex items-center gap-2 rounded-md bg-indigo-600 px-4 py-2 text-sm font-medium text-white transition-colors hover:bg-indigo-500 disabled:cursor-not-allowed disabled:opacity-50"
                  >
                    Continue
                    <ArrowRight className="h-4 w-4" aria-hidden />
                  </button>
                </div>
              </form>

              <aside className="space-y-4 rounded-lg border border-zinc-800 p-5 sm:p-6">
                <h2 className="text-sm font-semibold text-zinc-100">How it works</h2>
                <ol className="space-y-4 text-sm">
                  {[
                    ['Get the code', 'The repository is downloaded into a temporary workspace.'],
                    ['Pick files', 'Choose up to 20 files you want reviewed.'],
                    ['Review suggestions', 'Gemini proposes improvements with before and after code you can copy.'],
                  ].map(([title, text], i) => (
                    <li key={title} className="flex gap-3">
                      <span className="flex h-5 w-5 shrink-0 items-center justify-center rounded-full bg-zinc-800 text-xs tabular-nums text-zinc-300">{i + 1}</span>
                      <span>
                        <span className="block font-medium text-zinc-200">{title}</span>
                        <span className="text-zinc-400">{text}</span>
                      </span>
                    </li>
                  ))}
                </ol>
                <p className="border-t border-zinc-800 pt-4 text-xs text-zinc-500">
                  Suggestions come from an AI model and are not applied automatically. Review each change before using it.
                </p>
              </aside>
            </div>
          );
        })()}

        {/* STEP 2: LOADING */}
        {step === 'loading' && (
          <BusyCard
            title="Getting the repository"
            detail={loadingStatus}
            onCancel={() => {
              setStep('input');
              setOptimizationId(null);
            }}
          />
        )}

        {/* STEP 3: FILE SELECTION */}
        {step === 'select-files' && (
          <div className="space-y-6">
            <div className="flex flex-col justify-between gap-4 rounded-lg border border-zinc-800 bg-zinc-900 p-4 sm:flex-row sm:items-center sm:p-5">
              <div>
                <h2 className="text-base font-semibold text-zinc-100">Select files to analyze</h2>
                <p className="mt-1 text-sm text-zinc-400">Choose up to 20 files. Fewer files give faster, more focused suggestions.</p>
              </div>

              <div className="flex flex-col items-start gap-1 sm:items-end">
                <button
                  onClick={handleAnalyzeSelected}
                  disabled={selectedPaths.size === 0}
                  className="inline-flex items-center justify-center gap-2 rounded-md bg-indigo-600 px-4 py-2 text-sm font-medium text-white transition-colors hover:bg-indigo-500 disabled:cursor-not-allowed disabled:opacity-50"
                >
                  {selectedPaths.size === 0
                    ? 'Analyze'
                    : `Analyze ${Math.min(selectedPaths.size, 20)} ${Math.min(selectedPaths.size, 20) === 1 ? 'file' : 'files'}`}
                  <ArrowRight className="h-4 w-4" aria-hidden />
                </button>
                {selectedPaths.size > 20 && (
                  <p className="text-xs text-amber-400" role="status">
                    {selectedPaths.size} selected. Only the first 20 will be analyzed.
                  </p>
                )}
              </div>
            </div>

            <FileTree
              nodes={treeNodes}
              selectedPaths={selectedPaths}
              onSelectionChange={setSelectedPaths}
            />
          </div>
        )}

        {/* STEP 4: ANALYZING */}
        {step === 'analyzing' && (
          <BusyCard
            title="Analyzing your files"
            detail={`Gemini is reviewing ${Math.min(selectedPaths.size, 20)} ${Math.min(selectedPaths.size, 20) === 1 ? 'file' : 'files'} for performance, type safety, readability and design issues. This usually takes under a minute.`}
          />
        )}

        {/* STEP 5: REPORT */}
        {step === 'report' && report && (
          <div className="space-y-8 animate-in fade-in">
            {/* Summary */}
            <section aria-label="Report summary" className="grid grid-cols-1 divide-y divide-zinc-800 rounded-lg border border-zinc-800 bg-zinc-900 sm:grid-cols-2 sm:divide-y-0 lg:grid-cols-4 lg:divide-x">
              <div className="flex items-center gap-4 px-5 py-4">
                <div className="relative h-14 w-14 flex items-center justify-center shrink-0">
                  <svg className="w-full h-full transform -rotate-90" viewBox="0 0 36 36">
                    <path
                      className="text-zinc-800"
                      strokeWidth="3.5"
                      stroke="currentColor"
                      fill="none"
                      d="M18 2.0845 a 15.9155 15.9155 0 0 1 0 31.831 a 15.9155 15.9155 0 0 1 0 -31.831"
                    />
                    <path
                      className={report.summary.overallScore >= 80 ? 'text-emerald-400' : report.summary.overallScore >= 60 ? 'text-amber-400' : 'text-rose-400'}
                      strokeDasharray={`${report.summary.overallScore}, 100`}
                      strokeWidth="3.5"
                      strokeLinecap="round"
                      stroke="currentColor"
                      fill="none"
                      d="M18 2.0845 a 15.9155 15.9155 0 0 1 0 31.831 a 15.9155 15.9155 0 0 1 0 -31.831"
                    />
                  </svg>
                  <span className="absolute text-sm font-semibold font-mono text-zinc-50">
                    {report.summary.overallScore}
                  </span>
                </div>
                <div>
                  <span className="text-xs text-zinc-400">Maintainability</span>
                  <h4 className="text-sm font-medium text-zinc-100">Cleanliness score</h4>
                </div>
              </div>
              {[
                { label: 'Quick wins', value: report.summary.quickWins, dot: 'bg-emerald-500', hint: 'Small, safe changes' },
                { label: 'Medium effort', value: report.summary.mediumEffort, dot: 'bg-amber-500', hint: 'Some rework needed' },
                { label: 'Refactors', value: report.summary.refactors, dot: 'bg-rose-500', hint: 'Larger restructuring' },
              ].map((c) => (
                <div key={c.label} className="px-5 py-4">
                  <span className="flex items-center gap-2 text-xs text-zinc-400">
                    <span className={`h-2 w-2 rounded-full ${c.value === 0 ? 'bg-zinc-600' : c.dot}`} aria-hidden />
                    {c.label}
                  </span>
                  <span className="mt-1 flex items-baseline gap-2">
                    <span className={`text-2xl font-semibold leading-none tabular-nums ${c.value === 0 ? 'text-zinc-500' : 'text-zinc-50'}`}>{c.value}</span>
                    <span className="text-xs text-zinc-500">{c.hint}</span>
                  </span>
                </div>
              ))}
            </section>

            {/* Suggestion Cards */}
            <div className="space-y-6">
              <h2 className="text-base font-semibold text-zinc-100">
                Suggestions <span className="ml-1 font-normal text-zinc-500">{sortedSuggestions.length}</span>
              </h2>

              {sortedSuggestions.length === 0 ? (
                <div className="p-6 sm:p-12 text-center border border-zinc-800 rounded-xl bg-zinc-900/40 text-zinc-400">
                  No optimization suggestions for the selected files. Code looks clean!
                </div>
              ) : (
                sortedSuggestions.map((sug) => (
                  <div
                    key={sug.id}
                    className="bg-zinc-900/60 border border-zinc-800/80 rounded-xl p-4 sm:p-6 space-y-4 sm:space-y-5"
                  >
                    {/* Header line */}
                    <div className="flex flex-wrap items-center justify-between gap-3">
                      <div className="flex items-center gap-2.5">
                        <span
                          className={`px-3 py-1 rounded-full text-xs font-semibold border ${
                            sug.priority === 'quick-win'
                              ? 'bg-emerald-500/20 text-emerald-300 border-emerald-500/40'
                              : sug.priority === 'medium-effort'
                              ? 'bg-amber-500/20 text-amber-300 border-amber-500/40'
                              : 'bg-rose-500/20 text-rose-300 border-rose-500/40'
                          }`}
                        >
                          {sug.priority.replace('-', ' ')}
                        </span>
                        <span className="px-3 py-1 rounded-full text-xs font-mono bg-zinc-800 text-indigo-300 border border-zinc-700">
                          {sug.category}
                        </span>
                      </div>

                      <span className="text-xs font-mono text-zinc-400 break-all">
                        {sug.file} (Lines {sug.start_line}–{sug.end_line})
                      </span>
                    </div>

                    {/* Title & Explanation */}
                    <div className="space-y-1.5">
                      <h4 className="text-base font-medium text-zinc-50">{sug.title}</h4>
                      <p className="text-xs text-zinc-300 leading-relaxed">{sug.explanation}</p>
                    </div>

                    {/* Before / After side by side */}
                    {(sug.before_code || sug.after_code) && (
                      <div className="grid grid-cols-1 lg:grid-cols-2 gap-4 pt-2">
                        {/* BEFORE */}
                        <div className="space-y-2 min-w-0">
                          <span className="text-xs font-medium text-rose-400 block">
                            Before
                          </span>
                          <div className="rounded-lg overflow-x-auto border border-zinc-800 text-xs">
                            <SyntaxHighlighter
                              language="typescript"
                              style={codeTheme === 'light' ? vs : vscDarkPlus}
                              customStyle={{ margin: 0, padding: '1rem', background: 'var(--ui-code-bg)' }}
                            >
                              {sug.before_code || '// No code snippet'}
                            </SyntaxHighlighter>
                          </div>
                        </div>

                        {/* AFTER */}
                        <div className="space-y-2 min-w-0">
                          <span className="text-xs font-medium text-emerald-400 block">
                            After
                          </span>
                          <div className="rounded-lg overflow-x-auto border border-zinc-800 text-xs">
                            <SyntaxHighlighter
                              language="typescript"
                              style={codeTheme === 'light' ? vs : vscDarkPlus}
                              customStyle={{ margin: 0, padding: '1rem', background: 'var(--ui-code-bg)' }}
                            >
                              {sug.after_code || '// No code snippet'}
                            </SyntaxHighlighter>
                          </div>
                        </div>
                      </div>
                    )}

                    {/* Footer / Impact & Copy Button */}
                    <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pt-3 border-t border-zinc-800/60">
                      <div className="text-xs text-zinc-400">
                        <strong className="text-zinc-300">Estimated Impact:</strong> {sug.estimated_impact}
                      </div>

                      {sug.after_code && (
                        <button
                          onClick={() => handleCopyCode(sug.id, sug.after_code)}
                          className="flex items-center justify-center gap-2 px-4 py-2 rounded-md bg-indigo-600/20 text-indigo-300 border border-indigo-500/30 hover:bg-indigo-600 hover:text-white transition-all text-xs font-medium shrink-0"
                        >
                          {copiedId === sug.id ? (
                            <>
                              <Check className="w-3.5 h-3.5 text-emerald-400" />
                              <span>Copied!</span>
                            </>
                          ) : (
                            <>
                              <Copy className="w-3.5 h-3.5" />
                              <span>Copy Fix Code</span>
                            </>
                          )}
                        </button>
                      )}
                    </div>
                  </div>
                ))
              )}
            </div>
          </div>
        )}
      </main>
    </div>
  );
}

export default function OptimizerPage() {
  return (
    <Suspense fallback={
      <div className="min-h-screen bg-zinc-950 text-zinc-100 flex items-center justify-center">
        <Loader2 className="w-8 h-8 animate-spin text-indigo-400" />
      </div>
    }>
      <OptimizerContent />
    </Suspense>
  );
}
