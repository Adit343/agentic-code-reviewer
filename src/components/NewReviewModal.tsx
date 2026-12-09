'use client';

import { useState, useEffect } from 'react';
import { useRegisterModal } from '@/lib/modalState';
import { GitBranch, Code2, FolderGit2, Globe, Loader2, Play, AlertCircle } from 'lucide-react';
import { useRouter } from 'next/navigation';
import { toast } from 'react-toastify';

export function NewReviewModal({ isOpen, onClose }: { isOpen: boolean; onClose: () => void }) {
  const router = useRouter();
  const [provider, setProvider] = useState<'github' | 'gitlab' | 'url' | 'local'>('local');
  const [source, setSource] = useState('');
  const [commitSha, setCommitSha] = useState('');
  const [branch, setBranch] = useState('');
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [validationError, setValidationError] = useState<string | null>(null);

  useRegisterModal(isOpen);

  useEffect(() => {
    if (isOpen) {
      document.body.style.overflow = 'hidden';
      setValidationError(null);
    } else {
      document.body.style.overflow = '';
    }
    return () => {
      document.body.style.overflow = '';
    };
  }, [isOpen]);

  if (!isOpen) return null;

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (!source.trim()) {
      const msg = 'Please enter a repository path or URL.';
      setValidationError(msg);
      toast.error(msg);
      return;
    }

    setIsSubmitting(true);
    setValidationError(null);

    try {
      const res = await fetch('/api/reviews', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          repositorySource: source.trim(),
          provider,
          commitSha: commitSha.trim() || undefined,
          branch: branch.trim() || undefined,
        }),
      });

      const data = await res.json();
      if (!res.ok) {
        const errorMsg = data.error || 'Failed to trigger review job. Please check the repository path or URL.';
        setValidationError(errorMsg);
        toast.error(errorMsg);
        return;
      }

      toast.success('Audit pipeline initiated successfully!');
      onClose();
      router.push(`/reviews/${data.id}`);
    } catch (err) {
      const msg = (err as NodeJS.ErrnoException).message || 'Failed to initiate review. Please check the path and try again.';
      setValidationError(msg);
      toast.error(msg);
    } finally {
      setIsSubmitting(false);
    }
  }

  return (
    <div className="fixed inset-0 z-50 flex items-start sm:items-center justify-center overflow-y-auto bg-black/60 p-3 sm:p-4 animate-in fade-in duration-200">
      <div className="relative w-full max-w-xl my-auto overflow-hidden rounded-xl border border-zinc-700/60 bg-zinc-900 p-4 sm:p-7">
        {/* Glow ambient background accent */}

        {/* Modal Header */}
        <div className="relative flex items-center justify-between border-b border-zinc-800/80 pb-4 sm:pb-5 mb-5 sm:mb-6">
          <div className="flex items-center gap-3.5">
            <div>
              <h2 className="text-lg font-semibold text-zinc-50">
                New review
              </h2>
              <p className="text-sm text-zinc-400 mt-0.5">Choose a repository and, optionally, a commit.</p>
            </div>
          </div>
        </div>

        <form onSubmit={handleSubmit} className="relative space-y-5 sm:space-y-6">
          {/* Provider Selector */}
          <div>
            <label className="block text-xs font-medium text-zinc-400 mb-2">
              Source
            </label>
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 sm:gap-2.5">
              {[
                { id: 'local', label: 'Local Directory', icon: FolderGit2 },
                { id: 'github', label: 'GitHub', icon: Code2 },
                { id: 'gitlab', label: 'GitLab', icon: GitBranch },
                { id: 'url', label: 'Git URL', icon: Globe },
              ].map((item) => {
                const Icon = item.icon;
                const isSelected = provider === item.id;
                return (
                  <button
                    key={item.id}
                    type="button"
                    onClick={() => {
                      setProvider(item.id as 'local' | 'github' | 'gitlab' | 'url');
                      setValidationError(null);
                    }}
                    className={`flex flex-col items-center justify-center gap-2 rounded-lg border p-3.5 text-xs font-medium transition-all cursor-pointer ${
                      isSelected
                        ? 'border-indigo-500 bg-indigo-500/20 text-zinc-50'
                        : 'border-zinc-800 bg-zinc-950/50 text-zinc-400 hover:border-zinc-700 hover:text-zinc-200'
                    }`}
                  >
                    <Icon className={`h-5 w-5 ${isSelected ? 'text-indigo-400' : 'text-zinc-500'}`} />
                    {item.label}
                  </button>
                );
              })}
            </div>
          </div>

          {/* Input Source */}
          <div>
            <label className="block text-xs font-medium text-zinc-400 mb-2">
              {provider === 'local' ? 'Local Repository Path (e.g. . or absolute folder path)' : 'Repository URL or Name (owner/repo)'}
            </label>
            <input
              type="text"
              required
              value={source}
              onChange={(e) => {
                setSource(e.target.value);
                if (validationError) setValidationError(null);
              }}
              placeholder={
                provider === 'local'
                  ? '. (current project) or C:\\path\\to\\project'
                  : provider === 'github'
                  ? 'org/repo or https://github.com/org/repo'
                  : 'https://gitlab.com/org/repo'
              }
              className={`w-full rounded-lg border bg-zinc-950 px-4 py-3 text-sm text-zinc-50 placeholder-zinc-600 focus:outline-none focus:ring-1 transition-all font-mono ${
                validationError
                  ? 'border-rose-500/80 focus:border-rose-500 focus:ring-rose-500'
                  : 'border-zinc-800 focus:border-indigo-500 focus:ring-indigo-500'
              }`}
            />
          </div>

          {/* Revision controls */}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <label className="block text-xs font-medium text-zinc-400 mb-2">
                Commit SHA (optional)
              </label>
              <input
                type="text"
                value={commitSha}
                onChange={(e) => setCommitSha(e.target.value)}
                placeholder="e.g. HEAD or 8f31a92"
                className="w-full rounded-lg border border-zinc-800 bg-zinc-950 px-4 py-3 text-sm text-zinc-50 placeholder-zinc-600 focus:border-indigo-500 focus:outline-none font-mono"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-zinc-400 mb-2">
                Branch (optional)
              </label>
              <input
                type="text"
                value={branch}
                onChange={(e) => setBranch(e.target.value)}
                placeholder="Current / default branch"
                className="w-full rounded-lg border border-zinc-800 bg-zinc-950 px-4 py-3 text-sm text-zinc-50 placeholder-zinc-600 focus:border-indigo-500 focus:outline-none font-mono"
              />
            </div>
          </div>

          {/* Friendly Validation Error Display */}
          {validationError && (
            <div className="flex items-start gap-3 rounded-lg border border-rose-500/40 bg-rose-950/40 p-4 text-xs text-rose-200 animate-in fade-in slide-in-from-top-1">
              <AlertCircle className="h-5 w-5 text-rose-400 shrink-0 mt-0.5" />
              <div className="space-y-1">
                <p className="font-medium text-rose-300">Invalid Repository or Path</p>
                <p className="text-zinc-200 leading-relaxed font-sans break-words">{validationError}</p>
                <p className="text-xs text-rose-300/80 font-mono mt-1">
                  Tip: For local repos, use &quot;.&quot; for the current workspace or an existing directory path. For GitHub/GitLab, use &quot;owner/repo&quot; format and ensure the repository is public.
                </p>
              </div>
            </div>
          )}

          {/* Footer Actions */}
          <div className="flex flex-col-reverse sm:flex-row items-stretch sm:items-center justify-end gap-3 pt-5 border-t border-zinc-800/80">
            <button
              type="button"
              onClick={onClose}
              className="rounded-lg border border-zinc-700/80 bg-zinc-800/90 hover:bg-zinc-700/90 px-6 py-3 text-center text-xs font-semibold text-zinc-200 hover:text-zinc-50 transition-all hover:border-zinc-600 cursor-pointer"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={isSubmitting}
              className="flex items-center justify-center gap-2 rounded-lg bg-indigo-600 px-6 py-3 text-xs font-semibold text-white hover:bg-indigo-500 disabled:opacity-50 transition-all cursor-pointer"
            >
              {isSubmitting ? (
                <>
                  <Loader2 className="h-4 w-4 animate-spin" />
                  Orchestrating...
                </>
              ) : (
                <>
                  <Play className="h-4 w-4 fill-current" />
                  Start review
                </>
              )}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
