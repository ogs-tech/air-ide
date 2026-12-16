import { useRef, useState } from 'react';
import { Box, Button, Stack, Typography } from '@mui/material';
import { CHANNELS } from '../../../../shared/channel.js';
import type { ReviewDecision, ReviewDetail } from '../../../../shared/review.js';
import { useReview } from '../../../hooks/use-review.js';
import { useSessionSnapshot } from '../../../hooks/use-sessions.js';
import { callIpc } from '../../../lib/ipc.js';
import { DiffBody } from '../git/DiffView.js';

interface ReviewTabProps {
  reviewId: string;
  visible: boolean;
  /** Whether an editor tab holds unsaved changes to the reviewed file. */
  unsaved: (file: Pick<ReviewDetail, 'path' | 'workspacePath'>) => boolean;
  onAnswered: () => void;
}

/** One proposed edit: what would change, and the two answers. Nothing is written until Aceitar. */
export function ReviewTab({ reviewId, visible, unsaved, onAnswered }: ReviewTabProps): React.ReactElement {
  const query = useReview(reviewId, visible);
  const detail = query.data;
  const session = useSessionSnapshot(detail?.sessionId ?? null);
  const [sending, setSending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  // State lags a double click; the ref does not.
  const inFlight = useRef(false);

  if (!detail) {
    return (
      <Typography data-testid="review-loading" variant="body2" color="text.secondary" sx={{ p: 3 }}>
        {query.isError ? `Não foi possível carregar a revisão: ${query.error.message}` : 'Carregando diff…'}
      </Typography>
    );
  }

  const answer = async (decision: ReviewDecision): Promise<void> => {
    if (inFlight.current) return;
    inFlight.current = true;
    setSending(true);
    setError(null);
    try {
      await callIpc('review.answer', { reviewId, decision });
      // Stays disabled: the tab closes once the session list catches up.
      onAnswered();
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
      inFlight.current = false;
      setSending(false);
      void query.refetch();
    }
  };

  const queue = session?.pendingReviews ?? [];
  const position = queue.findIndex((review) => review.id === reviewId) + 1;

  return (
    <Box data-testid="review-tab" sx={{ display: 'flex', flexDirection: 'column', height: '100%' }}>
      <Stack
        direction="row"
        spacing={1.5}
        data-testid="review-header"
        sx={{ alignItems: 'center', flex: 'none', px: 1.5, py: 0.75, borderBottom: 1, borderColor: 'divider' }}
      >
        <Typography noWrap sx={(theme) => ({ fontFamily: theme.ogs.fonts.mono, fontSize: '0.75rem', minWidth: 0 })}>
          {detail.workspacePath ?? detail.path}
        </Typography>
        {session && (
          <Typography noWrap variant="caption" color="text.secondary" sx={{ minWidth: 0 }}>
            {`${session.label} · ${CHANNELS[session.harness].displayName}`}
          </Typography>
        )}
        <Box sx={{ ml: 'auto !important', display: 'flex', alignItems: 'center', gap: 1, flex: 'none' }}>
          {queue.length > 1 && position > 0 && (
            <Typography variant="caption" color="text.secondary">{`${position} de ${queue.length}`}</Typography>
          )}
          <Button size="small" variant="outlined" color="inherit" disabled={sending} onClick={() => void answer('reject')}>
            Recusar
          </Button>
          {!detail.stale && (
            <Button size="small" variant="contained" disabled={sending} onClick={() => void answer('accept')}>
              Aceitar
            </Button>
          )}
        </Box>
      </Stack>
      {detail.stale ? (
        <Warning testId="review-stale">O arquivo mudou no disco depois desta proposta. Recuse e peça de novo.</Warning>
      ) : (
        unsaved(detail) && (
          <Warning testId="review-unsaved">
            Há alterações não salvas neste arquivo. Aceitar grava por cima do disco, não do que está no editor.
          </Warning>
        )
      )}
      {error !== null && (
        <Warning testId="review-error" tone="error">
          Não foi possível responder: {error}
        </Warning>
      )}
      <Box sx={{ flex: 1, minHeight: 0, overflow: 'auto' }}>
        {detail.diff.kind === 'text' && detail.diff.hunks.length === 0 ? (
          <Typography data-testid="review-empty-file" variant="body2" color="text.secondary" sx={{ p: 3 }}>
            Cria um arquivo vazio.
          </Typography>
        ) : (
          <DiffBody diff={detail.diff} />
        )}
      </Box>
    </Box>
  );
}

function Warning({ testId, tone = 'warning', children }: { testId: string; tone?: 'warning' | 'error'; children: React.ReactNode }): React.ReactElement {
  return (
    <Typography
      data-testid={testId}
      role="alert"
      variant="body2"
      sx={(theme) => ({
        flex: 'none',
        px: 1.5,
        py: 0.5,
        fontSize: '0.75rem',
        borderBottom: 1,
        borderColor: 'divider',
        boxShadow: `inset 3px 0 0 ${theme.palette[tone].main}`,
      })}
    >
      {children}
    </Typography>
  );
}
