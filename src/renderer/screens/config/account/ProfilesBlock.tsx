import { useState } from 'react';
import { Button, Stack, TextField, Typography } from '@mui/material';
import { useProfiles } from '../../../hooks/use-profiles.js';
import { AccountSection } from './AccountSection.js';
import { ProfileRow } from './ProfileRow.js';

/** Perfis do navegador: create, rename, delete, pick the one new tabs start with, and see/remove each one's saved sites. */
export function ProfilesBlock(): React.ReactElement {
  const { profiles, create } = useProfiles();
  const [naming, setNaming] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const submit = async (): Promise<void> => {
    if (naming === null) return;
    setError(null);
    try {
      await create(naming);
      setNaming(null);
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    }
  };

  return (
    <AccountSection title="Perfis do navegador" testId="profiles-block">
      <Typography variant="body2" color="text.secondary" sx={{ mt: 0.5, mb: 1.5 }}>
        Cada aba do navegador usa um perfil. Em “Sites salvos” está o que cada site guardou no perfil — pode ou não ser um login.
      </Typography>
      {profiles.map((p) => (
        <ProfileRow key={p.id} profile={p} />
      ))}
      <Stack direction="row" spacing={1} sx={{ mt: 1.5, alignItems: 'center' }}>
        {naming === null ? (
          <Button size="small" data-testid="profile-new" onClick={() => setNaming('')}>+ Novo perfil</Button>
        ) : (
          <TextField
            size="small"
            autoFocus
            label="Nome do perfil"
            data-testid="profile-new-input"
            value={naming}
            onChange={(e) => setNaming(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter') void submit();
              if (e.key === 'Escape') setNaming(null);
            }}
          />
        )}
      </Stack>
      {error !== null && <Typography variant="caption" color="error">{error}</Typography>}
    </AccountSection>
  );
}
