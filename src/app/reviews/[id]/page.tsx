'use client';

import { useState, useEffect, use, useRef } from 'react';
import { Navbar } from '@/components/Navbar';
import { ReviewProgress } from '@/components/ReviewProgress';
import { FindingDetailModal } from '@/components/FindingDetailModal';
import ChatPanel from '@/components/ChatPanel';
import { ApplyFixesModal } from '@/components/ApplyFixesModal';
import { CustomDropdown, DropdownOption } from '@/components/CustomDropdown';
import { Review, Finding } from '@/types/domain';
import { toast } from 'react-toastify';
import {
  ShieldAlert,
  ShieldCheck,
  AlertTriangle,
  CheckCircle2,
  FileCode,
  RefreshCw,
  ArrowLeft,
  Search,
  Sparkles,
  Zap,
  Terminal,
  ChevronLeft,
  ChevronRight,
  Layers,
  Loader2,
  Cpu,
  RotateCcw,
  Wrench,
  Repeat,
  Square,
  GitBranch,
} from 'lucide-react';
import Link from 'next/link';
import { formatDateTime, formatDateTimeFull } from '@/lib/format';
import { useRouter } from 'next/navigation';

import { ExportDropdown } from '@/components/ExportDropdown';

const severityBadgeClass = (severity: Finding['severity']) =>
  severity === 'critical'
    ? 'bg-rose-500/20 text-rose-300 border-rose-500/40'
    : severity === 'high'
    ? 'bg-orange-500/20 text-orange-300 border-orange-500/40'
    : severity === 'medium'
    ? 'bg-amber-500/20 text-amber-300 border-amber-500/40'
    : 'bg-blue-500/20 text-blue-300 border-blue-500/40';

export default function ReviewDetailPage({ params }: { params: Promise<{ id: string }> }) {
  const { id: reviewId } = use(params);
  const router = useRouter();
  const [isRerunning, setIsRerunning] = useState(false);

  const [review, setReview] = useState<Review | null>(null);
  const [findings, setFindings] = useState<Finding[]>([]);
  const [selectedFinding, setSelectedFinding] = useState<Finding | null>(null);
  const [loading, setLoading] = useState(true);
  const [isRefreshing, setIsRefreshing] = useState(false);
  const [fixTargets, setFixTargets] = useState<Finding[] | null>(null);

  // Filters
  const [severityFilter, setSeverityFilter] = useState<string>('all');
  const [cancelArmed, setCancelArmed] = useState(false);
  const [isCancelling, setIsCancelling] = useState(false);
  const [categoryFilter, setCategoryFilter] = useState<string>('all');
  const [searchFilter, setSearchFilter] = useState<string>('');

  // Pagination & Items Per Page
  const [currentPage, setCurrentPage] = useState<number>(1);
  const [itemsPerPage, setItemsPerPage] = useState<number>(10);

  // References for deep equality state protection
  const reviewRef = useRef<Review | null>(null);
  const findingsRef = useRef<Finding[]>([]);

  reviewRef.current = review;
  findingsRef.current = findings;

  async function fetchReviewData(showToast: boolean = false) {
    if (showToast) setIsRefreshing(true);
    try {
      const res = await fetch(`/api/reviews/${reviewId}`);
      if (res.ok) {
        const data = await res.json();
        const newReview: Review = data.review;
        if (JSON.stringify(reviewRef.current) !== JSON.stringify(newReview)) {
          setReview(newReview);
        }
      }

      const fRes = await fetch(`/api/reviews/${reviewId}/findings`);
      if (fRes.ok) {
        const fData = await fRes.json();
        const newFindings: Finding[] = fData.findings || [];
        if (JSON.stringify(findingsRef.current) !== JSON.stringify(newFindings)) {
          setFindings(newFindings);
        }
      }

      if (showToast) {
        toast.success('Audit report successfully refreshed!');
      }
    } catch (err) {
      console.error('Failed to load review data:', err);
      if (showToast) toast.error('Failed to refresh audit report');
    } finally {
      setLoading(false);
      setIsRefreshing(false);
    }
  }

  useEffect(() => {
    fetchReviewData();

    const interval = setInterval(() => {
      const currentStatus = reviewRef.current?.status;
      const pipelineActive = currentStatus && currentStatus !== 'completed' && currentStatus !== 'failed' && currentStatus !== 'cancelled';
      if (pipelineActive || reviewRef.current?.fixGeneration?.status === 'running') {
        fetchReviewData();
      }
    }, 600);

    return () => clearInterval(interval);
  }, [reviewId]);

  // Reset page when filters or items per page change
  useEffect(() => {
    setCurrentPage(1);
  }, [severityFilter, categoryFilter, searchFilter, itemsPerPage]);

  const isPipelineActive = loading || !review || (review.status !== 'completed' && review.status !== 'failed' && review.status !== 'cancelled');

  const filteredFindings = findings.filter((f) => {
    if (severityFilter === 'low' ? f.severity !== 'low' && f.severity !== 'info' : severityFilter !== 'all' && f.severity !== severityFilter) return false;
    if (categoryFilter !== 'all' && f.category !== categoryFilter) return false;
    if (
      searchFilter &&
      !f.title.toLowerCase().includes(searchFilter.toLowerCase()) &&
      !f.file.toLowerCase().includes(searchFilter.toLowerCase()) &&
      !f.rule.toLowerCase().includes(searchFilter.toLowerCase())
    ) {
      return false;
    }
    return true;
  });

  const isFixable = (f: Finding) => !!f.fix && f.status !== 'fixed' && f.status !== 'false_positive';
  const fixableFindings = filteredFindings.filter(isFixable);

  const fixGen = review?.fixGeneration;
  const unfixedCount = findings.filter((f) => !f.fix && f.status !== 'fixed' && f.status !== 'false_positive').length;

  async function retryFixGeneration() {
    const res = await fetch(`/api/reviews/${reviewId}/generate-fixes`, { method: 'POST' });
    if (res.ok) {
      toast.info('Generating fixes in the background…');
      fetchReviewData();
    } else {
      const data = await res.json().catch(() => ({}));
      toast.error(data.error || 'Could not start fix generation');
    }
  }

  async function cancelReview() {
    if (!review) return;
    // Two-step confirm: first click arms the button, second click within 4s cancels.
    if (!cancelArmed) {
      setCancelArmed(true);
      setTimeout(() => setCancelArmed(false), 4000);
      return;
    }
    setCancelArmed(false);
    setIsCancelling(true);
    try {
      const res = await fetch(`/api/reviews/${reviewId}/cancel`, { method: 'POST' });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Could not cancel the review');
      toast.info('Review cancelled');
      await fetchReviewData();
    } catch (err) {
      toast.error((err as NodeJS.ErrnoException).message || 'Could not cancel the review');
    } finally {
      setIsCancelling(false);
    }
  }

  async function rerunReview() {
    if (!review) return;
    setIsRerunning(true);
    try {
      // Same repo, provider and branch; no commit SHA so the latest commit is reviewed.
      const res = await fetch('/api/reviews', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          repositorySource: review.repositorySource,
          provider: review.provider,
          branch: review.branch || undefined,
        }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Could not start a new review');
      toast.success('New review started on the same repository');
      router.push(`/reviews/${data.id}`);
    } catch (err) {
      toast.error((err as NodeJS.ErrnoException).message || 'Could not start a new review');
      setIsRerunning(false);
    }
  }

  const handleFixesApplied = (appliedIds: string[]) => {
    setFindings((prev) => prev.map((f) => (appliedIds.includes(f.id) ? { ...f, status: 'fixed' } : f)));
    setSelectedFinding((sel) => (sel && appliedIds.includes(sel.id) ? { ...sel, status: 'fixed' } : sel));
    toast.success(`${appliedIds.length} fix${appliedIds.length === 1 ? '' : 'es'} applied to your working tree`);
  };

  // Pagination calculations
  const totalPages = Math.max(1, Math.ceil(filteredFindings.length / itemsPerPage));
  const startIndex = (currentPage - 1) * itemsPerPage;
  const paginatedFindings = filteredFindings.slice(startIndex, startIndex + itemsPerPage);

  const handleStatusChange = (findingId: string, newStatus: Finding['status']) => {
    setFindings((prev) =>
      prev.map((f) => (f.id === findingId ? { ...f, status: newStatus } : f))
    );
    if (selectedFinding && selectedFinding.id === findingId) {
      setSelectedFinding({ ...selectedFinding, status: newStatus });
    }
    toast.info(`Finding status updated to "${newStatus.replace('_', ' ')}"`);
  };

  const severityOptions: DropdownOption[] = [
    { value: 'all', label: 'All Severities' },
    { value: 'critical', label: 'Critical Severity', badgeColor: 'text-rose-400' },
    { value: 'high', label: 'High Severity', badgeColor: 'text-orange-400' },
    { value: 'medium', label: 'Medium Severity', badgeColor: 'text-amber-400' },
    { value: 'low', label: 'Low / Info Severity', badgeColor: 'text-blue-400' },
  ];

  const categoryOptions: DropdownOption[] = [
    { value: 'all', label: 'All Categories' },
    { value: 'security', label: 'Security Vulnerabilities', badgeColor: 'text-rose-400' },
    { value: 'bug', label: 'Logic & Bug Defects', badgeColor: 'text-amber-400' },
    { value: 'quality', label: 'Code Quality & Smells', badgeColor: 'text-indigo-400' },
    { value: 'dependency', label: 'Dependency Advisories', badgeColor: 'text-indigo-400' },
  ];

  const perPageOptions: DropdownOption[] = [
    { value: 5, label: '5 items' },
    { value: 10, label: '10 items' },
    { value: 20, label: '20 items' },
    { value: 50, label: '50 items' },
  ];

  const getPageNumbers = () => {
    const pages: (number | string)[] = [];
    if (totalPages <= 7) {
      for (let i = 1; i <= totalPages; i++) pages.push(i);
    } else {
      if (currentPage <= 4) {
        pages.push(1, 2, 3, 4, 5, '...', totalPages);
      } else if (currentPage >= totalPages - 3) {
        pages.push(1, '...', totalPages - 4, totalPages - 3, totalPages - 2, totalPages - 1, totalPages);
      } else {
        pages.push(1, '...', currentPage - 1, currentPage, currentPage + 1, '...', totalPages);
      }
    }
    return pages;
  };

  return (
    <div className="min-h-screen bg-zinc-950 text-zinc-100 flex flex-col font-sans selection:bg-indigo-500/30 selection:text-indigo-200">
      <Navbar />

      <main className="flex-1 max-w-[90rem] w-full mx-auto px-4 sm:px-6 lg:px-8 py-6 sm:py-8 space-y-6 sm:space-y-8 ">
        {/* Back Link & Title Header */}
        <div className="flex flex-col xl:flex-row xl:items-start justify-between gap-4">
          <div className="flex items-start gap-3 min-w-0">
            <Link
              href="/"
              className="mt-0.5 flex h-8 w-8 shrink-0 items-center justify-center rounded-md border border-zinc-800 text-zinc-400 hover:bg-zinc-900 hover:text-zinc-50 hover:border-zinc-700 transition-colors"
            >
              <ArrowLeft className="h-4 w-4" aria-label="Back to reviews" />
            </Link>
            <div className="min-w-0">
              <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
                <h2 className="text-lg sm:text-xl font-semibold text-zinc-50 tracking-tight break-all">{review?.repositorySource || 'Loading…'}</h2>
                {review && (
                  <span className="text-xs font-mono px-2 py-0.5 rounded-md bg-zinc-800 text-zinc-300">
                    {review.commitSha.slice(0, 8)}
                  </span>
                )}
                {review?.branch && (
                  <span
                    className="inline-flex max-w-[18rem] items-center gap-1 rounded-md bg-zinc-800 px-2 py-0.5 font-mono text-xs text-zinc-300"
                    title={`Branch: ${review.branch}`}
                  >
                    <GitBranch className="h-3 w-3 shrink-0 text-zinc-500" aria-hidden />
                    <span className="truncate">{review.branch}</span>
                  </span>
                )}
              </div>
              <p className="mt-1 flex flex-wrap items-center gap-x-3 gap-y-0.5 text-xs text-zinc-400">
                <span className="font-mono break-all">{reviewId}</span>
                {review?.createdAt && (
                  <time
                    dateTime={review.createdAt}
                    title={`Started ${formatDateTimeFull(review.createdAt)}${review.completedAt ? `\nFinished ${formatDateTimeFull(review.completedAt)}` : ''}`}
                  >
                    {formatDateTime(review.createdAt)}
                  </time>
                )}
              </p>
            </div>
          </div>

          <div className="grid grid-cols-1 sm:flex sm:flex-wrap items-center gap-3">
            {review && (
              <ExportDropdown
                className="max-lg:hidden"
                findings={filteredFindings}
                repoName={review.repositorySource}
                commitSha={review.commitSha}
              />
            )}

            {review && (
              <Link
                href={`/optimize?reviewId=${reviewId}&repo=${encodeURIComponent(review.repositorySource)}&provider=${review.provider}`}
                className="flex items-center justify-center gap-2 rounded-lg border border-zinc-700 px-3.5 py-2 text-sm font-medium text-zinc-200 hover:bg-zinc-800 transition-colors cursor-pointer"
              >
                <Zap className="h-4 w-4 text-zinc-400" />
                Open in Optimizer
              </Link>
            )}

            {review && isPipelineActive && (
              <button
                onClick={cancelReview}
                disabled={isCancelling}
                title="Stop this review"
                className={`flex items-center justify-center gap-2 rounded-lg border px-3.5 py-2 text-sm font-medium transition-colors disabled:opacity-50 disabled:cursor-not-allowed cursor-pointer ${
                  cancelArmed
                    ? 'border-rose-600 bg-rose-600 text-white hover:bg-rose-500'
                    : 'border-zinc-700 text-rose-400 hover:bg-rose-500/10'
                }`}
              >
                {isCancelling ? <Loader2 className="h-4 w-4 animate-spin" /> : <Square className="h-3.5 w-3.5 fill-current" />}
                {isCancelling ? 'Cancelling…' : cancelArmed ? 'Click again to confirm' : 'Cancel run'}
              </button>
            )}

            {review && !isPipelineActive && (
              <button
                onClick={rerunReview}
                disabled={isRerunning}
                title={`Run a fresh review of ${review.repositorySource}${review.branch ? ` (${review.branch})` : ''}`}
                className="flex items-center justify-center gap-2 rounded-lg bg-indigo-600 px-3.5 py-2 text-sm font-medium text-white hover:bg-indigo-500 transition-colors disabled:opacity-50 disabled:cursor-not-allowed cursor-pointer"
              >
                {isRerunning ? <Loader2 className="h-4 w-4 animate-spin" /> : <Repeat className="h-4 w-4" />}
                {isRerunning ? 'Starting…' : review.status === 'cancelled' ? 'Run again' : 'Re-run'}
              </button>
            )}

            <button
              onClick={() => fetchReviewData(true)}
              disabled={isRefreshing}
              className="flex items-center justify-center gap-2 rounded-lg border border-zinc-700 px-3.5 py-2 text-sm font-medium text-zinc-200 hover:bg-zinc-800 transition-colors disabled:opacity-50 cursor-pointer"
            >
              <RefreshCw className={`h-4 w-4 ${isRefreshing ? 'animate-spin text-indigo-400' : ''}`} />
              {isRefreshing ? 'Refreshing…' : 'Refresh'}
            </button>
          </div>
        </div>

        {/* Progress Timeline */}
        {review ? (
          <ReviewProgress
            status={review.status}
            progressPercent={review.progressPercent}
            currentPhase={review.currentPhase}
            error={review.error}
          />
        ) : (
          <div className="h-32 animate-pulse rounded-lg border border-zinc-800 bg-zinc-900" aria-hidden />
        )}

        {/* Failed Review Friendly Alert Card */}
        {review?.status === 'failed' && (
          <div className="relative overflow-hidden rounded-xl border border-rose-500/40 bg-rose-950/60 p-4 sm:p-6 md:p-8 animate-in fade-in">
            <div className="flex flex-col md:flex-row items-start md:items-center justify-between gap-6">
              <div className="flex items-start gap-3 sm:gap-4 min-w-0">
                <div className="flex h-10 w-10 sm:h-12 sm:w-12 shrink-0 items-center justify-center rounded-lg bg-rose-500/20 text-rose-400 border border-rose-500/40">
                  <AlertTriangle className="h-6 w-6" />
                </div>
                <div className="space-y-1.5 min-w-0">
                  <h3 className="text-base sm:text-lg font-semibold text-zinc-50 flex items-center gap-2">
                    Review Pipeline Failed
                  </h3>
                  <p className="text-sm text-rose-200 font-medium leading-relaxed">
                    {review.error || 'The review could not complete because the repository could not be acquired or accessed.'}
                  </p>
                  <div className="mt-3 rounded-md bg-zinc-950/60 border border-zinc-800/80 p-3.5 text-xs text-zinc-300 font-sans space-y-1.5">
                    <span className="font-medium text-zinc-200 block">How to resolve this:</span>
                    <ul className="list-disc list-inside space-y-1 text-zinc-400">
                      <li>For <strong className="text-zinc-300">Local Repositories</strong>: Ensure the directory exists on disk, is a directory, and has read permissions. Use <code className="text-indigo-300 font-mono">.</code> for the current project.</li>
                      <li>For <strong className="text-zinc-300">GitHub / GitLab</strong>: Verify <code className="text-indigo-300 font-mono">owner/repo</code>, check for typos, and confirm the repository is public.</li>
                      <li>For <strong className="text-zinc-300">Git URLs</strong>: Verify the HTTPS clone URL and check that the server is reachable.</li>
                    </ul>
                  </div>
                </div>
              </div>

              <div className="flex items-center gap-3 shrink-0 w-full md:w-auto">
                <Link
                  href="/"
                  className="flex w-full md:w-auto items-center justify-center gap-2 rounded-lg bg-indigo-600 px-5 py-3 text-xs font-medium text-white hover:bg-indigo-500 transition-all cursor-pointer"
                >
                  <RotateCcw className="h-4 w-4" />
                  Try Another Repository
                </Link>
              </div>
            </div>
          </div>
        )}

        {/* Summary: severity distribution, doubles as a quick filter for the findings table */}
        {(() => {
          const sc = review?.summary?.severityCounts;
          const tiers = [
            { key: 'critical', label: 'Critical', value: sc?.critical ?? 0, bar: 'bg-rose-500', dot: 'bg-rose-500' },
            { key: 'high', label: 'High', value: sc?.high ?? 0, bar: 'bg-orange-500', dot: 'bg-orange-500' },
            { key: 'medium', label: 'Medium', value: sc?.medium ?? 0, bar: 'bg-amber-500', dot: 'bg-amber-500' },
            { key: 'low', label: 'Low / info', value: (sc?.low ?? 0) + (sc?.info ?? 0), bar: 'bg-sky-500', dot: 'bg-sky-500' },
          ];
          const total = tiers.reduce((n, t) => n + t.value, 0);
          return (
            <section aria-label="Findings by severity" className="rounded-lg border border-zinc-800 bg-zinc-900">
              <div className="flex items-center gap-4 px-4 pt-4 sm:px-5">
                <div
                  className="flex h-1.5 flex-1 gap-0.5 overflow-hidden rounded-full bg-zinc-800"
                  role="img"
                  aria-label={tiers.map((t) => `${t.value} ${t.label}`).join(', ')}
                >
                  {tiers.map((t) =>
                    t.value > 0 ? (
                      <div key={t.key} className={`${t.bar} first:rounded-l-full last:rounded-r-full`} style={{ width: `${(t.value / total) * 100}%` }} />
                    ) : null
                  )}
                </div>
                <span className="shrink-0 text-xs text-zinc-400">
                  <span className="font-medium tabular-nums text-zinc-200">{total}</span> total
                </span>
              </div>

              <div className="mt-2 grid grid-cols-2 gap-1 p-2 sm:grid-cols-5">
                {tiers.map((t) => {
                  const active = severityFilter === t.key;
                  const pct = total > 0 ? Math.round((t.value / total) * 100) : 0;
                  return (
                    <button
                      key={t.key}
                      type="button"
                      aria-pressed={active}
                      disabled={t.value === 0}
                      onClick={() => setSeverityFilter(active ? 'all' : t.key)}
                      title={t.value === 0 ? `No ${t.label.toLowerCase()} findings` : active ? 'Clear filter' : `Show only ${t.label.toLowerCase()} findings`}
                      className={`rounded-md px-3 py-2.5 text-left transition-colors disabled:cursor-default ${
                        active ? 'bg-zinc-800 ring-1 ring-inset ring-zinc-600' : 'hover:bg-zinc-800/60 disabled:hover:bg-transparent'
                      }`}
                    >
                      <span className="flex h-4 items-center justify-between gap-2 text-xs">
                        <span className="flex items-center gap-2 text-zinc-400">
                          <span className={`h-2 w-2 rounded-full ${t.value === 0 ? 'bg-zinc-600' : t.dot}`} aria-hidden />
                          {t.label}
                        </span>
                        {t.value > 0 && <span className="tabular-nums text-zinc-500">{pct}%</span>}
                      </span>
                      <span className={`mt-2 block text-2xl font-semibold leading-none tabular-nums ${t.value === 0 ? 'text-zinc-500' : 'text-zinc-50'}`}>
                        {t.value}
                      </span>
                    </button>
                  );
                })}

                <div className="col-span-2 rounded-md border-zinc-800 px-3 py-2.5 sm:col-span-1 sm:rounded-l-none sm:border-l">
                  <span className="flex h-4 items-center text-xs text-zinc-400">Files affected</span>
                  <span className="mt-2 block text-2xl font-semibold leading-none tabular-nums text-zinc-50">{sc ? review?.summary?.filesAffected ?? 0 : 0}</span>
                </div>
              </div>
            </section>
          );
        })()}

        {/* Findings Dashboard Section */}
        <div className="space-y-4">
          <div className="flex flex-col xl:flex-row xl:items-center justify-between gap-4">
            <div>
              <h2 className="text-base font-semibold text-zinc-100">
                Findings <span className="ml-1 font-normal text-zinc-500">{filteredFindings.length}</span>
              </h2>
              <p className="text-xs text-zinc-400 mt-1">
                Found by pattern rules, then reviewed in context to filter false positives. Low-confidence items could not be fully verified.
              </p>
            </div>

            {/* Filter controls */}
            <div className="grid grid-cols-1 sm:flex sm:flex-wrap items-center gap-3">
              {review && (
                <button
                  disabled={fixableFindings.length === 0}
                  onClick={() => setFixTargets(fixableFindings)}
                  title={fixableFindings.length === 0 ? 'No automated fixes available for the current filter' : 'Apply every available fix in the current list'}
                  className="flex items-center justify-center gap-2 rounded-lg bg-indigo-600 px-3.5 py-2 text-sm font-medium text-white hover:bg-indigo-500 disabled:opacity-40 disabled:cursor-not-allowed transition-all cursor-pointer"
                >
                  <Wrench className="h-4 w-4" />
                  Apply all fixes ({fixableFindings.length})
                </button>
              )}
              {review && (
                <ExportDropdown
                  findings={filteredFindings}
                  repoName={review.repositorySource}
                  commitSha={review.commitSha}
                />
              )}

              {/* Search Bar */}
              <div className="relative w-full sm:w-64">
                <Search className="h-4 w-4 absolute left-3.5 top-3 text-zinc-400" />
                <input
                  type="text"
                  placeholder="Search findings…"
                  value={searchFilter}
                  onChange={(e) => setSearchFilter(e.target.value)}
                  className="w-full rounded-lg border border-zinc-800 bg-zinc-950/80 pl-10 pr-4 py-2.5 text-xs text-zinc-50 placeholder-zinc-500 focus:border-indigo-500 focus:ring-1 focus:ring-indigo-500 transition-colors font-mono"
                />
              </div>

              {/* Severity Dropdown */}
              <CustomDropdown
                options={severityOptions}
                value={severityFilter}
                onChange={setSeverityFilter}
                className="w-full sm:w-44"
              />

              {/* Category Dropdown */}
              <CustomDropdown
                options={categoryOptions}
                value={categoryFilter}
                onChange={setCategoryFilter}
                className="w-full sm:w-48"
              />
            </div>
          </div>

          {review?.preliminary && filteredFindings.length > 0 && (
            <div className="flex items-center gap-3 rounded-lg border border-amber-500/40 bg-amber-500/10 px-4 py-3 text-sm text-zinc-200" role="status">
              {isPipelineActive && <Loader2 className="h-4 w-4 shrink-0 animate-spin" aria-hidden />}
              <span>
                {isPipelineActive
                  ? 'Early results from rule checks, not yet verified. The AI review is still running and may add or remove findings.'
                  : 'These are unverified rule-check results: the AI review did not finish.'}
              </span>
            </div>
          )}
          {review?.status === 'completed' && fixGen?.status === 'running' && (
            <div className="flex items-center gap-3 rounded-lg border border-zinc-700 bg-zinc-900 px-4 py-3 text-sm text-zinc-300">
              <Loader2 className="h-4 w-4 animate-spin shrink-0" />
              <span>
                Generating fixes in the background — {fixGen.done}/{fixGen.total} findings processed, {fixGen.generated} fixes ready. You can apply the ready ones now.
              </span>
            </div>
          )}
          {review?.status === 'completed' && fixGen?.status === 'done' && unfixedCount > 0 && (
            <div className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-zinc-700 bg-zinc-950/60 px-4 py-3 text-xs text-zinc-300">
              <span>
                {unfixedCount} of {findings.length} findings have no automated fix — they need a manual change, or the model couldn&apos;t produce a safe one.
              </span>
              <button
                onClick={retryFixGeneration}
                className="rounded-md border border-zinc-700 bg-zinc-800 px-3.5 py-1.5 font-medium text-zinc-200 hover:bg-zinc-700 cursor-pointer"
              >
                Retry generating fixes
              </button>
            </div>
          )}

          {/* Active Pipeline Loading State vs Completed Findings Table */}
          {isPipelineActive && filteredFindings.length === 0 ? (
            <div className="overflow-hidden rounded-lg border border-zinc-800 bg-zinc-900" role="status" aria-live="polite">
              <div className="flex items-center gap-3 border-b border-zinc-800 px-4 py-3">
                <Loader2 className="h-4 w-4 shrink-0 animate-spin text-zinc-400" aria-hidden />
                <p className="min-w-0 truncate text-sm text-zinc-300">
                  {review?.currentPhase || 'Starting review…'}
                </p>
                <span className="ml-auto hidden shrink-0 text-xs text-zinc-500 sm:inline">Rule-check results appear first</span>
              </div>
              <div className="divide-y divide-zinc-800" aria-hidden>
                {[0, 1, 2, 3].map((i) => (
                  <div key={i} className="flex animate-pulse items-center gap-4 px-4 py-3.5" style={{ opacity: 1 - i * 0.2 }}>
                    <div className="h-5 w-14 rounded-full bg-zinc-800" />
                    <div className="h-3 w-3/5 max-w-sm rounded bg-zinc-800" />
                    <div className="ml-auto hidden h-3 w-28 rounded bg-zinc-800 sm:block" />
                  </div>
                ))}
              </div>
            </div>
          ) : filteredFindings.length === 0 ? (
            searchFilter || severityFilter !== 'all' || categoryFilter !== 'all' ? (
              <div className="p-6 sm:p-12 text-center space-y-4 border border-dashed border-zinc-800 rounded-lg bg-zinc-950/40">
                <p className="text-sm font-semibold text-zinc-400">No findings match selected search query or filters.</p>
                <button
                  onClick={() => {
                    setSearchFilter('');
                    setSeverityFilter('all');
                    setCategoryFilter('all');
                  }}
                  className="inline-flex items-center gap-2 px-4 py-2 text-xs font-medium text-indigo-300 bg-indigo-600/20 rounded-lg border border-indigo-500/30 hover:bg-indigo-600/30 transition-all cursor-pointer"
                >
                  <RotateCcw className="h-3.5 w-3.5" />
                  Reset Active Filters
                </button>
              </div>
            ) : review?.status === 'cancelled' || review?.status === 'failed' ? (
              <div className="rounded-lg border border-zinc-800 bg-zinc-900 px-6 py-10 text-center">
                <h4 className="text-sm font-medium text-zinc-100">
                  {review.status === 'cancelled' ? 'Review cancelled' : 'Review did not finish'}
                </h4>
                <p className="mx-auto mt-1 max-w-sm text-sm text-zinc-400">
                  No findings were saved because the run stopped before it completed.
                </p>
              </div>
            ) : (
              <div className="p-6 sm:p-12 text-center space-y-3 border border-emerald-500/30 bg-emerald-500/10 rounded-lg">
                <div className="flex h-14 w-14 items-center justify-center rounded-lg bg-emerald-500/20 text-emerald-400 border border-emerald-500/40 mx-auto">
                  <ShieldCheck className="h-8 w-8" />
                </div>
                <h4 className="text-base font-semibold text-zinc-50">0 Security Vulnerabilities or Defects Found</h4>
                <p className="text-xs text-zinc-400 max-w-md mx-auto leading-relaxed">
                  Deterministic SAST checks and counter-evidence agent verification completed cleanly with zero evidence-backed security or quality defects.
                </p>
              </div>
            )
          ) : (
            <div className="space-y-4">
              {/* Mobile / tablet card list */}
              <div className="space-y-3 lg:hidden">
                {paginatedFindings.map((f) => (
                  <div
                    key={f.id}
                    onClick={() => setSelectedFinding(f)}
                    className="rounded-lg border border-zinc-800/80 bg-zinc-950/40 p-4 space-y-3 active:bg-zinc-800/50 cursor-pointer"
                  >
                    <div className="flex flex-wrap items-center gap-2">
                      <span className={`px-3 py-1 rounded-full text-xs font-semibold border ${severityBadgeClass(f.severity)}`}>
                        {f.severity}
                      </span>
                      <span className="text-xs font-medium text-zinc-300 capitalize">{f.category}</span>
                      <span className="ml-auto font-mono text-xs font-medium text-indigo-400">{(f.confidence * 100).toFixed(0)}%</span>
                    </div>
                    <div className="space-y-1">
                      <p className="text-sm font-medium text-zinc-50 leading-snug">{f.title}</p>
                      <p className="text-xs font-mono text-zinc-500 break-all">{f.rule}</p>
                      <p className="text-xs font-mono text-zinc-300 break-all">{f.file}:{f.start_line}</p>
                    </div>
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <span className="px-3 py-1 rounded-full text-xs font-medium bg-zinc-800 text-zinc-300 border border-zinc-700">
                        {f.status}
                      </span>
                      <div className="flex items-center gap-2">
                        {isFixable(f) && (
                          <button
                            onClick={(e) => {
                              e.stopPropagation();
                              setFixTargets([f]);
                            }}
                            className="rounded-md bg-emerald-600/20 text-emerald-300 border border-emerald-500/30 px-3.5 py-2 text-xs font-medium hover:bg-emerald-600 hover:text-white transition-colors cursor-pointer"
                          >
                            Fix
                          </button>
                        )}
                        <button
                          onClick={(e) => {
                            e.stopPropagation();
                            setSelectedFinding(f);
                          }}
                          className="rounded-md bg-indigo-600/20 text-indigo-300 border border-indigo-500/30 px-3.5 py-2 text-xs font-medium hover:bg-indigo-600 hover:text-white transition-colors"
                        >
                          Inspect Evidence
                        </button>
                      </div>
                    </div>
                  </div>
                ))}
              </div>

              {/* Desktop table */}
              <div className="hidden lg:block overflow-x-auto rounded-lg border border-zinc-800/80">
                <table className="w-full text-left text-xs">
                  <thead className="border-b border-zinc-800 bg-zinc-950/80 text-zinc-400 font-semibold">
                    <tr>
                      <th className="py-4 px-4">Severity</th>
                      <th className="py-4 px-4">Category</th>
                      <th className="py-4 px-4">Finding Title & Rule</th>
                      <th className="py-4 px-4">File Location</th>
                      <th className="py-4 px-4">Confidence</th>
                      <th className="py-4 px-4">Status</th>
                      <th className="py-4 px-4 text-right">Action</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-zinc-800/60 bg-zinc-950/30">
                    {paginatedFindings.map((f) => (
                      <tr
                        key={f.id}
                        onClick={() => setSelectedFinding(f)}
                        className="hover:bg-zinc-800/50 cursor-pointer transition-colors"
                      >
                        <td className="py-4 px-4 font-semibold">
                          <span
                            className={`px-3 py-1 rounded-full text-xs border ${
                              f.severity === 'critical'
                                ? 'bg-rose-500/20 text-rose-300 border-rose-500/40'
                                : f.severity === 'high'
                                ? 'bg-orange-500/20 text-orange-300 border-orange-500/40'
                                : f.severity === 'medium'
                                ? 'bg-amber-500/20 text-amber-300 border-amber-500/40'
                                : 'bg-blue-500/20 text-blue-300 border-blue-500/40'
                            }`}
                          >
                            {f.severity}
                          </span>
                        </td>
                        <td className="py-4 px-4 font-medium text-zinc-300 capitalize">{f.category}</td>
                        <td className="py-4 px-4 space-y-1">
                          <p className="font-medium text-zinc-50 leading-tight">{f.title}</p>
                          <p className="text-xs font-mono text-zinc-500">{f.rule}</p>
                        </td>
                        <td className="py-4 px-4 font-mono text-zinc-300">
                          {f.file}:{f.start_line}
                        </td>
                        <td className="py-4 px-4 font-mono font-medium text-indigo-400">{(f.confidence * 100).toFixed(0)}%</td>
                        <td className="py-4 px-4">
                          <span className="px-3 py-1 rounded-full text-xs font-medium bg-zinc-800 text-zinc-300 border border-zinc-700">
                            {f.status}
                          </span>
                        </td>
                        <td className="py-4 px-4 text-right space-x-2 whitespace-nowrap">
                          {isFixable(f) && (
                            <button
                              onClick={(e) => {
                                e.stopPropagation();
                                setFixTargets([f]);
                              }}
                              className="rounded-md bg-emerald-600/20 text-emerald-300 border border-emerald-500/30 px-3.5 py-1.5 text-xs font-medium hover:bg-emerald-600 hover:text-white transition-colors cursor-pointer"
                            >
                              Fix
                            </button>
                          )}
                          <button
                            onClick={(e) => {
                              e.stopPropagation();
                              setSelectedFinding(f);
                            }}
                            className="rounded-md bg-indigo-600/20 text-indigo-300 border border-indigo-500/30 px-3.5 py-1.5 text-xs font-medium hover:bg-indigo-600 hover:text-white transition-colors"
                          >
                            Inspect Evidence
                          </button>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>

              {/* Items Per Page Selector & Direct Page Number Pagination */}
              <div className="flex flex-col lg:flex-row items-center justify-between gap-4 pt-3 border-t border-zinc-800/80 px-0 sm:px-2">
                {/* Items Per Page Control */}
                <div className="flex flex-wrap items-center justify-center gap-x-3 gap-y-2">
                  <span className="text-xs font-semibold text-zinc-400 flex items-center gap-1.5">
                    <Layers className="h-3.5 w-3.5 text-indigo-400" />
                    Items per page:
                  </span>
                  <CustomDropdown
                    options={perPageOptions}
                    value={itemsPerPage}
                    onChange={(val) => setItemsPerPage(Number(val))}
                    direction="up"
                    className="w-28"
                  />

                  <span className="text-xs text-zinc-400 font-mono">
                    Showing {startIndex + 1}-{Math.min(startIndex + itemsPerPage, filteredFindings.length)} of {filteredFindings.length}
                  </span>
                </div>

                {/* Page Number Buttons & Prev/Next Controls */}
                <div className="flex flex-wrap items-center justify-center gap-1.5">
                  <button
                    disabled={currentPage === 1}
                    onClick={() => setCurrentPage((p) => Math.max(1, p - 1))}
                    className="flex items-center gap-1 rounded-md border border-zinc-800 bg-zinc-950 px-3 py-1.5 text-xs font-medium text-zinc-300 hover:bg-zinc-800 disabled:opacity-40 transition-colors"
                  >
                    <ChevronLeft className="h-3.5 w-3.5" />
                    Prev
                  </button>

                  {/* Page Numbers */}
                  {getPageNumbers().map((pg, idx) => (
                    <button
                      key={idx}
                      disabled={pg === '...'}
                      onClick={() => typeof pg === 'number' && setCurrentPage(pg)}
                      className={`h-8 w-8 sm:h-7 sm:w-7 rounded-md text-xs font-medium transition-colors flex items-center justify-center ${
                        currentPage === pg
                          ? 'bg-indigo-600 text-white border border-indigo-400/30'
                          : pg === '...'
                          ? 'text-zinc-600 cursor-default'
                          : 'border border-zinc-800 bg-zinc-950 text-zinc-300 hover:bg-zinc-800 hover:text-zinc-50'
                      }`}
                    >
                      {pg}
                    </button>
                  ))}

                  <button
                    disabled={currentPage === totalPages}
                    onClick={() => setCurrentPage((p) => Math.min(totalPages, p + 1))}
                    className="flex items-center gap-1 rounded-md border border-zinc-800 bg-zinc-950 px-3 py-1.5 text-xs font-medium text-zinc-300 hover:bg-zinc-800 disabled:opacity-40 transition-colors"
                  >
                    Next
                    <ChevronRight className="h-3.5 w-3.5" />
                  </button>
                </div>
              </div>
            </div>
          )}
        </div>
      </main>

      <FindingDetailModal
        finding={selectedFinding}
        statusLocked={!!review?.preliminary && isPipelineActive}
        reviewId={reviewId}
        onClose={() => setSelectedFinding(null)}
        onStatusChange={handleStatusChange}
        onRequestFix={(f) => setFixTargets([f])}
      />

      {fixTargets && review && (
        <ApplyFixesModal
          reviewId={reviewId}
          provider={review.provider}
          repositorySource={review.repositorySource}
          findings={fixTargets}
          onClose={() => setFixTargets(null)}
          onApplied={handleFixesApplied}
        />
      )}

      <ChatPanel reviewId={reviewId} />
    </div>
  );
}
