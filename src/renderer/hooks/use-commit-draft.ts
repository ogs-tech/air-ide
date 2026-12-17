import { useEffect, useEffectEvent, useRef } from 'react';
import { useSessions } from './use-sessions.js';
import { useActiveWorkspace } from './use-workspaces.js';
import { commitDraftFor, type RepoCommitDraft } from '../lib/commit-draft.js';
import type { CommitDraft, SessionSnapshot } from '../../shared/session.js';

/** The commit a session is preparing for `folder` (omitted = the workspace's own repo). */
export function useCommitDraft(folder?: string): RepoCommitDraft | undefined {
  const { data: workspace } = useActiveWorkspace();
  const { data: sessions } = useSessions();
  return workspace ? commitDraftFor(sessions ?? [], workspace.id, folder ?? workspace.rootPath) : undefined;
}

/** Calls `announce` when a background draft gets its message or stops to ask; never for what was already so on mount. */
export function useDraftAnnouncements(sessions: readonly SessionSnapshot[] | undefined, announce: (session: SessionSnapshot, draft: CommitDraft) => void): void {
  const seen = useRef(new Map<string, CommitDraft['state']>());
  const onAnnounce = useEffectEvent(announce);
  useEffect(() => {
    for (const session of sessions ?? []) {
      const draft = session.commitDraft;
      if (!draft) {
        seen.current.delete(session.sessionId);
        continue;
      }
      const previous = seen.current.get(session.sessionId);
      seen.current.set(session.sessionId, draft.state);
      if (draft.background && previous !== undefined && previous !== draft.state && draft.state !== 'generating') onAnnounce(session, draft);
    }
  }, [sessions]);
}
