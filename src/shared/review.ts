import type { GitFileDiff } from './git.js';

export interface PendingReview {
  id: string;
  /** Absolute path of the file the agent wants to write. */
  path: string;
  tool: string;
  /** Epoch ms. */
  requestedAt: number;
}

export interface ReviewDetail extends PendingReview {
  sessionId: string;
  /** The path as the open workspace's tree names it; null when it is outside it. */
  workspacePath: string | null;
  diff: GitFileDiff;
  /** The file changed on disk since the proposal was built. */
  stale: boolean;
}

export type ReviewDecision = 'accept' | 'reject';
