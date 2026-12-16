import { DomainError, validationError } from '../../domain/errors.js';
import type { GitFileDiff } from '../../../shared/git.js';
import type { BridgeChannel, BridgeRequest, ReviewAnswer } from '../../../shared/ide-bridge.js';
import type { PendingReview, ReviewDecision, ReviewDetail } from '../../../shared/review.js';
import { buildProposal, proposalPath } from '../edit-proposal.js';
import type { ClockPort } from '../ports/clock-port.js';
import type { IdeBridgePort } from '../ports/ide-bridge-port.js';
import type { ReviewFilesPort } from '../ports/review-files-port.js';

/** Why the user's answer removed a review: the accepted file, or `null` for a rejection. */
export interface ReviewOutcome {
  accepted: string | null;
}

export type PendingChangeListener = (sessionId: string, reviews: PendingReview[], outcome?: ReviewOutcome) => void;

/** What `SessionService` needs from the agent plugin's side of a session. */
export interface AgentBridge {
  prepare(sessionId: string, channel: BridgeChannel, reviewEnabled: boolean): Promise<{ pluginDir: string; bridgeDir: string }>;
  setReviewEnabled(sessionId: string, enabled: boolean): Promise<void>;
  /** The process ended: denies and forgets what is pending. */
  end(sessionId: string): void;
  release(sessionId: string): Promise<void>;
  onPendingChange(listener: PendingChangeListener): void;
}

const REJECTED = 'The user rejected this edit in AIR IDE. Do not retry it or work around it; ask what they want instead.';
const SESSION_ENDED = 'The session ended before this edit was reviewed.';

interface Review extends PendingReview {
  sessionId: string;
  before: Buffer | null;
  diff: GitFileDiff;
}

const sameContent = (a: Buffer | null, b: Buffer | null): boolean => (a === null || b === null ? a === b : a.equals(b));

export class ReviewService implements AgentBridge {
  private readonly pending = new Map<string, Review>();
  /** Requests whose diff is still being built: request id → session id. Removing one cancels it. */
  private readonly building = new Map<string, string>();
  private listener: PendingChangeListener = () => {};

  constructor(
    private readonly deps: {
      bridge: IdeBridgePort;
      files: ReviewFilesPort;
      clock: ClockPort;
      appPid: number;
      pluginDirFor(channel: BridgeChannel): string;
      toWorkspacePath(absPath: string): Promise<string | null>;
    },
  ) {}

  onPendingChange(listener: PendingChangeListener): void {
    this.listener = listener;
  }

  async prepare(sessionId: string, channel: BridgeChannel, reviewEnabled: boolean): Promise<{ pluginDir: string; bridgeDir: string }> {
    this.end(sessionId);
    const bridgeDir = await this.deps.bridge.prepare(sessionId, { appPid: this.deps.appPid, reviewEnabled });
    return { pluginDir: this.deps.pluginDirFor(channel), bridgeDir };
  }

  async setReviewEnabled(sessionId: string, enabled: boolean): Promise<void> {
    await this.deps.bridge.writeState(sessionId, { appPid: this.deps.appPid, reviewEnabled: enabled });
  }

  end(sessionId: string): void {
    const deny: ReviewAnswer = { decision: 'deny', reason: SESSION_ENDED };
    for (const [requestId, owner] of this.building) {
      if (owner !== sessionId) continue;
      this.building.delete(requestId);
      this.reply(sessionId, requestId, deny);
    }
    let dropped = false;
    for (const review of this.pending.values()) {
      if (review.sessionId !== sessionId) continue;
      this.pending.delete(review.id);
      this.reply(sessionId, review.id, deny);
      dropped = true;
    }
    if (dropped) this.announce(sessionId);
  }

  async release(sessionId: string): Promise<void> {
    this.end(sessionId);
    await this.deps.bridge.release(sessionId);
  }

  async handleRequest(sessionId: string, request: Extract<BridgeRequest, { kind: 'review' }>): Promise<void> {
    const { id, payload } = request;
    const requestedAt = this.deps.clock.now().getTime();
    this.building.set(id, sessionId);
    let outcome: Review | ReviewAnswer;
    try {
      outcome = await this.propose(sessionId, id, payload, requestedAt);
    } catch (err) {
      const message = err instanceof Error ? err.message : String(err);
      outcome = { decision: 'deny', reason: `AIR IDE could not review this edit: ${message}` };
    }
    // Withdrawn or ended while the diff was being built.
    if (!this.building.delete(id)) return;
    if ('decision' in outcome) {
      this.reply(sessionId, id, outcome);
      return;
    }
    this.pending.set(id, outcome);
    this.announce(sessionId);
  }

  handleWithdrawn(sessionId: string, requestId: string): void {
    this.building.delete(requestId);
    if (this.pending.delete(requestId)) this.announce(sessionId);
  }

  async get(reviewId: string): Promise<ReviewDetail> {
    const review = this.require(reviewId);
    const stale = await this.isStale(review);
    const { before: _before, ...rest } = review;
    return { ...rest, workspacePath: await this.deps.toWorkspacePath(review.path), stale };
  }

  async answer(reviewId: string, decision: ReviewDecision): Promise<void> {
    const review = this.require(reviewId);
    if (decision === 'accept' && (await this.isStale(review))) {
      throw validationError({ message: 'The file changed on disk since this edit was proposed.', details: { reason: 'stale-review' } });
    }
    // Again: the read above gave a second click, or the session's end, time to get here first.
    this.require(reviewId);
    this.pending.delete(reviewId);
    try {
      await this.deps.bridge.answer(
        review.sessionId,
        reviewId,
        decision === 'accept' ? { decision: 'allow' } : { decision: 'deny', reason: REJECTED },
      );
    } catch (err) {
      // The agent is still waiting: leave the review answerable.
      this.pending.set(reviewId, review);
      throw err;
    }
    this.announce(review.sessionId, { accepted: decision === 'accept' ? review.path : null });
  }

  private async propose(sessionId: string, id: string, payload: Record<string, unknown>, requestedAt: number): Promise<Review | ReviewAnswer> {
    const deny = (reason: string): ReviewAnswer => ({ decision: 'deny', reason: `AIR IDE could not review this edit: ${reason}` });
    const path = proposalPath(payload);
    if (path === null) return deny('The edit names no file.');
    const before = await this.deps.files.read(path);
    const proposal = buildProposal(payload, before);
    if (!proposal.ok) return deny(proposal.reason);
    if (before !== null && before.equals(proposal.after)) return { decision: 'allow' };
    const diff = await this.deps.files.diff(before, proposal.after, path);
    const tool = String(payload['tool_name']);
    return { id, sessionId, path, tool, requestedAt, before, diff };
  }

  private async isStale(review: Review): Promise<boolean> {
    try {
      return !sameContent(await this.deps.files.read(review.path), review.before);
    } catch {
      return true;
    }
  }

  private require(reviewId: string): Review {
    const review = this.pending.get(reviewId);
    if (!review) throw new DomainError('not_found', `No pending review ${reviewId}.`);
    return review;
  }

  /** For replies nobody is waiting on: a failed write leaves the hook to deny on its own. */
  private reply(sessionId: string, requestId: string, answer: ReviewAnswer): void {
    void this.deps.bridge.answer(sessionId, requestId, answer).catch(() => {});
  }

  private announce(sessionId: string, outcome?: ReviewOutcome): void {
    const reviews = [...this.pending.values()]
      .filter((review) => review.sessionId === sessionId)
      .sort((a, b) => a.requestedAt - b.requestedAt)
      .map(({ id, path, tool, requestedAt }) => ({ id, path, tool, requestedAt }));
    this.listener(sessionId, reviews, outcome);
  }
}
