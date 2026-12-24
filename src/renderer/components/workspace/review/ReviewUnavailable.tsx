import { Tooltip, Typography } from '@mui/material';
import type { ChannelId } from '../../../../shared/channel.js';

interface ReviewUnavailableProps {
  harness: ChannelId;
  reviewAvailable: boolean;
}

/** Status-line warning for a session whose CLI cannot take the review hook; with the hook there is nothing to say. */
export function ReviewUnavailable({ harness, reviewAvailable }: ReviewUnavailableProps): React.ReactElement | null {
  // LM Studio takes no plugin at all, so there is nothing to explain.
  if (harness === 'lmstudio' || reviewAvailable) return null;
  return (
    <Tooltip title="Atualize a CLI para revisar edições">
      <Typography component="span" data-testid="review-unavailable" sx={{ fontSize: '0.75rem', color: 'text.secondary', flex: 'none' }}>
        Revisão indisponível
      </Typography>
    </Tooltip>
  );
}
