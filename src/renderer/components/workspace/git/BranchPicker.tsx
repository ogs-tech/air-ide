import { useRef, useState } from 'react';
import { Alert, Box, Button, CircularProgress, InputBase, Popover, Typography } from '@mui/material';
import { Check, Cloud, GitBranch as BranchGlyph, Plus } from 'lucide-react';
import { Icon } from '../../ds/Icon.js';
import { Toast, type ToastMessage } from '../../Toast.js';
import { useGitBranches } from '../../../hooks/use-git.js';
import type { GitBranch, GitBranchHead } from '../../../../shared/git.js';
import { toReport, type ErrorReport, type GitActions } from './use-git-actions.js';
import { canCreateFrom, filterBranches, relativeTime, switchTarget } from './branch-picker-model.js';

interface BranchPickerProps {
  anchorEl: HTMLElement | null;
  open: boolean;
  onClose: () => void;
  head: GitBranchHead;
  /** The repository this picker acts on; omitted = the primary folder. */
  folder?: string;
  /** Shown in the title when the workspace has several repositories. */
  folderLabel?: string;
  actions: GitActions;
}

/**
 * VS Code-style branch quick-pick: search, switch, create from the search text
 * and free a branch held by another worktree. Never forces — a refusal from
 * git is shown as is. Keep it mounted while closed: the undo toast lives here.
 */
export function BranchPicker({
  anchorEl,
  open,
  onClose,
  head,
  folder,
  folderLabel,
  actions,
}: BranchPickerProps): React.ReactElement {
  const [query, setQuery] = useState('');
  const [pendingWorktree, setPendingWorktree] = useState<GitBranch | null>(null);
  const [error, setError] = useState<ErrorReport | null>(null);
  const [toast, setToast] = useState<ToastMessage | null>(null);
  /** Worktrees already removed in this attempt, so a retry only re-runs the switch. */
  const removed = useRef(new Set<string>());
  const branchesQuery = useGitBranches({ ...(folder !== undefined ? { folder } : {}), enabled: open });
  const branches = branchesQuery.data?.branches ?? [];
  const current = branches.find((b) => b.current)?.name ?? head.name;
  const { local, remote } = filterBranches(branches, query);
  const creatable = canCreateFrom(query, branches);
  const busy = actions.busy;

  const reset = (): void => {
    setQuery('');
    setPendingWorktree(null);
    setError(null);
    removed.current.clear();
  };
  const close = (): void => {
    onClose();
    reset();
  };

  /** Runs one picker action; git's refusal stays in the popover instead of the page alert. */
  const attempt = async (task: () => Promise<void>): Promise<void> => {
    setError(null);
    try {
      await task();
    } catch (err) {
      actions.clearError();
      setError(toReport(err));
    }
  };

  const undoTo = (previous: string | null, target: string, message: string): void => {
    const canUndo = previous !== null && previous !== target;
    setToast({
      variant: 'success',
      message,
      ...(canUndo
        ? {
            action: {
              label: `Voltar para ${previous}`,
              onClick: () => {
                setToast(null);
                void actions.switchBranch(previous).catch(() => undefined);
              },
            },
          }
        : {}),
    });
  };

  const switchTo = (target: string): Promise<void> =>
    attempt(async () => {
      const { previous } = await actions.switchBranch(target);
      close();
      undoTo(previous, target, `Trocou para ${target}`);
    });

  const pick = (branch: GitBranch): void => {
    if (busy || branch.current) {
      if (branch.current) close();
      return;
    }
    if (branch.worktree !== undefined) {
      setError(null);
      setPendingWorktree(branch);
      return;
    }
    void switchTo(switchTarget(branch));
  };

  const create = (): Promise<void> =>
    attempt(async () => {
      const name = query.trim();
      await actions.createBranch(name);
      close();
      undoTo(head.name, name, `Criou e trocou para ${name}`);
    });

  const confirmWorktree = (): Promise<void> =>
    attempt(async () => {
      const target = pendingWorktree;
      if (target?.worktree === undefined) return;
      if (!removed.current.has(target.worktree)) {
        await actions.removeWorktree(target.worktree);
        removed.current.add(target.worktree);
      }
      const { previous } = await actions.switchBranch(target.name);
      close();
      undoTo(previous, target.name, `Trocou para ${target.name}`);
    });

  const onSearchKey = (event: React.KeyboardEvent): void => {
    if (event.key !== 'Enter') return;
    event.preventDefault();
    const first = local[0] ?? remote[0];
    if (first !== undefined) pick(first);
    else if (creatable && !busy) void create();
  };

  return (
    <>
      <Popover
        open={open}
        anchorEl={anchorEl}
        onClose={close}
        anchorOrigin={{ vertical: 'bottom', horizontal: 'left' }}
        slotProps={{ paper: { sx: { width: 340, maxWidth: '92vw' } } }}
      >
        <Box data-testid="branch-picker" sx={{ display: 'flex', flexDirection: 'column', maxHeight: 420 }}>
          <Typography variant="caption" color="text.secondary" sx={{ px: 1.5, pt: 1 }}>
            {folderLabel !== undefined ? `Trocar de branch · ${folderLabel}` : 'Trocar de branch'}
          </Typography>
          <InputBase
            autoFocus
            data-testid="branch-search"
            placeholder="Buscar ou criar branch…"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            onKeyDown={onSearchKey}
            sx={{ mx: 1.5, my: 0.75, px: 1, py: 0.25, fontSize: '0.8rem', border: 1, borderColor: 'divider', borderRadius: 1 }}
          />
          {error && (
            <Alert
              severity="error"
              data-testid="branch-error"
              sx={{ mx: 1.5, mb: 0.75, '& .MuiAlert-message': { minWidth: 0, wordBreak: 'break-word' } }}
              action={
                pendingWorktree ? (
                  <Button color="inherit" size="small" onClick={() => void confirmWorktree()}>
                    Tentar de novo
                  </Button>
                ) : undefined
              }
            >
              {error.stderr ?? error.message}
            </Alert>
          )}
          {pendingWorktree?.worktree !== undefined && (
            <Box data-testid="branch-worktree-notice" sx={{ mx: 1.5, mb: 1, p: 1, border: 1, borderColor: 'warning.main', borderRadius: 1 }}>
              <Typography variant="body2" sx={{ fontSize: '0.78rem', wordBreak: 'break-all' }}>
                <b>{pendingWorktree.name}</b> está aberta em {pendingWorktree.worktree}. Para trocar para ela, essa
                worktree precisa ser removida (a branch e os commits ficam).
              </Typography>
              <Box sx={{ display: 'flex', gap: 1, mt: 0.75 }}>
                <Button size="small" color="warning" variant="contained" disabled={busy} onClick={() => void confirmWorktree()}>
                  Remover worktree e trocar
                </Button>
                <Button size="small" color="inherit" disabled={busy} onClick={() => { setPendingWorktree(null); setError(null); }}>
                  Cancelar
                </Button>
              </Box>
            </Box>
          )}
          <Box sx={{ overflowY: 'auto', pb: 0.5, opacity: busy ? 0.6 : 1, pointerEvents: busy ? 'none' : 'auto' }}>
            {branchesQuery.isLoading && (
              <Box sx={{ display: 'flex', justifyContent: 'center', p: 1.5 }}>
                <CircularProgress size={16} />
              </Box>
            )}
            <Section title="Locais" rows={local} onPick={pick} />
            <Section title="Remotas" rows={remote} onPick={pick} />
            {creatable && (
              <Row testId="branch-create" onClick={() => void create()} disabled={busy}>
                <Icon glyph={Plus} size={14} />
                <Typography variant="body2" sx={{ fontSize: '0.8rem', minWidth: 0 }} noWrap>
                  Criar <b>{query.trim()}</b>
                  {current !== null ? ` a partir de ${current}` : ''}
                </Typography>
              </Row>
            )}
            {!branchesQuery.isLoading && local.length === 0 && remote.length === 0 && !creatable && (
              <Typography variant="caption" color="text.secondary" sx={{ px: 1.5, py: 1, display: 'block' }}>
                Nenhuma branch
              </Typography>
            )}
          </Box>
        </Box>
      </Popover>
      <Toast toast={toast} onDismiss={() => setToast(null)} durationMs={8000} />
    </>
  );
}

function Section({ title, rows, onPick }: { title: string; rows: GitBranch[]; onPick: (b: GitBranch) => void }): React.ReactElement | null {
  if (rows.length === 0) return null;
  return (
    <Box>
      <Typography variant="overline" color="text.secondary" sx={{ px: 1.5, fontSize: '0.62rem', lineHeight: 2 }}>
        {title}
      </Typography>
      {rows.map((b) => (
        <Row key={`${b.kind}:${b.name}`} testId={`branch-row-${b.name}`} current={b.current} onClick={() => onPick(b)}>
          <Icon glyph={b.current ? Check : b.kind === 'remote' ? Cloud : BranchGlyph} size={14} />
          <Box sx={{ minWidth: 0, flex: 1 }}>
            <Typography variant="body2" noWrap sx={{ fontSize: '0.8rem', fontWeight: b.current ? 600 : 400 }}>
              {b.name}
            </Typography>
            <Typography variant="caption" color="text.secondary" noWrap sx={{ display: 'block', fontSize: '0.68rem' }}>
              {b.worktree ?? b.subject}
            </Typography>
          </Box>
          {b.worktree !== undefined && (
            <Typography component="span" sx={{ fontSize: '0.62rem', px: 0.75, borderRadius: 1, bgcolor: 'warning.main', color: 'warning.contrastText' }}>
              worktree
            </Typography>
          )}
          <Typography variant="caption" color="text.secondary" sx={{ fontSize: '0.66rem', flexShrink: 0 }}>
            {relativeTime(b.committedAt)}
          </Typography>
        </Row>
      ))}
    </Box>
  );
}

function Row({
  children,
  testId,
  onClick,
  current = false,
  disabled = false,
}: {
  children: React.ReactNode;
  testId: string;
  onClick: () => void;
  current?: boolean;
  disabled?: boolean;
}): React.ReactElement {
  return (
    <Box
      component="button"
      type="button"
      data-testid={testId}
      aria-current={current ? 'true' : undefined}
      disabled={disabled}
      onClick={onClick}
      sx={(theme) => ({
        display: 'flex',
        alignItems: 'center',
        gap: 1,
        width: '100%',
        px: 1.5,
        py: 0.5,
        border: 0,
        borderLeft: 2,
        borderLeftStyle: 'solid',
        borderLeftColor: current ? 'secondary.main' : 'transparent',
        bgcolor: 'transparent',
        color: 'text.primary',
        font: 'inherit',
        textAlign: 'left',
        cursor: 'pointer',
        '&:hover, &:focus-visible': { bgcolor: theme.palette.action.hover },
      })}
    >
      {children}
    </Box>
  );
}
