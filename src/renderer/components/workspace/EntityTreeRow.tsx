import { TreeGroupRow } from './TreeGroup.js';
import type { PartsToggle } from './PartGroup.js';
import { RowLabel, RowSignal, rowMuted, rowMutedStyle, rowTestId, useInstallOver } from './RowBadgeSlot.js';
import { RowContextMenu, useRowContextMenu } from './RowContextMenu.js';
import { customizationMenu, toRowActions } from './customization-menu.js';
import { useSetEntityEnabled } from '../../hooks/use-set-entity-enabled.js';
import { useInvalidateCustomization } from '../../hooks/use-customization-list.js';
import { useRequestDelete } from '../../hooks/use-undoable-delete.js';
import { callIpc } from '../../lib/ipc.js';
import { blankCustomization } from '../../lib/blank-customization.js';
import type { TreeItem } from '../../lib/customization-tree.js';
import { isAppSource, type Agent, type Skill } from '../../../shared/entity.js';
import { useAppSkillChannel } from '../../hooks/use-run-channels.js';
import { startAppSkill } from '../../lib/app-skill-starter.js';
import type { AppSkillName } from '../../../shared/app-skills.js';
import { AGENT_PLUGIN_NAME } from '../../../shared/ide-bridge.js';

interface LocalScope {
  scope: 'workspace';
  scopeId: string;
  /** Multi-folder workspaces: the folder (absolute path) a new entity is created in; `null`/absent = the shared set. */
  folder?: string | null;
}

/** A blank entity of `kind`, pre-scoped to the open workspace when there is one. */
export function seedNewEntity(kind: 'skill' | 'agent', localScope: LocalScope | undefined): Skill | Agent {
  const blank = blankCustomization(kind) as Skill | Agent;
  if (!localScope) return blank;
  return {
    ...blank,
    scopes: [localScope.scope],
    scopeId: localScope.scopeId,
    ...(typeof localScope.folder === 'string' ? { folder: localScope.folder } : {}),
  } as Skill | Agent;
}

export interface EntityRowHandlers {
  /** Opens a create/edit tab for this entity in the Workbench. */
  onEdit: (kind: 'skill' | 'agent', entity: Skill | Agent, isCreate: boolean) => void;
  /** Right-click → "Preview": a read-only rendered-Markdown tab. */
  onPreview?: (entity: Skill | Agent) => void;
  /** Right-click → "New Action": a new session with a draft first message referencing this entity. */
  onNewAction?: (kind: 'skill' | 'agent', entity: Skill | Agent) => void;
}

interface EntityTreeRowProps {
  item: TreeItem;
  handlers: EntityRowHandlers;
  depth?: number;
  /** Given only when the skill or agent has parts, as on an instruction row. */
  partsToggle?: PartsToggle | undefined;
  /** A sibling has parts: keep the names aligned with its chevron. */
  alignWithChevron?: boolean;
}

/**
 * One skill or agent of the tree; its menu comes from the kind registry. A plugin's is read-only (Visualizar), tagged
 * with the plugin; a Global one seen from a workspace is editable like any other. An app skill (`air`) opens its page,
 * and its "Nova sessão" runs it.
 */
export function EntityTreeRow({ item, handlers, depth = 1, partsToggle, alignWithChevron }: EntityTreeRowProps): React.ReactElement | null {
  const invalidate = useInvalidateCustomization();
  const requestDelete = useRequestDelete();
  const setEnabled = useSetEntityEnabled();
  const installOver = useInstallOver(item);
  const rowMenu = useRowContextMenu<Skill | Agent>();
  const skillChannel = useAppSkillChannel();
  const { entity } = item;
  if (entity.kind !== 'skill' && entity.kind !== 'agent') return null;
  const { kind, value } = entity;
  const fromPlugin = value.source.kind === 'plugin';
  const fromApp = isAppSource(value.source);
  // A draft `@path` would resolve the name to the user's own skill, so an app skill's new session runs the skill.
  const newSession = fromApp
    ? skillChannel
      ? () => startAppSkill({ name: value.name as AppSkillName })
      : undefined
    : handlers.onNewAction && ((target: Skill | Agent) => handlers.onNewAction?.(kind, target));

  // Hidden at once; the list's undo toast runs the delete when its window ends (errors surface there).
  const handleDelete = (target: Skill | Agent): void =>
    requestDelete({
      key: item.urn,
      message: `"${target.name}" excluído`,
      commit: async () => {
        await callIpc(`${kind}.delete`, { id: target.name, removeSymlinks: true });
        await invalidate(kind);
      },
    });

  const target = rowMenu.state?.target;
  const { onPreview } = handlers;
  const actions = target
    ? toRowActions(
        customizationMenu({
          entity: target,
          enabled: target.enabled !== false,
          readOnly: fromPlugin ? 'plugin' : false,
          detected: false,
          canInstallOver: installOver.available,
          hasUndo: false,
          newAction: newSession !== undefined,
        }),
        {
          ...(onPreview ? { open: () => onPreview(target) } : {}),
          edit: () => handlers.onEdit(kind, target, false),
          toggle: () => setEnabled.mutate({ urn: target.urn, enabled: target.enabled === false }),
          delete: () => handleDelete(target),
          installOver: installOver.run,
          ...(newSession ? { 'new-action': () => newSession(target) } : {}),
        },
      )
    : [];
  const open = (): void => {
    if (fromPlugin && !fromApp) onPreview?.(value);
    else handlers.onEdit(kind, value, false);
  };

  return (
    <>
      <TreeGroupRow
        testId={rowTestId(item)}
        primary={<RowLabel item={item} />}
        depth={depth}
        {...(partsToggle
          ? {
              chevron: partsToggle.expanded ? ('expanded' as const) : ('collapsed' as const),
              onChevronClick: partsToggle.onToggle,
              chevronLabel: partsToggle.expanded ? 'Recolher partes' : 'Expandir partes',
            }
          : alignWithChevron
            ? { chevron: 'spacer' as const }
            : {})}
        muted={rowMuted(item)}
        mutedStyle={rowMutedStyle(item)}
        onClick={open}
        onContextMenu={(e) => rowMenu.openMenu(e, value)}
        badge={<RowSignal item={item} usage={{ kind, name: fromApp ? `${AGENT_PLUGIN_NAME}:${value.name}` : value.name }} anchorUrn={value.urn} />}
      />
      <RowContextMenu state={rowMenu.state} onClose={rowMenu.closeMenu} actions={actions} />
      {installOver.toast}
    </>
  );
}
