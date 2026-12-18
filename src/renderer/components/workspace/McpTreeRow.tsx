import { callIpc } from '../../lib/ipc.js';
import { useState } from 'react';
import { Typography } from '@mui/material';
import { KeyRound } from 'lucide-react';
import { mcpTabId } from '../../lib/customization-identity.js';
import { CustomizationRow } from './CustomizationRow.js';
import { RowLabel, RowSignal } from './RowBadgeSlot.js';
import { customizationMenu, toRowActions } from './customization-menu.js';
import { useRequestDelete } from '../../hooks/use-undoable-delete.js';
import type { RowContextMenuAction } from './RowContextMenu.js';
import { Toast, type ToastMessage } from '../Toast.js';
import { useImportDetected } from '../../hooks/use-detected.js';
import { useDeleteMcp } from '../../hooks/use-mcp-mutations.js';
import { useSetEntityEnabled } from '../../hooks/use-set-entity-enabled.js';
import { IpcCallError } from '../../lib/ipc.js';
import { openMcpPage } from '../../lib/workspace-area-store.js';
import { needsAuth, type McpServer } from '../../../shared/mcp.js';
import type { TreeItem } from '../../lib/customization-tree.js';
import { entityUrn, isAppSource } from '../../../shared/entity.js';
import { AGENT_PLUGIN_NAME } from '../../../shared/ide-bridge.js';

/** The app's server exists only inside a session, so it has no page of its own. */
const APP_SERVER_HINT = 'Ferramentas do editor, disponíveis dentro das sessões';

const MCP_SCOPE_LABEL: Record<McpServer['scope'], string> = {
  global: 'usuário',
  'project-local': 'projeto (local)',
  'project-shared': 'projeto',
  plugin: 'plugin',
  detected: 'detectado',
};

const QUIET_SX = { flexShrink: 0, fontSize: '0.75rem', color: 'text.secondary' } as const;

function errorMessage(err: unknown): string {
  return err instanceof IpcCallError ? err.message : String(err);
}

interface McpTreeRowProps {
  item: TreeItem;
  /** Another listed server has the same name: say where this one is configured. */
  showScope?: boolean;
  depth?: number;
}

/**
 * One MCP server: a click opens its page (`McpPage`), where sign-in and editing happen. Its one signal is a channel mark
 * with a badge (sign-in pending reads as an error there); the menu leads with what resolves it — Conectar (to the same
 * page) or Importar — then toggle/delete for the user's own.
 */
export function McpTreeRow({ item, showScope = false, depth = 1 }: McpTreeRowProps): React.ReactElement | null {
  const del = useDeleteMcp();
  const requestDelete = useRequestDelete();
  const setEnabled = useSetEntityEnabled();
  const importer = useImportDetected();
  const [toast, setToast] = useState<ToastMessage | null>(null);
  if (item.entity.kind !== 'mcp') return null;
  const server = item.entity.value;
  const fromApp = server.source.kind === 'plugin' && isAppSource(server.source);
  const onMutationError = (err: unknown): void => setToast({ variant: 'error', message: errorMessage(err) });
  const detectedId = server.source.kind === 'detected' && server.source.importable === true ? server.source.detectedId : undefined;
  // The imported server's page opens, found by name in the list as it is after the import.
  const importAndOpen = async (id: string): Promise<void> => {
    await importer.mutateAsync({ id, kind: 'mcp' });
    const imported = (await callIpc<McpServer[]>('mcp.list', {}))?.find((s) => s.name === server.name && s.source.kind === 'workspace');
    if (imported) openMcpPage(imported);
  };
  const runImport = detectedId !== undefined ? (): void => void importAndOpen(detectedId).catch(onMutationError) : undefined;

  const own = server.source.kind === 'workspace';
  const toggle = (): void => setEnabled.mutate({ urn: entityUrn('mcp', server.name), enabled: !server.enabled }, { onError: onMutationError });
  const lifecycle = toRowActions(
    customizationMenu({
      entity: { kind: 'mcp', name: server.name, scopes: ['personal'] },
      enabled: server.enabled,
      readOnly: server.source.kind === 'plugin' ? 'plugin' : false,
      detected: server.source.kind === 'detected',
      canInstallOver: false,
      hasUndo: false,
      newAction: false,
    }),
    {
      ...(runImport !== undefined ? { import: runImport } : {}),
      ...(own
        ? {
            toggle,
            delete: () => requestDelete({ key: mcpTabId(server.id), message: `"${server.name}" excluído`, commit: () => del.mutateAsync({ id: server.id }) }),
          }
        : {}),
    },
  );
  // A detected server is the channel's until imported: it signs in once it is the app's.
  const authPending = server.source.kind !== 'detected' && needsAuth(server);
  const actions = (): RowContextMenuAction[] => [
    ...(authPending ? [{ key: 'authenticate', label: 'Conectar', glyph: KeyRound, emphasis: true, onSelect: () => openMcpPage(server) }] : []),
    ...lifecycle.map((a, i) => (authPending && i === 0 ? { ...a, separatorBefore: true } : a)),
  ];

  return (
    <>
      <CustomizationRow
        item={item}
        depth={depth}
        label={<RowLabel item={item} />}
        description={fromApp ? APP_SERVER_HINT : undefined}
        menu={actions}
        {...(fromApp ? {} : { onOpen: () => openMcpPage(server) })}
        {...(own ? { onActivate: toggle } : {})}
        badge={
          <>
            {showScope && (
              <Typography component="span" data-testid={`tree-mcp-scope-${server.id}`} noWrap sx={QUIET_SX}>
                {MCP_SCOPE_LABEL[server.scope]}
              </Typography>
            )}
            <RowSignal item={item} usage={{ kind: 'mcp', name: fromApp ? `plugin_${AGENT_PLUGIN_NAME}_${server.name}` : server.name }} {...(authPending ? { authChannel: 'claude' as const } : {})} />
          </>
        }
      />
      <Toast toast={toast} onDismiss={() => setToast(null)} />
    </>
  );
}
