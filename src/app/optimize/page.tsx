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
    } catch (err: any) {
      toast.error(err.message || 'Failed to start optimization');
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
    } catch (err: any) {
      toast.error(err.message || 'Analysis trigger failed');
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
            toast.success('AI Optimization Report Ready!');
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

          {step !== 'input' && (
            <button
              onClick={() => {
                setStep('input');
                setOptimizationId(null);
                setReport(null);
              }}
              className="flex items-center justify-center gap-2 px-4 py-2.5 sm:py-2 shrink-0 text-xs font-medium text-zinc-300 bg-zinc-900 border border-zinc-800 rounded-md hover:bg-zinc-800 transition-colors"
            >
              <RotateCcw className="w-3.5 h-3.5" />
              New Optimization
            </button>
          )}
        </div>

        {/* STEP 1: INPUT FORM */}
        {step === 'input' && (
          <div className="max-w-2xl mx-auto bg-zinc-900/60 border border-zinc-800 rounded-xl p-5 sm:p-8 space-y-6">
            <div className="text-center space-y-2">
              <h2 className="text-lg font-medium text-zinc-50">Select Repository Source</h2>
              <p className="text-xs text-zinc-400">
                Provide a repository to scan for target optimization passes.
              </p>
            </div>

            {/* Provider Tabs */}
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 bg-zinc-950 p-1.5 rounded-lg border border-zinc-800">
              {[
                { id: 'github', label: 'GitHub', icon: FolderGit2 },
                { id: 'gitlab', label: 'GitLab', icon: GitBranch },
                { id: 'url', label: 'Git URL', icon: Globe },
                { id: 'local', label: 'Local', icon: HardDrive },
              ].map(tab => (
                <button
                  key={tab.id}
                  type="button"
                  onClick={() => setProvider(tab.id as Provider)}
                  className={`flex items-center justify-center gap-2 py-2.5 rounded-md text-xs font-semibold transition-all ${
                    provider === tab.id
                      ? 'bg-indigo-600 text-white'
                      : 'text-zinc-400 hover:text-zinc-50 hover:bg-zinc-900'
                  }`}
                >
                  <tab.icon className="w-3.5 h-3.5" />
                  {tab.label}
                </button>
              ))}
            </div>

            {/* Form */}
            <form onSubmit={handleStartOptimization} className="space-y-4">
              <div className="space-y-2">
                <label className="text-xs font-medium text-zinc-300">
                  {provider === 'github' && 'GitHub Repository (owner/repo)'}
                  {provider === 'gitlab' && 'GitLab Repository (owner/repo)'}
                  {provider === 'url' && 'Public Git Repository HTTPS URL'}
                  {provider === 'local' && 'Absolute Local Directory Path'}
                </label>
                <input
                  type="text"
                  value={repoSource}
                  onChange={e => setRepoSource(e.target.value)}
                  placeholder={
                    provider === 'github' ? 'facebook/react' :
                    provider === 'gitlab' ? 'gitlab-org/gitlab' :
                    provider === 'url' ? 'https://github.com/expressjs/express.git' :
                    'c:\\Users\\project'
                  }
                  className="w-full bg-zinc-950 border border-zinc-800 rounded-lg px-4 py-3 text-sm text-zinc-200 placeholder-zinc-600 focus:outline-none focus:border-indigo-500 focus:ring-1 focus:ring-indigo-500 font-mono"
                  required
                />
              </div>

              {urlReviewId && (
                <div className="p-3 rounded-md bg-indigo-500/10 border border-indigo-500/20 text-xs text-indigo-300 flex items-center gap-2">
                  <Sparkles className="w-4 h-4 shrink-0 text-indigo-400" />
                  <span>Reusing pre-captured snapshot from Review <strong>{urlReviewId.slice(0, 8)}</strong></span>
                </div>
              )}

              <button
                type="submit"
                className="w-full py-3.5 rounded-lg bg-indigo-600 hover:bg-indigo-500 text-white font-medium text-sm transition-all flex items-center justify-center gap-2"
              >
                <span>Start Optimization Pass</span>
                <ArrowRight className="w-4 h-4" />
              </button>
            </form>
          </div>
        )}

        {/* STEP 2: LOADING */}
        {step === 'loading' && (
          <div className="max-w-xl mx-auto py-10 sm:py-16 text-center space-y-6 bg-zinc-900/40 border border-zinc-800 rounded-xl p-5 sm:p-8">
            <div className="relative flex justify-center">
              <div className="w-16 h-16 rounded-lg bg-indigo-600/20 border border-indigo-500/40 flex items-center justify-center text-indigo-400">
                <Loader2 className="w-8 h-8 animate-spin" />
              </div>
            </div>
            <div className="space-y-2">
              <h3 className="text-lg font-medium text-zinc-50">Acquiring Repository</h3>
              <p className="text-xs text-zinc-400 font-mono break-words">{loadingStatus}</p>
            </div>
          </div>
        )}

        {/* STEP 3: FILE SELECTION */}
        {step === 'select-files' && (
          <div className="space-y-6">
            <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4 bg-zinc-900/60 border border-zinc-800 p-4 sm:p-6 rounded-xl">
              <div>
                <h3 className="text-lg font-semibold text-zinc-50 flex items-center gap-2">
                  <Code2 className="w-5 h-5 text-indigo-400" />
                  Select Target Files for AI Pass
                </h3>
                <p className="text-xs text-zinc-400 mt-1">
                  Choose up to 20 files for deep multi-agent optimization analysis.
                </p>
              </div>

              <div className="flex flex-col-reverse sm:flex-row sm:items-center gap-3 sm:gap-4">
                <div className="sm:text-right">
                  <span className="text-xs font-mono text-zinc-400 block">Est. Execution Time</span>
                  <span className="text-xs font-medium text-indigo-300 font-mono">
                    ~{Math.max(15, Math.ceil(selectedPaths.size / 5) * 15)} seconds
                  </span>
                </div>

                <button
                  onClick={handleAnalyzeSelected}
                  disabled={selectedPaths.size === 0}
                  className="px-6 py-3 rounded-lg bg-indigo-600 hover:bg-indigo-500 disabled:opacity-40 text-white font-medium text-xs transition-all flex items-center justify-center gap-2"
                >
                  <span>Analyze {selectedPaths.size} Files</span>
                  <ArrowRight className="w-4 h-4" />
                </button>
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
          <div className="max-w-xl mx-auto py-10 sm:py-16 text-center space-y-6 bg-zinc-900/40 border border-zinc-800 rounded-xl p-5 sm:p-8">
            <div className="relative flex justify-center">
              <div className="w-16 h-16 rounded-lg bg-indigo-600/20 border border-indigo-500/40 flex items-center justify-center text-indigo-400">
                <Sparkles className="w-8 h-8 text-indigo-400" />
              </div>
            </div>
            <div className="space-y-2">
              <h3 className="text-lg font-medium text-zinc-50">Running 4-Pass AI Optimization</h3>
              <p className="text-xs text-zinc-400 max-w-sm mx-auto">
                Analyzing Style, Performance, Architecture, and Type-Safety across selected source files...
              </p>
            </div>
          </div>
        )}

        {/* STEP 5: REPORT */}
        {step === 'report' && report && (
          <div className="space-y-8 animate-in fade-in">
            {/* Summary Cards */}
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
              {/* Overall Score */}
              <div className="bg-zinc-900/60 border border-zinc-800 rounded-xl p-5 sm:p-6 flex items-center gap-4">
                <div className="relative w-16 h-16 flex items-center justify-center shrink-0">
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
                  <span className="text-xs font-medium text-zinc-400">Maintainability</span>
                  <h4 className="text-base font-semibold text-zinc-50">Cleanliness Score</h4>
                </div>
              </div>

              {/* Quick Wins */}
              <div className="bg-emerald-950/20 border border-emerald-500/30 rounded-xl p-5 sm:p-6 flex items-center justify-between">
                <div>
                  <span className="text-xs font-semibold text-emerald-400">Quick Wins</span>
                  <p className="text-3xl font-semibold text-zinc-50 font-mono mt-1">{report.summary.quickWins}</p>
                </div>
                <div className="p-3 rounded-lg bg-emerald-500/20 text-emerald-400 border border-emerald-500/30">
                  <CheckCircle2 className="w-6 h-6" />
                </div>
              </div>

              {/* Medium Effort */}
              <div className="bg-amber-950/20 border border-amber-500/30 rounded-xl p-5 sm:p-6 flex items-center justify-between">
                <div>
                  <span className="text-xs font-semibold text-amber-400">Medium Effort</span>
                  <p className="text-3xl font-semibold text-zinc-50 font-mono mt-1">{report.summary.mediumEffort}</p>
                </div>
                <div className="p-3 rounded-lg bg-amber-500/20 text-amber-400 border border-amber-500/30">
                  <TrendingUp className="w-6 h-6" />
                </div>
              </div>

              {/* Refactors */}
              <div className="bg-rose-950/20 border border-rose-500/30 rounded-xl p-5 sm:p-6 flex items-center justify-between">
                <div>
                  <span className="text-xs font-semibold text-rose-400">Refactors</span>
                  <p className="text-3xl font-semibold text-zinc-50 font-mono mt-1">{report.summary.refactors}</p>
                </div>
                <div className="p-3 rounded-lg bg-rose-500/20 text-rose-400 border border-rose-500/30">
                  <AlertTriangle className="w-6 h-6" />
                </div>
              </div>
            </div>

            {/* Suggestion Cards */}
            <div className="space-y-6">
              <h3 className="text-lg sm:text-xl font-semibold text-zinc-50 flex items-center gap-2">
                <Sparkles className="w-5 h-5 text-indigo-400" />
                Optimization Suggestions ({sortedSuggestions.length})
              </h3>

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
