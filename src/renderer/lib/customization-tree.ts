import { CHANNEL_IDS, type ChannelId } from '../../shared/channel.js';
import { CUSTOMIZATION_KINDS } from '../../shared/customization-kind.js';
import type { DetectedEntity } from '../../shared/detected.js';
import { guidePartName } from '../../shared/guidance.js';
import { levelKey, partFileName, type Part, type PartLevel } from '../../shared/parts.js';
import {
  entityUrn,
  isAppSource,
  isWorkspaceInstruction,
  type Agent,
  type Entity,
  type Instruction,
  type Skill,
} from '../../shared/entity.js';
import type { McpServer } from '../../shared/mcp.js';
import type { PluginListItemIpc } from '../../shared/plugin-ipc-types.js';
import type { Hook } from '../hooks/use-hooks.js';
import { describeHookHandler, hookRowLabel } from './describe-hook-handler.js';
import { matchesQuery } from './control-panel-filter.js';
import { AGENT_PLUGIN_TITLE, type AgentPluginInfo } from '../../shared/agent-plugin-info.js';
import type { CustomizationStatus, ItemStatus } from '../../shared/customization-status.js';

/** The state chips: everything, or one status (`installed` · `draft` · `error`). */
export type TreeFilter = 'all' | CustomizationStatus;
export type TreeGroupId = 'skill' | 'agent' | 'mcp' | 'hook';
/** Where a row's item comes from: the sub-header it is listed under. */
export type OriginId = `folder:${string}` | 'workspace' | 'global' | 'detected' | 'plugins';
export type TreeOrigin = 'local' | 'global' | 'detected';
/** What a row's trailing slot shows; `installed` is silent. */
export type RowBadge = 'error' | 'draft' | null;
/** Where an instruction row sits: Global's singleton, the workspace-wide set, or one folder of a multi-folder workspace. */
export type InstructionPlacement = 'personal' | 'workspace' | 'folder';

export type TreeEntity =
  /**
   * `value` undefined = a placeholder row: the level has no saved instruction yet, so the row is the
   * place to create one (and to apply a `detected` file found there). Placeholders are never counted.
   */
  | {
      kind: 'instruction';
      value: Instruction | undefined;
      placement: InstructionPlacement;
      folder?: string;
      detected?: DetectedEntity;
      /** The parts listed under the row, already narrowed by the search and chip, in the owner's order. */
      parts: Part[];
      /** Listed only because one of its parts matches the search: not counted. */
      context?: boolean;
    }
  /** `parts` and `context` as in an instruction; absent on a row that has no files of its own (a plugin's, the app's). */
  | { kind: 'skill'; value: Skill; parts?: Part[]; context?: boolean }
  | { kind: 'agent'; value: Agent; parts?: Part[]; context?: boolean }
  | { kind: 'mcp'; value: McpServer }
  | { kind: 'hook'; value: Hook }
  /** A plugin has one row under each type it ships; it expands to its items of that type (search- and chip-filtered). */
  | { kind: 'plugin'; value: PluginListItemIpc; items: TreeItem[] }
  /** The app's own plugin: listed like one, but in no registry, and its items are read-only. */
  | { kind: 'app-plugin'; items: TreeItem[] }
  /** A detected skill/agent; detected MCP servers and hooks keep their own kind. */
  | { kind: 'detected'; value: DetectedEntity };

export interface TreeItem {
  /** Unique within the tree: the same name can exist locally and in Global, or be detected in two harnesses. */
  key: string;
  urn: string;
  name: string;
  origin: TreeOrigin;
  folderAlias?: string;
  /** From `customization.status`; absent when nothing was checked yet (a placeholder, no channel on, still loading). */
  status?: ItemStatus;
  entity: TreeEntity;
  /** The part that says how the AI should use it, when one was written: the workspace's wins over Global's. */
  guide?: Part;
}

export interface OriginGroup {
  id: OriginId;
  label: string;
  items: TreeItem[];
}

export interface TreeGroup {
  id: TreeGroupId;
  label: string;
  /** Only origins with something in them, in the order: folders, Workspace, Global, Detectadas, De plugins. */
  origins: OriginGroup[];
  /** The user's own items and their plugins' (detected ones, plugin rows and the app's are not counted). */
  count: number;
  /** Every listed row, a plugin's nested ones included. */
  rows: number;
  /** Items with status `error`: the group header's ⚠. */
  problems: number;
}

export interface TreeTotals {
  all: number;
  global: number;
  installed: number;
  draft: number;
  error: number;
  /** Per channel, how many draft / error items have that status there — the channel sub-chips. */
  byChannel: Record<'draft' | 'error', Partial<Record<ChannelId, number>>>;
}

export interface CustomizationTree {
  /** One row per instruction level, listed above the types. */
  instructions: TreeItem[];
  /** Types with something to list. */
  groups: TreeGroup[];
  /** Chip counts, on the search-filtered set. */
  totals: TreeTotals;
  /** The app's own items the groups list under the current search and chip. */
  shown: number;
  /** Every row the groups list, detected included: zero means the search or chip found nothing. */
  matched: number;
  /** The app's own items with no search and no chip — what the header names. Detected ones are not counted. */
  grandTotal: number;
  /** Nothing is listed besides what ships with the app and empty slots, whatever the search and chip. */
  blank: boolean;
}

export interface TreeInput {
  skills: readonly Skill[];
  agents: readonly Agent[];
  instructions: readonly Instruction[];
  personalInstruction: Instruction | null | undefined;
  mcps: readonly McpServer[];
  hooks: readonly Hook[];
  plugins: readonly PluginListItemIpc[];
  /** Detected skills, agents and instructions (any scope; filtered here). */
  detected: readonly DetectedEntity[];
  /** Every level's part files. */
  parts: readonly Part[];
  /** urn → status, from `customization.status`. */
  status: Readonly<Record<string, ItemStatus>>;
  agentPlugin?: AgentPluginInfo;
}

export interface TreeOptions {
  isHome: boolean;
  localScope?: { scope: 'workspace'; scopeId: string };
  mcpMatchPath?: string;
  aliases: Readonly<Record<string, string>>;
  /** Workspace folders in order — one instruction row each in a multi-folder workspace. */
  folders: readonly string[];
  multi: boolean;
  query: string;
  filter: TreeFilter;
  /** Narrows a `draft` / `error` filter to the items with that status on this channel. */
  channel?: ChannelId;
}

const DETECTED_STATUS: ItemStatus = { status: 'draft', reason: 'detected', channels: {} };
const DISABLED_STATUS: ItemStatus = { status: 'draft', reason: 'disabled', channels: {} };

const GROUPS: ReadonlyArray<{ id: TreeGroupId; label: string }> = CUSTOMIZATION_KINDS.flatMap(
  (k) => (k.kind === 'instruction' ? [] : [{ id: k.kind, label: k.label }]),
);

const ORIGIN_LABEL: Record<Exclude<OriginId, `folder:${string}`>, string> = {
  workspace: 'Workspace',
  global: 'Global',
  detected: 'Detectadas',
  plugins: 'De plugins',
};

/** Instruction rows are named after their level. A folder row carries its alias (its group's label), an extra workspace one its own name. */
const GLOBAL_INSTRUCTION_LABEL = 'global.md';
const WORKSPACE_INSTRUCTION_LABEL = 'workspace.md';

/** A candidate row before search and chip filtering. */
interface Candidate {
  item: TreeItem;
  /** `plugin` rows are split into one row per type they ship once filtering is done. */
  group: TreeGroupId | 'instruction' | 'plugin';
  /** The sub-header the row is listed under; unused for instruction rows. */
  originId: OriginId;
  /** Fields the search matches against. */
  haystack: ReadonlyArray<string | undefined>;
  /** Placeholder rows: shown only while nothing narrows the list (or when `alwaysMatch`), never counted. */
  placeholder?: { alwaysMatch: boolean };
  /** Keeps the row's position instead of sorting it by name (instruction rows follow their level's order). */
  order?: number;
  /** Set on an item a plugin ships: the plugin's id. It is listed under that plugin's row, not in an origin. */
  parent?: string;
}

/** A server configured in the open workspace's own folder (`matchPath`); everything is local without one (Início). */
export function isMcpLocal(server: McpServer, matchPath: string | undefined): boolean {
  if (matchPath === undefined) return true;
  const projectScoped =
    server.scope === 'project-local' ||
    server.scope === 'project-shared' ||
    server.scope === 'detected';
  return projectScoped && server.repoPath === matchPath;
}

function entityOrigin(entity: Entity, options: TreeOptions): TreeOrigin {
  const local = options.localScope;
  if (options.isHome || local === undefined) return 'local';
  return entity.scopes[0] === 'workspace' && entity.scopeId === local.scopeId ? 'local' : 'global';
}

function aliasOf(folder: string | undefined, options: TreeOptions): string | undefined {
  if (!options.multi || folder === undefined) return undefined;
  return options.aliases[folder];
}

function makeItem(
  fields: {
    identity: string;
    urn: string;
    name: string;
    origin: TreeOrigin;
    folder?: string | undefined;
    disabled?: boolean;
    entity: TreeEntity;
  },
  input: TreeInput,
  options: TreeOptions,
): TreeItem {
  const folderAlias = aliasOf(fields.folder, options);
  // The lists already say what is off or detected, so those rows read right before the status report arrives.
  const status =
    fields.disabled === true
      ? DISABLED_STATUS
      : (input.status[fields.urn] ?? (fields.origin === 'detected' ? DETECTED_STATUS : undefined));
  const guide = guideOf(fields.entity, fields.origin, fields.name, input.parts);
  return {
    key: `${fields.origin}:${folderAlias ?? ''}:${fields.identity}`,
    urn: fields.urn,
    name: fields.name,
    origin: fields.origin,
    ...(folderAlias !== undefined ? { folderAlias } : {}),
    ...(status !== undefined ? { status } : {}),
    entity: fields.entity,
    ...(guide !== undefined ? { guide } : {}),
  };
}

/** Plugins, skills and agents (not detected, not the app's) can have one: an instruction part named after them. */
function guideOf(entity: TreeEntity, origin: TreeOrigin, name: string, parts: readonly Part[]): Part | undefined {
  const guided =
    entity.kind === 'plugin' || ((entity.kind === 'skill' || entity.kind === 'agent') && !isAppSource(entity.value.source));
  if (!guided || origin === 'detected') return undefined;
  const wanted = guidePartName(name);
  const named = parts.filter((p) => p.owner.kind === 'instruction' && p.name === wanted);
  return named.find((p) => p.level.scope === 'workspace' && p.level.folder === undefined) ?? named.find((p) => p.level.scope === 'personal');
}

function instructionCandidates(input: TreeInput, options: TreeOptions): Candidate[] {
  const out: Candidate[] = [];
  const detectedInstruction = (
    scope: 'personal' | 'workspace',
    folder: string | undefined,
  ): DetectedEntity | undefined =>
    input.detected.find(
      (d) =>
        d.kind === 'instruction' &&
        d.scope === scope &&
        (scope === 'personal' || d.folder === folder),
    );
  const partsAt = (level: PartLevel): Part[] =>
    input.parts.filter(
      (p) => p.owner.kind === 'instruction' && levelKey(p.level) === levelKey(level),
    );
  const row = (
    value: Instruction | undefined,
    placement: InstructionPlacement,
    origin: TreeOrigin,
    name: string,
    folder: string | undefined,
    order: number,
    parts: Part[] = [],
    slot = true,
  ): Candidate => {
    const scope = placement === 'personal' ? 'personal' : 'workspace';
    const detected = value === undefined ? detectedInstruction(scope, folder) : undefined;
    const entity: TreeEntity = {
      kind: 'instruction',
      value,
      placement,
      parts,
      ...(folder !== undefined ? { folder } : {}),
      ...(detected !== undefined ? { detected } : {}),
    };
    const identity = value?.urn ?? `instruction-slot:${placement}:${folder ?? ''}`;
    const made = makeItem(
      { identity, urn: value?.urn ?? identity, name, origin, folder, entity },
      input,
      options,
    );
    return {
      // A level's row keeps its key when its instruction gets written or loads, so it is not remounted under a click.
      item: slot ? { ...made, key: `instruction-slot:${placement}:${folder ?? ''}` } : made,
      group: 'instruction',
      originId: placement === 'personal' ? 'global' : 'workspace',
      haystack:
        placement === 'personal'
          ? ['instructions', 'instruções globais', name, value?.name, value?.description]
          : ['instruções', name, value?.name, value?.description],
      ...(value === undefined
        ? { placeholder: { alwaysMatch: placement === 'personal' && options.isHome } }
        : {}),
      order,
    };
  };

  if (options.isHome) {
    out.push(
      row(
        input.personalInstruction ?? undefined,
        'personal',
        'local',
        GLOBAL_INSTRUCTION_LABEL,
        undefined,
        0,
        partsAt({ scope: 'personal' }),
      ),
    );
    return out;
  }
  const local = options.localScope;
  if (local !== undefined) {
    const own = input.instructions.filter(
      (i) => isWorkspaceInstruction(i) && i.scopeId === local.scopeId,
    );
    const wide = own.filter((i) => i.folder === undefined || !options.multi);
    const [primary, ...extras] = [...wide].sort((a, b) => a.name.localeCompare(b.name));
    let order = 0;
    const wideParts = partsAt({ scope: 'workspace' });
    out.push(
      row(
        primary,
        'workspace',
        'local',
        WORKSPACE_INSTRUCTION_LABEL,
        undefined,
        order++,
        wideParts,
      ),
    );
    for (const extra of extras)
      out.push(row(extra, 'workspace', 'local', extra.name, undefined, order++, [], false));
    if (options.multi) {
      for (const folder of options.folders) {
        const saved = own.find((i) => i.folder === folder);
        const label = aliasOf(folder, options) ?? folder;
        const parts = partsAt({ scope: 'workspace', folder });
        out.push(row(saved, 'folder', 'local', label, folder, order++, parts));
      }
    }
  }
  // Global's row closes the list, there to be written even while empty. It waits for the instruction to load (`undefined`,
  // against `null` for none): an empty row about to be replaced would swallow a click.
  const value = input.personalInstruction ?? undefined;
  const globalParts = partsAt({ scope: 'personal' });
  if (input.personalInstruction !== undefined || globalParts.length > 0) {
    const origin: TreeOrigin = local === undefined ? 'local' : 'global';
    out.push(
      row(value, 'personal', origin, GLOBAL_INSTRUCTION_LABEL, undefined, 1000, globalParts),
    );
  }
  return out;
}

function pluginOrigin(plugin: PluginListItemIpc | undefined, options: TreeOptions): TreeOrigin {
  return options.isHome || options.localScope === undefined || plugin?.scope === 'project'
    ? 'local'
    : 'global';
}

/** Which sub-header a saved entity belongs to. */
function levelOrigin(entity: Entity, options: TreeOptions): OriginId {
  if (entity.scopes[0] !== 'workspace') return 'global';
  return options.multi && entity.folder !== undefined ? `folder:${entity.folder}` : 'workspace';
}

function originLabel(id: OriginId, options: TreeOptions): string {
  if (!id.startsWith('folder:')) return ORIGIN_LABEL[id as keyof typeof ORIGIN_LABEL];
  const folder = id.slice('folder:'.length);
  return options.aliases[folder] ?? folder;
}

/** The app's plugin row and what it ships. The items keep their own urns, apart from a user's same-named ones. */
function appPluginCandidates(input: TreeInput, options: TreeOptions): Candidate[] {
  const air = input.agentPlugin;
  if (air === undefined) return [];
  const origin = pluginOrigin(undefined, options);
  const row = (urn: string, name: string, entity: TreeEntity): TreeItem =>
    makeItem({ identity: urn, urn, name, origin, entity }, input, options);
  const child = (
    group: TreeGroupId,
    urn: string,
    name: string,
    entity: TreeEntity,
    haystack: Candidate['haystack'],
  ): Candidate => ({
    item: row(urn, name, entity),
    group,
    originId: 'plugins',
    parent: AGENT_PLUGIN_TITLE,
    haystack,
  });
  return [
    {
      item: row(`urn:app-plugin:${AGENT_PLUGIN_TITLE}`, AGENT_PLUGIN_TITLE, {
        kind: 'app-plugin',
        items: [],
      }),
      group: 'plugin',
      originId: 'plugins',
      haystack: [AGENT_PLUGIN_TITLE],
    },
    ...air.skills.map((value) =>
      child('skill', value.urn, value.name, { kind: 'skill', value }, [
        value.name,
        value.description,
      ]),
    ),
    ...air.mcps.map((value) =>
      child('mcp', value.id, value.name, { kind: 'mcp', value }, [value.name]),
    ),
    ...air.hooks.map((value) => {
      const hook: Hook = { ...value, source: { kind: 'plugin', pluginId: value.source.pluginId } };
      return child('hook', value.id, hookRowLabel(hook), { kind: 'hook', value: hook }, [
        describeHookHandler(hook.handler),
        hook.event,
      ]);
    }),
  ];
}

const isPluginRowItem = (item: TreeItem): item is TreeItem & { entity: { items: TreeItem[] } } =>
  item.entity.kind === 'plugin' || item.entity.kind === 'app-plugin';

function candidates(input: TreeInput, options: TreeOptions): Candidate[] {
  const out: Candidate[] = instructionCandidates(input, options);
  const pluginsById = new Map(input.plugins.map((p) => [p.id, p]));
  /** A plugin item: placed where its plugin is, and off (`draft · desativado`) while the plugin is off. */
  const fromPlugin = (pluginId: string): { origin: TreeOrigin; disabled: boolean } => {
    const plugin = pluginsById.get(pluginId);
    return { origin: pluginOrigin(plugin, options), disabled: plugin?.enabled === false };
  };
  /** Nests a plugin's item under its row; one whose plugin is not listed stays in its kind group rather than vanish. */
  const parentOf = (
    source: Entity['source'] | McpServer['source'] | Hook['source'],
  ): { parent: string } | Record<string, never> =>
    source.kind === 'plugin' && pluginsById.has(source.pluginId) ? { parent: source.pluginId } : {};

  const entityRows = (kind: 'skill' | 'agent', list: ReadonlyArray<Skill | Agent>): void => {
    for (const value of list) {
      const urn = entityUrn(kind, value.name);
      const level: PartLevel =
        value.scopes[0] === 'workspace'
          ? { scope: 'workspace', ...(value.folder !== undefined ? { folder: value.folder } : {}) }
          : { scope: 'personal' };
      const parts =
        value.source.kind === 'plugin'
          ? []
          : input.parts.filter(
              (p) =>
                p.owner.kind === kind &&
                p.owner.name === value.name &&
                levelKey(p.level) === levelKey(level),
            );
      const entity = { kind, value, parts } as TreeEntity;
      const plugin =
        value.source.kind === 'plugin'
          ? fromPlugin(value.source.pluginId)
          : { origin: entityOrigin(value, options), disabled: value.enabled === false };
      const originId: OriginId =
        value.source.kind === 'plugin' ? 'plugins' : levelOrigin(value, options);
      out.push({
        originId,
        item: makeItem(
          {
            // Two plugins may ship a same-named item (same urn): the plugin keeps their rows apart.
            identity: value.source.kind === 'plugin' ? `${value.source.pluginId}:${urn}` : urn,
            urn,
            name: value.name,
            folder: value.folder,
            entity,
            ...plugin,
          },
          input,
          options,
        ),
        group: kind,
        ...parentOf(value.source),
        haystack: [
          value.name,
          value.description,
          value.source.kind === 'plugin' ? value.source.pluginId : originLabel(originId, options),
        ],
      });
    }
  };
  entityRows('skill', input.skills);
  entityRows('agent', input.agents);

  // Personal ones apply inside a workspace too; a workspace's have nowhere to apply at Início.
  for (const d of input.detected) {
    if ((d.kind !== 'skill' && d.kind !== 'agent') || (options.isHome && d.scope !== 'personal'))
      continue;
    out.push({
      originId: 'detected',
      item: makeItem(
        {
          identity: `detected:${d.id}`,
          urn: entityUrn(d.kind, d.name),
          name: d.name,
          origin: 'detected',
          folder: d.folder,
          entity: { kind: 'detected', value: d },
        },
        input,
        options,
      ),
      group: d.kind,
      haystack: [
        d.name,
        d.description,
        ORIGIN_LABEL.detected,
        d.folder === undefined ? undefined : aliasOf(d.folder, options),
      ],
    });
  }

  for (const server of input.mcps) {
    const local = isMcpLocal(server, options.mcpMatchPath);
    const origin: TreeOrigin =
      server.source.kind === 'detected' ? 'detected' : local ? 'local' : 'global';
    const urn = entityUrn('mcp', server.name);
    // Only the user's own servers can be turned off; a detected one (e.g. a claude.ai connector) reports
    // `enabled: false` just because the app does not manage it.
    const own = { origin, disabled: server.source.kind === 'workspace' && !server.enabled };
    const originId: OriginId =
      server.source.kind === 'detected'
        ? 'detected'
        : server.source.kind === 'plugin'
          ? 'plugins'
          : local && !options.isHome
            ? 'workspace'
            : 'global';
    out.push({
      originId,
      item: makeItem(
        {
          identity: `mcp:${server.id}`,
          urn,
          name: server.name,
          entity: { kind: 'mcp', value: server },
          ...(server.source.kind === 'plugin' ? fromPlugin(server.source.pluginId) : own),
        },
        input,
        options,
      ),
      group: 'mcp',
      ...parentOf(server.source),
      haystack: [
        server.name,
        server.source.kind === 'plugin' ? server.source.pluginId : originLabel(originId, options),
      ],
    });
  }

  // Hooks have no workspace scoping: all of them are Global's, read from inside a workspace.
  const hookOrigin: TreeOrigin =
    options.isHome || options.localScope === undefined ? 'local' : 'global';
  for (const value of input.hooks) {
    const urn = entityUrn('hook', value.id);
    const own = {
      origin: value.source.kind === 'detected' ? ('detected' as const) : hookOrigin,
      disabled: value.enabled === false,
    };
    const originId: OriginId =
      value.source.kind === 'detected'
        ? 'detected'
        : value.source.kind === 'plugin'
          ? 'plugins'
          : 'global';
    out.push({
      originId,
      item: makeItem(
        {
          identity: urn,
          urn,
          name: hookRowLabel(value),
          entity: { kind: 'hook', value },
          ...(value.source.kind === 'plugin' ? fromPlugin(value.source.pluginId) : own),
        },
        input,
        options,
      ),
      group: 'hook',
      ...parentOf(value.source),
      haystack: [
        describeHookHandler(value.handler),
        value.event,
        value.source.kind === 'plugin'
          ? value.source.pluginId
          : ORIGIN_LABEL[originId as 'global' | 'detected'],
      ],
    });
  }

  for (const value of input.plugins) {
    // Plugins are not an Entity kind, but the status report names them `urn:plugin:<id>` (children roll up in main).
    const urn = `urn:plugin:${value.id}`;
    const entity: TreeEntity = { kind: 'plugin', value, items: [] };
    out.push({
      item: makeItem(
        {
          identity: urn,
          urn,
          name: value.id,
          origin: pluginOrigin(value, options),
          disabled: !value.enabled,
          entity,
        },
        input,
        options,
      ),
      group: 'plugin',
      originId: 'plugins',
      haystack: [value.id],
    });
  }
  out.push(...appPluginCandidates(input, options));
  return out;
}

function passesFilter(item: TreeItem, filter: TreeFilter, channel: ChannelId | undefined): boolean {
  if (filter === 'all') return true;
  if (item.status?.status !== filter) return false;
  return channel === undefined || item.status.channels[channel]?.status === filter;
}

function totalsOf(items: readonly TreeItem[]): TreeTotals {
  const byChannel: TreeTotals['byChannel'] = { draft: {}, error: {} };
  for (const { status } of items) {
    if (status === undefined || status.status === 'installed') continue;
    const counts = byChannel[status.status];
    for (const [channel, c] of Object.entries(status.channels) as Array<
      [ChannelId, NonNullable<ItemStatus['channels'][ChannelId]>]
    >) {
      if (c.status === status.status) counts[channel] = (counts[channel] ?? 0) + 1;
    }
  }
  const count = (s: CustomizationStatus): number =>
    items.filter((i) => i.status?.status === s).length;
  return {
    all: items.length,
    global: items.filter((i) => i.origin === 'global').length,
    installed: count('installed'),
    draft: count('draft'),
    error: count('error'),
    byChannel,
  };
}

/** Enabled by name, then disabled by name. */
function compare(a: TreeItem, b: TreeItem): number {
  return (
    Number(isDisabled(a)) - Number(isDisabled(b)) ||
    a.name.localeCompare(b.name) ||
    a.key.localeCompare(b.key)
  );
}

/**
 * Every list the Customizações panel shows: the instruction rows, then type groups › origin groups › items.
 * Search first (the chips count on its result), then the chip, then grouping and sorting.
 */
export function buildCustomizationTree(input: TreeInput, options: TreeOptions): CustomizationTree {
  const all = candidates(input, options);
  const partsOf = (item: TreeItem): Part[] =>
    item.entity.kind === 'instruction' ||
    item.entity.kind === 'skill' ||
    item.entity.kind === 'agent'
      ? (item.entity.parts ?? [])
      : [];
  const isContext = (item: TreeItem): boolean =>
    (item.entity.kind === 'instruction' ||
      item.entity.kind === 'skill' ||
      item.entity.kind === 'agent') &&
    item.entity.context === true;
  const partCount = (items: readonly TreeItem[]): number =>
    items.reduce((sum, item) => sum + partsOf(item).length, 0);
  const counted = (c: Candidate): boolean => c.placeholder === undefined && !isContext(c.item);
  // What ships with the app is listed, but the panel's totals name the user's own customizations.
  const isShipped = (c: Candidate): boolean =>
    c.item.entity.kind === 'app-plugin' || c.parent === AGENT_PLUGIN_TITLE;
  const shipped = new Set(all.filter(isShipped).map((c) => c.item.key));
  const owned = (item: TreeItem): boolean => item.origin !== 'detected' && !shipped.has(item.key);
  const isPluginRow = (c: Candidate): boolean => isPluginRowItem(c.item);

  const ownMatch = (c: Candidate): boolean =>
    c.placeholder !== undefined
      ? options.filter === 'all' &&
        (options.query.trim() === '' ||
          (c.placeholder.alwaysMatch && matchesQuery(options.query, ...c.haystack)))
      : matchesQuery(options.query, ...c.haystack);
  // An instruction that matches brings all its parts; one that doesn't still shows when a part of it matches.
  const searchedParts = (c: Candidate): Part[] => {
    const textMatches =
      c.placeholder !== undefined
        ? options.query.trim() === '' ||
          (c.placeholder.alwaysMatch && matchesQuery(options.query, ...c.haystack))
        : matchesQuery(options.query, ...c.haystack);
    const parts = partsOf(c.item);
    return textMatches
      ? parts
      : parts.filter((p) => matchesQuery(options.query, partFileName(p.name)));
  };
  // A part has no state of its own, so a status chip lists none.
  const withParts = (c: Candidate): Candidate => {
    const { kind } = c.item.entity;
    if (kind !== 'instruction' && kind !== 'skill' && kind !== 'agent') return c;
    const parts = options.filter === 'all' ? searchedParts(c) : [];
    const context = parts.length > 0 && !ownMatch(c);
    const entity: TreeEntity = { ...c.item.entity, parts, ...(context ? { context } : {}) };
    return { ...c, item: { ...c.item, entity } };
  };
  // A plugin that matches brings everything it ships; one that doesn't still shows when something it ships matches.
  const matchedPlugins = new Set(
    all.filter((c) => isPluginRow(c) && ownMatch(c)).map((c) => c.item.name),
  );
  const searchedChildren = all.filter(
    (c) => c.parent !== undefined && (ownMatch(c) || matchedPlugins.has(c.parent)),
  );
  const searchedParents = new Set(searchedChildren.map((c) => c.parent));
  const searched = [
    ...all
      .filter((c) => c.parent === undefined)
      .map(withParts)
      .filter(
        (c) =>
          ownMatch(c) ||
          partsOf(c.item).length > 0 ||
          (isPluginRow(c) && searchedParents.has(c.item.name)),
      ),
    ...searchedChildren,
  ];
  // A plugin row's status is its items' rolled up in main: when an item it ships carries that status, the item
  // is the one counted, or `N com erro` would say 2 for one broken MCP.
  const rolledUp = new Set(
    all.flatMap((c) =>
      c.parent !== undefined && c.item.status !== undefined
        ? [`${c.parent}:${c.item.status.status}`]
        : [],
    ),
  );
  const forCounting = (item: TreeItem): TreeItem => {
    if (item.entity.kind !== 'plugin' || item.status === undefined) return item;
    if (!rolledUp.has(`${item.name}:${item.status.status}`)) return item;
    const { status: _rolledUp, ...rest } = item;
    return rest;
  };
  const totals = totalsOf(
    searched.filter((c) => counted(c) && !isShipped(c)).map((c) => forCounting(c.item)),
  );
  for (const c of all) {
    const parts = searchedParts(c).length;
    totals.all += parts;
    if (c.item.origin === 'global') totals.global += parts;
  }

  const childrenOf = new Map<string, Candidate[]>();
  for (const c of searchedChildren) {
    if (c.parent === undefined || !passesFilter(c.item, options.filter, options.channel)) continue;
    childrenOf.set(c.parent, [...(childrenOf.get(c.parent) ?? []), c]);
  }
  const visible = searched
    .filter((c) => c.parent === undefined)
    .filter(
      (c) =>
        c.placeholder !== undefined ||
        passesFilter(c.item, options.filter, options.channel) ||
        (isPluginRow(c) && childrenOf.has(c.item.name)),
    );

  /** The types a plugin ships, search and chip aside; one that ships none is listed under Skills to stay manageable. */
  const typesOf = (members: readonly Candidate[]): TreeGroupId[] => {
    const types = GROUPS.map((g) => g.id).filter((id) => members.some((c) => c.group === id));
    return types.length > 0 ? types : ['skill'];
  };
  /** One row per type for a plugin, each with that type's items only. */
  const pluginRows = (
    c: Candidate,
  ): Array<{ group: TreeGroupId; item: TreeItem; first: boolean }> => {
    const matched = childrenOf.get(c.item.name) ?? [];
    const types = typesOf(
      matched.length > 0 ? matched : all.filter((k) => k.parent === c.item.name),
    );
    return types.map((group, i) => {
      const items = matched
        .filter((k) => k.group === group)
        .map((k) => k.item)
        .sort(compare);
      const entity = { ...c.item.entity, items } as TreeEntity;
      return { group, first: i === 0, item: { ...c.item, key: `${c.item.key}:${group}`, entity } };
    });
  };

  const rows = visible.filter(isPluginRow).flatMap((c) => pluginRows(c));
  const originOrder: OriginId[] = [
    ...options.folders.map((f): OriginId => `folder:${f}`),
    'workspace',
    'global',
    'detected',
    'plugins',
  ];

  const groups: TreeGroup[] = [];
  for (const { id, label } of GROUPS) {
    const own = visible.filter((c) => c.group === id);
    const plugins = rows.filter((r) => r.group === id);
    if (own.length === 0 && plugins.length === 0) continue;
    const members = [
      ...own.map((c) => ({ originId: c.originId, item: c.item })),
      ...plugins.map((r) => ({ originId: 'plugins' as OriginId, item: r.item })),
    ];
    const ids = [...new Set([...originOrder, ...members.map((m) => m.originId)])];
    const origins = ids.flatMap((originId) => {
      const items = members
        .filter((m) => m.originId === originId)
        .map((m) => m.item)
        .sort(compare);
      return items.length === 0
        ? []
        : [{ id: originId, label: originLabel(originId, options), items }];
    });
    const nested = plugins.flatMap((r) => (isPluginRowItem(r.item) ? r.item.entity.items : []));
    const listed = [...own.filter(counted).map((c) => c.item), ...nested];
    const parts = partCount(own.map((c) => c.item));
    // A plugin's own error counts once, under its first type.
    const flagged = [...listed, ...plugins.filter((r) => r.first).map((r) => forCounting(r.item))];
    groups.push({
      id,
      label,
      origins,
      count: listed.filter(owned).length + parts,
      rows: listed.length + plugins.length + parts,
      problems: flagged.filter((i) => i.status?.status === 'error').length,
    });
  }

  const instructionRows = visible
    .filter((c) => c.group === 'instruction')
    .sort((a, b) => (a.order ?? 0) - (b.order ?? 0));
  const instructions = instructionRows.map((c) => c.item);
  const instructionCount = instructionRows.filter(counted).length + partCount(instructions);

  return {
    instructions,
    groups,
    totals,
    shown: instructionCount + groups.reduce((sum, g) => sum + g.count, 0),
    matched: instructionCount + groups.reduce((sum, g) => sum + g.rows, 0),
    grandTotal:
      all.filter((c) => counted(c) && !isPluginRow(c) && owned(c.item)).length +
      partCount(all.map((c) => c.item)),
    blank:
      partCount(all.map((c) => c.item)) === 0 &&
      all.every((c) => c.placeholder !== undefined || isShipped(c)),
  };
}

/** The one trailing tag a row shows: its status when it isn't `installed`. A Global row needs none: its sub-header says it. */
export function rowBadge(item: TreeItem): RowBadge {
  const status = item.status?.status;
  return status === 'error' || status === 'draft' ? status : null;
}

/** The channels where an item has `status` (registry order), e.g. where an error or a conflict is. */
export function channelsWith(item: TreeItem, status: CustomizationStatus): ChannelId[] {
  const channels = item.status?.channels ?? {};
  return CHANNEL_IDS.filter((id) => channels[id]?.status === status);
}

export function isDisabled(item: TreeItem): boolean {
  return item.status?.reason === 'disabled';
}
