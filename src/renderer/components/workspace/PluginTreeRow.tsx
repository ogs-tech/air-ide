import { useState } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { Box } from '@mui/material';
import { Info, Power, RefreshCw, ScrollText, Trash2, Upload } from 'lucide-react';
import { itemIdentity, mcpTabId } from '../../lib/customization-identity.js';
import { CustomizationRow } from './CustomizationRow.js';
import type { RowContextMenuAction } from './RowContextMenu.js';
import { GuideTag, RowLabel, RowSignal } from './RowBadgeSlot.js';
import { Toast, type ToastMessage } from '../Toast.js';
import {
  pluginsQueryKey,
  useRemovePlugin,
  useTogglePlugin,
  useUpdatePlugin,
  type PluginScope,
} from '../../hooks/use-plugins.js';
import { IpcCallError } from '../../lib/ipc.js';
import { PublishPluginDialog } from '../../screens/plugins/PublishPluginDialog.js';
import type { TreeItem } from '../../lib/customization-tree.js';
import type { PluginListItemIpc } from '../../../shared/plugin-ipc-types.js';
import { invalidateHealth } from '../../hooks/use-health-report.js';
import { useRequestDelete } from '../../hooks/use-undoable-delete.js';

type PublishState = {
  pluginId: string;
  scope: PluginScope;
  currentVersion?: string;
  hasPublishInfo: boolean;
};

function errorMessage(err: unknown): string {
  return err instanceof IpcCallError ? err.message : String(err);
}

/** Only a plugin imported from a branch can be pulled again; one only Claude installed has no registry entry. */
function canUpdate(plugin: PluginListItemIpc): boolean {
  return (
    plugin.origin === 'imported' &&
    plugin.installedRef?.kind === 'branch' &&
    plugin.installedBy !== 'claude'
  );
}

interface PluginTreeRowProps {
  item: TreeItem;
  depth?: number;
  /** Renders one item the plugin ships of this row's type, one level deeper. */
  renderChild?: (child: TreeItem, depth: number) => React.ReactNode;
  /** Keeps the plugin open regardless of the user's choice (an active search or chip shows its matches). */
  forceOpen?: boolean;
  /** "Adicionar instruções" / "Abrir instruções" for the plugin. */
  onGuide?: (item: TreeItem) => void;
}

/**
 * One plugin as a closed folder: name and version, then only what needs attention — the error mark when something it
 * ships fails. A disabled plugin reads muted. Pulling it again (Atualizar) is its menu's first item, not a channel
 * signal: an update belongs to the plugin, not to a channel. Clicking it lists what it ships of the type it is listed
 * under (closed until clicked, open while a search or chip forces it) — those items are listed only here. Menu: (Atualizar) · Ativar/Desativar · (Publicar) · Remover; read-only, with the reason, for a plugin
 * only Claude installed.
 */
export function PluginTreeRow({
  item,
  depth = 1,
  renderChild,
  forceOpen = false,
  onGuide,
}: PluginTreeRowProps): React.ReactElement | null {
  const qc = useQueryClient();
  const toggle = useTogglePlugin();
  const update = useUpdatePlugin();
  const remove = useRemovePlugin();
  const requestDelete = useRequestDelete();
  const [publishing, setPublishing] = useState<PublishState | null>(null);
  const [toast, setToast] = useState<ToastMessage | null>(null);
  const [userOpen, setUserOpen] = useState(false);
  if (item.entity.kind !== 'plugin') return null;
  const plugin = item.entity.value;
  const children = item.entity.items;
  const expandable = children.length > 0;
  const open = expandable && (forceOpen || userOpen);

  const onError = (err: unknown): void =>
    setToast({ variant: 'error', message: errorMessage(err) });
  const handleRemove = (): void => {
    requestDelete({
      key: itemIdentity(item),
      closes: [`entity:plugin:${plugin.id}:`, ...children.flatMap((c) => (c.entity.kind === 'mcp' ? [mcpTabId(c.entity.value.id)] : []))],
      message: `Plugin "${plugin.id}" removido`,
      commit: () => remove.mutateAsync({ id: plugin.id, scope: plugin.scope }),
    });
  };
  const invalidateLists = (): void => {
    void qc.invalidateQueries({ queryKey: pluginsQueryKey('personal') });
    void qc.invalidateQueries({ queryKey: pluginsQueryKey('project') });
    void invalidateHealth(qc);
  };

  const handleUpdate = (): void => {
    update.mutate(
      { id: plugin.id, scope: plugin.scope },
      {
        onSuccess: () =>
          setToast({ variant: 'success', message: `Plugin "${plugin.id}" atualizado` }),
        onError,
      },
    );
  };
  const claudeOnly = plugin.installedBy === 'claude';
  const actions = (): RowContextMenuAction[] => {
    // Claude's own: nothing here manages it, so the menu only says where to.
    const guide: RowContextMenuAction[] = onGuide
      ? [{ key: 'instructions', label: item.guide ? 'Abrir instruções' : 'Adicionar instruções', glyph: ScrollText, onSelect: () => onGuide(item) }]
      : [];
    if (claudeOnly) return [{ key: 'claude-note', label: 'Instalado pelo Claude Code. Gerencie com /plugin.', glyph: Info, onSelect: () => undefined }, ...guide];
    return [
      ...(canUpdate(plugin)
        ? [{ key: 'update', label: update.isPending ? 'Atualizando…' : 'Atualizar', glyph: RefreshCw, emphasis: true, onSelect: handleUpdate }]
        : []),
      ...(plugin.origin === 'owned'
        ? [
            {
              key: 'publish',
              label: 'Publicar',
              glyph: Upload,
              onSelect: () =>
                setPublishing({
                  pluginId: plugin.id,
                  scope: plugin.scope,
                  hasPublishInfo: Boolean(plugin.publishInfo),
                  ...(plugin.publishInfo?.lastPublishedVersion ? { currentVersion: plugin.publishInfo.lastPublishedVersion } : {}),
                }),
            },
          ]
        : []),
      ...guide,
      {
        key: 'toggle',
        label: plugin.enabled ? 'Desativar plugin' : 'Ativar plugin',
        glyph: Power,
        onSelect: () => toggle.mutate({ id: plugin.id, scope: plugin.scope, enabled: !plugin.enabled }, { onError }),
      },
      { key: 'remove', label: 'Remover plugin', glyph: Trash2, danger: true, onSelect: handleRemove },
    ];
  };
  return (
    <>
      <CustomizationRow
        item={item}
        depth={depth}
        {...(expandable
          ? {
              chevron: open ? ('expanded' as const) : ('collapsed' as const),
              onOpen: () => setUserOpen((v) => !v),
            }
          : // Nothing to list: keep the chevron's column so it lines up with the plugins that expand.
            { chevron: 'spacer' as const })}
        label={
          <>
            <RowLabel item={item} />
            {plugin.version !== undefined && (
              <Box
                component="span"
                data-testid={`tree-plugin-version-${plugin.id}`}
                sx={{ color: 'text.secondary', ml: 0.75 }}
              >
                {plugin.version}
              </Box>
            )}
          </>
        }
        menu={actions}
        {...(claudeOnly ? {} : { onActivate: () => toggle.mutate({ id: plugin.id, scope: plugin.scope, enabled: true }, { onError }) })}
        // Errors of what it provides roll up here.
        badge={
          <>
            {onGuide && item.guide && <GuideTag onOpen={() => onGuide(item)} />}
            <RowSignal item={item} relatedUrns={children.map((c) => c.urn)} />
          </>
        }
      />
      {open && renderChild && children.map((child) => renderChild(child, depth + 1))}

      {publishing && (
        <PublishPluginDialog
          open
          pluginId={publishing.pluginId}
          scope={publishing.scope}
          hasPublishInfo={publishing.hasPublishInfo}
          currentVersion={publishing.currentVersion}
          onClose={() => setPublishing(null)}
          onSuccess={() => {
            setPublishing(null);
            invalidateLists();
          }}
        />
      )}
      <Toast toast={toast} onDismiss={() => setToast(null)} />
    </>
  );
}
