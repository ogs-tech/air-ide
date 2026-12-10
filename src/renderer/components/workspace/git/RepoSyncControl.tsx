import { Box, IconButton, Tooltip } from '@mui/material';
import type { SxProps, Theme } from '@mui/material';
import { CircleAlert, RefreshCw } from 'lucide-react';
import { Icon } from '../../ds/Icon.js';
import { syncActionFor, type GitStatus } from '../../../../shared/git.js';
import { SYNC_GLYPHS, syncLabelFor } from './GitSyncButton.js';
import { useGitActions } from './use-git-actions.js';

/** Put on the PARENT row: the sync control stays hidden until the row is hovered or holds focus. */
export const revealOnHover: SxProps<Theme> = {
  '&:hover .repo-sync, &:focus-within .repo-sync': { opacity: 1 },
};

/** Compact per-repo sync button (the action follows the repo state), for rows that already show ↑↓. */
export function RepoSyncControl({ folder, status }: { folder: string | undefined; status: GitStatus | undefined }): React.ReactElement | null {
  const actions = useGitActions(folder);
  if (!status?.isRepo) return null;
  const { head } = status;
  if (head.name === null || head.oid === null) return null;
  // `syncActionFor` answers 'none' mid-rebase; the button stays, disabled, so the row doesn't lose its action.
  const action = syncActionFor({ ...status, state: 'clean' });
  if (action === 'none') return null;

  const inProgress = status.state !== 'clean';
  const label = syncLabelFor(action, head);
  const tooltip = inProgress ? `Operação em andamento (${status.state}) — resolva antes de sincronizar.` : label;
  const stop = (e: React.SyntheticEvent): void => e.stopPropagation();

  return (
    <Box component="span" onClick={stop} onKeyDown={stop} sx={{ display: 'inline-flex', alignItems: 'center', flexShrink: 0 }}>
      {actions.error && (
        <Tooltip title={actions.error.message}>
          <Box component="span" data-testid="repo-sync-error" sx={{ display: 'inline-flex', color: 'warning.main' }}>
            <Icon glyph={CircleAlert} size={13} />
          </Box>
        </Tooltip>
      )}
      <Box component="span" className="repo-sync" sx={{ opacity: 0, '&:focus-within': { opacity: 1 }, display: 'inline-flex' }}>
        <Tooltip title={tooltip}>
          <span>
            <IconButton
              size="small"
              data-testid="repo-sync"
              aria-label={label}
              disabled={actions.busy || inProgress}
              onClick={() => actions.sync()}
              sx={{ p: 0.25 }}
            >
              <Icon glyph={actions.syncing ? RefreshCw : SYNC_GLYPHS[action]} size={13} />
            </IconButton>
          </span>
        </Tooltip>
      </Box>
    </Box>
  );
}
