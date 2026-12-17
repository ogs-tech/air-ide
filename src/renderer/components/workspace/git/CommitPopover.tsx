import { Popover } from '@mui/material';
import { CommitBox } from './CommitBox.js';
import type { CommitDraft } from '../../../../shared/session.js';

interface CommitPopoverProps {
  anchorEl: HTMLElement | null;
  /** Which side of the anchor the popover opens on; `above` for a button pinned to the bottom. */
  placement?: 'above' | 'below';
  stagedCount: number;
  hasChanges: boolean;
  busy: boolean;
  onClose: () => void;
  /** Resolves on success (the popover then closes), rejects on failure (it stays open with the message). */
  onCommit: (message: string, amend: boolean) => Promise<void>;
  /** The popover stays open: the draft's progress shows in it. */
  onCommitWithAi?: () => void;
  draft?: CommitDraft;
  onOpenDraft?: () => void;
}

export function CommitPopover({ anchorEl, placement = 'below', stagedCount, hasChanges, busy, onClose, onCommit, onCommitWithAi, draft, onOpenDraft }: CommitPopoverProps): React.ReactElement {
  return (
    <Popover
      open={anchorEl !== null}
      anchorEl={anchorEl}
      onClose={onClose}
      anchorOrigin={{ vertical: placement === 'above' ? 'top' : 'bottom', horizontal: 'left' }}
      transformOrigin={{ vertical: placement === 'above' ? 'bottom' : 'top', horizontal: 'left' }}
      slotProps={{ paper: { sx: { width: 340 } } }}
    >
      <CommitBox
        stagedCount={stagedCount}
        hasChanges={hasChanges}
        busy={busy}
        {...(onCommitWithAi ? { onCommitWithAi } : {})}
        {...(draft ? { draft } : {})}
        {...(onOpenDraft
          ? {
              onOpenDraft: () => {
                onClose();
                onOpenDraft();
              },
            }
          : {})}
        onCommit={(message, amend) =>
          onCommit(message, amend).then(() => {
            onClose();
          })
        }
      />
    </Popover>
  );
}
