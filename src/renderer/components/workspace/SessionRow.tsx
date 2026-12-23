import { Box, Typography, alpha, keyframes } from '@mui/material';
import type { ChannelId } from '../../../shared/channel.js';
import { ChannelStateMark } from '../ChannelStateMark.js';
import { ReviewRowEntry } from './review/ReviewRowEntry.js';
import { RowContextMenu, useRowContextMenu, type RowContextMenuAction } from './RowContextMenu.js';
import { RowMenuButton } from './RowMenuButton.js';
import type { SessionAttention } from '../../../shared/session.js';
import { attentionKindLabel, FILTER_LABELS, type SessionRowState } from '../../lib/session-attention.js';

const shimmer = keyframes`50% { opacity: 0.45; }`;

export interface SessionRowProps {
  testId: string;
  label: string;
  /** Which channel runs (or ran) the session — drawn as the row's mark. */
  harness: ChannelId;
  /** One of the four attention states; drives the indicator, the left bar and the dimming. */
  state: SessionRowState;
  /** Muted, after the title: the workspace a session of elsewhere runs in, or "externa". */
  note?: string | undefined;
  /** State inferred rather than measured: the indicator gets a dashed border. */
  estimated?: boolean;
  startingUp?: boolean;
  /** This session's tab is the one in front of the Workbench. */
  selected?: boolean;
  /** Why a `needs-input` row is blocked. */
  attention?: SessionAttention | undefined;
  /** Pending edit reviews; with `onOpenReview` the reason pill opens the oldest. */
  pendingReviews?: number;
  onOpenReview?: (() => void) | undefined;
  /** The one item on the right outside Pergunta. */
  time: string;
  /** What the ⋯ menu says about the session, above its actions. */
  details: readonly string[];
  actions: readonly RowContextMenuAction[];
  onOpen: () => void;
}

/**
 * One session in the Control Panel: one line, whose height never changes with the
 * state — mark, title, and either the reason it waits or a time. Everything else
 * is in the ⋯ menu, which takes that item's place on hover or keyboard focus.
 *
 * A real `<button>` rather than a div: arrow keys move, Enter opens, and the
 * focus ring is visible. The ⋯ is its sibling, never its child.
 */
const ROW_NAMES: Record<SessionRowState, string> = FILTER_LABELS;

const INDICATOR_COLORS: Record<
  SessionRowState,
  'warning.main' | 'success.main' | 'info.main' | 'text.secondary'
> = {
  'needs-input': 'warning.main',
  working: 'success.main',
  idle: 'info.main',
  exited: 'text.secondary',
};

export function SessionRow({
  testId,
  label,
  harness,
  state,
  note,
  estimated = false,
  startingUp = false,
  selected = false,
  attention,
  pendingReviews = 0,
  onOpenReview,
  time,
  details,
  actions,
  onOpen,
}: SessionRowProps): React.ReactElement {
  const menu = useRowContextMenu<true>();
  const needsInput = state === 'needs-input';
  const working = state === 'working';
  const review = needsInput && attention?.kind === 'review' && onOpenReview !== undefined;
  const open = menu.state !== null;

  return (
    <Box
      onContextMenu={(e) => menu.openMenu(e, true)}
      sx={{
        position: 'relative',
        // The ⋯ takes the right item's place, so nothing on the line moves. Keyboard focus only: a clicked row
        // keeps focus, and `:focus-within` would leave its time hidden after the pointer left.
        '& .session-row-menu': { opacity: open ? 1 : 0 },
        '&:hover .session-row-menu, &:has(:focus-visible) .session-row-menu': { opacity: 1 },
        '&:hover .session-row-end, &:has(:focus-visible) .session-row-end': { visibility: 'hidden' },
        ...(open ? { '& .session-row-end': { visibility: 'hidden' } } : {}),
      }}
    >
      <Box
        component="button"
        type="button"
        data-testid={testId}
        aria-current={selected ? 'true' : undefined}
        onClick={onOpen}
        sx={(theme) => ({
          position: 'relative',
          display: 'flex',
          alignItems: 'center',
          gap: 1,
          width: '100%',
          height: 34,
          textAlign: 'left',
          border: 0,
          borderRadius: `${theme.ogs.radius.xs}px`,
          // The 3px bar (below) is only for the two states that want attention or
          // show activity; the indicator glyph and its accessible name carry
          // every state for everyone else. Blue lives on the glyph alone.
          borderLeft: '3px solid transparent',
          bgcolor: needsInput
            ? alpha(theme.palette.warning.main, 0.07)
            : selected
              ? theme.palette.action.selected
              : 'transparent',
          '&::before':
            needsInput || working
              ? {
                  content: '""',
                  position: 'absolute',
                  left: -3,
                  top: 0,
                  bottom: 0,
                  width: 3,
                  bgcolor: needsInput ? theme.palette.warning.main : theme.palette.success.main,
                  '@media (prefers-reduced-motion: no-preference)': working
                    ? { animation: `${shimmer} 3s ease-in-out infinite` }
                    : {},
                }
              : undefined,
          opacity: state === 'exited' ? 0.72 : 1,
          cursor: 'pointer',
          px: 1.25,
          py: 0,
          font: 'inherit',
          '&:hover': { bgcolor: theme.palette.action.hover },
          '&:focus-visible': {
            outline: `2px solid ${theme.palette.primary.main}`,
            outlineOffset: -2,
          },
        })}
      >
        <Box
          component="span"
          role="img"
          aria-label={ROW_NAMES[state]}
          data-testid={`${testId}-indicator`}
          data-state={state}
          sx={{ width: 18, flexShrink: 0, display: 'flex', justifyContent: 'center', color: INDICATOR_COLORS[state] }}
        >
          <ChannelStateMark channel={harness} state={state} size={14} estimated={estimated} breathing={startingUp} />
        </Box>
        <Typography component="span" noWrap sx={{ fontSize: '0.8125rem', minWidth: 0, color: 'text.primary' }}>
          {label}
        </Typography>
        {note && (
          <Typography
            component="span"
            noWrap
            data-testid={`${testId}-note`}
            sx={{ fontSize: '0.6875rem', color: 'text.secondary', maxWidth: '40%', flexShrink: 0 }}
          >
            {note}
          </Typography>
        )}
        <Box component="span" sx={{ flexGrow: 1 }} />
        {review ? (
          // Stays beside the ⋯ (26px kept free for it): clicking it opens the diff.
          <Box component="span" sx={{ display: 'inline-flex', flexShrink: 0, mr: '26px' }}>
            <ReviewRowEntry
              testId={`${testId}-review`}
              label={attentionKindLabel(attention)}
              pending={pendingReviews}
              onOpen={onOpenReview}
            />
          </Box>
        ) : (
          <Box
            component="span"
            className="session-row-end"
            sx={{ display: 'inline-flex', justifyContent: 'flex-end', minWidth: 22, flexShrink: 0 }}
          >
            {needsInput ? (
              <Box
                component="span"
                data-testid={`${testId}-reason`}
                sx={(theme) => ({
                  bgcolor: alpha(theme.palette.warning.main, 0.15),
                  color: 'warning.main',
                  borderRadius: '9px',
                  px: 0.875,
                  fontSize: '0.625rem',
                })}
              >
                {attentionKindLabel(attention)}
              </Box>
            ) : (
              time && (
                <Typography
                  component="span"
                  noWrap
                  data-testid={`${testId}-time`}
                  sx={(theme) => ({ fontFamily: theme.ogs.fonts.mono, fontSize: '0.625rem', color: 'text.secondary' })}
                >
                  {time}
                </Typography>
              )
            )}
          </Box>
        )}
      </Box>
      <Box
        className="session-row-menu"
        sx={{ position: 'absolute', right: 8, top: '50%', transform: 'translateY(-50%)', display: 'flex' }}
      >
        <RowMenuButton testId={`row-actions-${testId}-btn`} label={`Ações de ${label}`} onOpen={(e) => menu.openMenu(e, true)} />
      </Box>
      <RowContextMenu state={menu.state} onClose={menu.closeMenu} actions={actions} details={details} />
    </Box>
  );
}
