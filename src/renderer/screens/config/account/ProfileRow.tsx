import { useState } from 'react';
import { Box, Button, Chip, Stack, TextField, Typography } from '@mui/material';
import { ChevronDown, ChevronRight } from 'lucide-react';
import { Icon } from '../../../components/ds/Icon.js';
import { Toast } from '../../../components/Toast.js';
import { callIpc } from '../../../lib/ipc.js';
import { pruneBrowserTabs } from '../../../lib/browser-tabs-store.js';
import { DEFAULT_PROFILE_ID, profileColor, type Profile } from '../../../../shared/account.js';
import { useProfiles } from '../../../hooks/use-profiles.js';
import { SavedSitesList } from './SavedSitesList.js';
import { useUndoableSites } from './use-undoable-sites.js';

const errorText = (e: unknown): string => (e instanceof Error ? e.message : String(e));

export function ProfileRow({ profile }: { profile: Profile }): React.ReactElement {
  const { profiles, newTabProfileId, rename, remove, setNewTabDefault } = useProfiles();
  const sites = useUndoableSites(profile.id);
  const [expanded, setExpanded] = useState(false);
  const [renaming, setRenaming] = useState<string | null>(null);
  const [confirmTabs, setConfirmTabs] = useState<number | null>(null);
  const [error, setError] = useState<string | null>(null);
  const isDefault = profile.id === DEFAULT_PROFILE_ID;
  const forNewTabs = profile.id === newTabProfileId;

  const attempt = async (action: () => Promise<unknown>): Promise<boolean> => {
    setError(null);
    try {
      await action();
      return true;
    } catch (e) {
      setError(errorText(e));
      return false;
    }
  };

  const commitRename = async (): Promise<void> => {
    if (renaming === null) return;
    if (await attempt(() => rename(profile.id, renaming))) setRenaming(null);
  };
  const askDelete = async (): Promise<void> => {
    await attempt(async () => setConfirmTabs(await callIpc<number>('profile.countTabs', { id: profile.id })));
  };
  const confirmDelete = async (): Promise<void> => {
    if (await attempt(() => remove(profile.id))) {
      setConfirmTabs(null);
      await pruneBrowserTabs().catch(() => {});
    }
  };

  return (
    <Box data-testid={`profile-row-${profile.id}`} sx={{ py: 1, borderTop: 1, borderColor: 'divider' }}>
      <Stack direction="row" spacing={1.5} sx={{ alignItems: 'center' }}>
        <Box sx={{ width: 10, height: 10, borderRadius: '50%', bgcolor: profileColor(profiles, profile.id), flexShrink: 0 }} />
        {renaming === null ? (
          <Typography sx={{ flex: 1, minWidth: 0 }} noWrap title={profile.name}>{profile.name}</Typography>
        ) : (
          <TextField
            size="small"
            autoFocus
            data-testid={`profile-rename-input-${profile.id}`}
            value={renaming}
            onChange={(e) => setRenaming(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter') void commitRename();
              if (e.key === 'Escape') setRenaming(null);
            }}
            sx={{ flex: 1 }}
          />
        )}
        {forNewTabs && <Chip size="small" color="info" variant="outlined" label="novas abas" />}
        <Button
          size="small"
          data-testid={`profile-sites-toggle-${profile.id}`}
          aria-expanded={expanded}
          onClick={() => {
            // Sites change while this page stays open (a login in a tab): look again whenever the list is opened.
            if (!expanded) sites.refresh();
            setExpanded((v) => !v);
          }}
          endIcon={<Icon glyph={expanded ? ChevronDown : ChevronRight} size={14} />}
        >
          {sites.sites.length}
        </Button>
        {!forNewTabs && (
          <Button size="small" data-testid={`profile-use-for-new-${profile.id}`} onClick={() => void attempt(() => setNewTabDefault(profile.id))}>
            Usar em novas abas
          </Button>
        )}
        {!isDefault && (
          <>
            <Button size="small" data-testid={`profile-rename-${profile.id}`} onClick={() => setRenaming(profile.name)}>Renomear</Button>
            <Button size="small" color="error" data-testid={`profile-delete-${profile.id}`} onClick={() => void askDelete()}>Excluir</Button>
          </>
        )}
      </Stack>
      {confirmTabs !== null && (
        <Stack direction="row" spacing={1} sx={{ pl: 3, pt: 0.5, alignItems: 'center' }}>
          <Typography variant="body2" color="error">
            {confirmTabs === 0
              ? 'Apaga os sites salvos deste perfil.'
              : `Fecha ${confirmTabs} ${confirmTabs === 1 ? 'aba aberta' : 'abas abertas'} e apaga os sites salvos deste perfil.`}
          </Typography>
          <Button size="small" color="error" variant="contained" data-testid={`profile-delete-confirm-${profile.id}`} onClick={() => void confirmDelete()}>
            Excluir
          </Button>
          <Button size="small" onClick={() => setConfirmTabs(null)}>Cancelar</Button>
        </Stack>
      )}
      {error !== null && <Typography variant="caption" color="error" sx={{ pl: 3 }}>{error}</Typography>}
      {expanded && (
        <SavedSitesList profileId={profile.id} sites={sites.sites} onRemove={sites.removeSite} onClearAll={sites.clearAll} />
      )}
      <Toast toast={sites.toast} onDismiss={sites.dismissToast} durationMs={5000} />
    </Box>
  );
}
