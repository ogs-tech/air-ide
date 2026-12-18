import { Box, Button, Typography } from '@mui/material';
import { Sparkles } from 'lucide-react';
import { ChannelSyncDots } from '../../ds/ChannelSyncDots.js';

interface PageFooterProps {
  /** The saved item: shows its state per channel. Omitted on a draft. */
  sync?: { urn: string; entityEnabled: boolean } | undefined;
  status: string;
  /** The page's `✦`: the instructions skill on this file. With unsaved text it saves first. Omitted where it does not apply. */
  ai?: { label: 'Editar com IA' | 'Salvar e editar com IA'; disabled: boolean; onClick: () => void } | undefined;
  /** Omitted when the page is read-only. */
  action?: { label: string; disabled: boolean; onClick: () => void } | undefined;
}

export function PageFooter({ sync, status, ai, action }: PageFooterProps): React.ReactElement {
  return (
    <Box sx={{ display: 'flex', alignItems: 'center', gap: 1.5, px: 2, py: 1, borderTop: 1, borderColor: 'divider', flexShrink: 0, flexWrap: 'wrap' }}>
      {sync && <ChannelSyncDots urn={sync.urn} entityEnabled={sync.entityEnabled} />}
      <Box sx={{ flex: 1 }} />
      <Typography variant="caption" color="text.secondary" data-testid="page-status" role="status">
        {status}
      </Typography>
      {ai && (
        <Button variant="outlined" size="small" startIcon={<Sparkles size={14} />} disabled={ai.disabled} onClick={ai.onClick}>
          {ai.label}
        </Button>
      )}
      {action && (
        <Button variant="contained" size="small" disabled={action.disabled} onClick={action.onClick}>
          {action.label}
        </Button>
      )}
    </Box>
  );
}
