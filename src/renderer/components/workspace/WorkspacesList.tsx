import { useState } from 'react';
import { Box, InputBase, List, Typography } from '@mui/material';
import { Folder, FolderInput, FolderPlus, FolderSearch, Search, Settings2, TriangleAlert } from 'lucide-react';
import { Icon } from '../ds/Icon.js';
import { SectionAction, SectionHeader } from '../ds/ContainerChrome.js';
import { TreeRow } from '../ds/TreeRow.js';
import { SessionStatusBadge } from '../SessionStatusBadge.js';
import { Toast, type ToastMessage } from '../Toast.js';
import { RowContextMenu, useRowContextMenu, type RowContextMenuAction } from './RowContextMenu.js';
import { RowMenuButton } from './RowMenuButton.js';
import { recentWorkspaces, useContextNavigation } from '../../hooks/use-context-navigation.js';
import { useWorkspaces } from '../../hooks/use-workspaces.js';
import { openWorkspaceManage } from '../../lib/workspace-area-store.js';
import { relativeTime } from '../../lib/relative-time.js';
import { callIpc } from '../../lib/ipc.js';
import type { WorkspaceListing } from '../../../shared/workspace.js';

/**
 * Início's panel body: every workspace, newest first, with search. Managing one
 * happens in its tab, reached from the row's menu. The app's destinations
 * (Starter Pack, Marketplaces, Diagnóstico) live only in the rail.
 */
export function WorkspacesList(): React.ReactElement {
  const { data: workspaces } = useWorkspaces();
  const { switchTo, openFolder } = useContextNavigation();
  const [toast, setToast] = useState<ToastMessage | null>(null);
  const [query, setQuery] = useState('');
  const menu = useRowContextMenu<WorkspaceListing>();
  const all = workspaces ?? [];
  const needle = query.trim().toLowerCase();
  const ordered = recentWorkspaces(all, null, all.length) as WorkspaceListing[];
  const rows = ordered.filter((w) => w.name.toLowerCase().includes(needle) || w.rootPath.toLowerCase().includes(needle));
  const fail = (err: unknown): void => setToast({ variant: 'error', message: err instanceof Error ? err.message : String(err) });

  const target = menu.state?.target;
  const actions: RowContextMenuAction[] = target
    ? [
        { key: 'open', label: 'Abrir', glyph: FolderInput, onSelect: () => void switchTo(target.id).catch(fail) },
        { key: 'manage', label: 'Gerenciar', glyph: Settings2, onSelect: () => openWorkspaceManage(target.id) },
        {
          key: 'reveal',
          label: 'Revelar no Finder',
          glyph: FolderSearch,
          onSelect: () => void callIpc('openWith.revealWorkspace', { id: target.id }).catch(fail),
        },
      ]
    : [];

  return (
    <Box data-testid="workspaces-list" sx={{ display: 'flex', flexDirection: 'column', flex: 1, minHeight: 0, pt: 0.5 }}>
      <SectionHeader
        title="Workspaces"
        level="view"
        testId="workspaces-header"
        actions={<SectionAction label="Abrir pasta…" testId="workspaces-new" glyph={FolderPlus} onClick={() => void openFolder().catch(fail)} />}
      />
      <Box
        sx={(theme) => ({
          display: 'flex', alignItems: 'center', gap: 0.5, mx: 1.5, mb: 0.75, px: 0.75, flexShrink: 0,
          border: `1px solid ${theme.palette.divider}`, borderRadius: `${theme.ogs.radius.xs}px`,
        })}
      >
        <Icon glyph={Search} size={13} />
        <InputBase
          fullWidth
          placeholder="Buscar…"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          inputProps={{ 'aria-label': 'Buscar workspaces', 'data-testid': 'workspaces-search' }}
          sx={{ fontSize: '0.8rem', py: 0.25 }}
        />
      </Box>
      <Box sx={{ flex: 1, minHeight: 0, overflowY: 'auto' }}>
        <List disablePadding>
          {rows.map((w) => {
            const missing = (w.missingFolders ?? []).length > 0;
            return (
              <TreeRow
                key={w.id}
                testId={`workspace-list-row-${w.id}`}
                pl={1.5}
                glyph={missing ? TriangleAlert : Folder}
                primary={w.name}
                onClick={() => switchTo(w.id).catch(fail)}
                onContextMenu={(e) => menu.openMenu(e, w)}
                badge={
                  <>
                    {/* The ⋯ takes the time's place under the pointer or keyboard focus. */}
                    <Box
                      component="span"
                      sx={{
                        ml: 'auto',
                        position: 'relative',
                        display: 'inline-flex',
                        justifyContent: 'flex-end',
                        alignItems: 'center',
                        minWidth: 24,
                        flexShrink: 0,
                        '& .row-menu': { position: 'absolute', right: 0, opacity: 0 },
                        '.MuiListItemButton-root:hover &, .MuiListItemButton-root:focus-within &': {
                          '& .row-time': { visibility: 'hidden' },
                          '& .row-menu': { opacity: 1 },
                        },
                      }}
                    >
                      <Typography
                        component="span"
                        className="row-time"
                        data-testid={`workspace-list-time-${w.id}`}
                        sx={{ fontSize: '0.7rem', color: missing ? 'warning.main' : 'text.disabled', whiteSpace: 'nowrap' }}
                      >
                        {missing ? 'não encontrada' : relativeTime(w.lastOpenedAt)}
                      </Typography>
                      <Box component="span" className="row-menu">
                        <RowMenuButton testId={`workspace-row-menu-${w.id}`} label={`Ações de ${w.name}`} onOpen={(e) => menu.openMenu(e, w)} />
                      </Box>
                    </Box>
                    <SessionStatusBadge anchor={{ kind: 'workspace', workspaceId: w.id }} />
                  </>
                }
              />
            );
          })}
        </List>
        {needle !== '' && rows.length === 0 && (
          <Typography variant="caption" color="text.secondary" data-testid="workspaces-empty" sx={{ display: 'block', px: 1.5, py: 0.75 }}>
            Nenhum workspace encontrado
          </Typography>
        )}
      </Box>
      <RowContextMenu state={menu.state} onClose={menu.closeMenu} actions={actions} />
      <Toast toast={toast} onDismiss={() => setToast(null)} />
    </Box>
  );
}
