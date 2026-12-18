import { Box, Chip, ToggleButton, ToggleButtonGroup, Typography } from '@mui/material';
import type { Scope } from '../../../../shared/entity.js';

const SCOPE_LABEL: Record<Scope, string> = { personal: 'Global', workspace: 'Este workspace' };

interface PathLineProps {
  scope: Scope;
  path: string;
  /** Present while the scope is still a choice (a draft with an open workspace). */
  onScopeChange?: ((scope: Scope) => void) | undefined;
  /** Names where the file comes from when it is not a scope (the app's plugin). */
  origin?: string | undefined;
  readOnly?: boolean | undefined;
}

/** Where the file lives: the scope, then the path. */
export function PathLine({ scope, path, onScopeChange, origin, readOnly }: PathLineProps): React.ReactElement {
  return (
    <Box sx={{ display: 'flex', alignItems: 'center', gap: 1, minWidth: 0 }}>
      {onScopeChange ? (
        <ToggleButtonGroup exclusive size="small" value={scope} onChange={(_, value: Scope | null) => value && onScopeChange(value)}>
          <ToggleButton value="personal">{SCOPE_LABEL.personal}</ToggleButton>
          <ToggleButton value="workspace">{SCOPE_LABEL.workspace}</ToggleButton>
        </ToggleButtonGroup>
      ) : (
        <Chip size="small" variant="outlined" label={origin ?? SCOPE_LABEL[scope]} />
      )}
      {readOnly && (
        <Typography component="span" sx={{ fontSize: '0.75rem', color: 'text.secondary', flexShrink: 0 }}>
          Somente leitura
        </Typography>
      )}
      <Typography
        component="span"
        title={path}
        sx={(theme) => ({ fontFamily: theme.ogs.fonts.mono, fontSize: '0.75rem', color: 'text.secondary', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' })}
      >
        {path}
      </Typography>
    </Box>
  );
}
