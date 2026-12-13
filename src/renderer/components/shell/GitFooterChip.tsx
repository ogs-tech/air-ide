import { useState } from 'react';
import { Box, Popover, Tooltip, Typography } from '@mui/material';
import { CircleAlert, GitBranch } from 'lucide-react';
import { Icon } from '../ds/Icon.js';
import { AheadBehind, ChangesPill } from '../workspace/git/RepoMeta.js';
import { RepoSyncControl, revealOnHover } from '../workspace/git/RepoSyncControl.js';
import { useFolderRouting } from '../../hooks/use-folder-routing.js';
import { useRepoFocus } from '../../hooks/use-repo-focus.js';
import { useActiveWorkspace } from '../../hooks/use-workspaces.js';
import { dispatchMenuCommand } from '../../lib/menu-commands.js';
import { sortDirtyFirst } from '../../lib/repo-focus.js';
import type { GitStatus } from '../../../shared/git.js';

type RepoStatus = Extract<GitStatus, { isRepo: true }>;

const activate = (run: () => void) => (e: React.KeyboardEvent) => {
  if (e.key !== 'Enter' && e.key !== ' ') return;
  e.preventDefault();
  run();
};

const compactAheadBehind = (head: RepoStatus['head']): string =>
  [head.ahead > 0 ? `↑${head.ahead}` : '', head.behind > 0 ? `↓${head.behind}` : ''].filter(Boolean).join(' ');

/**
 * The footer's git state: the repo in focus (the one pinned in the Git view, else the first dirty one) and, on click,
 * a popover with every repo and its sync button. Same query keys and focus as the Git view, so it adds no requests.
 */
export function GitFooterChip(): React.ReactElement | null {
  const routing = useFolderRouting();
  const { data: workspace } = useActiveWorkspace();
  const [anchor, setAnchor] = useState<HTMLElement | null>(null);
  const { queries, focus, extraDirty, setFocus } = useRepoFocus({ workspaceId: workspace?.id, routing, gitPolling: false });
  const statuses = queries.map((q) => q.data);

  if (routing.folders.length === 0) return null;

  const focusStatus = focus === null ? undefined : statuses[routing.folders.indexOf(focus)];
  if (focus === null || focusStatus?.isRepo !== true) {
    if (queries.some((q) => q.isPending)) return null;
    return (
      <Box component="span" data-testid="status-git-none" sx={{ opacity: 0.6 }}>
        Sem repositório git
      </Box>
    );
  }

  const open = anchor !== null;
  const dirty = focusStatus.files.length > 0;
  const ahead = compactAheadBehind(focusStatus.head);
  const close = (): void => setAnchor(null);
  const openRepo = (folder: string): void => {
    close();
    setFocus(folder);
    dispatchMenuCommand('view-git');
  };

  return (
    <>
      <Box
        component="span"
        role="button"
        tabIndex={0}
        data-testid="status-git"
        aria-haspopup="true"
        aria-expanded={open}
        onClick={(e: React.MouseEvent<HTMLElement>) => setAnchor(e.currentTarget)}
        onKeyDown={(e: React.KeyboardEvent<HTMLElement>) => activate(() => setAnchor(e.currentTarget))(e)}
        sx={{
          display: 'inline-flex',
          alignItems: 'center',
          gap: 0.75,
          cursor: 'pointer',
          borderRadius: 0.5,
          px: 0.5,
          mx: -0.5,
          bgcolor: open ? 'action.hover' : undefined,
          '&:hover': { bgcolor: 'action.hover' },
        }}
      >
        {routing.multi && (
          <Box component="span" data-testid="status-git-repo" sx={{ fontWeight: 600 }}>
            {routing.aliases[focus] ?? focus}
          </Box>
        )}
        <Box component="span" data-testid="status-branch" sx={{ display: 'inline-flex', alignItems: 'center', gap: 0.5 }}>
          <Icon glyph={GitBranch} size={12} />
          {focusStatus.head.name ?? 'HEAD'}
        </Box>
        {ahead !== '' && (
          <Box component="span" data-testid="status-git-ahead" sx={{ color: 'info.main' }}>
            {ahead}
          </Box>
        )}
        {dirty && <Box component="span" data-testid="status-git-dirty" aria-label="Alterações locais" sx={{ color: 'warning.main' }}>●</Box>}
        {extraDirty > 0 && (
          <Box component="span" data-testid="status-git-more">{`+${extraDirty} ${extraDirty === 1 ? 'repo' : 'repos'}`}</Box>
        )}
      </Box>
      <Popover
        open={open}
        anchorEl={anchor}
        onClose={close}
        anchorOrigin={{ vertical: 'top', horizontal: 'left' }}
        transformOrigin={{ vertical: 'bottom', horizontal: 'left' }}
        slotProps={{ paper: { 'data-testid': 'git-popover', sx: { width: 330, py: 0.5 } } as object }}
      >
        <Typography sx={{ px: 1.5, py: 0.75, fontSize: 10, textTransform: 'uppercase', letterSpacing: '0.08em', color: 'text.secondary' }}>
          {`Repositórios · ${routing.folders.length}`}
        </Typography>
        {sortDirtyFirst(routing.folders, statuses).map((folder) => {
          const i = routing.folders.indexOf(folder);
          const status = statuses[i];
          const alias = routing.aliases[folder] ?? folder;
          const failed = queries[i]?.isError === true;
          const repoStatus = status?.isRepo === true ? status : undefined;
          return (
            <Box
              key={folder}
              role="button"
              tabIndex={0}
              data-testid={`git-popover-row-${alias}`}
              onClick={() => openRepo(folder)}
              onKeyDown={activate(() => openRepo(folder))}
              sx={{
                display: 'flex',
                alignItems: 'center',
                gap: 1,
                px: 1.5,
                py: 0.75,
                fontSize: '0.75rem',
                cursor: 'pointer',
                '&:hover': { bgcolor: 'action.hover' },
                ...revealOnHover,
              }}
            >
              <Typography component="span" noWrap sx={{ fontWeight: 600, fontSize: 'inherit', flexShrink: 0, maxWidth: '60%' }} title={folder}>
                {alias}
              </Typography>
              <Box component="span" sx={{ ml: 'auto', display: 'inline-flex', alignItems: 'center', gap: 0.75, minWidth: 0 }}>
                {failed && (
                  <Tooltip title="Não foi possível ler o status deste repositório.">
                    <Box component="span" role="img" aria-label="Erro ao ler o status" data-testid="git-popover-row-error" sx={{ display: 'inline-flex', color: 'warning.main' }}>
                      <Icon glyph={CircleAlert} size={13} />
                    </Box>
                  </Tooltip>
                )}
                {status?.isRepo === false && <Typography component="span" sx={{ fontSize: '0.7rem', color: 'text.secondary' }}>sem git</Typography>}
                {repoStatus && (
                  <>
                    <Typography component="span" noWrap sx={{ display: 'inline-flex', alignItems: 'center', gap: 0.25, minWidth: 0, fontSize: '0.7rem', color: 'text.secondary' }}>
                      <Icon glyph={GitBranch} size={11} />
                      <Box component="span" sx={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap', minWidth: 0 }}>
                        {repoStatus.head.name ?? 'HEAD'}
                      </Box>
                    </Typography>
                    <AheadBehind head={repoStatus.head} />
                    {repoStatus.files.length > 0 && <ChangesPill count={repoStatus.files.length} />}
                    <RepoSyncControl folder={folder} status={repoStatus} />
                  </>
                )}
              </Box>
            </Box>
          );
        })}
        <Box sx={{ borderTop: 1, borderColor: 'divider', mt: 0.5, px: 1.5, pt: 0.75, pb: 0.5, fontSize: '0.65rem', color: 'text.secondary' }}>
          Clique numa linha para focá-la na aba Git · ⟳ faz push/pull/publicar
        </Box>
      </Popover>
    </>
  );
}
