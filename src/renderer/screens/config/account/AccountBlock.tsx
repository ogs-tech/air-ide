import { useState } from 'react';
import { Box, Button, Stack, TextField, Typography } from '@mui/material';
import { useAccount } from '../../../hooks/use-account.js';
import { AccountInitials } from '../../../components/shell/AccountAvatar.js';
import { ACCOUNT_COLORS, ACCOUNT_NAME_MAX } from '../../../../shared/account.js';
import { AccountSection } from './AccountSection.js';

/** Conta: avatar with initials, name and optional e-mail, edited in place. */
export function AccountBlock(): React.ReactElement {
  const { account, update } = useAccount();
  const [editing, setEditing] = useState(false);
  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [color, setColor] = useState<string>(ACCOUNT_COLORS[0] as string);
  const [error, setError] = useState<string | null>(null);

  if (!account) return <AccountSection title="Conta"><Typography color="text.secondary">Carregando…</Typography></AccountSection>;

  const startEdit = (): void => {
    setName(account.name);
    setEmail(account.email ?? '');
    setColor(account.color);
    setError(null);
    setEditing(true);
  };
  const save = async (): Promise<void> => {
    try {
      await update({ name, email: email.trim() === '' ? null : email.trim(), color });
      setEditing(false);
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    }
  };

  return (
    <AccountSection title="Conta" testId="account-block">
      <Stack direction="row" spacing={2} sx={{ mt: 1.5, alignItems: 'center' }}>
        <AccountInitials name={editing ? name : account.name} color={editing ? color : account.color} size={48} />
        {editing ? (
          <Stack spacing={1.5} sx={{ flex: 1 }}>
            <TextField
              size="small"
              label="Nome"
              data-testid="account-name-input"
              value={name}
              onChange={(e) => setName(e.target.value)}
              slotProps={{ htmlInput: { maxLength: ACCOUNT_NAME_MAX } }}
            />
            <TextField size="small" label="E-mail (opcional)" data-testid="account-email-input" value={email} onChange={(e) => setEmail(e.target.value)} />
            <Stack direction="row" spacing={1} role="radiogroup" aria-label="Cor do avatar">
              {ACCOUNT_COLORS.map((c, n) => (
                <Box
                  key={c}
                  component="button"
                  type="button"
                  role="radio"
                  aria-checked={c === color}
                  aria-label={`Cor ${n + 1}`}
                  data-testid={`account-color-${n}`}
                  onClick={() => setColor(c)}
                  sx={{ width: 22, height: 22, borderRadius: '50%', bgcolor: c, cursor: 'pointer', border: c === color ? '2px solid' : '2px solid transparent', borderColor: c === color ? 'text.primary' : 'transparent' }}
                />
              ))}
            </Stack>
            {error !== null && <Typography variant="caption" color="error">{error}</Typography>}
            <Stack direction="row" spacing={1}>
              <Button size="small" variant="contained" onClick={() => void save()}>Salvar</Button>
              <Button size="small" onClick={() => setEditing(false)}>Cancelar</Button>
            </Stack>
          </Stack>
        ) : (
          <>
            <Box sx={{ flex: 1, minWidth: 0 }}>
              <Typography sx={{ fontWeight: 600 }}>{account.name === '' ? 'Sem nome' : account.name}</Typography>
              {account.email !== undefined && <Typography variant="body2" color="text.secondary">{account.email}</Typography>}
            </Box>
            <Button size="small" onClick={startEdit}>Editar</Button>
          </>
        )}
      </Stack>
    </AccountSection>
  );
}
