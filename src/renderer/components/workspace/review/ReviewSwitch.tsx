import { FormControlLabel, Switch, Tooltip, Typography } from '@mui/material';
import { useQueryClient } from '@tanstack/react-query';
import type { ChannelId } from '../../../../shared/channel.js';
import { sessionsQueryKey } from '../../../hooks/use-sessions.js';
import { callIpc } from '../../../lib/ipc.js';

interface ReviewSwitchProps {
  sessionId: string;
  harness: ChannelId;
  /** `undefined` = this session has no review. */
  reviewEnabled: boolean | undefined;
}

/** The per-session switch in the status line: on, off, or honestly unavailable. */
export function ReviewSwitch({ sessionId, harness, reviewEnabled }: ReviewSwitchProps): React.ReactElement | null {
  const queryClient = useQueryClient();
  // LM Studio takes no plugin at all, so there is nothing to explain.
  if (harness === 'lmstudio') return null;
  if (reviewEnabled === undefined) {
    return (
      <Tooltip title="Atualize a CLI para revisar edições">
        <Typography component="span" data-testid="review-unavailable" sx={{ fontSize: '0.75rem', color: 'text.secondary', flex: 'none' }}>
          Revisão indisponível
        </Typography>
      </Tooltip>
    );
  }
  const toggle = (enabled: boolean): void => {
    void callIpc('session.setReviewEnabled', { sessionId, enabled })
      .catch((err: unknown) => console.warn('Could not switch edit review', err))
      .finally(() => void queryClient.invalidateQueries({ queryKey: sessionsQueryKey }));
  };
  return (
    <FormControlLabel
      data-testid="review-switch"
      labelPlacement="start"
      sx={{ m: 0, gap: 0.5, flex: 'none' }}
      label={<Typography component="span" sx={{ fontSize: '0.75rem' }}>Revisar edições</Typography>}
      control={<Switch size="small" color="success" checked={reviewEnabled} onChange={(event) => toggle(event.target.checked)} />}
    />
  );
}
