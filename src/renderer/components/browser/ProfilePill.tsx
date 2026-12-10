import { useState } from 'react';
import { Box, Divider, ListItemText, Menu, MenuItem } from '@mui/material';
import { Check, ChevronDown } from 'lucide-react';
import { Icon } from '../ds/Icon.js';
import { useProfiles } from '../../hooks/use-profiles.js';
import { openConfig } from '../../lib/workspace-area-store.js';
import { profileColor } from '../../../shared/account.js';

const Dot = ({ color }: { color: string }): React.ReactElement => (
  <Box sx={{ width: 8, height: 8, borderRadius: '50%', bgcolor: color, flexShrink: 0 }} />
);

/** The tab's profile in the address bar; opens the profile list and "Gerenciar perfis…". */
export function ProfilePill({ profileId, onSelect }: { profileId: string; onSelect: (profileId: string) => void }): React.ReactElement {
  const { profiles } = useProfiles();
  const [anchor, setAnchor] = useState<HTMLElement | null>(null);
  const current = profiles.find((p) => p.id === profileId);
  const close = (): void => setAnchor(null);

  return (
    <>
      <Box
        component="button"
        type="button"
        data-testid="browser-profile-pill"
        aria-label="Perfil da aba"
        aria-haspopup="menu"
        onClick={(e: React.MouseEvent<HTMLElement>) => setAnchor(e.currentTarget)}
        sx={(theme) => ({
          display: 'inline-flex',
          alignItems: 'center',
          gap: 0.75,
          maxWidth: 160,
          px: 1,
          height: 28,
          flexShrink: 0,
          border: 1,
          borderColor: 'divider',
          borderRadius: `${theme.ogs.radius.sm}px`,
          bgcolor: 'transparent',
          color: 'text.primary',
          fontSize: '0.75rem',
          cursor: 'pointer',
          '&:hover': { bgcolor: 'action.hover' },
        })}
      >
        <Dot color={profileColor(profiles, profileId)} />
        <Box component="span" sx={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
          {current?.name ?? 'Padrão'}
        </Box>
        <Icon glyph={ChevronDown} size={12} />
      </Box>
      <Menu anchorEl={anchor} open={anchor !== null} onClose={close}>
        {profiles.map((p) => (
          <MenuItem
            key={p.id}
            role="menuitemradio"
            aria-checked={p.id === profileId}
            data-testid={`browser-profile-option-${p.id}`}
            onClick={() => {
              close();
              if (p.id !== profileId) onSelect(p.id);
            }}
            sx={{ gap: 1, minWidth: 180 }}
          >
            <Dot color={profileColor(profiles, p.id)} />
            <ListItemText>{p.name}</ListItemText>
            {p.id === profileId && <Icon glyph={Check} size={14} />}
          </MenuItem>
        ))}
        <Divider />
        <MenuItem
          data-testid="browser-manage-profiles"
          onClick={() => {
            close();
            openConfig('account');
          }}
        >
          Gerenciar perfis…
        </MenuItem>
      </Menu>
    </>
  );
}
