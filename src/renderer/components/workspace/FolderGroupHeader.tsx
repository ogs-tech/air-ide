import { Box, Typography } from '@mui/material';
import { GitBranch } from 'lucide-react';
import { Icon } from '../ds/Icon.js';

/** Header above a multi-folder tree: names the group and states the branch most of its repos share, so rows only show divergent ones. */
export function FolderGroupHeader({ branch }: { branch?: string | undefined }): React.ReactElement {
  return (
    <Box data-testid="folder-group-header" sx={{ display: 'flex', alignItems: 'center', gap: 0.5, px: 1.5, py: 0.5, minWidth: 0 }}>
      <Typography component="span" noWrap sx={{ fontSize: '0.7rem', color: 'text.secondary' }}>
        Pastas do workspace
      </Typography>
      {branch !== undefined && (
        <Typography component="span" noWrap sx={{ display: 'inline-flex', alignItems: 'center', gap: 0.25, fontSize: '0.7rem', color: 'text.secondary', minWidth: 0 }}>
          <span aria-hidden>·</span>
          <Icon glyph={GitBranch} size={11} />
          {branch}
        </Typography>
      )}
    </Box>
  );
}
