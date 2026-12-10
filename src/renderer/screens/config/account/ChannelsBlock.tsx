import { Chip, Stack, Typography } from '@mui/material';
import { CHANNELS } from '../../../../shared/channel.js';
import { AccountSection } from './AccountSection.js';

const SOON = ['claude', 'cursor'] as const;

/** Canais conectados: the account will own each AI tool's login; for now only announced. */
export function ChannelsBlock(): React.ReactElement {
  return (
    <AccountSection title="Canais conectados" testId="channels-block">
      <Stack spacing={1} sx={{ mt: 1.5 }}>
        {SOON.map((id) => (
          <Stack key={id} direction="row" sx={{ alignItems: 'center', justifyContent: 'space-between' }}>
            <Typography>{CHANNELS[id].displayName}</Typography>
            <Chip size="small" variant="outlined" label="em breve" />
          </Stack>
        ))}
      </Stack>
      <Typography variant="body2" color="text.secondary" sx={{ mt: 1.5 }}>
        O login de cada ferramenta de IA vale para a conta inteira.
      </Typography>
    </AccountSection>
  );
}
