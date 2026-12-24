import { ButtonBase, Tooltip, Typography } from '@mui/material';
import { Folder } from 'lucide-react';
import { Icon } from '../ds/Icon.js';
import { useActiveWorkspace } from '../../hooks/use-workspaces.js';
import { workspaceFolders } from '../../../shared/workspace.js';

/**
 * The status bar's workspace control: `📁 <name>`, or `📁 Abrir workspace` at Início. It opens the
 * palette's workspace picker. Going to Início is the header's logo button. The folder paths live
 * only in this button's tooltip.
 */
export function WorkspaceButton({ onClick }: { onClick: () => void }): React.ReactElement {
  const { data: activeWorkspace } = useActiveWorkspace();
  const isHome = activeWorkspace === null;
  const label = isHome ? 'Abrir workspace' : (activeWorkspace?.name ?? '…');
  const paths = activeWorkspace ? workspaceFolders(activeWorkspace).join('\n') : '';

  return (
    <Tooltip placement="top" title={isHome ? label : <span style={{ whiteSpace: 'pre-line' }}>{paths}</span>}>
      <ButtonBase
        data-testid="context-switcher"
        aria-haspopup="dialog"
        aria-label={isHome ? label : `Contexto: ${label}`}
        onClick={onClick}
        sx={{
          gap: 0.5,
          px: 0.75,
          // Sits in the 24px status bar: full bar height is the hit area; the negative margin keeps the label where plain text would be.
          ml: -0.75,
          height: 24,
          color: 'text.primary',
          maxWidth: 240,
          fontSize: '0.6875rem',
          '&:hover': { bgcolor: 'action.hover' },
          '&.Mui-focusVisible': { outline: '2px solid', outlineColor: 'primary.main', outlineOffset: -2 },
        }}
      >
        <Icon glyph={Folder} size={12} />
        <Typography component="span" noWrap sx={{ fontSize: 'inherit', fontWeight: 500 }}>
          {label}
        </Typography>
      </ButtonBase>
    </Tooltip>
  );
}
