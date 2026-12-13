import { Box, Stack, Typography } from '@mui/material';
import { CHANNELS } from '../../../shared/channel.js';
import { syncRowText, useChannelSyncRows, type ChannelSyncRow } from './ChannelSyncSection.js';
import { StateDot } from './StateDot.js';

/** A neutral dot for a channel that has not reported on the item yet — never a state it has not read. */
function Dot({ status }: { status: ChannelSyncRow['status'] }): React.ReactElement {
  if (status === 'ok') return <StateDot severity="ok" />;
  if (status === 'problem') return <StateDot severity="warning" />;
  return <Box component="span" aria-hidden sx={{ width: 7, height: 7, borderRadius: '50%', flexShrink: 0, bgcolor: 'text.disabled' }} />;
}

/** The compact "Sincronização": one dot per channel the item goes to; silent while loading. */
export function ChannelSyncDots({ urn, entityEnabled }: { urn: string; entityEnabled: boolean }): React.ReactElement | null {
  const rows = useChannelSyncRows(urn, entityEnabled)?.filter((row) => row.status !== 'off' && row.status !== 'run-only');
  if (rows === undefined || rows.length === 0) return null;
  return (
    <Stack direction="row" spacing={1.5} data-testid="channel-dots">
      {rows.map((row) => {
        const label = `${CHANNELS[row.channel].displayName}: ${syncRowText(row)}`;
        return (
          <Stack key={row.channel} direction="row" spacing={0.5} role="img" aria-label={label} title={label} sx={{ alignItems: 'center' }}>
            <Dot status={row.status} />
            <Typography variant="caption" color="text.secondary">
              {CHANNELS[row.channel].displayName}
            </Typography>
          </Stack>
        );
      })}
    </Stack>
  );
}
