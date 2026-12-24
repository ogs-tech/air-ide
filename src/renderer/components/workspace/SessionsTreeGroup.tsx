import { Fragment, useEffect, useMemo, useRef, useState } from 'react';
import { Box, Stack, Tooltip, Typography } from '@mui/material';
import { useQueryClient } from '@tanstack/react-query';
import { LogIn, Square, Trash2 } from 'lucide-react';
import { ContainerFooter, FooterLink } from '../ds/ContainerChrome.js';
import { Toast, type ToastMessage } from '../Toast.js';
import { InlinePermission } from './InlinePermission.js';
import { useSettings } from '../../hooks/use-settings.js';
import { resolveSessionSettings } from '../../../shared/settings.js';
import { canAssumeExternal, ExternalConsentBanner } from './ExternalSessionsBlock.js';
import { requestOpenExternal } from '../../lib/external-open-store.js';
import { useExternalSessions } from '../../hooks/use-external-sessions.js';
import { openReview } from '../../lib/review-opener.js';
import { SessionRow } from './SessionRow.js';
import type { RowContextMenuAction } from './RowContextMenu.js';
import { isStartingUp, rowDetails, rowTime } from '../../lib/session-row-text.js';
import { StateGlyph } from '../SessionStateMark.js';
import { useSessions, sessionsQueryKey } from '../../hooks/use-sessions.js';
import { useWorkspaces } from '../../hooks/use-workspaces.js';
import {
  useInfiniteScrollSentinel,
  useSessionHistory,
  useSessionHistoryStats,
} from '../../hooks/use-session-history.js';
import { defaultHistoryFilters } from '../../lib/history-period.js';
import { callIpc, IpcCallError } from '../../lib/ipc.js';
import {
  FILTER_LABELS,
  matchesFilter,
  SESSION_FILTERS,
  type SessionFilter,
} from '../../lib/session-attention.js';
import { usePendingDeletes } from '../../lib/pending-delete-store.js';
import {
  applyClosing,
  buildSessionRows,
  closedDividerIndex,
  closedDividerLabel,
  countRows,
  liveInScope,
  scopeNameOf,
  type SessionListRow,
} from '../../lib/session-rows.js';
import { closeSessionTab } from '../../lib/browser-tabs-store.js';
import { formatCostUsd } from '../../lib/format-session-history.js';
import type { HistoryScope } from '../../../shared/session-history.js';
import type { SessionSnapshot, SessionSnapshotWithOutput } from '../../../shared/session.js';

interface SessionsTreeGroupProps {
  /** Which conversations this panel covers — the open workspace's, or Global's (`personal`) at Início. */
  scope: HistoryScope;
  /** What the footer totals and "Ver as N sessões" cover, when wider than the list (Início). */
  footerScope?: HistoryScope;
  /** Opens/focuses this session's own Workbench tab, whether the session is running or exited. */
  onOpen: (session: SessionSnapshot) => void;
  /** Called after a session is apagada, so the caller can close its Workbench tab too, if one is open. */
  onRemoved?: (sessionId: string) => void;
  /** The session whose tab is in front: its row is drawn selected. */
  focusedSessionId?: string | null;
  /** Opens the `Histórico` tab, where the same data gets a dashboard and filters. */
  onSeeAll?: () => void;
}

/** How long "Desfazer" stays available before the session is really removed. */
const UNDO_WINDOW_MS = 6000;

const FILTER_COLORS: Record<SessionFilter, string> = {
  'needs-input': 'warning.main',
  working: 'success.main',
  idle: 'info.main',
  exited: 'text.secondary',
};

/**
 * Every `claude` conversation in scope, live and past alike, as one list.
 *
 * The merge and the order live in `lib/session-rows.ts`.
 */
export function SessionsTreeGroup({
  scope,
  footerScope = scope,
  onOpen,
  onRemoved,
  focusedSessionId = null,
  onSeeAll,
}: SessionsTreeGroupProps): React.ReactElement {
  const { data: liveSessions } = useSessions();
  const { data: workspaces } = useWorkspaces();
  const { data: external } = useExternalSessions();
  const { data: settings } = useSettings();
  const inlineAnswerEnabled = resolveSessionSettings(settings ?? null).inlineAnswer;
  // Same default period as the Histórico tab this panel links to.
  const filters = useMemo(() => defaultHistoryFilters(new Date()), []);
  const history = useSessionHistory(scope, filters);
  const stats = useSessionHistoryStats(scope, filters);
  const footerStats = useSessionHistoryStats(footerScope, filters);
  // Running sessions of every scope are listed, so their CLI titles come from every conversation.
  const titleHistory = useSessionHistory({ kind: 'all' }, filters);
  const queryClient = useQueryClient();
  const [toast, setToast] = useState<ToastMessage | null>(null);

  const historyEntries = useMemo(
    () => (history.data?.pages ?? []).flatMap((page) => page?.entries ?? []),
    [history.data],
  );

  const titles = useMemo(
    () =>
      new Map(
        (titleHistory.data?.pages ?? [])
          .flatMap((page) => page?.entries ?? [])
          .flatMap((e) => (e.title ? [[e.conversationId, e.title] as const] : [])),
      ),
    [titleHistory.data],
  );

  // Sessions the user just apagou: hidden at once (and out of the chip counts),
  // actually removed only when the undo window closes.
  const [pendingRemoval, setPendingRemoval] = useState<ReadonlySet<string>>(new Set());
  const pendingTimers = useRef(
    new Map<string, { timer: ReturnType<typeof setTimeout>; session: SessionSnapshot }>(),
  );
  // Sessions whose tab was just closed: the Workbench owns that undo window.
  const closing = usePendingDeletes();
  const liveScoped = useMemo(
    () =>
      liveInScope(applyClosing(liveSessions ?? [], closing), scope).filter((s) => !pendingRemoval.has(s.sessionId)),
    [liveSessions, closing, scope, pendingRemoval],
  );
  const rows = useMemo(
    () =>
      buildSessionRows({
        live: liveScoped,
        external: external?.sessions ?? [],
        history: historyEntries,
        pending: closing,
        titles,
      }),
    [liveScoped, external, historyEntries, closing, titles],
  );
  const [filter, setFilter] = useState<SessionFilter | null>(null);

  // The CLI writes its title when a turn ends, so reload the history whenever a live session settles to idle — or
  // ends: without its transcript entry an ended untitled session is not listed.
  const activityByPrev = useRef(new Map<string, SessionSnapshot['activity'] | 'exited'>());
  useEffect(() => {
    let settled = false;
    const next = new Map<string, SessionSnapshot['activity'] | 'exited'>();
    for (const s of liveSessions ?? []) {
      const now = s.status === 'exited' ? 'exited' : s.activity;
      next.set(s.sessionId, now);
      const before = activityByPrev.current.get(s.sessionId);
      if ((now === 'idle' && before === 'working') || (now === 'exited' && activityByPrev.current.has(s.sessionId))) {
        settled ||= before !== 'exited';
      }
    }
    activityByPrev.current = next;
    if (settled) void queryClient.invalidateQueries({ queryKey: ['session-history'] });
  }, [liveSessions, queryClient]);
  // A live row with no transcript entry yet shows "Untitled · Iniciando…". Its title/model only arrive with the
  // history, and a session that never goes working→idle (a long first turn, a CLI without hooks) would not trigger
  // the reload above, so keep looking while any row is unmatched.
  const hasUnmatchedLive = rows.some(
    (r) => r.live?.status === 'running' && !r.history && !titles.has(r.live.conversationId),
  );
  useEffect(() => {
    if (!hasUnmatchedLive) return undefined;
    const timer = setInterval(() => void queryClient.invalidateQueries({ queryKey: ['session-history'] }), 4000);
    return () => clearInterval(timer);
  }, [hasUnmatchedLive, queryClient]);
  // An external session that ends leaves its row to the transcript: reload so it shows up.
  const runningExternal = useRef<readonly string[]>([]);
  useEffect(() => {
    const next = (external?.sessions ?? []).filter((e) => !e.closed).map((e) => e.id);
    const ended = runningExternal.current.some((id) => !next.includes(id));
    runningExternal.current = next;
    if (!ended) return;
    void queryClient.invalidateQueries({ queryKey: ['session-history'] });
    void queryClient.invalidateQueries({ queryKey: ['session-history-stats'] });
  }, [external, queryClient]);
  const counts = useMemo(
    () =>
      countRows({
        rows,
        history: historyEntries,
        liveCount: rows.filter((r) => r.live).length,
        historyTotal: stats.data?.sessionCount ?? 0,
      }),
    [rows, historyEntries, stats.data?.sessionCount],
  );
  const visibleRows = useMemo(
    () => rows.filter((r) => matchesFilter(r.state, filter)),
    [rows, filter],
  );
  // Ticks only while a live row shows a duration ("precisa de você · 4min", "há 3min"), so
  // those stay honest without a global timer.
  const [now, setNow] = useState(() => Date.now());
  const hasDurations = rows.some((r) => (r.live || r.external) && r.state !== 'exited');
  useEffect(() => {
    if (!hasDurations) return;
    const id = setInterval(() => setNow(Date.now()), 30_000);
    return () => clearInterval(id);
  }, [hasDurations]);

  const sentinelRef = useInfiniteScrollSentinel(
    () => {
      if (history.hasNextPage && !history.isFetchingNextPage) void history.fetchNextPage();
    },
    history.hasNextPage === true,
  );

  const invalidate = async (): Promise<void> => {
    await queryClient.invalidateQueries({ queryKey: sessionsQueryKey });
    await queryClient.invalidateQueries({ queryKey: ['session-history'] });
    await queryClient.invalidateQueries({ queryKey: ['session-history-stats'] });
  };

  const reportError = (err: unknown): void => {
    setToast({
      variant: 'error',
      message: err instanceof IpcCallError ? err.message : String(err),
    });
  };

  const handleAssume = async (id: string): Promise<void> => {
    try {
      const snapshot = await callIpc<SessionSnapshotWithOutput>('externalSession.assume', { id });
      setFilter(null);
      void invalidate();
      onOpen(snapshot);
    } catch (err) {
      reportError(err);
    }
  };

  const handleOpen = async (row: SessionListRow): Promise<void> => {
    if (row.external) {
      requestOpenExternal(row.external.id);
      return;
    }
    try {
      // Opening a closing session is the same as Desfazer: the Workbench brings it back.
      if (row.live && (row.closing || row.live.status === 'running')) {
        onOpen(row.live);
        return;
      }
      // Either an exited session still in memory, or one that only exists as
      // a transcript — both reopen by resuming the conversation itself.
      const resumed = row.live
        ? await callIpc<SessionSnapshotWithOutput>('session.resume', {
            sessionId: row.live.sessionId,
          })
        : await callIpc<SessionSnapshotWithOutput>('sessionHistory.resume', {
            conversationId: row.history!.conversationId,
          });
      await invalidate();
      // Resuming turns an encerrada into a live one, which the `×` filter would
      // hide: drop the filter so the row stays in view instead of vanishing.
      setFilter(null);
      onOpen(resumed);
    } catch (err) {
      reportError(err);
    }
  };

  const handleStop = async (session: SessionSnapshot): Promise<void> => {
    try {
      await callIpc('session.kill', { sessionId: session.sessionId });
      await invalidate();
    } catch (err) {
      reportError(err);
    }
  };

  const unmarkPending = (sessionId: string): void =>
    setPendingRemoval((prev) => {
      const next = new Set(prev);
      next.delete(sessionId);
      return next;
    });

  const commitRemoval = async (session: SessionSnapshot): Promise<void> => {
    pendingTimers.current.delete(session.sessionId);
    try {
      await callIpc('session.remove', { sessionId: session.sessionId });
      // `SessionService.remove` already tears the embedded browser down
      // main-process side when it was enabled — this just forgets the tab on
      // the renderer's own store, which `session.remove` has no other way to reach.
      closeSessionTab(session.sessionId);
      await invalidate();
      onRemoved?.(session.sessionId);
    } catch (err) {
      reportError(err);
    } finally {
      unmarkPending(session.sessionId);
    }
  };

  const handleRemove = (session: SessionSnapshot): void => {
    setPendingRemoval((prev) => new Set(prev).add(session.sessionId));
    const timer = setTimeout(() => void commitRemoval(session), UNDO_WINDOW_MS);
    pendingTimers.current.set(session.sessionId, { timer, session });
    setToast({
      variant: 'success',
      message: 'Sessão apagada',
      action: {
        label: 'Desfazer',
        onClick: () => {
          clearTimeout(timer);
          pendingTimers.current.delete(session.sessionId);
          unmarkPending(session.sessionId);
          setToast(null);
        },
      },
    });
  };

  // Closing the panel must not turn "apagada" into "not apagada": flush what is pending.
  useEffect(() => {
    const timers = pendingTimers.current;
    return () => {
      for (const { timer, session } of timers.values()) {
        clearTimeout(timer);
        void callIpc('session.remove', { sessionId: session.sessionId }).catch(() => undefined);
      }
      timers.clear();
    };
  }, []);

  if (history.isError && rows.length === 0) {
    return (
      <Box sx={{ px: 1.5, py: 1 }} data-testid="sessions-history-error">
        <Typography variant="caption" color="text.secondary" sx={{ display: 'block' }}>
          Não consegui ler o histórico. A pasta <code>~/.claude/projects</code> não respondeu. As
          sessões abertas agora continuam funcionando.
        </Typography>
        <Box
          component="button"
          type="button"
          data-testid="sessions-history-retry"
          onClick={() => void history.refetch()}
          sx={{
            mt: 0.75,
            border: 0,
            bgcolor: 'transparent',
            p: 0,
            cursor: 'pointer',
            font: 'inherit',
          }}
        >
          <Typography variant="caption" sx={{ color: 'primary.main' }}>
            Tentar de novo
          </Typography>
        </Box>
      </Box>
    );
  }

  if (rows.length === 0 && !history.isLoading) {
    return (
      <>
        <Typography
          variant="caption"
          color="text.secondary"
          data-testid="sessions-empty"
          sx={{ display: 'block', px: 1.5, py: 1 }}
        >
          Nenhuma sessão ainda — abra uma com <strong>+</strong> e ela aparece aqui com o custo
          assim que a primeira resposta chegar.
        </Typography>
        <Toast toast={toast} durationMs={UNDO_WINDOW_MS} onDismiss={() => setToast(null)} />
      </>
    );
  }

  const dividerAt = closedDividerIndex(visibleRows);

  // Only what a click on the row does not already do.
  const actionsOf = ({ live, external, closing: isClosing }: SessionListRow): RowContextMenuAction[] => {
    if (isClosing) return [];
    if (external) {
      return [
        {
          key: 'assume',
          label: 'Assumir aqui',
          glyph: LogIn,
          disabled: !canAssumeExternal(external),
          onSelect: () => void handleAssume(external.id),
        },
      ];
    }
    if (!live) return [];
    return live.status === 'running'
      ? [{ key: 'stop', label: 'Encerrar', glyph: Square, onSelect: () => void handleStop(live) }]
      : [{ key: 'remove', label: 'Apagar', glyph: Trash2, danger: true, onSelect: () => handleRemove(live) }];
  };

  return (
    // The rows scroll in their own box; the footer below is a fixed sibling,
    // never a descendant of it. Nesting the footer inside the same scroll
    // area as the sentinel means reaching it scrolls the sentinel into view
    // first, which loads another page and pushes the footer away again — at
    // 178 sessions that is "scroll through all of them to reach Ver todas",
    // not a rare edge case.
    <Box sx={{ display: 'flex', flexDirection: 'column', flex: 1, minHeight: 0 }}>
      <Stack
        direction="row"
        data-testid="sessions-filters"
        sx={{ gap: 0.625, px: 1.5, pt: 1, pb: 0.75, flexWrap: 'wrap' }}
      >
        {/* A state nobody is in gets no chip; the chosen one stays so it can be cleared. */}
        {SESSION_FILTERS.filter((key) => counts[key] > 0 || filter === key).map((key) => {
          const active = filter === key;
          const count = counts[key];
          const color = FILTER_COLORS[key];
          return (
            <Tooltip key={key} title={FILTER_LABELS[key]}>
              <Box
                component="button"
                type="button"
                aria-pressed={active}
                aria-label={`${FILTER_LABELS[key]}: ${count}`}
                data-testid={`sessions-filter-${key}`}
                onClick={() => setFilter(active ? null : key)}
                sx={(theme) => ({
                  font: 'inherit',
                  fontSize: '0.71875rem',
                  display: 'inline-flex',
                  alignItems: 'center',
                  gap: 0.625,
                  whiteSpace: 'nowrap',
                  cursor: 'pointer',
                  borderRadius: '12px',
                  px: 1,
                  py: 0.125,
                  border: `1px solid ${active ? theme.palette.text.secondary : theme.palette.divider}`,
                  bgcolor: active ? theme.palette.action.selected : 'transparent',
                  color: theme.palette.text.primary,
                  fontVariantNumeric: 'tabular-nums',
                  '&:focus-visible': {
                    outline: `2px solid ${theme.palette.primary.main}`,
                    outlineOffset: 1,
                  },
                })}
              >
                <Box component="span" aria-hidden sx={{ color, display: 'inline-flex' }}>
                  <StateGlyph state={key} />
                </Box>
                {count}
              </Box>
            </Tooltip>
          );
        })}
      </Stack>

      <Box sx={{ flex: 1, minHeight: 0, overflowY: 'auto' }}>
        {external?.consent === 'unset' && <ExternalConsentBanner />}
        <Stack spacing={0.25} sx={{ px: 0.75, pb: 0.5 }}>
          {visibleRows.map((row, index) => (
            <Fragment key={row.key}>
            {index === dividerAt && (
              <Typography
                component="div"
                data-testid="sessions-closed-divider"
                sx={{ fontSize: '0.6875rem', color: 'text.secondary', borderTop: 1, borderColor: 'divider', px: 1, pt: 0.75, pb: 0.25 }}
              >
                {closedDividerLabel(scope, workspaces)}
              </Typography>
            )}
            <SessionRow
              testId={row.testId}
              label={row.label}
              harness={row.harness}
              state={row.state}
              note={row.external ? 'externa' : scopeNameOf(row.live, scope, workspaces)}
              estimated={row.external?.precision === 'estimated'}
              startingUp={isStartingUp(row)}
              attention={row.live?.attention ?? row.external?.attention}
              pendingReviews={row.live?.pendingReviews?.length ?? 0}
              onOpenReview={row.live?.pendingReviews?.length ? () => openReview(row.live!.sessionId) : undefined}
              time={rowTime(row, now)}
              details={rowDetails(row, now)}
              actions={actionsOf(row)}
              selected={row.live !== null && row.live.sessionId === focusedSessionId}
              onOpen={() => void handleOpen(row)}
            />
            {inlineAnswerEnabled && !row.closing && row.live?.permissionRequest && row.live.harness === 'claude' && (
              <InlinePermission session={row.live} onOpenSession={() => void handleOpen(row)} />
            )}
            </Fragment>
          ))}

          {/*
          Three skeletons occupying exactly the height the real rows will take,
          so nothing shifts when the page arrives. They do not pulse: this
          panel is read dozens of times a day and motion here becomes a tic.
        */}
          {(history.isFetchingNextPage || history.isLoading) &&
            [0, 1, 2].map((i) => (
              <Box
                key={`skeleton-${i}`}
                data-testid="session-row-skeleton"
                sx={{ height: 34 }}
              />
            ))}

          <Box ref={sentinelRef} data-testid="sessions-scroll-sentinel" sx={{ height: 1 }} />
        </Stack>
      </Box>

      <ContainerFooter testId="sessions-footer">
        <Typography component="span" sx={{ fontSize: 'inherit', color: 'inherit' }}>
          <Box
            component="span"
            data-testid="sessions-total"
            sx={(theme) => ({
              fontFamily: theme.ogs.fonts.mono,
              fontWeight: 500,
              color: 'text.primary',
              fontVariantNumeric: 'tabular-nums',
            })}
          >
            {footerStats.data ? formatCostUsd(footerStats.data.totalCostUsd) : '—'}
          </Box>{' '}
          estimado
          {footerStats.data && footerStats.data.unpricedCount > 0
            ? `, ${footerStats.data.unpricedCount} sem preço`
            : ''}
        </Typography>
        {onSeeAll && footerStats.data && (
          <FooterLink testId="sessions-see-all" onClick={onSeeAll}>
            {footerStats.data.sessionCount === 1
              ? 'Ver a sessão'
              : `Ver as ${footerStats.data.sessionCount} sessões`}
          </FooterLink>
        )}
      </ContainerFooter>
      <Toast toast={toast} durationMs={UNDO_WINDOW_MS} onDismiss={() => setToast(null)} />
    </Box>
  );
}
