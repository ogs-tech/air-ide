import { Box, Tooltip } from '@mui/material';
import { useAccount } from '../../hooks/use-account.js';
import { openConfig } from '../../lib/workspace-area-store.js';
import { accountInitials } from '../../../shared/account.js';

/** Initials on the account's colour. Used big in Config › Contas and small at the bottom of the rail. */
export function AccountInitials({ name, color, size = 28 }: { name: string; color: string; size?: number }): React.ReactElement {
  return (
    <Box
      data-testid="account-avatar"
      sx={{
        width: size,
        height: size,
        borderRadius: '50%',
        bgcolor: color,
        color: '#fff',
        display: 'inline-flex',
        alignItems: 'center',
        justifyContent: 'center',
        fontSize: size * 0.4,
        fontWeight: 600,
        letterSpacing: 0.5,
        flexShrink: 0,
        userSelect: 'none',
      }}
    >
      {accountInitials({ name, color })}
    </Box>
  );
}

/** Bottom of the left rail; opens Config › Contas. */
export function AccountAvatar(): React.ReactElement | null {
  const { account } = useAccount();
  if (!account) return null;
  return (
    <Tooltip title={account.name === '' ? 'Conta' : `Conta · ${account.name}`} placement="right">
      <Box
        component="button"
        type="button"
        data-testid="rail-account-avatar"
        aria-label="Abrir Contas"
        onClick={() => openConfig('account')}
        sx={{ border: 'none', bgcolor: 'transparent', p: 0, cursor: 'pointer', display: 'inline-flex', borderRadius: '50%' }}
      >
        <AccountInitials name={account.name} color={account.color} size={24} />
      </Box>
    </Tooltip>
  );
}
