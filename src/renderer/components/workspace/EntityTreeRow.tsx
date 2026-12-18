import { useState } from 'react';
import { Toast, type ToastMessage } from '../Toast.js';
import { entityTabId } from '../../lib/customization-identity.js';
import { partId } from '../../../shared/parts.js';
import { CustomizationRow } from './CustomizationRow.js';
import type { PartsToggle } from './PartGroup.js';
import { GuideTag, RowLabel, RowSignal, rowTestId, useInstallOver } from './RowBadgeSlot.js';
import type { RowContextMenuAction } from './RowContextMenu.js';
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
  /** Right-click → "New Action": a new session with a draft first message referencing this entity. */
  onNewAction?: (kind: 'skill' | 'agent', entity: Skill | Agent) => void;
  /** "Adicionar instruções" / "Abrir instruções": how the AI should use the item. Not offered for the app's own skills. */
  onGuide?: (item: TreeItem) => void;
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
 * One skill or agent of the tree; its menu comes from the kind registry. A plugin's is read-only; a Global one seen from
 * a workspace is editable like any other. An app skill (`air`) opens its page, and its "Nova sessão" runs it.
 */
export function EntityTreeRow({ item, handlers, depth = 1, partsToggle, alignWithChevron }: EntityTreeRowProps): React.ReactElement | null {
  const invalidate = useInvalidateCustomization();
  const requestDelete = useRequestDelete();
  const setEnabled = useSetEntityEnabled();
  const installOver = useInstallOver(item);
  const skillChannel = useAppSkillChannel();
  const [toast, setToast] = useState<ToastMessage | null>(null);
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
      key: entityTabId(value),
      // The item's part tabs go with it: saving one afterwards would write the folder back.
      closes: [entityTabId(value), `part:${partId({ scope: target.scopes[0] === 'workspace' ? 'workspace' : 'personal' }, '', { kind, name: target.name })}`],
      message: `"${target.name}" excluído`,
      commit: async () => {
        await callIpc(`${kind}.delete`, { id: target.name, removeSymlinks: true });
        await invalidate(kind);
      },
    });

  const guided = handlers.onGuide !== undefined && !fromApp;
  const enabled = value.enabled !== false;
  const toggle = (): void => setEnabled.mutate({ urn: value.urn, enabled: !enabled });
  // A plugin's skill is read-only: editing it means working on an own copy.
  const copy = async (pluginId: string): Promise<void> => {
    try {
      const { skill } = await callIpc<{ skill: Skill }>('skill.copy', { pluginId, name: value.name });
      await invalidate('skill');
      handlers.onEdit('skill', skill, false);
    } catch (err) {
      setToast({ variant: 'error', message: `Não foi possível copiar: ${err instanceof Error ? err.message : String(err)}` });
    }
  };
  const actions = (): RowContextMenuAction[] =>
    toRowActions(
      customizationMenu({
        entity: value,
        enabled,
        readOnly: fromApp ? 'app' : fromPlugin ? 'plugin' : false,
        detected: false,
        canInstallOver: installOver.available,
        hasUndo: false,
        newAction: newSession !== undefined,
        ...(guided ? { instructions: item.guide ? ('open' as const) : ('add' as const) } : {}),
      }),
      {
        toggle,
        delete: () => handleDelete(value),
        installOver: installOver.run,
        ...(value.source.kind === 'plugin' && !fromApp
          ? { copy: () => void copy((value.source as { pluginId: string }).pluginId) }
          : {}),
        ...(newSession ? { 'new-action': () => newSession(value) } : {}),
        ...(guided ? { instructions: () => handlers.onGuide?.(item) } : {}),
      },
    );

  return (
    <>
      <CustomizationRow
        item={item}
        depth={depth}
        label={<RowLabel item={item} />}
        description={value.description}
        onOpen={() => handlers.onEdit(kind, value, false)}
        menu={actions}
        {...(newSession
          ? {
              quickAction: {
                kind: 'new-session' as const,
                label: kind === 'skill' ? 'Nova sessão com esta skill' : 'Nova sessão',
                testId: `row-new-${rowTestId(item)}`,
                onClick: () => newSession(value),
              },
            }
          : {})}
        {...(!fromPlugin ? { onActivate: toggle } : {})}
        {...(partsToggle
          ? {
              chevron: partsToggle.expanded ? ('expanded' as const) : ('collapsed' as const),
              onChevronClick: partsToggle.onToggle,
              chevronLabel: partsToggle.expanded ? 'Recolher partes' : 'Expandir partes',
            }
          : alignWithChevron
            ? { chevron: 'spacer' as const }
            : {})}
        badge={
          <>
            {guided && item.guide && <GuideTag onOpen={() => handlers.onGuide?.(item)} />}
            <RowSignal item={item} usage={{ kind, name: fromApp ? `${AGENT_PLUGIN_NAME}:${value.name}` : value.name }} anchorUrn={value.urn} />
          </>
        }
      />
      {installOver.toast}
      <Toast toast={toast} onDismiss={() => setToast(null)} />
    </>
  );
}
