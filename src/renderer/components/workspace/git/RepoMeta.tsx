import { Box, Typography } from '@mui/material';
import { GitBranch } from 'lucide-react';
import { Icon } from '../../ds/Icon.js';
import type { GitBranchHead, GitStatus } from '../../../../shared/git.js';

/** The changes pill — the only coloured element of a folder row. */
export function ChangesPill({ count, testId }: { count: number; testId?: string }): React.ReactElement {
  return (
    <Box
      component="span"
      {...(testId ? { 'data-testid': testId } : {})}
      sx={(theme) => ({
        flexShrink: 0,
        px: 0.75,
        borderRadius: `${theme.ogs.radius.sm}px`,
        fontSize: '0.65rem',
        fontWeight: 600,
        lineHeight: '16px',
        fontFamily: theme.ogs.fonts.mono,
        color: 'warning.main',
        bgcolor: 'action.hover',
      })}
    >
      M {count}
    </Box>
  );
}

/** `↑a ↓b` — only when the branch diverges from its upstream. */
export function AheadBehind({ head }: { head: GitBranchHead }): React.ReactElement | null {
  if (head.ahead === 0 && head.behind === 0) return null;
  return (
    <Typography
      component="span"
      data-testid="repo-ahead-behind"
      sx={(theme) => ({ flexShrink: 0, fontSize: '0.65rem', fontFamily: theme.ogs.fonts.mono, color: 'info.main' })}
    >
      ↑{head.ahead} ↓{head.behind}
    </Typography>
  );
}

/**
 * `⎇ branch` and, when dirty, the changes pill — a folder's git state on one row. Nothing outside a repository,
 * and nothing at all when the branch is hidden and there is no ahead/behind or change to show.
 */
export function RepoMeta({
  status,
  testId,
  showBranch = true,
  onBranchClick,
}: {
  status: GitStatus | undefined;
  testId?: string;
  showBranch?: boolean;
  /** Makes the branch label a button (e.g. to open the branch picker); the click never reaches the row. */
  onBranchClick?: (anchor: HTMLElement) => void;
}): React.ReactElement | null {
  if (!status?.isRepo) return null;
  const branch = status.head.name ?? 'HEAD';
  const diverges = status.head.ahead !== 0 || status.head.behind !== 0;
  if (!showBranch && !diverges && status.files.length === 0) return null;
  return (
    <Box component="span" {...(testId ? { 'data-testid': testId } : {})} sx={{ display: 'inline-flex', alignItems: 'center', gap: 0.75, minWidth: 0, ml: 'auto' }}>
      {showBranch && (
        // The cap is what gives the folder name priority: the row's name cell shrinks only after the capped meta has taken its share.
        <Typography component="span" noWrap sx={{ display: 'inline-flex', alignItems: 'center', gap: 0.25, fontSize: '0.7rem', color: 'text.secondary', minWidth: 0, maxWidth: 110 }}>
          <Icon glyph={GitBranch} size={11} />
          <Box
            component={onBranchClick ? 'button' : 'span'}
            {...(onBranchClick
              ? {
                  type: 'button',
                  'data-testid': 'repo-branch',
                  'aria-haspopup': 'dialog',
                  title: 'Trocar de branch',
                  onClick: (e: React.MouseEvent<HTMLElement>) => {
                    e.stopPropagation();
                    onBranchClick(e.currentTarget);
                  },
                  // Enter/Space on the button must not also toggle the row header.
                  onKeyDown: (e: React.KeyboardEvent) => e.stopPropagation(),
                }
              : {})}
            sx={{
              overflow: 'hidden',
              textOverflow: 'ellipsis',
              whiteSpace: 'nowrap',
              minWidth: 0,
              ...(onBranchClick
                ? { p: 0, border: 0, bgcolor: 'transparent', color: 'inherit', font: 'inherit', cursor: 'pointer', '&:hover': { textDecoration: 'underline' } }
                : {}),
            }}
          >
            {branch}
          </Box>
        </Typography>
      )}
      <AheadBehind head={status.head} />
      {status.files.length > 0 && <ChangesPill count={status.files.length} />}
    </Box>
  );
}
