// Same shape as `file-opener.ts`: a session row sits far from the Workbench's tab state, so the screen registers
// how to open that session's review while mounted.

let opener: ((sessionId: string) => void) | null = null;

export function registerReviewOpener(next: ((sessionId: string) => void) | null): void {
  opener = next;
}

/** Opens the oldest pending review of a session. A no-op if WorkspaceScreen isn't mounted. */
export function openReview(sessionId: string): void {
  opener?.(sessionId);
}
