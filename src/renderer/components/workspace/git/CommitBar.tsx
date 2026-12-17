import { useEffect, useRef, useState } from 'react';
import { Box, Button } from '@mui/material';
import { CommitPopover } from './CommitPopover.js';
import type { GitActions } from './use-git-actions.js';
import { useAppSkillChannel } from '../../../hooks/use-run-channels.js';
import { useCommitDraft } from '../../../hooks/use-commit-draft.js';
import { useActiveWorkspace } from '../../../hooks/use-workspaces.js';
import { startAppSkill } from '../../../lib/app-skill-starter.js';
import { onCommitPopoverRequest, openDraftSession } from '../../../lib/commit-draft.js';
import { callIpc } from '../../../lib/ipc.js';

interface CommitBarProps {
  stagedCount: number;
  changedCount: number;
  /** The repo shown, in a multi-folder workspace. */
  folder?: string;
  actions: Pick<GitActions, 'busy' | 'commit'>;
}

const MARKS = { generating: '◌', 'needs-you': '●', ready: '✦' } as const;

/** The Git view's pinned primary button: opens the commit popover; disabled while the repo has no changes. */
export function CommitBar({ stagedCount, changedCount, folder, actions }: CommitBarProps): React.ReactElement {
  const skillChannel = useAppSkillChannel();
  const draft = useCommitDraft(folder);
  const buttonRef = useRef<HTMLButtonElement>(null);
  const [anchor, setAnchor] = useState<HTMLElement | null>(null);
  const disabled = actions.busy || changedCount === 0;
  const { data: workspace } = useActiveWorkspace();
  const cwd = folder ?? workspace?.rootPath;
  useEffect(() => (cwd === undefined ? undefined : onCommitPopoverRequest(cwd, () => setAnchor(buttonRef.current))), [cwd]);

  const dismiss = (): Promise<unknown> => (draft ? callIpc('session.dismissCommitDraft', { sessionId: draft.sessionId }) : Promise.resolve());
  const generate = (): void => {
    void dismiss().then(() => startAppSkill({ name: 'commit', ...(folder !== undefined ? { folder } : {}) }));
  };

  return (
    <Box sx={{ flexShrink: 0, p: 1, borderTop: 1, borderColor: 'divider' }}>
      <Button ref={buttonRef} fullWidth variant="contained" size="small" disabled={disabled} data-testid="git-commit-open" data-draft={draft?.state} onClick={(e) => setAnchor(e.currentTarget)} sx={{ textTransform: 'none' }}>
        {stagedCount > 0 ? `Commit (${stagedCount})` : 'Commit'}
        {draft && <Box component="span" aria-hidden sx={{ ml: 0.75 }}>{MARKS[draft.state]}</Box>}
      </Button>
      <CommitPopover
        anchorEl={anchor}
        placement="above"
        stagedCount={stagedCount}
        hasChanges={changedCount > 0}
        busy={actions.busy}
        onClose={() => setAnchor(null)}
        onCommit={(message, amend) => actions.commit(message, amend).then(() => void dismiss())}
        {...(skillChannel ? { onCommitWithAi: generate } : {})}
        {...(draft ? { draft, onOpenDraft: () => openDraftSession(draft.sessionId) } : {})}
      />
    </Box>
  );
}
