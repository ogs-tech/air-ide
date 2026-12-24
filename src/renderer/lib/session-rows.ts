import { externalStateOf } from '../components/workspace/ExternalSessionsBlock.js';
import {
  compareRows,
  countByFilter,
  liveSortAt,
  rowStateOf,
  UNTITLED_LABEL,
  type SessionFilter,
  type SessionRowState,
} from './session-attention.js';
import type { ChannelId } from '../../shared/channel.js';
import type { ExternalSession } from '../../shared/external-session.js';
import type { HistoryScope, SessionHistoryEntry } from '../../shared/session-history.js';
import type { SessionSnapshot } from '../../shared/session.js';
import type { Workspace } from '../../shared/workspace.js';

/** One row of the Sessões list, however many sources it was assembled from. */
export interface SessionListRow {
  /** sessionId, conversationId, or `external:<id>`. */
  key: string;
  testId: string;
  label: string;
  harness: ChannelId;
  state: SessionRowState;
  /** Present when this conversation is in the app's memory and can be stopped/removed. */
  live: SessionSnapshot | null;
  /** Present for a conversation running outside the app. */
  external: ExternalSession | null;
  /** Present once the CLI has written a transcript for it. */
  history: SessionHistoryEntry | null;
  sortAt: number;
  /** When a `needs-input` session started waiting. */
  waitingSince: number | null;
  /** When an `idle` session stopped, for "há 3min". */
  idleSince: number | null;
  workingSince: number | null;
  /** Its tab was closed and the undo window is still open: reads closed, offers no action. */
  closing: boolean;
}

const sinceOf = (
  state: SessionRowState,
  since: number | undefined,
): Pick<SessionListRow, 'waitingSince' | 'idleSince' | 'workingSince'> => ({
  waitingSince: state === 'needs-input' ? (since ?? null) : null,
  idleSince: state === 'idle' ? (since ?? null) : null,
  workingSince: state === 'working' ? (since ?? null) : null,
});

/**
 * Entity-anchored sessions keep the anchor's name (it says what they were opened
 * for). Workspace/Início ones only have a generic "<name> N" label, so the CLI's
 * own title replaces it as soon as the transcript has one.
 */
function liveLabelOf(session: SessionSnapshot, title: string | undefined): string {
  const generic = session.anchor.kind === 'workspace' || session.anchor.kind === 'personal';
  return generic ? (title ?? session.label) : session.label;
}

/** Sessions in their undo window read as closed just now. Apply before `liveInScope`. */
export function applyClosing(live: readonly SessionSnapshot[], pending: ReadonlySet<string>): SessionSnapshot[] {
  // `endedAt` only sorts them first among the closed rows; it is never shown.
  return live.map((s) =>
    pending.has(`session:${s.sessionId}`) ? { ...s, status: 'exited', endedAt: Number.MAX_SAFE_INTEGER } : s,
  );
}

/**
 * Every conversation as one ordered list: the app's sessions (`live`), the ones
 * running outside it (`external`) and the transcripts on disk (`history`), so a
 * conversation present in two of them appears once.
 */
export function buildSessionRows({
  live,
  external,
  history,
  pending,
  titles,
}: {
  /** Already scoped by `liveInScope`. */
  live: readonly SessionSnapshot[];
  /** Closed ones are dropped here: they are listed through their transcript. */
  external: readonly ExternalSession[];
  history: readonly SessionHistoryEntry[];
  /** Tab ids waiting out an undo window. */
  pending: ReadonlySet<string>;
  /** CLI titles for conversations `history` does not cover (another scope's running sessions). */
  titles?: ReadonlyMap<string, string>;
}): SessionListRow[] {
  const byConversation = new Map(history.map((entry) => [entry.conversationId, entry]));
  const titleOf = (conversationId: string): string | undefined =>
    byConversation.get(conversationId)?.title ?? titles?.get(conversationId);
  // Idle and never titled is a process, not a conversation yet; one that is working or asking has had a prompt.
  const running = external.filter(
    (s) => !s.closed && (externalStateOf(s) !== 'idle' || (s.title ?? titleOf(s.id)) !== undefined),
  );
  const outside = new Set(running.map((s) => s.id));

  const rows: SessionListRow[] = [];
  const claimed = new Set<string>(outside);

  for (const session of live) {
    const entry = outside.has(session.conversationId) ? null : (byConversation.get(session.conversationId) ?? null);
    if (entry) claimed.add(session.conversationId);
    const state = rowStateOf(session);
    const label = liveLabelOf(session, titleOf(session.conversationId));
    // Ended before it ever had a conversation: nothing to go back to.
    if (state === 'exited' && !entry && label === UNTITLED_LABEL) continue;
    rows.push({
      key: session.sessionId,
      testId: `tree-session-${session.sessionId}`,
      label,
      harness: session.harness ?? entry?.harness ?? 'claude',
      state,
      live: session,
      external: null,
      history: entry,
      closing: pending.has(`session:${session.sessionId}`),
      // With no timestamp at all (no transcript yet) it was spawned seconds
      // ago, so it sorts to the top rather than to the bottom.
      sortAt: liveSortAt(session, entry ? Date.parse(entry.endedAt) : null),
      ...sinceOf(state, session.activitySince),
    });
  }

  for (const session of running) {
    const state = externalStateOf(session);
    rows.push({
      key: `external:${session.id}`,
      testId: `tree-external-session-${session.id}`,
      label: session.title ?? titleOf(session.id) ?? UNTITLED_LABEL,
      harness: session.harness,
      state,
      live: null,
      external: session,
      history: null,
      closing: false,
      sortAt: session.lastEventAt,
      ...sinceOf(state, session.activitySince),
    });
  }

  for (const entry of history) {
    if (claimed.has(entry.conversationId)) continue;
    rows.push({
      key: entry.conversationId,
      testId: `tree-session-${entry.conversationId}`,
      label: entry.title ?? entry.conversationId.slice(0, 8),
      harness: entry.harness,
      state: rowStateOf(null),
      live: null,
      external: null,
      history: entry,
      closing: false,
      sortAt: Date.parse(entry.endedAt),
      ...sinceOf('exited', undefined),
    });
  }

  return rows.sort(compareRows);
}

/**
 * Chip counts. History arrives page by page, so the loaded rows undercount:
 * every session not loaded yet is a past one, i.e. closed — add the gap so the
 * chip stays put while the list scrolls in.
 */
export function countRows({
  rows,
  history,
  liveCount,
  historyTotal,
}: {
  rows: readonly SessionListRow[];
  history: readonly SessionHistoryEntry[];
  liveCount: number;
  historyTotal: number;
}): Record<SessionFilter, number> {
  const loaded = countByFilter(rows.map((r) => r.state));
  const transcripts = new Set(history.map((e) => e.conversationId));
  // Transcripts the history total counts that are already listed as a running row.
  const claimed = rows.filter((r) => (r.live && r.history) || (r.external && transcripts.has(r.external.id))).length;
  const own = rows.filter((r) => !r.external).length;
  return { ...loaded, exited: loaded.exited + Math.max(0, liveCount + historyTotal - claimed - own) };
}

/** Index of the first closed row when live rows precede it; null when either kind is missing. */
export function closedDividerIndex(rows: readonly SessionListRow[]): number | null {
  const index = rows.findIndex((r) => r.state === 'exited');
  return index > 0 ? index : null;
}

export function closedDividerLabel(scope: HistoryScope, workspaces: readonly Workspace[] | undefined): string {
  if (scope.kind === 'personal') return 'Fechadas no Início';
  if (scope.kind !== 'workspace') return 'Fechadas';
  const name = workspaces?.find((w) => w.id === scope.workspaceId)?.name;
  return name ? `Fechadas em ${name}` : 'Fechadas';
}

export function liveInScope(
  live: readonly SessionSnapshot[],
  scope: HistoryScope,
): readonly SessionSnapshot[] {
  // Running sessions outlive a switch of scope, so every one of them is listed
  // wherever you are — that is how a session in another workspace asking for
  // you stays visible. An ended one is only history, and belongs to its own scope
  // — at Início that is `scopeId === null`, not "every scope".
  if (scope.kind === 'all') return live;
  const own = currentScopeId(scope);
  return live.filter((s) => s.status === 'running' || (s.scopeId ?? null) === own);
}

/** The scope a list is looking at: a workspace's id, or `null` at Início. */
export function currentScopeId(scope: HistoryScope): string | null {
  return scope.kind === 'workspace' ? scope.workspaceId : null;
}

/** The scope a row belongs to when it is not the one being looked at. */
export function scopeNameOf(
  live: SessionSnapshot | null,
  scope: HistoryScope,
  workspaces: readonly Workspace[] | undefined,
): string | undefined {
  if (!live || live.scopeId === currentScopeId(scope)) return undefined;
  if (live.scopeId === null) return 'Início';
  return workspaces?.find((w) => w.id === live.scopeId)?.name ?? 'Workspace';
}
