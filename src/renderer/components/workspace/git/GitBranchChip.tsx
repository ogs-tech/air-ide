import { Box, Chip, CircularProgress, Tooltip } from '@mui/material';
import { ChevronDown, GitBranch } from 'lucide-react';
import { Icon } from '../../ds/Icon.js';
import type { GitBranchHead, GitRepoState } from '../../../../shared/git.js';

/** Why the branch cannot be changed right now, or `undefined` when it can. */
export function branchDisabledReason(state: GitRepoState, head: GitBranchHead): string | undefined {
  if (state !== 'clean') return 'Operação em andamento — conclua ou aborte antes de trocar de branch';
  if (head.oid === null) return 'Faça o primeiro commit para criar branches';
  return undefined;
}

interface GitBranchChipProps {
  head: GitBranchHead;
  /** Opens the branch picker anchored to the chip; the chip is plain text without it. */
  onClick?: (anchor: HTMLElement) => void;
  disabledReason?: string | undefined;
  /** A switch is running: the label becomes "Trocando…". */
  switching?: boolean;
}

/** Branch name (or detached HEAD), "sem commits" on an unborn branch, and ↑ahead ↓behind; a button that opens the picker. */
export function GitBranchChip({ head, onClick, disabledReason, switching = false }: GitBranchChipProps): React.ReactElement {
  const name = head.name ?? (head.oid ? `HEAD destacado (${head.oid.slice(0, 7)})` : 'HEAD destacado');
  const parts = [switching ? 'Trocando…' : name];
  if (head.oid === null) parts.push('sem commits');
  if (head.ahead > 0 || head.behind > 0) parts.push(`↑${head.ahead} ↓${head.behind}`);
  const disabled = disabledReason !== undefined;
  const interactive = onClick !== undefined;
  const chip = (
    <Chip
      size="small"
      variant="outlined"
      data-testid="git-head"
      icon={switching ? <CircularProgress size={11} /> : <Icon glyph={GitBranch} size={12} />}
      label={
        <>
          {parts.join(' · ')}
          {interactive && <Icon glyph={ChevronDown} size={11} style={{ marginLeft: 2, verticalAlign: 'middle' }} />}
        </>
      }
      {...(interactive
        ? {
            clickable: true,
            'aria-haspopup': 'dialog' as const,
            disabled,
            onClick: (e: React.MouseEvent<HTMLElement>) => onClick(e.currentTarget),
          }
        : {})}
      sx={{ maxWidth: '100%', height: 22, fontSize: '0.7rem', '& .MuiChip-label': { px: 0.75 } }}
    />
  );
  if (!disabled) return chip;
  // A disabled control swallows hover: the tooltip rides on a wrapper.
  return (
    <Tooltip title={disabledReason}>
      <Box component="span" sx={{ display: 'inline-flex', maxWidth: '100%' }}>
        {chip}
      </Box>
    </Tooltip>
  );
}
