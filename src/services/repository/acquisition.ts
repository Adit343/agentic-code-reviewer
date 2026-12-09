import fs from 'fs/promises';
import path from 'path';
import simpleGit, { SimpleGit } from 'simple-git';
import { spawn, execFile } from 'child_process';
import { config } from '@/lib/config';
import { assertLocalPathAllowed, assertPublicGitUrl } from './access';

export interface AcquisitionResult {
  workspacePath: string;
  commitSha: string;
  parentSha?: string;
  branch?: string;
  filesCount: number;
}

export interface ValidationResult {
  valid: boolean;
  error?: string;
  resolvedPath?: string;
}

export function validateSha(sha: string): boolean {
  if (sha === 'HEAD' || /^HEAD~\d+$/.test(sha)) return true;
  return /^[0-9a-fA-F]{7,40}$/.test(sha);
}

export function validateLocalPath(targetPath: string): string {
  const resolvedPath = path.resolve(targetPath);
  // Ensure path traversal is prevented
  if (!path.isAbsolute(resolvedPath)) {
    throw new Error(`Invalid local path: ${targetPath}`);
  }
  return resolvedPath;
}

/**
 * Validates repository existence and accessibility before triggering a review job.
 * Returns a friendly, descriptive error message if invalid or non-existent.
 */
export async function validateRepositoryExistence(
  source: string,
  provider: 'github' | 'gitlab' | 'url' | 'local'
): Promise<ValidationResult> {
  const trimmed = (source || '').trim();
  if (!trimmed) {
    return {
      valid: false,
      error: 'Repository source cannot be empty. Please enter a valid repository path or URL.',
    };
  }

  if (provider === 'local') {
    try {
      const canonicalPath = await assertLocalPathAllowed(validateLocalPath(trimmed));
      let stats;
      try {
        stats = await fs.stat(canonicalPath);
      } catch {
        return {
          valid: false,
          error: `Local repository path does not exist: "${trimmed}". Please provide a valid directory path on your system (e.g. "." for current workspace).`,
        };
      }

      if (!stats.isDirectory()) {
        return {
          valid: false,
          error: `Local path "${trimmed}" is a file, not a directory. Please provide the root folder of your project.`,
        };
      }

      try {
        const files = await fs.readdir(canonicalPath);
        if (files.length === 0) {
          return {
            valid: false,
            error: `Directory "${trimmed}" is empty. Please choose a folder containing your project files.`,
          };
        }
      } catch {
        return {
          valid: false,
          error: `Directory "${trimmed}" exists but is not readable. Please verify read permissions for this folder.`,
        };
      }

      return { valid: true, resolvedPath: canonicalPath };
    } catch (err) {
      return {
        valid: false,
        error: (err as NodeJS.ErrnoException).message || `Invalid local path: "${trimmed}".`,
      };
    }
  }

  if (provider === 'github') {
    let clean = trimmed.replace(/\.git$/, '');
    clean = clean.replace(/^https?:\/\/github\.com\//, '').replace(/^\/+/, '');
    const parts = clean.split('/').filter(Boolean);
    if (parts.length < 2) {
      return {
        valid: false,
        error: `Invalid GitHub repository format: "${trimmed}". Please specify in "owner/repo" format or full URL (e.g. "facebook/react" or "https://github.com/facebook/react").`,
      };
    }
    const [owner, repo] = parts;
    const testUrl = `https://github.com/${encodeURIComponent(owner)}/${encodeURIComponent(repo)}.git/info/refs?service=git-upload-pack`;

    try {
      const controller = new AbortController();
      const timeoutId = setTimeout(() => controller.abort(), 7000);
      const res = await fetch(testUrl, {
        signal: controller.signal,
        headers: { 'User-Agent': 'agentic-code-reviewer' },
      });
      clearTimeout(timeoutId);

      if (res.status === 200) {
        return { valid: true };
      }
      if (res.status === 401 || res.status === 404 || res.status === 403) {
        return {
          valid: false,
          error: `GitHub repository "${owner}/${repo}" was not found or is private. Please verify the owner and repository name, check for typos, and ensure it is public.`,
        };
      }
      return {
        valid: false,
        error: `GitHub returned status ${res.status} for "${owner}/${repo}". Please check the repository address.`,
      };
    } catch (err) {
      if ((err as NodeJS.ErrnoException).name === 'AbortError') {
        return {
          valid: false,
          error: `Connection timed out while verifying GitHub repository "${owner}/${repo}". Please check your internet connection.`,
        };
      }
      return {
        valid: false,
        error: `Could not verify GitHub repository "${owner}/${repo}": ${(err as NodeJS.ErrnoException).message || 'Network error'}.`,
      };
    }
  }

  if (provider === 'gitlab') {
    let clean = trimmed.replace(/\.git$/, '');
    clean = clean.replace(/^https?:\/\/gitlab\.com\//, '').replace(/^\/+/, '');
    const parts = clean.split('/').filter(Boolean);
    if (parts.length < 2) {
      return {
        valid: false,
        error: `Invalid GitLab repository format: "${trimmed}". Please specify in "owner/repo" format or full URL (e.g. "gitlab-org/gitlab").`,
      };
    }
    const projectPath = parts.join('/');
    const testUrl = `https://gitlab.com/${projectPath}.git/info/refs?service=git-upload-pack`;

    try {
      const controller = new AbortController();
      const timeoutId = setTimeout(() => controller.abort(), 7000);
      const res = await fetch(testUrl, {
        signal: controller.signal,
        headers: { 'User-Agent': 'agentic-code-reviewer' },
      });
      clearTimeout(timeoutId);

      if (res.status === 200) {
        return { valid: true };
      }
      if (res.status === 401 || res.status === 404 || res.status === 403) {
        return {
          valid: false,
          error: `GitLab repository "${projectPath}" was not found or is private. Please verify the project path, check for typos, and ensure it is public.`,
        };
      }
      return {
        valid: false,
        error: `GitLab returned status ${res.status} for "${projectPath}". Please check the repository path.`,
      };
    } catch (err) {
      if ((err as NodeJS.ErrnoException).name === 'AbortError') {
        return {
          valid: false,
          error: `Connection timed out while verifying GitLab repository "${projectPath}". Please check your internet connection.`,
        };
      }
      return {
        valid: false,
        error: `Could not verify GitLab repository "${projectPath}": ${(err as NodeJS.ErrnoException).message || 'Network error'}.`,
      };
    }
  }

  if (provider === 'url') {
    try {
      await assertPublicGitUrl(trimmed);
    } catch (err) {
      return { valid: false, error: (err as Error).message };
    }

    {
      const testUrl = trimmed.replace(/\.git$/, '') + '.git/info/refs?service=git-upload-pack';
      try {
        const controller = new AbortController();
        const timeoutId = setTimeout(() => controller.abort(), 7000);
        // A redirect could lead to an internal address, so it is not followed.
        const res = await fetch(testUrl, { signal: controller.signal, redirect: 'manual' });
        clearTimeout(timeoutId);

        if (res.status === 200) {
          return { valid: true };
        }
        if (res.status === 401 || res.status === 404 || res.status === 403) {
          return {
            valid: false,
            error: `Git repository at "${trimmed}" could not be accessed (HTTP ${res.status}). Please verify the URL exists and is publicly accessible.`,
          };
        }
      } catch (err) {
        // If the smart HTTP probe fails, we allow clone step to attempt it, or report connection error if network is unreachable
        if ((err as NodeJS.ErrnoException).name === 'AbortError') {
          return {
            valid: false,
            error: `Connection timed out connecting to "${trimmed}". Please verify the URL and network connection.`,
          };
        }
      }
    }
    return { valid: true };
  }

  return { valid: true };
}

/** True when `git <args>` exits 0. Used for yes/no checks, since simple-git does not throw on a silent non-zero exit. */
function gitSucceeds(repoRoot: string, args: string[]): Promise<boolean> {
  return new Promise((resolve) => {
    execFile('git', ['-C', repoRoot, ...args], (err) => resolve(!err));
  });
}

/** Conservative git branch-name check. Also keeps a branch from ever being read as a command-line flag. */
export function validateBranchName(name: string): boolean {
  return /^[A-Za-z0-9_][A-Za-z0-9_./@+-]*$/.test(name) && !name.includes('..') && !name.endsWith('/') && !name.endsWith('.lock');
}

/** Resolves a branch to a ref in a local repo (local branch first, then origin's), or explains what exists. */
async function resolveBranchRef(git: SimpleGit, repoRoot: string, branch: string, source: string): Promise<string> {
  for (const ref of [`refs/heads/${branch}`, `refs/remotes/origin/${branch}`]) {
    if (await gitSucceeds(repoRoot, ['rev-parse', '--verify', '--quiet', `${ref}^{commit}`])) return ref;
  }
  let available = '';
  try {
    const all = (await git.branch(['-a'])).all
      .map((b) => b.replace(/^remotes\/origin\//, ''))
      .filter((b) => !b.startsWith('HEAD'));
    available = ` Available branches: ${Array.from(new Set(all)).slice(0, 15).join(', ') || 'none'}.`;
  } catch {
    // listing is a courtesy only
  }
  throw new Error(`Branch "${branch}" was not found in "${source}".${available}`);
}

/** Writes the committed tree of `treeish` into `dest` without touching the repository's working directory. */
function exportTree(repoRoot: string, treeish: string, dest: string): Promise<void> {
  return new Promise((resolve, reject) => {
    const archive = spawn('git', ['-C', repoRoot, 'archive', '--format=tar', treeish], { stdio: ['ignore', 'pipe', 'pipe'] });
    const extract = spawn('tar', ['-x', '-C', dest], { stdio: ['pipe', 'ignore', 'pipe'] });
    let err = '';
    archive.stderr.on('data', (d) => (err += d));
    extract.stderr.on('data', (d) => (err += d));
    archive.stdout.pipe(extract.stdin);
    const codes: Record<string, number | null> = {};
    const done = (who: string) => (code: number | null) => {
      codes[who] = code;
      if (codes.archive !== undefined && codes.extract !== undefined) {
        if (codes.archive === 0 && codes.extract === 0) resolve();
        else reject(new Error(`Could not read the requested revision: ${err.trim().slice(0, 200) || 'git archive failed'}`));
      }
    };
    archive.on('error', reject);
    extract.on('error', reject);
    archive.on('close', done('archive'));
    extract.on('close', done('extract'));
  });
}

const CLONE_IDLE_TIMEOUT_MS = 60_000;

async function directorySize(dir: string): Promise<number> {
  let total = 0;
  for (const entry of await fs.readdir(dir, { withFileTypes: true, recursive: true })) {
    if (entry.isFile()) total += (await fs.stat(path.join(entry.parentPath, entry.name))).size;
  }
  return total;
}

export async function acquireRepository(
  source: string,
  provider: 'github' | 'gitlab' | 'url' | 'local',
  requestedCommitSha: string | undefined,
  destinationWorkspace: string,
  requestedBranch?: string
): Promise<AcquisitionResult> {
  const wantedBranch = requestedBranch?.trim() || undefined;
  if (wantedBranch && !validateBranchName(wantedBranch)) {
    throw new Error(`Invalid branch name: "${wantedBranch}".`);
  }

  const git: SimpleGit = simpleGit({ baseDir: destinationWorkspace, unsafe: { allowUnsafeEditor: true } });

  if (provider === 'local') {
    const canonicalPath = await assertLocalPathAllowed(validateLocalPath(source));

    // Check path existence with user-friendly messages
    let stats;
    try {
      stats = await fs.stat(canonicalPath);
    } catch {
      throw new Error(`Local repository path does not exist: "${source}". Please ensure the folder exists and provide a valid path.`);
    }

    if (!stats.isDirectory()) {
      throw new Error(`Local path "${source}" is a file, not a directory. Please provide a folder path containing your project.`);
    }

    // The isolated copy below excludes .git, so branch/commit must be read from the real folder.
    let sourceBranch: string | undefined;
    try {
      const sourceGit = simpleGit({ baseDir: canonicalPath });
      if (await sourceGit.checkIsRepo()) {
        const name = (await sourceGit.revparse(['--abbrev-ref', 'HEAD'])).trim();
        if (name && name !== 'HEAD') sourceBranch = name; // 'HEAD' means detached
      }
    } catch {
      // not a git repo or git unavailable — branch stays unknown
    }

    const wantsCommit = !!requestedCommitSha && requestedCommitSha !== 'HEAD';
    if (wantsCommit && !validateSha(requestedCommitSha!)) {
      throw new Error(`Invalid commit SHA format: ${requestedCommitSha}. Must be a 7-40 hex character hash or HEAD.`);
    }

    // A branch other than the checked-out one, or a specific commit, must come from git itself:
    // the working directory only ever holds the current checkout.
    if (wantedBranch || wantsCommit) {
      const sourceGit = simpleGit({ baseDir: canonicalPath });
      if (!(await sourceGit.checkIsRepo())) {
        throw new Error(`"${source}" is not a git repository, so a branch or commit cannot be selected. Leave them blank to scan the folder as it is.`);
      }
      const onSelectedBranch = !!wantedBranch && wantedBranch === sourceBranch && !wantsCommit;
      if (!onSelectedBranch) {
        const branchRef = wantedBranch ? await resolveBranchRef(sourceGit, canonicalPath, wantedBranch, source) : undefined;
        let ref = branchRef;
        if (wantsCommit) {
          if (!(await gitSucceeds(canonicalPath, ['rev-parse', '--verify', '--quiet', `${requestedCommitSha}^{commit}`]))) {
            throw new Error(`Commit revision "${requestedCommitSha}" does not exist in local repository.`);
          }
          if (branchRef && !(await gitSucceeds(canonicalPath, ['merge-base', '--is-ancestor', requestedCommitSha!, branchRef]))) {
            throw new Error(`Commit ${requestedCommitSha} is not on branch "${wantedBranch}".`);
          }
          ref = requestedCommitSha;
        }
        // Archive from the folder that was selected, which may be a subdirectory of the repo.
        const prefix = (await sourceGit.revparse(['--show-prefix'])).trim();
        const treeish = prefix ? `${ref}:${prefix}` : ref!;
        const repoTop = canonicalPath;
        await exportTree(repoTop, treeish, destinationWorkspace);
        const sha = (await sourceGit.revparse([`${ref}^{commit}`])).trim();
        let parent: string | undefined;
        try {
          parent = (await sourceGit.revparse([`${sha}^`])).trim() || undefined;
        } catch {
          parent = undefined; // root commit
        }
        return { workspacePath: destinationWorkspace, commitSha: sha, parentSha: parent, branch: wantedBranch || sourceBranch, filesCount: 0 };
      }
    }

    // Copy repository contents into isolated workspace
    await fs.cp(canonicalPath, destinationWorkspace, {
      recursive: true,
      filter: (src) => {
        // Exclude heavy non-source directories (.git, node_modules, build outputs, caches)
        const base = path.basename(src);
        return (
          base !== '.git' &&
          base !== '.data' &&
          base !== 'node_modules' &&
          base !== '.next' &&
          base !== 'dist' &&
          base !== 'build' &&
          base !== '.cache' &&
          base !== '.turbo' &&
          base !== '.venv' &&
          base !== 'coverage' &&
          base !== '__pycache__'
        );
      },
    });

    const localGit = simpleGit({ baseDir: destinationWorkspace, unsafe: { allowUnsafeEditor: true } });
    let isGitRepo = false;
    try {
      isGitRepo = await localGit.checkIsRepo();
    } catch {
      isGitRepo = false;
    }

    let commitSha = requestedCommitSha || 'HEAD';
    let parentSha: string | undefined = undefined;
    let branch: string | undefined = undefined;

    if (isGitRepo) {
      if (requestedCommitSha && !validateSha(requestedCommitSha)) {
        throw new Error(`Invalid commit SHA format: ${requestedCommitSha}. Must be a 7-40 hex character hash or HEAD.`);
      }

      if (requestedCommitSha && requestedCommitSha !== 'HEAD') {
        try {
          await localGit.checkout(requestedCommitSha);
        } catch {
          throw new Error(`Commit revision "${requestedCommitSha}" does not exist in local repository.`);
        }
      }

      try {
        const log = await localGit.log({ maxCount: 1 });
        const latestAny = log.latest as { hash: string; parents?: string[] } | null;
        if (latestAny) {
          commitSha = latestAny.hash;
          if (latestAny.parents && latestAny.parents.length > 0) {
            parentSha = latestAny.parents[0];
          }
        }
      } catch {
        commitSha = 'workspace-head';
      }
      try {
        const status = await localGit.status();
        branch = status.current || undefined;
      } catch {
        // ignore branch resolution failure
      }
    }

    if (!isGitRepo && sourceBranch) {
      // The copy excludes .git, so read the commit being scanned from the real repository.
      try {
        const sourceGit = simpleGit({ baseDir: canonicalPath });
        commitSha = (await sourceGit.revparse(['HEAD'])).trim();
        parentSha = (await sourceGit.revparse(['HEAD^'])).trim() || undefined;
      } catch {
        // root commit or unreadable history: keep what we have
      }
    }

    return {
      workspacePath: destinationWorkspace,
      commitSha: commitSha.slice(0, 40),
      parentSha,
      branch: sourceBranch || branch,
      filesCount: 0,
    };
  } else {
    // Remote Git repo (GitHub, GitLab, or raw URL)
    let cloneUrl = source.trim();
    if (provider === 'github') {
      if (!cloneUrl.startsWith('http://') && !cloneUrl.startsWith('https://')) {
        cloneUrl = `https://github.com/${cloneUrl.replace(/^\//, '').replace(/\.git$/, '')}.git`;
      } else if (!cloneUrl.endsWith('.git')) {
        cloneUrl += '.git';
      }
    } else if (provider === 'gitlab') {
      if (!cloneUrl.startsWith('http://') && !cloneUrl.startsWith('https://')) {
        cloneUrl = `https://gitlab.com/${cloneUrl.replace(/^\//, '').replace(/\.git$/, '')}.git`;
      } else if (!cloneUrl.endsWith('.git')) {
        cloneUrl += '.git';
      }
    }

    await assertPublicGitUrl(cloneUrl);

    // The timeout kills a clone that stops producing output.
    const hostGit = simpleGit({ timeout: { block: CLONE_IDLE_TIMEOUT_MS }, unsafe: { allowUnsafeEditor: true } }).env('GIT_TERMINAL_PROMPT', '0');
    try {
      await hostGit.clone(cloneUrl, destinationWorkspace, [
        '--depth', '1', '--single-branch', '--no-tags', '--progress',
        // No redirects to unchecked hosts, and no symlinks that could point at server files.
        '--config', 'http.followRedirects=false',
        '--config', 'core.symlinks=false',
        ...(wantedBranch ? ['--branch', wantedBranch] : []),
      ]);
    } catch (gitErr) {
      const msg = (gitErr as NodeJS.ErrnoException).message || '';
      if (wantedBranch && /Remote branch .* not found/i.test(msg)) {
        throw new Error(`Branch "${wantedBranch}" was not found in "${source}". Check the spelling, or leave the branch blank to use the default branch.`);
      }
      if (msg.includes('not found') || msg.includes('Repository not found') || msg.includes('fatal: repository')) {
        throw new Error(
          `Repository "${source}" was not found or is inaccessible. Please check for typos and verify that the repository exists and is public.`
        );
      }
      if (msg.includes('Authentication failed') || msg.includes('could not read Username') || msg.includes('terminal prompts disabled')) {
        throw new Error(
          `Authentication required for repository "${source}". Please ensure the repository is public or provide an accessible URL.`
        );
      }
      throw new Error(`Failed to clone repository "${source}": ${msg}`);
    }

    if ((await directorySize(destinationWorkspace)) > config.maxRepositorySizeMb * 1024 * 1024) {
      throw new Error(`Repository "${source}" is larger than the ${config.maxRepositorySizeMb} MB limit.`);
    }

    const workspaceGit = simpleGit({ baseDir: destinationWorkspace, unsafe: { allowUnsafeEditor: true } });
    if (requestedCommitSha) {
      if (!validateSha(requestedCommitSha)) {
        throw new Error(`Invalid commit SHA format: "${requestedCommitSha}". Must be a 7-40 hex character hash or HEAD.`);
      }
      try {
        await workspaceGit.fetch(['--depth', '10']);
        await workspaceGit.checkout(requestedCommitSha);
      } catch {
        throw new Error(`Commit revision "${requestedCommitSha}" does not exist in repository "${source}".`);
      }
    }

    const log = await workspaceGit.log({ maxCount: 1 });
    let commitSha = requestedCommitSha || 'unknown';
    let parentSha: string | undefined = undefined;

    const latestAny = log.latest as { hash: string; parents?: string[] } | null;
    if (latestAny) {
      commitSha = latestAny.hash;
      if (latestAny.parents && latestAny.parents.length > 0) {
        parentSha = latestAny.parents[0];
      }
    }

    let branch: string | undefined;
    try {
      branch = (await workspaceGit.revparse(['--abbrev-ref', 'HEAD'])).trim() || undefined;
      if (branch === 'HEAD') branch = undefined; // detached
    } catch {
      // branch is informational only
    }

    return {
      workspacePath: destinationWorkspace,
      commitSha,
      parentSha,
      branch,
      filesCount: 0,
    };
  }
}
