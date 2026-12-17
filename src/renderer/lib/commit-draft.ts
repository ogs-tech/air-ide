// What the Git view's commit box and the workbench share about the `commit` skill. They sit far apart, so — like
// `app-skill-starter.ts` — the two directions go through module registries.
import type { CommitDraft, SessionSnapshot } from '../../shared/session.js';

export interface RepoCommitDraft extends CommitDraft {
  sessionId: string;
}

/** The newest draft of a repo, from the sessions of the open scope that run in its folder. */
export function commitDraftFor(sessions: readonly SessionSnapshot[], scopeId: string, cwd: string): RepoCommitDraft | undefined {
  const session = [...sessions].reverse().find((s) => s.scopeId === scopeId && s.cwd === cwd && s.commitDraft !== undefined);
  return session?.commitDraft ? { ...session.commitDraft, sessionId: session.sessionId } : undefined;
}

let openSession: ((sessionId: string) => void) | null = null;

export function registerDraftSessionOpener(next: ((sessionId: string) => void) | null): void {
  openSession = next;
}

export function openDraftSession(sessionId: string): void {
  openSession?.(sessionId);
}

// "Ver" on a toast may come while that repo's Git view is not mounted yet, so the request waits to be taken.
let requested: string | null = null;
let onRequest: (() => void) | null = null;

export function requestCommitPopover(cwd: string): void {
  requested = cwd;
  onRequest?.();
}

/** Registered by the commit button of the repo at `cwd`: `open` runs for a pending request and for every later one. */
export function onCommitPopoverRequest(cwd: string, open: () => void): () => void {
  const take = (): void => {
    if (requested !== cwd) return;
    requested = null;
    open();
  };
  onRequest = take;
  take();
  return () => {
    if (onRequest === take) onRequest = null;
  };
}
