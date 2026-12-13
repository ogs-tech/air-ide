import { useState } from 'react';
import { Box, ListItemText, Menu, MenuItem, Tooltip, Typography } from '@mui/material';
import { ChevronDown, CircleAlert, GitBranch } from 'lucide-react';
import type { UseQueryResult } from '@tanstack/react-query';
import { Icon } from '../../ds/Icon.js';
import { ChangesPill } from './RepoMeta.js';
import { sortDirtyFirst } from '../../../lib/repo-focus.js';
import type { FolderRouting } from '../../../hooks/use-folder-routing.js';
import type { GitStatus } from '../../../../shared/git.js';

interface RepoSelectorProps {
  routing: FolderRouting;
  /** One status query per folder, in `routing.folders` order. */
  queries: Array<UseQueryResult<GitStatus>>;
  focus: string;
  extraDirty: number;
  onSelect: (folder: string) => void;
}

/** The Git view's repo picker in a multi-folder workspace: the repo in focus, a hint of other dirty repos, and a menu of every folder. */
export function RepoSelector({ routing, queries, focus, extraDirty, onSelect }: RepoSelectorProps): React.ReactElement {
  const [anchor, setAnchor] = useState<HTMLElement | null>(null);
  const alias = (folder: string): string => routing.aliases[folder] ?? folder;
  const ordered = sortDirtyFirst(routing.folders, queries.map((q) => q.data));
  const otherDirty = `${extraDirty} ${extraDirty === 1 ? 'outro repositório' : 'outros repositórios'} com alterações`;

  return (
    <>
      <Box
        component="button"
        type="button"
        data-testid="git-repo-selector"
        aria-haspopup="menu"
        aria-expanded={anchor !== null}
        aria-label={`Repositório em foco: ${alias(focus)}${extraDirty > 0 ? ` · ${otherDirty}` : ''}`}
        title={focus}
        onClick={(e: React.MouseEvent<HTMLElement>) => setAnchor(e.currentTarget)}
        sx={{
          all: 'unset',
          flexShrink: 1,
          minWidth: 0,
          maxWidth: '45%',
          display: 'inline-flex',
          alignItems: 'center',
          gap: 0.5,
          px: 0.75,
          py: 0.25,
          mr: 0.5,
          borderRadius: 0.5,
          cursor: 'pointer',
          fontSize: '0.8rem',
          fontWeight: 600,
          bgcolor: anchor !== null ? 'action.hover' : undefined,
          '&:hover': { bgcolor: 'action.hover' },
          '&:focus-visible': { outline: 1, outlineColor: 'primary.main' },
        }}
      >
        <Box component="span" data-testid="git-repo-selector-name" sx={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
          {alias(focus)}
        </Box>
        <Icon glyph={ChevronDown} size={12} />
        {extraDirty > 0 && (
          <Box component="span" data-testid="git-repo-selector-more" sx={{ flexShrink: 0, fontWeight: 400, fontSize: '0.7rem', color: 'warning.main' }}>
            {`+${extraDirty}`}
          </Box>
        )}
      </Box>
      <Menu
        anchorEl={anchor}
        open={anchor !== null}
        onClose={() => setAnchor(null)}
        slotProps={{ paper: { 'data-testid': 'git-repo-menu', sx: { minWidth: 240 } } as object }}
      >
        {ordered.map((folder) => {
          const i = routing.folders.indexOf(folder);
          const query = queries[i];
          const status = query?.data;
          return (
            <MenuItem
              key={folder}
              dense
              selected={folder === focus}
              data-testid={`git-repo-option-${alias(folder)}`}
              onClick={() => {
                setAnchor(null);
                onSelect(folder);
              }}
              sx={{ gap: 1 }}
            >
              <ListItemText primary={alias(folder)} slotProps={{ primary: { noWrap: true, title: folder, sx: { fontSize: '0.8rem', fontWeight: 600 } } }} />
              {query?.isError === true && (
                <Tooltip title="Não foi possível ler o status deste repositório.">
                  <Box component="span" role="img" aria-label="Erro ao ler o status" sx={{ display: 'inline-flex', color: 'warning.main' }}>
                    <Icon glyph={CircleAlert} size={13} />
                  </Box>
                </Tooltip>
              )}
              {status?.isRepo === false && <Typography component="span" sx={{ fontSize: '0.7rem', color: 'text.secondary' }}>sem git</Typography>}
              {status?.isRepo === true && (
                <>
                  <Typography component="span" noWrap sx={{ display: 'inline-flex', alignItems: 'center', gap: 0.25, fontSize: '0.7rem', color: 'text.secondary' }}>
                    <Icon glyph={GitBranch} size={11} />
                    {status.head.name ?? 'HEAD'}
                  </Typography>
                  {status.files.length > 0 && <ChangesPill count={status.files.length} />}
                </>
              )}
            </MenuItem>
          );
        })}
      </Menu>
    </>
  );
}
