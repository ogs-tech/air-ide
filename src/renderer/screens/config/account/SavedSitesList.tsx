import { Box, Button, Stack, Typography } from '@mui/material';
import type { SavedSite } from '../../../hooks/use-profiles.js';

/** Expanded "Sites salvos" of one profile: address and cookie count, Remover each and Remover todos. */
export function SavedSitesList({
  profileId,
  sites,
  onRemove,
  onClearAll,
}: {
  profileId: string;
  sites: readonly SavedSite[];
  onRemove: (site: string) => void;
  onClearAll: () => void;
}): React.ReactElement {
  return (
    <Box sx={{ pl: 3, pb: 1 }}>
      {sites.length === 0 ? (
        <Typography variant="body2" color="text.secondary">Nenhum site salvo neste perfil.</Typography>
      ) : (
        <Stack spacing={0.5}>
          {sites.map((s) => (
            <Stack key={s.site} direction="row" data-testid={`saved-site-${s.site}`} spacing={2} sx={{ alignItems: 'center' }}>
              <Typography sx={{ flex: 1, fontFamily: 'monospace', fontSize: '0.8125rem' }}>{s.site}</Typography>
              <Typography variant="caption" color="text.secondary" aria-label={`${s.cookieCount} cookies`}>
                {s.cookieCount}
              </Typography>
              <Button size="small" data-testid={`saved-site-remove-${s.site}`} onClick={() => onRemove(s.site)}>
                Remover
              </Button>
            </Stack>
          ))}
          <Box>
            <Button size="small" color="error" data-testid={`saved-sites-clear-${profileId}`} onClick={onClearAll}>
              Remover todos
            </Button>
          </Box>
        </Stack>
      )}
    </Box>
  );
}
