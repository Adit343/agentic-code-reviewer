import { database, Table } from '@/lib/db';
import { isSensitiveFile } from '@/lib/redact';
import { Review, Finding, ReviewProject, ToolRun, AgentRun } from '@/types/domain';
import type { RepoSnapshot } from '@/services/repository/snapshot';
import type { OptimizationReport } from '@/types/domain';

class StorageStore {
  private projects = new Table<ReviewProject>('project');
  private reviews = new Table<Review>('review');
  private findings = new Table<Finding[]>('findings'); // reviewId -> Finding[]
  private toolRuns = new Table<ToolRun[]>('toolRuns');
  private agentRuns = new Table<AgentRun[]>('agentRuns');
  private repoSnapshots = new Table<RepoSnapshot>('snapshot');
  private optimizations = new Table<OptimizationReport>('optimization');

  // Project methods
  async createProject(project: ReviewProject): Promise<ReviewProject> {
    this.projects.set(project.id, project);
    return project;
  }

  async getProject(id: string): Promise<ReviewProject | null> {
    return this.projects.get(id) || null;
  }

  async listProjects(): Promise<ReviewProject[]> {
    return this.projects.values();
  }

  // Review methods
  async createReview(review: Review): Promise<Review> {
    this.reviews.set(review.id, review);
    return review;
  }

  async updateReview(id: string, updates: Partial<Review>): Promise<Review | null> {
    const existing = this.reviews.get(id);
    if (!existing) return null;
    // A cancelled review is final: ignore late status updates from a pipeline that is winding down.
    if (existing.status === 'cancelled' && updates.status && updates.status !== 'cancelled') return existing;
    const updated = { ...existing, ...updates, updatedAt: new Date().toISOString() };
    this.reviews.set(id, updated);
    return updated;
  }

  async getReview(id: string): Promise<Review | null> {
    return this.reviews.get(id) || null;
  }

  async listReviews(): Promise<Review[]> {
    return this.reviews.values().sort(
      (a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime()
    );
  }

  /** Removes a review and everything stored for it. Returns false if it didn't exist. */
  async deleteReview(id: string): Promise<boolean> {
    const existed = this.reviews.delete(id);
    this.findings.delete(id);
    this.toolRuns.delete(id);
    this.agentRuns.delete(id);
    this.repoSnapshots.delete(id);
    database().prepare('DELETE FROM embeddings WHERE review_id = ?').run(id);
    return existed;
  }

  /** Removes every review that is no longer running. Returns the removed ids; running reviews are kept. */
  async clearFinishedReviews(): Promise<string[]> {
    const finished = this.reviews.values()
      .filter((r) => r.status === 'completed' || r.status === 'failed' || r.status === 'cancelled')
      .map((r) => r.id);
    for (const id of finished) await this.deleteReview(id);
    return finished;
  }

  // Finding methods
  async saveFindings(reviewId: string, findingsList: Finding[]): Promise<void> {
    this.findings.set(reviewId, findingsList);
  }

  async getFindings(reviewId: string): Promise<Finding[]> {
    return this.findings.get(reviewId) || [];
  }

  async updateFindingStatus(reviewId: string, findingId: string, status: Finding['status']): Promise<Finding | null> {
    const list = this.findings.get(reviewId) || [];
    const finding = list.find((f) => f.id === findingId);
    if (finding) {
      finding.status = status;
      this.findings.set(reviewId, list);
      return finding;
    }
    return null;
  }

  // Tool Runs
  async addToolRun(reviewId: string, run: ToolRun): Promise<void> {
    const runs = this.toolRuns.get(reviewId) || [];
    runs.push(run);
    this.toolRuns.set(reviewId, runs);
  }

  async getToolRuns(reviewId: string): Promise<ToolRun[]> {
    return this.toolRuns.get(reviewId) || [];
  }

  // Agent Runs
  async addAgentRun(reviewId: string, run: AgentRun): Promise<void> {
    const runs = this.agentRuns.get(reviewId) || [];
    runs.push(run);
    this.agentRuns.set(reviewId, runs);
  }

  async getAgentRuns(reviewId: string): Promise<AgentRun[]> {
    return this.agentRuns.get(reviewId) || [];
  }

  // Repo Snapshot methods
  saveRepoSnapshot(reviewId: string, snapshot: RepoSnapshot): void {
    // Credential files stay in memory for the running review but are never written to disk.
    const persisted = { ...snapshot, files: snapshot.files.filter((f) => !isSensitiveFile(f.relativePath)) };
    this.repoSnapshots.set(reviewId, snapshot, persisted);
  }

  getRepoSnapshot(reviewId: string): RepoSnapshot | undefined {
    return this.repoSnapshots.get(reviewId);
  }

  /** Called once at server start: work that was running when the process stopped will never finish. */
  async recoverInterrupted(): Promise<void> {
    const reason = 'Interrupted by a server restart. Please run it again.';
    for (const review of this.reviews.values()) {
      if (!['completed', 'failed', 'cancelled'].includes(review.status)) {
        await this.updateReview(review.id, { status: 'failed', currentPhase: reason, error: reason });
      } else if (review.fixGeneration?.status === 'running') {
        await this.updateReview(review.id, { fixGeneration: { ...review.fixGeneration, status: 'done' } });
      }
    }
    for (const report of this.optimizations.values()) {
      // 'analyzing' with no files chosen yet is just waiting for the user, so it is left alone.
      const running = report.status === 'pending' || report.status === 'acquiring' ||
        (report.status === 'analyzing' && report.analyzedFiles.length > 0);
      if (running) this.updateOptimization(report.id, { status: 'failed', error: reason });
    }
  }

  // Optimization methods
  saveOptimization(id: string, report: OptimizationReport): void {
    this.optimizations.set(id, report);
  }

  getOptimization(id: string): OptimizationReport | undefined {
    return this.optimizations.get(id);
  }

  updateOptimization(id: string, updates: Partial<OptimizationReport>): void {
    const existing = this.optimizations.get(id);
    if (existing) this.optimizations.set(id, { ...existing, ...updates });
  }

  listOptimizations(): OptimizationReport[] {
    return Array.from(this.optimizations.values())
      .sort((a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime());
  }
}

// One instance per process, so dev hot reloads and separate route bundles share its cache.
const g = globalThis as unknown as { __reviewerStorage?: StorageStore };
export const storage = (g.__reviewerStorage ??= new StorageStore());
