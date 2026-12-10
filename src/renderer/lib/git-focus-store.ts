// Module-scoped, same shape as `shell-status-store.ts`: the footer popover sits
// outside the Git view and asks it to expand one repo. The nonce makes asking
// for the same folder twice trigger again.

export interface GitFocusRequest {
  folder: string;
  nonce: number;
}

let request: GitFocusRequest | null = null;
let nonce = 0;
const listeners = new Set<() => void>();

export function getGitFocusRequest(): GitFocusRequest | null {
  return request;
}

export function subscribeGitFocusRequest(listener: () => void): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

export function requestGitRepoFocus(folder: string): void {
  nonce += 1;
  request = { folder, nonce };
  for (const listener of listeners) listener();
}

/** Test seam. */
export function resetGitFocusRequest(): void {
  request = null;
  for (const listener of listeners) listener();
}
