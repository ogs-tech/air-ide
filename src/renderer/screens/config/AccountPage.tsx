import { Box, Stack } from '@mui/material';
import { AccountBlock } from './account/AccountBlock.js';
import { ChannelsBlock } from './account/ChannelsBlock.js';
import { ProfilesBlock } from './account/ProfilesBlock.js';

/** Config › Contas — the one account, the channels it will own, and the browser profiles. */
export function AccountPage(): React.ReactElement {
  return (
    <Box data-testid="config-page-account" sx={{ p: 3, maxWidth: 760, mx: 'auto' }}>
      <Stack spacing={2}>
        <AccountBlock />
        <ChannelsBlock />
        <ProfilesBlock />
      </Stack>
    </Box>
  );
}
