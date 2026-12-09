'use client';

import { useState, useEffect, useRef } from 'react';
import { Navbar } from '@/components/Navbar';
import { NewReviewModal } from '@/components/NewReviewModal';
import { CustomDropdown, DropdownOption } from '@/components/CustomDropdown';
import { Review } from '@/types/domain';
import {
  Play,
  ArrowRight,
  ShieldAlert,
  Cpu,
  Search,
  GitBranch,
  Calendar,
  Trash2,
  Loader2,
  ChevronLeft,
  ChevronRight,
} from 'lucide-react';
import Link from 'next/link';
import { toast } from 'react-toastify';
import { formatDateTime, formatDateTimeFull } from '@/lib/format';

export default function DashboardPage() {
  const [reviews, setReviews] = useState<Review[]>([]);
  const [isModalOpen, setIsModalOpen] = useState(false);
  const [loading, setLoading] = useState(true);
  const [search, setSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState<string>('all');

  // Pagination for Jobs & Items Per Page
  const [currentPage, setCurrentPage] = useState<number>(1);
  const [jobsPerPage, setJobsPerPage] = useState<number>(10);

  const reviewsRef = useRef<Review[]>([]);
  reviewsRef.current = reviews;

  const [clearArmed, setClearArmed] = useState(false);
  const [clearing, setClearing] = useState(false);
  const finishedCount = reviews.filter((r) => ['completed', 'failed', 'cancelled'].includes(r.status)).length;

  async function clearList() {
    // Two-step confirm: the first click arms the button, a second click within 4s clears.
    if (!clearArmed) {
      setClearArmed(true);
      setTimeout(() => setClearArmed(false), 4000);
      return;
    }
    setClearArmed(false);
    setClearing(true);
    try {
      const res = await fetch('/api/reviews', { method: 'DELETE' });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Could not clear the list');
      toast.success(
        data.kept > 0
          ? `Cleared ${data.removed} ${data.removed === 1 ? 'review' : 'reviews'}. ${data.kept} still running.`
          : `Cleared ${data.removed} ${data.removed === 1 ? 'review' : 'reviews'}`
      );
      setReviews((prev) => prev.filter((r) => !['completed', 'failed', 'cancelled'].includes(r.status)));
    } catch (err) {
      toast.error((err as NodeJS.ErrnoException).message || 'Could not clear the list');
    } finally {
      setClearing(false);
    }
  }

  async function fetchReviews() {
    try {
      const res = await fetch('/api/reviews');
      const data = await res.json();
      if (Array.isArray(data)) {
        if (JSON.stringify(reviewsRef.current) !== JSON.stringify(data)) {
          setReviews(data);
        }
      }
    } catch (err) {
      console.error('Failed to fetch reviews:', err);
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    fetchReviews();
    const interval = setInterval(fetchReviews, 4000);
    return () => clearInterval(interval);
  }, []);

  useEffect(() => {
    setCurrentPage(1);
  }, [search, statusFilter, jobsPerPage]);

  const totalReviews = reviews.length;
  const completedReviews = reviews.filter((r) => r.status === 'completed').length;
  const totalFindingsCount = reviews.reduce((acc, r) => acc + (r.summary?.totalFindings || 0), 0);

  const filteredReviews = reviews.filter((r) => {
    if (statusFilter !== 'all' && r.status !== statusFilter) return false;
    if (search && !r.repositorySource.toLowerCase().includes(search.toLowerCase())) return false;
    return true;
  });

  const totalPages = Math.max(1, Math.ceil(filteredReviews.length / jobsPerPage));
  const startIndex = (currentPage - 1) * jobsPerPage;
  const paginatedReviews = filteredReviews.slice(startIndex, startIndex + jobsPerPage);

  const statusOptions: DropdownOption[] = [
    { value: 'all', label: 'All Statuses' },
    { value: 'completed', label: 'Completed', badgeColor: 'text-emerald-400' },
    { value: 'agent_review', label: 'In Agent Review', badgeColor: 'text-indigo-400' },
    { value: 'queued', label: 'Queued', badgeColor: 'text-amber-400' },
    { value: 'failed', label: 'Failed', badgeColor: 'text-rose-400' },
    { value: 'cancelled', label: 'Cancelled', badgeColor: 'text-zinc-400' },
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

      <main className="flex-1 max-w-[90rem] w-full mx-auto px-4 sm:px-6 lg:px-8 py-6 sm:py-10 space-y-6">
        <div className="flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between">
          <div className="min-w-0">
            <h1 className="text-2xl font-semibold tracking-tight text-zinc-50">Code reviews</h1>
            <p className="mt-1 max-w-2xl text-sm text-zinc-400">
              Scan a repository or commit with pattern-based analysis and a model review, then triage and fix what it finds.
            </p>
          </div>
          <button
            onClick={() => setIsModalOpen(true)}
            className="inline-flex shrink-0 items-center justify-center gap-2 rounded-md bg-indigo-600 px-4 py-2 text-sm font-medium text-white transition-colors hover:bg-indigo-500"
          >
            <Play className="h-3.5 w-3.5 fill-current" aria-hidden />
            New review
          </button>
        </div>

        <dl className="grid grid-cols-1 divide-y divide-zinc-800 rounded-lg border border-zinc-800 bg-zinc-900 sm:grid-cols-3 sm:divide-x sm:divide-y-0">
          {[
            { label: 'Total reviews', value: totalReviews, tone: 'text-zinc-50' },
            { label: 'Completed', value: completedReviews, tone: 'text-zinc-50' },
            { label: 'Findings', value: totalFindingsCount, tone: totalFindingsCount > 0 ? 'text-rose-400' : 'text-zinc-50' },
          ].map((stat) => (
            <div key={stat.label} className="flex items-center justify-between gap-4 px-5 py-4">
              <dt className="text-sm text-zinc-400">{stat.label}</dt>
              <dd className={`text-3xl sm:text-4xl font-semibold leading-none tabular-nums ${stat.tone}`}>{stat.value}</dd>
            </div>
          ))}
        </dl>

        {/* Reviews Dashboard List */}
        <div className="space-y-4">
          <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4">
            <div>
              <h2 className="text-base font-semibold text-zinc-100">
                All reviews <span className="ml-1 font-normal text-zinc-500">{filteredReviews.length}</span>
              </h2>
            </div>

            {/* Controls */}
            <div className="flex flex-col sm:flex-row sm:items-center gap-3 w-full lg:w-auto">
              <div className="relative w-full sm:w-64">
                <Search className="h-4 w-4 absolute left-3.5 top-3 text-zinc-400" />
                <input
                  type="text"
                  placeholder="Filter by repository…"
                  value={search}
                  onChange={(e) => setSearch(e.target.value)}
                  className="w-full rounded-lg border border-zinc-800 bg-zinc-950/80 pl-10 pr-4 py-2.5 text-xs text-zinc-50 placeholder-zinc-500 focus:border-indigo-500 focus:ring-1 focus:ring-indigo-500 transition-all font-mono"
                />
              </div>

              {/* Custom Status Dropdown */}
              <CustomDropdown
                options={statusOptions}
                value={statusFilter}
                onChange={setStatusFilter}
                className="w-full sm:w-44"
              />

              <button
                type="button"
                onClick={clearList}
                disabled={clearing || finishedCount === 0}
                title={finishedCount === 0 ? 'Nothing to clear' : 'Remove finished reviews from the list. Running reviews are kept.'}
                className={`inline-flex items-center justify-center gap-2 whitespace-nowrap rounded-lg border px-3 py-2.5 text-xs font-medium transition-colors disabled:cursor-not-allowed disabled:opacity-50 ${
                  clearArmed
                    ? 'border-rose-600 bg-rose-600 text-white hover:bg-rose-500'
                    : 'border-zinc-800 text-zinc-300 hover:bg-zinc-800'
                }`}
              >
                {clearing ? <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden /> : <Trash2 className="h-3.5 w-3.5" aria-hidden />}
                {clearing ? 'Clearing…' : clearArmed ? `Click again to clear ${finishedCount}` : 'Clear list'}
              </button>
            </div>
          </div>

          {loading ? (
            <div className="p-8 sm:p-12 text-center text-sm font-semibold text-zinc-500">Loading reviews…</div>
          ) : filteredReviews.length === 0 ? (
            <div className="rounded-lg border border-dashed border-zinc-800 p-6 sm:p-12 text-center space-y-4">
              <div className="flex h-12 w-12 items-center justify-center rounded-lg bg-zinc-800/60 text-zinc-500 mx-auto">
                <Cpu className="h-6 w-6" />
              </div>
              <div>
                <p className="text-sm font-medium text-zinc-300">No reviews found</p>
                <p className="text-xs text-zinc-500 max-w-sm mx-auto mt-1">
                  Start a review with a repository path, URL, or commit SHA.
                </p>
              </div>
              <button
                onClick={() => setIsModalOpen(true)}
                className="inline-flex items-center gap-2 rounded-lg bg-indigo-600/20 text-indigo-300 border border-indigo-500/30 px-5 py-2.5 text-xs font-medium hover:bg-indigo-600/30 transition-all"
              >
                New review
              </button>
            </div>
          ) : (
            <div className="space-y-4">
              <div className="space-y-3">
                {paginatedReviews.map((rev) => (
                  <div
                    key={rev.id}
                    className="group flex flex-col lg:flex-row lg:items-center justify-between p-4 sm:p-5 rounded-lg border border-zinc-800/80 bg-zinc-950/40 hover:bg-zinc-800/40 hover:border-indigo-500/30 transition-all duration-200 gap-4"
                  >
                    <div className="space-y-1.5 min-w-0">
                      <div className="flex flex-wrap items-center gap-2 sm:gap-3">
                        <span className="font-mono text-sm font-semibold text-zinc-50 group-hover:text-indigo-300 transition-colors break-all">
                          {rev.repositorySource}
                        </span>
                        <span className="px-2.5 py-0.5 rounded-full text-xs font-medium bg-zinc-800 text-zinc-300">
                          {rev.provider}
                        </span>
                        {rev.branch && (
                          <span
                            className="inline-flex max-w-[16rem] items-center gap-1 rounded-md border border-zinc-800 bg-zinc-900 px-2 py-0.5 font-mono text-xs text-zinc-300"
                            title={`Branch: ${rev.branch}`}
                          >
                            <GitBranch className="h-3 w-3 shrink-0 text-zinc-500" aria-hidden />
                            <span className="truncate">{rev.branch}</span>
                          </span>
                        )}
                        <span className="text-xs font-mono text-zinc-400 bg-zinc-900 px-2 py-0.5 rounded-md border border-zinc-800" title="Commit">
                          {rev.commitSha.slice(0, 7)}
                        </span>
                        {rev.createdAt && (
                          <span
                            className="inline-flex items-center gap-1 text-xs text-zinc-500"
                            title={`Started ${formatDateTimeFull(rev.createdAt)}${rev.completedAt ? `\nFinished ${formatDateTimeFull(rev.completedAt)}` : ''}`}
                          >
                            <Calendar className="h-3 w-3" aria-hidden />
                            <time dateTime={rev.createdAt}>{formatDateTime(rev.createdAt)}</time>
                          </span>
                        )}
                      </div>
                      {rev.status === 'failed' && rev.error ? (
                        <p className="text-xs text-rose-300 font-medium flex items-center gap-1.5 line-clamp-1">
                          <ShieldAlert className="h-3.5 w-3.5 shrink-0 text-rose-400" />
                          <span>{rev.error}</span>
                        </p>
                      ) : (
                        <p className="text-xs text-zinc-400 font-mono break-words">{rev.currentPhase}</p>
                      )}
                    </div>

                    <div className="flex flex-wrap items-center justify-between lg:justify-end gap-3 sm:gap-4 shrink-0">
                      <span
                        className={`px-3 sm:px-3.5 py-1.5 whitespace-nowrap rounded-full text-xs font-semibold ${
                          rev.status === 'completed'
                            ? 'bg-emerald-500/15 text-emerald-400 border border-emerald-500/30'
                            : rev.status === 'failed'
                            ? 'bg-rose-500/15 text-rose-400 border border-rose-500/30'
                            : rev.status === 'cancelled'
                            ? 'bg-zinc-800 text-zinc-400 border border-zinc-700'
                            : 'bg-indigo-500/15 text-indigo-300 border border-indigo-500/30'
                        }`}
                      >
                        {rev.status === 'completed' ? 'Completed' : rev.status === 'failed' ? 'Failed' : rev.status === 'cancelled' ? 'Cancelled' : `${rev.status.charAt(0).toUpperCase()}${rev.status.slice(1)} · ${rev.progressPercent}%`}
                      </span>

                      <Link
                        href={`/reviews/${rev.id}`}
                        className="flex items-center gap-2 rounded-lg border border-zinc-700/80 bg-zinc-800/80 px-4 py-2 text-xs font-medium text-zinc-200 hover:bg-indigo-600 hover:border-indigo-500 hover:text-white transition-all"
                      >
                        View report
                        <ArrowRight className="h-3.5 w-3.5" />
                      </Link>
                    </div>
                  </div>
                ))}
              </div>

              {/* Jobs Pagination & Custom Items Per Page Dropdown */}
              <div className="flex flex-col lg:flex-row items-center justify-between gap-4 pt-3 border-t border-zinc-800/80 px-0 sm:px-2">
                <div className="flex flex-wrap items-center justify-center gap-x-3 gap-y-2">
                  <span className="text-xs font-semibold text-zinc-400 flex items-center gap-1.5">
                                        Per page
                  </span>
                  <CustomDropdown
                    options={perPageOptions}
                    value={jobsPerPage}
                    onChange={(val) => setJobsPerPage(Number(val))}
                    direction="up"
                    className="w-28"
                  />
                  <span className="text-xs text-zinc-400 font-mono">
                    Showing {startIndex + 1}-{Math.min(startIndex + jobsPerPage, filteredReviews.length)} of {filteredReviews.length}
                  </span>
                </div>

                {/* Page Number Buttons */}
                <div className="flex flex-wrap items-center justify-center gap-1.5">
                  <button
                    disabled={currentPage === 1}
                    onClick={() => setCurrentPage((p) => Math.max(1, p - 1))}
                    className="flex items-center gap-1 rounded-md border border-zinc-800 bg-zinc-950 px-3 py-1.5 text-xs font-medium text-zinc-300 hover:bg-zinc-800 disabled:opacity-40 transition-colors"
                  >
                    <ChevronLeft className="h-3.5 w-3.5" />
                    Prev
                  </button>

                  {getPageNumbers().map((pg, idx) => (
                    <button
                      key={idx}
                      disabled={pg === '...'}
                      onClick={() => typeof pg === 'number' && setCurrentPage(pg)}
                      className={`h-8 w-8 sm:h-7 sm:w-7 rounded-md text-xs font-medium transition-all flex items-center justify-center ${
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

      <NewReviewModal isOpen={isModalOpen} onClose={() => setIsModalOpen(false)} />
    </div>
  );
}
