import { useState } from 'react';
import { Box, Button } from '@mui/material';
import { CommitPopover } from './CommitPopover.js';
import type { GitActions } from './use-git-actions.js';

interface CommitBarProps {
  stagedCount: number;
  actions: Pick<GitActions, 'busy' | 'commit' | 'generateCommitMessage'>;
}

/** The Git view's pinned primary button: opens the commit popover; disabled until something is staged. */
export function CommitBar({ stagedCount, actions }: CommitBarProps): React.ReactElement {
  const [anchor, setAnchor] = useState<HTMLElement | null>(null);
  const disabled = actions.busy || stagedCount === 0;
  return (
    <Box sx={{ flexShrink: 0, p: 1, borderTop: 1, borderColor: 'divider' }}>
      <Button fullWidth variant="contained" size="small" disabled={disabled} data-testid="git-commit-open" onClick={(e) => setAnchor(e.currentTarget)} sx={{ textTransform: 'none' }}>
        {`Commit (${stagedCount})`}
      </Button>
      <CommitPopover
        anchorEl={anchor}
        placement="above"
        stagedCount={stagedCount}
        busy={actions.busy}
        onClose={() => setAnchor(null)}
        onCommit={actions.commit}
        onGenerate={actions.generateCommitMessage}
      />
    </Box>
  );
}
