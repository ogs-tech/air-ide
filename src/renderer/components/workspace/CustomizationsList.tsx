import { useState } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import {
  Box,
  IconButton,
  InputBase,
  List,
  Menu,
  MenuItem,
  Stack,
  Tooltip,
  Typography,
} from '@mui/material';
import { Folder, Plus, Search, X } from 'lucide-react';
import { Icon } from '../ds/Icon.js';
import { ContainerHeader, FooterLink } from '../ds/ContainerChrome.js';
import { EntityTreeRow, seedNewEntity, type EntityRowHandlers } from './EntityTreeRow.js';
import { DetectedTreeRow } from './DetectedTreeRow.js';
import { HookTreeRow } from './HookTreeRow.js';
import { InstructionTreeRow } from './InstructionTreeRow.js';
import { PartGroup, type PartsToggle } from './PartGroup.js';
import { usePartRename } from './use-part-rename.js';
import { useParts } from '../../hooks/use-parts.js';
import { McpTreeRow } from './McpTreeRow.js';
import { PluginTreeRow } from './PluginTreeRow.js';
import { AppPluginTreeRow } from './AppPluginTreeRow.js';
import { PersistedGroup } from './TreeGroup.js';
import { TreeFilterChips } from './TreeFilterChips.js';
import { itemIdentity, partTabId } from '../../lib/customization-identity.js';
import { OriginGroupRows } from './OriginGroupRows.js';
import { ActiveRowContext } from './CustomizationRow.js';
import { useCustomizationTree } from '../../hooks/use-customization-tree.js';
import { McpEditorDialog } from '../../screens/mcps/McpEditorDialog.js';
import { HookEditorDialog } from '../../screens/hooks/HookEditorDialog.js';
import { CUSTOMIZATION_KINDS } from '../../../shared/customization-kind.js';
import { PluginImportDialog } from '../../screens/plugins/PluginImportDialog.js';
import { usePersonalInstruction, useInstructionsList } from '../../hooks/use-instructions.js';
import { pluginsQueryKey } from '../../hooks/use-plugins.js';
import { blankCustomization } from '../../lib/blank-customization.js';
import { useAppSkillChannel } from '../../hooks/use-run-channels.js';
import { startAppSkill } from '../../lib/app-skill-starter.js';
import type { TreeFilter, TreeGroup, TreeItem } from '../../lib/customization-tree.js';
import type { DetectedEntity } from '../../../shared/detected.js';
import type { Agent, Instruction, Skill } from '../../../shared/entity.js';
import type { Part } from '../../../shared/parts.js';
import { invalidateHealth } from '../../hooks/use-health-report.js';
import {
  UNDO_DELETE_WINDOW_MS,
  UndoableDeleteContext,
  useUndoableDelete,
} from '../../hooks/use-undoable-delete.js';
import { Toast } from '../Toast.js';
import type { ChannelId } from '../../../shared/channel.js';

interface LocalScope {
  scope: 'workspace';
  scopeId: string;
}

type EntityKind = 'skill' | 'agent';

export interface CustomizationsListProps {
  /** True at Início (Global). False while a workspace is open — or still loading. */
  isHome: boolean;
  localScope?: LocalScope;
  mcpMatchPath?: string;
  onEditEntity: (kind: EntityKind, entity: Skill | Agent, isCreate: boolean) => void;
  onNewActionForEntity: (kind: EntityKind, entity: Skill | Agent) => void;
  onOpenInstruction: (entity: Instruction, isCreate: boolean) => void;
  onOpenDetected: (item: DetectedEntity) => void;
  onNewActionForInstruction: (entity: Instruction) => void;
  onOpenPart: (part: Part) => void;
  /** "Adicionar instruções" / "Abrir instruções" on a plugin, skill or agent row. */
  onGuide?: (item: TreeItem) => void;
  /** Workspace only: a fresh, unsaved instruction for "+". */
  seedWorkspaceInstruction?: () => Instruction;
  /** Multi-folder workspace only: a fresh, unsaved instruction for one folder; `takenNames` are the instruction names already used. */
  seedFolderInstruction?: (folder: string, takenNames: ReadonlySet<string>) => Instruction;
  /** The identity of the item on screen: its row is highlighted. */
  activeRow?: string | null;
  /** Collapses the container to its header. Owned by the panel split, which sizes the container. */
  collapsed?: boolean;
  onToggleCollapsed?: () => void;
}

type NewTarget = EntityKind | 'instruction' | 'mcp' | 'hook' | 'plugin';

/**
 * Every customization of the current scope: the instruction row(s) first, then one group per type (Skills, Agents, MCP,
 * Hooks), each split by origin (folder, Workspace, Global, Detectadas, De plugins) — a type or origin with nothing in
 * it is left out. A plugin is a collapsed row under each type it ships. Each row shows one signal at most
 * (`RowSignal`: a channel mark with a badge, or a quiet word) and acts only through its menu (⋯ or right-click). The
 * `N com erro` chip (plus a channel row) filters by status and combines with the search. The tree comes from one pure
 * model (`buildCustomizationTree`), so every count equals the app's own items the list shows.
 *
 * Search and chip are local state: the parent keys this component by scope, so they reset on a switch.
 */
export function CustomizationsList({
  isHome,
  localScope,
  mcpMatchPath,
  onEditEntity,
  onNewActionForEntity,
  onOpenInstruction,
  onOpenDetected,
  onNewActionForInstruction,
  onOpenPart,
  onGuide,
  seedWorkspaceInstruction,
  seedFolderInstruction,
  activeRow = null,
  collapsed = false,
  onToggleCollapsed,
}: CustomizationsListProps): React.ReactElement {
  const qc = useQueryClient();
  // Excluir/Remover on any row: hidden here at once, deleted when the undo window ends.
  const undo = useUndoableDelete();
  const { data: personalInstruction } = usePersonalInstruction();
  const { data: instructions } = useInstructionsList();
  const rename = usePartRename(useParts().data ?? []);
  const skillChannel = useAppSkillChannel();

  const [query, setQuery] = useState('');
  const [filter, setFilterState] = useState<TreeFilter>('all');
  const [channel, setChannel] = useState<ChannelId | undefined>(undefined);
  // The channel sub-filter belongs to the status chip it narrows.
  const setFilter = (next: TreeFilter): void => {
    setFilterState(next);
    setChannel(undefined);
  };
  const [newMenuAnchor, setNewMenuAnchor] = useState<HTMLElement | null>(null);
  const [mcpEditorOpen, setMcpEditorOpen] = useState(false);
  const [hookEditorOpen, setHookEditorOpen] = useState(false);
  const [pluginImportOpen, setPluginImportOpen] = useState(false);

  const tree = useCustomizationTree({
    isHome,
    ...(localScope ? { localScope } : {}),
    ...(mcpMatchPath !== undefined ? { mcpMatchPath } : {}),
    query,
    filter,
    ...(channel !== undefined ? { channel } : {}),
  });
  const searching = query.trim() !== '';
  const filtered = searching || filter !== 'all';
  const clearFilters = (): void => {
    setQuery('');
    setFilter('all');
  };

  const instructionCreatable = isHome
    ? !personalInstruction
    : seedWorkspaceInstruction !== undefined;
  const create = (target: NewTarget): void => {
    setNewMenuAnchor(null);
    if (target === 'skill' || target === 'agent')
      onEditEntity(target, seedNewEntity(target, localScope), true);
    else if (target === 'instruction') {
      onOpenInstruction(
        isHome ? (blankCustomization('instruction') as Instruction) : seedWorkspaceInstruction!(),
        true,
      );
    } else if (target === 'mcp') setMcpEditorOpen(true);
    else if (target === 'hook') setHookEditorOpen(true);
    else setPluginImportOpen(true);
  };
  // One entry per kind, in the registry's (= the tree's) order; a plugin is an origin, so it is imported, not created.
  const menuTargets: ReadonlyArray<{ target: NewTarget; label: string }> = [
    ...CUSTOMIZATION_KINDS.filter((k) => k.kind !== 'instruction' || instructionCreatable).map(
      (k) => ({ target: k.kind, label: k.label }),
    ),
    { target: 'plugin', label: 'Importar plugin' },
  ];
  const handleNew = (e: React.MouseEvent<HTMLElement>): void => setNewMenuAnchor(e.currentTarget);

  const entityHandlers: EntityRowHandlers = {
    onEdit: onEditEntity,
    onNewAction: onNewActionForEntity,
    ...(onGuide ? { onGuide } : {}),
  };
  const instructionNames = new Set((instructions ?? []).map((i) => i.name));

  const instructionRow = (item: TreeItem, depth: number): React.ReactNode => {
    if (item.entity.kind !== 'instruction' || undo.pendingKeys.has(itemIdentity(item))) return null;
    const { value, placement, folder, detected, parts } = item.entity;
    const shared = {
      item,
      depth,
      instruction: value,
      detected,
      ...(skillChannel
        ? {
            onAskAi: () =>
              startAppSkill({
                name: 'instructions',
                level:
                  placement === 'personal'
                    ? { scope: 'personal' }
                    : { scope: 'workspace', ...(placement === 'folder' && folder !== undefined ? { folder } : {}) },
              }),
          }
        : {}),
    };
    const withParts = (rowDepth: number, render: (toggle: PartsToggle | undefined) => React.ReactNode): React.ReactNode => (
      <PartGroup
        key={item.key}
        parts={parts.filter((part) => !undo.pendingKeys.has(partTabId(part)))}
        depth={rowDepth}
        storageKey={`tree-group:${scopeKey}:instruction-parts:${item.urn}`}
        forceOpen={filtered}
        onOpen={onOpenPart}
        rename={rename}
      >
        {render}
      </PartGroup>
    );
    if (placement === 'personal') {
      return withParts(depth, (toggle) => (
        <InstructionTreeRow
          {...shared}
          {...(toggle ? { partsToggle: toggle } : {})}
          kind="personal"
          seed={() => blankCustomization('instruction') as Instruction}
          onOpen={onOpenInstruction}
          onOpenDetected={onOpenDetected}
          onNewAction={onNewActionForInstruction}
        />
      ));
    }
    const seed =
      placement === 'folder'
        ? folder !== undefined && seedFolderInstruction
          ? () => seedFolderInstruction(folder, instructionNames)
          : undefined
        : seedWorkspaceInstruction;
    if (value === undefined && seed === undefined) return null;
    const folderAlias = item.folderAlias ?? folder ?? '';
    const row = withParts(placement === 'folder' ? depth + 1 : depth, (toggle) => (
      <InstructionTreeRow
        {...shared}
        {...(toggle ? { partsToggle: toggle } : {})}
        {...(placement === 'folder' ? { depth: depth + 1, label: 'instructions.md' } : {})}
        kind={placement}
        testId={
          placement === 'folder'
            ? `folder-instruction-row-${item.folderAlias ?? folder ?? ''}`
            : value
              ? `workspace-instruction-row-${value.name}`
              : 'workspace-instruction-row'
        }
        seed={() => value ?? seed!()}
        onOpen={onOpenInstruction}
        onOpenDetected={onOpenDetected}
        onNewAction={onNewActionForInstruction}
      />
    ));
    // A folder of a multi-folder workspace is a dropdown; its Instruções row is inside.
    if (placement !== 'folder') return row;
    return (
      <PersistedGroup
        key={item.key}
        id={`folder-instruction-${folderAlias}`}
        testId={`folder-instruction-group-${folderAlias}`}
        label={item.name}
        glyph={Folder}
        count={value ? 1 : 0}
        storageKey={`tree-group:${localScope?.scopeId ?? 'home'}:folder-instruction:${folder ?? ''}`}
        forceOpen={filtered}
        depth={depth}
        defaultOpen
      >
        {row}
      </PersistedGroup>
    );
  };

  const groupRows = (group: TreeGroup, depth: number): React.ReactNode => {
    const items = group.origins.flatMap((o) => o.items);
    // Two MCP servers with the same name differ only by where they are configured — say so on those rows.
    const mcpNames = new Map<string, number>();
    if (group.id === 'mcp') for (const item of items) mcpNames.set(item.name, (mcpNames.get(item.name) ?? 0) + 1);
    const align = items.some(hasParts);
    return group.origins.map((origin) => {
      const shown = origin.items.filter((item) => !undo.pendingKeys.has(itemIdentity(item)));
      if (shown.length === 0) return null;
      return (
        <OriginGroupRows key={origin.id} testId={`tree-origin-${group.id}-${origin.id}`} label={origin.label} depth={depth}>
          {shown.map((item) => itemRow(item, depth, (mcpNames.get(item.name) ?? 0) > 1, align))}
        </OriginGroupRows>
      );
    });
  };

  const hasParts = (item: TreeItem): boolean =>
    (item.entity.kind === 'skill' || item.entity.kind === 'agent') && (item.entity.parts?.length ?? 0) > 0;

  const itemRow = (item: TreeItem, depth: number, showMcpScope = false, alignWithChevron = false): React.ReactNode => {
    switch (item.entity.kind) {
      case 'instruction':
        return instructionRow(item, depth);
      case 'skill':
      case 'agent': {
        if (undo.pendingKeys.has(itemIdentity(item))) return null;
        const parts = (item.entity.parts ?? []).filter((part) => !undo.pendingKeys.has(partTabId(part)));
        return (
          <PartGroup
            key={item.key}
            parts={parts}
            depth={depth}
            storageKey={`tree-group:${scopeKey}:parts:${item.key}`}
            forceOpen={filtered}
            onOpen={onOpenPart}
            rename={rename}
          >
            {(toggle) => (
              <EntityTreeRow item={item} handlers={entityHandlers} depth={depth} partsToggle={toggle} alignWithChevron={alignWithChevron} />
            )}
          </PartGroup>
        );
      }
      case 'detected':
        return <DetectedTreeRow key={item.key} item={item} depth={depth} onImported={(e) => onEditEntity(e.kind as EntityKind, e, false)} />;
      case 'mcp':
        return <McpTreeRow key={item.key} item={item} showScope={showMcpScope} depth={depth} />;
      case 'hook':
        return <HookTreeRow key={item.key} item={item} depth={depth} />;
      case 'plugin':
        return (
          <PluginTreeRow
            key={item.key}
            item={item}
            depth={depth}
            forceOpen={filtered}
            renderChild={(child, d) => itemRow(child, d)}
            {...(onGuide ? { onGuide } : {})}
          />
        );
      case 'app-plugin':
        return <AppPluginTreeRow key={item.key} item={item} depth={depth} forceOpen={filtered} renderChild={(child, d) => itemRow(child, d)} />;
    }
  };

  const scopeKey = localScope?.scopeId ?? 'home';
  const isEmpty = filtered && tree.matched === 0;
  const isBlank = !filtered && tree.blank;
  const rows = (
    <List disablePadding>
      {tree.instructions.map((item) => instructionRow(item, 0))}
      {tree.groups.map((group) =>
        filtered && group.rows === 0 ? null : (
          <PersistedGroup
            key={group.id}
            id={group.id}
            label={group.label}
            count={group.count}
            problems={group.problems}
            storageKey={`tree-group:${scopeKey}:${group.id}`}
            forceOpen={filtered}
            depth={0}
            defaultOpen
          >
            {groupRows(group, 1)}
          </PersistedGroup>
        ),
      )}
    </List>
  );

  return (
    <Box
      data-testid="control-panel-customizations"
      sx={{ display: 'flex', flexDirection: 'column', flex: 1, minHeight: 0 }}
    >
      <ContainerHeader
        title="Customizações"
        testId="control-panel"
        collapsed={collapsed}
        onToggle={() => onToggleCollapsed?.()}
        {...(filtered
          ? {
              status: (
                <Typography
                  component="span"
                  data-testid="control-panel-shown"
                  sx={{ fontSize: '0.75rem', color: 'text.secondary', fontVariantNumeric: 'tabular-nums' }}
                >
                  {tree.shown} de {tree.grandTotal}
                </Typography>
              ),
            }
          : { count: tree.grandTotal })}
        actions={
          <Tooltip title="Nova customização">
            <IconButton
              size="small"
              aria-label="Nova customização"
              data-testid="control-panel-new"
              onClick={handleNew}
              sx={(theme) => ({
                width: 26,
                height: 26,
                borderRadius: `${theme.ogs.radius.xs}px`,
                bgcolor: theme.ogs.surfaces.rail,
                color: 'text.primary',
                '&:hover': { bgcolor: theme.palette.action.hover },
              })}
            >
              <Icon glyph={Plus} size={14} />
            </IconButton>
          </Tooltip>
        }
      />
      <Stack
        spacing={1}
        sx={{ px: 1.5, pt: 1, pb: 1, flexShrink: 0, ...(collapsed ? { display: 'none' } : {}) }}
      >
        <Stack direction="row" spacing={0.5} sx={{ alignItems: 'center' }}>
          <Box
            sx={(theme) => ({
              display: 'flex',
              alignItems: 'center',
              gap: 0.75,
              flexGrow: 1,
              minWidth: 0,
              height: 28,
              px: 1,
              color: 'text.secondary',
              bgcolor: theme.ogs.surfaces.input,
              border: `1px solid ${theme.palette.divider}`,
              borderRadius: `${theme.ogs.radius.xs}px`,
              '&:focus-within': { borderColor: theme.palette.secondary.main },
            })}
          >
            <Icon glyph={Search} size={14} />
            <InputBase
              fullWidth
              placeholder="Buscar"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              inputProps={{
                'aria-label': 'Buscar customizações',
                'data-testid': 'control-panel-search',
              }}
              sx={{ fontSize: '0.8125rem', color: 'text.primary' }}
            />
            {searching && (
              <IconButton
                size="small"
                aria-label="Limpar busca"
                data-testid="control-panel-search-clear"
                onClick={() => setQuery('')}
                sx={{ p: 0.25 }}
              >
                <Icon glyph={X} size={12} />
              </IconButton>
            )}
          </Box>
        </Stack>
        <TreeFilterChips
          value={filter}
          channel={channel}
          totals={tree.totals}
          onChange={setFilter}
          onChannelChange={setChannel}
        />
      </Stack>

      <Box
        sx={{ flex: 1, minHeight: 0, overflowY: 'auto', pb: 1, ...(collapsed ? { display: 'none' } : {}) }}
      >
        <UndoableDeleteContext.Provider value={undo.requestDelete}>
          <ActiveRowContext.Provider value={activeRow}>{rows}</ActiveRowContext.Provider>
        </UndoableDeleteContext.Provider>

        {isEmpty && (
          <Stack spacing={0.75} data-testid="control-panel-empty" sx={{ px: 1.75, py: 1.5, alignItems: 'flex-start' }}>
            <Typography sx={{ fontSize: '0.8125rem', color: 'text.secondary' }}>
              {searching ? `Nada encontrado para "${query.trim()}".` : 'Nenhum item neste filtro.'}
            </Typography>
            <Typography component="div" sx={{ fontSize: '0.8125rem' }}>
              <FooterLink testId="control-panel-clear" onClick={clearFilters}>
                Limpar filtros
              </FooterLink>
            </Typography>
          </Stack>
        )}
        {isBlank && (
          <Typography data-testid="control-panel-blank" sx={{ px: 1.75, py: 1.5, fontSize: '0.8125rem', color: 'text.secondary' }}>
            Nenhuma customização ainda. Use + para criar a primeira.
          </Typography>
        )}
      </Box>

      <Menu
        anchorEl={newMenuAnchor}
        open={newMenuAnchor !== null}
        onClose={() => setNewMenuAnchor(null)}
      >
        {menuTargets.map(({ target, label }) => (
          <MenuItem
            key={target}
            data-testid={`control-panel-new-${target}`}
            onClick={() => create(target)}
          >
            {label}
          </MenuItem>
        ))}
      </Menu>
      {mcpEditorOpen && (
        <McpEditorDialog open mode="create" onClose={() => setMcpEditorOpen(false)} />
      )}
      {/* Hooks have no workspace scoping: a new one is always Global's. */}
      {hookEditorOpen && (
        <HookEditorDialog
          open
          mode="create"
          scope="personal"
          onClose={() => setHookEditorOpen(false)}
          onSaved={() => undefined}
        />
      )}
      <PluginImportDialog
        open={pluginImportOpen}
        scope={isHome ? 'personal' : 'project'}
        onClose={() => setPluginImportOpen(false)}
        onSuccess={() => {
          setPluginImportOpen(false);
          void qc.invalidateQueries({ queryKey: pluginsQueryKey('personal') });
          void qc.invalidateQueries({ queryKey: pluginsQueryKey('project') });
          void qc.invalidateQueries({ queryKey: ['entity'] });
          void invalidateHealth(qc);
        }}
      />
      <Toast toast={undo.toast} durationMs={UNDO_DELETE_WINDOW_MS} onDismiss={undo.dismissToast} />
      {rename.ui}
    </Box>
  );
}
