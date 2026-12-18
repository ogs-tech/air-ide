import { describe, expect, it } from 'vitest';
import {
  buildCustomizationTree,
  channelsWith,
  isDisabled,
  rowBadge,
  type TreeInput,
  type TreeItem,
  type TreeOptions,
} from '../../../src/renderer/lib/customization-tree.js';
import type { ChannelId } from '../../../src/shared/channel.js';
import type { ItemStatus } from '../../../src/shared/customization-status.js';
import type { Agent, Entity, Instruction, Skill } from '../../../src/shared/entity.js';
import type { McpServer } from '../../../src/shared/mcp.js';
import type { Hook } from '../../../src/renderer/hooks/use-hooks.js';
import type { PluginListItemIpc } from '../../../src/shared/plugin-ipc-types.js';
import type { DetectedEntity } from '../../../src/shared/detected.js';
import { partId, type Part, type PartLevel } from '../../../src/shared/parts.js';

const META = { version: '1.0.0', createdAt: '2026-01-01', updatedAt: '2026-01-01' };

type ScopeArg = { ws?: string; folder?: string; plugin?: string };

function base(kind: Entity['kind'], name: string, opts: ScopeArg = {}): Entity {
  return {
    urn: `urn:${kind}:${name}`,
    kind,
    enabled: true,
    name,
    description: `${name} description`,
    scopes: opts.ws !== undefined ? ['workspace'] : ['personal'],
    ...(opts.ws !== undefined ? { scopeId: opts.ws } : {}),
    ...(opts.folder !== undefined ? { folder: opts.folder } : {}),
    metadata: META,
    source:
      opts.plugin !== undefined
        ? { kind: 'plugin', pluginId: opts.plugin, provenance: 'workspace-managed' }
        : { kind: 'workspace' },
  };
}
const skill = (name: string, opts?: ScopeArg): Skill => ({
  ...base('skill', name, opts),
  kind: 'skill',
  content: '',
});
const agent = (name: string, opts?: ScopeArg): Agent => ({
  ...base('agent', name, opts),
  kind: 'agent',
  systemPrompt: '',
});
const instruction = (name: string, opts?: ScopeArg): Instruction => ({
  ...base('instruction', name, opts),
  kind: 'instruction',
  content: '',
});

function mcp(
  name: string,
  opts: { enabled?: boolean; repoPath?: string; detected?: boolean; plugin?: string } = {},
): McpServer {
  return {
    id: `${name}-${opts.repoPath ?? 'global'}`,
    name,
    def: {},
    scope: opts.detected
      ? 'detected'
      : opts.repoPath !== undefined
        ? 'project-shared'
        : opts.plugin !== undefined
          ? 'plugin'
          : 'global',
    ...(opts.repoPath !== undefined ? { repoPath: opts.repoPath } : {}),
    source: opts.detected
      ? { kind: 'detected', detectedId: `d-${name}`, harness: 'claude', importable: true }
      : opts.plugin !== undefined
        ? { kind: 'plugin', pluginId: opts.plugin, provenance: 'workspace-managed' }
        : { kind: 'workspace' },
    enabled: opts.enabled ?? true,
  } as McpServer;
}

function hook(id: string, opts: { enabled?: boolean } = {}): Hook {
  return {
    id,
    event: 'PreToolUse',
    handler: { type: 'command', command: `./${id}.sh` },
    source: { kind: 'workspace' },
    ...(opts.enabled !== undefined ? { enabled: opts.enabled } : {}),
  };
}

function plugin(
  id: string,
  opts: { scope?: 'personal' | 'project'; enabled?: boolean } = {},
): PluginListItemIpc {
  return {
    id,
    origin: 'imported',
    scope: opts.scope ?? 'personal',
    enabled: opts.enabled ?? true,
    installedAt: '2026-01-01',
  };
}

function detected(
  name: string,
  opts: {
    kind?: 'skill' | 'agent' | 'instruction';
    scope?: 'personal' | 'workspace';
    folder?: string;
    harness?: 'claude' | 'cursor';
  } = {},
): DetectedEntity {
  return {
    id: `det-${opts.harness ?? 'claude'}-${name}`,
    kind: opts.kind ?? 'skill',
    name,
    description: '',
    harness: opts.harness ?? 'claude',
    scope: opts.scope ?? 'workspace',
    ...(opts.folder !== undefined ? { folder: opts.folder } : {}),
    path: `/x/${name}`,
    importable: true,
    preview: {},
  };
}

const NONE: Record<string, ItemStatus> = {};
const err = (...channels: ChannelId[]): ItemStatus => ({
  status: 'error',
  channels: Object.fromEntries(channels.map((c) => [c, { status: 'error' }])),
});
const detectedIn = (...channels: ChannelId[]): ItemStatus => ({
  status: 'draft',
  reason: 'detected',
  channels: Object.fromEntries(channels.map((c) => [c, { status: 'draft', reason: 'detected' }])),
});
const ok: ItemStatus = { status: 'installed', channels: { claude: { status: 'installed' } } };

function input(partial: Partial<TreeInput> = {}): TreeInput {
  return {
    skills: [],
    agents: [],
    instructions: [],
    personalInstruction: null,
    mcps: [],
    hooks: [],
    plugins: [],
    detected: [],
    parts: [],
    status: NONE,
    ...partial,
  };
}

const WS: TreeOptions = {
  isHome: false,
  localScope: { scope: 'workspace', scopeId: 'ws1' },
  mcpMatchPath: '/r/app',
  aliases: {},
  folders: [],
  multi: false,
  query: '',
  filter: 'all',
};
const HOME: TreeOptions = {
  isHome: true,
  aliases: {},
  folders: [],
  multi: false,
  query: '',
  filter: 'all',
};

type Tree = ReturnType<typeof buildCustomizationTree>;
const group = (tree: Tree, id: string) => tree.groups.find((g) => g.id === id);
/** Every top-level row of a type, in the order listed; `instruction` is the list above the types. */
const items = (tree: Tree, id: string): TreeItem[] =>
  id === 'instruction' ? tree.instructions : (group(tree, id)?.origins.flatMap((o) => o.items) ?? []);
const names = (tree: Tree, id: string) => items(tree, id).map((i) => i.name);
const origins = (tree: Tree, id: string) => group(tree, id)?.origins.map((o) => [o.label, o.items.map((i) => i.name)]);
const pluginRows = (tree: Tree, id = 'skill'): TreeItem[] => group(tree, id)?.origins.find((o) => o.id === 'plugins')?.items ?? [];
const shipped = (item: TreeItem | undefined): TreeItem[] =>
  item?.entity.kind === 'plugin' || item?.entity.kind === 'app-plugin' ? item.entity.items : [];

describe('buildCustomizationTree', () => {
  const MULTI_OPTIONS: TreeOptions = {
    ...WS,
    multi: true,
    folders: ['/r/api', '/r/web'],
    aliases: { '/r/api': 'api', '/r/web': 'web' },
  };

  it('groups by type in fixed order, with instructions apart', () => {
    const tree = buildCustomizationTree(
      input({
        skills: [skill('s')],
        agents: [agent('a')],
        mcps: [mcp('m')],
        hooks: [hook('h')],
      }),
      HOME,
    );
    expect(tree.groups.map((g) => [g.id, g.label])).toEqual([
      ['skill', 'Skills'],
      ['agent', 'Agents'],
      ['mcp', 'MCP'],
      ['hook', 'Hooks'],
    ]);
    expect(tree.instructions).toHaveLength(1);
  });

  it('groups skills by origin in the fixed order', () => {
    const tree = buildCustomizationTree(
      input({
        skills: [
          skill('g'),
          skill('wide', { ws: 'ws1' }),
          skill('in-web', { ws: 'ws1', folder: '/r/web' }),
          skill('in-api', { ws: 'ws1', folder: '/r/api' }),
          skill('shipped', { plugin: 'kit' }),
        ],
        plugins: [plugin('kit')],
        detected: [detected('found')],
      }),
      MULTI_OPTIONS,
    );
    expect(group(tree, 'skill')?.origins.map((o) => o.label)).toEqual(['api', 'web', 'Workspace', 'Global', 'Detectadas', 'De plugins']);
  });

  it('lists only Global, Detectadas and De plugins at home', () => {
    const tree = buildCustomizationTree(
      input({ skills: [skill('g')], detected: [detected('found', { scope: 'personal' })], plugins: [plugin('kit')] }),
      HOME,
    );
    expect(origins(tree, 'skill')).toEqual([
      ['Global', ['g']],
      ['Detectadas', ['found']],
      ['De plugins', ['kit']],
    ]);
  });

  it('lists a personal detected skill inside a workspace', () => {
    const tree = buildCustomizationTree(input({ detected: [detected('mine', { scope: 'personal' })] }), WS);
    expect(origins(tree, 'skill')).toEqual([['Detectadas', ['mine']]]);
  });

  it('sorts disabled items to the end of their origin', () => {
    const off = { ...skill('alpha'), enabled: false };
    const tree = buildCustomizationTree(input({ skills: [off, skill('beta'), skill('gamma')] }), {
      ...HOME,
    });
    expect(names(tree, 'skill')).toEqual(['beta', 'gamma', 'alpha']);
  });

  it('keeps local and Global items with the same name apart', () => {
    const tree = buildCustomizationTree(input({ skills: [skill('tdd'), skill('tdd', { ws: 'ws1' })] }), WS);
    expect(items(tree, 'skill').map((i) => i.origin)).toEqual(['local', 'global']);
    expect(new Set(items(tree, 'skill').map((i) => i.key)).size).toBe(2);
  });

  it('treats everything as local while the workspace loads', () => {
    const loading: TreeOptions = { isHome: false, aliases: {}, folders: [], multi: false, query: '', filter: 'all' };
    const tree = buildCustomizationTree(input({ skills: [skill('tdd'), skill('x', { ws: 'ws1' })], hooks: [hook('h')] }), loading);
    expect(tree.totals.global).toBe(0);
    expect(items(tree, 'skill').every((i) => i.origin === 'local')).toBe(true);
  });

  it('Início always lists the singleton instruction', () => {
    const tree = buildCustomizationTree(input({ skills: [skill('tdd')] }), HOME);
    expect(tree.instructions).toHaveLength(1);
    expect(tree.instructions[0]?.entity).toMatchObject({ kind: 'instruction', value: undefined });
    expect(tree.totals.global).toBe(0);
  });

  it('lists the saved personal instruction after the workspace row', () => {
    const tree = buildCustomizationTree(input({ personalInstruction: instruction('default') }), WS);
    expect(tree.instructions.map((i) => i.origin)).toEqual(['local', 'global']);
    expect(tree.instructions[0]?.entity).toMatchObject({ kind: 'instruction', value: undefined, placement: 'workspace' });
  });

  it('lists workspace, folders and global, global last, even when global is empty', () => {
    const tree = buildCustomizationTree(input(), { ...WS, multi: true, folders: ['/r/api'], aliases: { '/r/api': 'api' } });
    expect(tree.instructions.map((i) => (i.entity.kind === 'instruction' ? i.entity.placement : null))).toEqual(['workspace', 'folder', 'personal']);
    expect(tree.instructions.at(-1)?.entity).toMatchObject({ value: undefined });
    expect(tree.totals.all).toBe(0);
  });

  it('placeholder instruction rows are not counted and hide while searching or filtering', () => {
    const tree = buildCustomizationTree(input(), WS);
    expect(tree.instructions).toHaveLength(2);
    expect(tree.totals.all).toBe(0);
    expect(tree.shown).toBe(0);
    expect(buildCustomizationTree(input(), { ...WS, query: 'x' }).instructions).toEqual([]);
    expect(buildCustomizationTree(input(), { ...WS, filter: 'draft' }).instructions).toEqual([]);
  });

  it('lists a plugin once per type it ships with that type count', () => {
    const tree = buildCustomizationTree(
      input({
        skills: [skill('own'), skill('from-plugin', { plugin: 'p1' })],
        mcps: [mcp('pm', { plugin: 'p1' })],
        plugins: [plugin('p1')],
      }),
      HOME,
    );
    expect(origins(tree, 'skill')).toEqual([['Global', ['own']], ['De plugins', ['p1']]]);
    expect(shipped(pluginRows(tree, 'skill')[0]).map((i) => i.name)).toEqual(['from-plugin']);
    expect(shipped(pluginRows(tree, 'mcp')[0]).map((i) => i.name)).toEqual(['pm']);
    expect(group(tree, 'agent')).toBeUndefined();
    expect(pluginRows(tree, 'skill')[0]?.key).not.toBe(pluginRows(tree, 'mcp')[0]?.key);
  });

  it('lists a plugin that ships nothing under Skills', () => {
    const tree = buildCustomizationTree(input({ plugins: [plugin('empty')] }), HOME);
    expect(pluginRows(tree, 'skill').map((i) => i.name)).toEqual(['empty']);
    expect(group(tree, 'skill')?.count).toBe(0);
  });

  it('counts plugin items and not detected ones', () => {
    const tree = buildCustomizationTree(
      input({
        skills: [skill('own'), skill('from-plugin', { plugin: 'p1' })],
        plugins: [plugin('p1')],
        detected: [detected('found', { scope: 'personal' })],
      }),
      HOME,
    );
    expect(group(tree, 'skill')).toMatchObject({ count: 2, rows: 4 });
    expect(tree.shown).toBe(2);
    expect(tree.grandTotal).toBe(2);
  });

  it('two plugins shipping a same-named agent each list it, under distinct row keys', () => {
    const tree = buildCustomizationTree(
      input({
        agents: [
          agent('code-simplifier', { plugin: 'code-simplifier' }),
          agent('code-simplifier', { plugin: 'pr-review-toolkit' }),
        ],
        plugins: [plugin('code-simplifier'), plugin('pr-review-toolkit')],
      }),
      HOME,
    );
    const children = pluginRows(tree, 'agent').map(shipped);
    expect(children.map((c) => c.map((i) => i.name))).toEqual([['code-simplifier'], ['code-simplifier']]);
    expect(children[0]?.[0]?.key).not.toBe(children[1]?.[0]?.key);
  });

  it('keeps an item whose plugin is not listed, under De plugins', () => {
    const tree = buildCustomizationTree(input({ skills: [skill('orphan', { plugin: 'gone' })] }), HOME);
    expect(origins(tree, 'skill')).toEqual([['De plugins', ['orphan']]]);
  });

  it('finds items by origin name and by plugin name', () => {
    const base = input({
      skills: [skill('wide', { ws: 'ws1' }), skill('mine'), skill('alpha', { plugin: 'kit' })],
      plugins: [plugin('kit')],
    });
    const byOrigin = buildCustomizationTree(base, { ...WS, query: 'global' });
    expect(names(byOrigin, 'skill')).toEqual(['mine']);
    const byPlugin = buildCustomizationTree(base, { ...WS, query: 'kit' });
    expect(shipped(pluginRows(byPlugin)[0]).map((i) => i.name)).toEqual(['alpha']);
    const byFolder = buildCustomizationTree(input({ skills: [skill('deploy', { ws: 'ws1', folder: '/r/web' })] }), { ...MULTI_OPTIONS, query: 'web' });
    expect(names(byFolder, 'skill')).toEqual(['deploy']);
  });

  it('search: a matching item shows its plugin with only the match; a matching plugin shows all it ships', () => {
    const base = input({
      skills: [skill('alpha', { plugin: 'kit' }), skill('beta', { plugin: 'kit' })],
      plugins: [plugin('kit')],
    });
    const nested = (tree: Tree) => shipped(pluginRows(tree)[0]).map((i) => i.name);
    expect(nested(buildCustomizationTree(base, { ...HOME, query: 'alpha' }))).toEqual(['alpha']);
    expect(nested(buildCustomizationTree(base, { ...HOME, query: 'kit' }))).toEqual(['alpha', 'beta']);
    expect(group(buildCustomizationTree(base, { ...HOME, query: 'zzz' }), 'skill')).toBeUndefined();
  });

  it("a disabled plugin's items stay listed under it and read desativado (Review Focus 5)", () => {
    const tree = buildCustomizationTree(
      input({
        skills: [skill('brainstorming', { plugin: 'superpowers' })],
        plugins: [plugin('superpowers', { enabled: false })],
        status: { 'urn:skill:brainstorming': ok },
      }),
      HOME,
    );
    const item = shipped(pluginRows(tree)[0])[0];
    expect(item?.name).toBe('brainstorming');
    expect(item !== undefined && isDisabled(item)).toBe(true);
  });

  it('computes chip totals on the searched set', () => {
    const tree = buildCustomizationTree(
      input({
        skills: [skill('review-pr', { ws: 'ws1' }), skill('commit-msg', { ws: 'ws1' })],
        mcps: [mcp('off', { enabled: false })],
        status: { 'urn:skill:review-pr': err('cursor'), 'urn:skill:commit-msg': ok },
      }),
      { ...WS, query: 'rev' },
    );
    expect(tree.totals).toEqual({
      all: 1,
      global: 0,
      installed: 0,
      draft: 0,
      error: 1,
      byChannel: { draft: {}, error: { cursor: 1 } },
    });
  });

  it('a status chip keeps only the items with that status and counts errors per group', () => {
    const status = {
      'urn:skill:a': err('claude'),
      'urn:mcp:m': err('cursor'),
      'urn:skill:b': ok,
      'urn:mcp:n': detectedIn('cursor'),
    };
    const skills = [skill('a', { ws: 'ws1' }), skill('b', { ws: 'ws1' })];
    const mcps = [mcp('m', { repoPath: '/r/app' }), mcp('n', { repoPath: '/r/app' })];
    const errors = buildCustomizationTree(input({ skills, mcps, status }), {
      ...WS,
      filter: 'error',
    });
    expect(names(errors, 'skill')).toEqual(['a']);
    expect(names(errors, 'mcp')).toEqual(['m']);
    expect(group(errors, 'skill')).toMatchObject({ count: 1, problems: 1 });
    expect(errors.shown).toBe(2);
    expect(
      names(
        buildCustomizationTree(input({ skills, mcps, status }), { ...WS, filter: 'installed' }),
        'skill',
      ),
    ).toEqual(['b']);
    expect(
      names(
        buildCustomizationTree(input({ skills, mcps, status }), { ...WS, filter: 'draft' }),
        'mcp',
      ),
    ).toEqual(['n']);
  });

  it('the channel sub-filter keeps the items with that status on that channel, and counts per channel', () => {
    const status = {
      'urn:skill:a': err('claude'),
      'urn:skill:b': err('claude', 'cursor'),
      // Error overall, but only a conflict on Cursor: it is not an error *on Cursor*.
      'urn:skill:c': {
        status: 'error',
        channels: { claude: { status: 'error' }, cursor: { status: 'draft', reason: 'detected' } },
      } satisfies ItemStatus,
    };
    const skills = [
      skill('a', { ws: 'ws1' }),
      skill('b', { ws: 'ws1' }),
      skill('c', { ws: 'ws1' }),
    ];
    const tree = buildCustomizationTree(input({ skills, status }), {
      ...WS,
      filter: 'error',
      channel: 'cursor',
    });
    expect(names(tree, 'skill')).toEqual(['b']);
    expect(tree.totals.byChannel.error).toEqual({ claude: 3, cursor: 1 });
    expect(tree.totals.byChannel.draft).toEqual({});
  });

  it('an active chip with zero matches yields no groups and shown 0', () => {
    const tree = buildCustomizationTree(
      input({ skills: [skill('a', { ws: 'ws1' }), skill('g')] }),
      { ...WS, filter: 'draft' },
    );
    expect(tree.groups).toEqual([]);
    expect(tree.instructions).toEqual([]);
    expect(tree.shown).toBe(0);
    expect(tree.matched).toBe(0);
    expect(tree.grandTotal).toBe(2);
  });

  it('lists detected items in their group but counts only the app\'s own', () => {
    const tree = buildCustomizationTree(
      input({ skills: [skill('a')], detected: [detected('d', { scope: 'personal' })] }),
      HOME,
    );
    expect(names(tree, 'skill')).toEqual(['a', 'd']);
    expect(group(tree, 'skill')).toMatchObject({ count: 1, rows: 2 });
    expect(tree.grandTotal).toBe(1);
    expect(tree.matched).toBe(tree.groups.reduce((n, g) => n + g.rows, 0));
  });

  it('leaves out a type and an origin with nothing in them', () => {
    const tree = buildCustomizationTree(input({ mcps: [mcp('m')] }), HOME);
    expect(tree.groups.map((g) => g.id)).toEqual(['mcp']);
    expect(group(tree, 'mcp')?.origins.map((o) => o.id)).toEqual(['global']);
  });

  it('makes disabled MCP, hook and plugin a draft, whatever the report says', () => {
    const tree = buildCustomizationTree(
      input({
        mcps: [mcp('m', { enabled: false })],
        hooks: [hook('h', { enabled: false }), hook('on')],
        plugins: [plugin('p', { enabled: false })],
        status: { 'urn:mcp:m': err('claude') },
      }),
      HOME,
    );
    expect(items(tree, 'mcp')[0] && isDisabled(items(tree, 'mcp')[0]!)).toBe(true);
    expect(items(tree, 'hook').map(isDisabled)).toEqual([false, true]);
    expect(pluginRows(tree)[0]?.status).toEqual({
      status: 'draft',
      reason: 'disabled',
      channels: {},
    });
    expect(tree.totals).toMatchObject({ draft: 3, error: 0 });
  });

  it('counts an error once: a plugin row rolling up its item’s error is not a second one', () => {
    const tree = buildCustomizationTree(
      input({
        mcps: [mcp('m', { plugin: 'p' })],
        plugins: [plugin('p'), plugin('broken')],
        status: {
          'urn:mcp:m': err('claude'),
          'urn:plugin:p': err('claude'),
          'urn:plugin:broken': err('claude'),
        },
      }),
      HOME,
    );
    // `p` only mirrors its MCP's error; `broken` has one of its own (nothing it ships explains it).
    expect(tree.totals).toMatchObject({ error: 2, byChannel: { error: { claude: 2 } } });
    // `broken` ships nothing, so it sits under Skills; `p` only mirrors its MCP's error.
    expect(group(tree, 'skill')).toMatchObject({ count: 0, problems: 1 });
    expect(group(tree, 'mcp')).toMatchObject({ count: 1, problems: 1 });
    expect(pluginRows(tree, 'mcp')[0]?.status?.status).toBe('error');
  });

  it('a detected MCP server reporting enabled false is not "desativado" — only the user’s own can be turned off', () => {
    const tree = buildCustomizationTree(
      input({ mcps: [{ ...mcp('claude-ai-Gmail', { detected: true }), enabled: false }] }),
      HOME,
    );
    const item = items(tree, 'mcp')[0];
    expect(item && isDisabled(item)).toBe(false);
    expect(item?.status).toMatchObject({ status: 'draft', reason: 'detected' });
  });

  it('detected rows are drafts even before the report arrives; nothing else has a status meanwhile', () => {
    const withDetected = buildCustomizationTree(input({ detected: [detected('ghost')] }), WS);
    expect(withDetected.totals).toMatchObject({ draft: 1, error: 0 });
    expect(items(withDetected, 'skill')[0]?.origin).toBe('detected');
    const empty = buildCustomizationTree(input({ skills: [skill('a', { ws: 'ws1' })] }), WS);
    expect(empty.totals).toMatchObject({ installed: 0, draft: 0, error: 0 });
    expect(items(empty, 'skill')[0]?.status).toBeUndefined();
  });

  it('lists detected items under their own origin, one row per harness', () => {
    const tree = buildCustomizationTree(
      input({
        skills: [skill('z', { ws: 'ws1' }), skill('g')],
        detected: [detected('a'), detected('a', { harness: 'cursor' }), detected('home', { scope: 'personal' })],
      }),
      WS,
    );
    expect(origins(tree, 'skill')).toEqual([
      ['Workspace', ['z']],
      ['Global', ['g']],
      ['Detectadas', ['a', 'a', 'home']],
    ]);
    expect(new Set(items(tree, 'skill').map((i) => i.key)).size).toBe(5);
  });

  it('marks detected MCP and hooks as detected', () => {
    const detectedHook: Hook = {
      ...hook('dh'),
      source: { kind: 'detected', detectedId: 'x', harness: 'cursor', importable: true },
    };
    const tree = buildCustomizationTree(
      input({ mcps: [mcp('dm', { detected: true, repoPath: '/r/app' })], hooks: [detectedHook] }),
      WS,
    );
    expect(items(tree, 'mcp')[0]?.origin).toBe('detected');
    expect(items(tree, 'hook')[0]?.origin).toBe('detected');
  });

  it('lists every detected MCP server under Detectadas, wherever it was found', () => {
    const tree = buildCustomizationTree(
      input({ mcps: [mcp('home', { detected: true }), mcp('here', { detected: true, repoPath: '/r/app' })] }),
      WS,
    );
    expect(origins(tree, 'mcp')).toEqual([['Detectadas', ['here', 'home']]]);
  });

  it('tags rows with their folder in a multi-folder workspace', () => {
    const multi: TreeOptions = {
      ...WS,
      multi: true,
      folders: ['/r/api'],
      aliases: { '/r/api': 'api' },
    };
    const tree = buildCustomizationTree(
      input({
        skills: [skill('s', { ws: 'ws1', folder: '/r/api' })],
        detected: [detected('d', { folder: '/r/api' })],
      }),
      multi,
    );
    expect(items(tree, 'skill').map((i) => i.folderAlias)).toEqual(['api', 'api']);
    const instr = tree.instructions;
    expect(instr.map((i) => i.entity)).toEqual([
      expect.objectContaining({ placement: 'workspace' }),
      expect.objectContaining({ placement: 'folder', folder: '/r/api' }),
      expect.objectContaining({ placement: 'personal' }),
    ]);
    expect(instr[1]?.folderAlias).toBe('api');
  });

  describe('instruction row labels', () => {
    const multi: TreeOptions = {
      ...WS,
      multi: true,
      folders: ['/r/ui', '/r/core-services-folder'],
      aliases: { '/r/ui': 'ui-marketplace', '/r/core-services-folder': 'core-services-folder' },
    };

    it('labels the personal row "global.md" at Início and inside a workspace', () => {
      expect(names(buildCustomizationTree(input(), HOME), 'instruction')).toEqual([
        'global.md',
      ]);
      const inWs = buildCustomizationTree(input({ personalInstruction: instruction('default') }), WS);
      expect(names(inWs, 'instruction').at(-1)).toBe('global.md');
    });

    it('labels the workspace row "workspace.md" with one folder', () => {
      const tree = buildCustomizationTree(input(), WS);
      expect(names(tree, 'instruction')).toEqual(['workspace.md', 'global.md']);
    });

    it('keeps "workspace.md" with one folder when a folder-scoped legacy instruction exists', () => {
      const tree = buildCustomizationTree(
        input({ instructions: [instruction('legacy', { ws: 'ws1', folder: '/r/app' })] }),
        WS,
      );
      expect(names(tree, 'instruction')).toEqual(['workspace.md', 'global.md']);
    });

    it('labels the workspace row "workspace.md" and each folder row with its alias when multi', () => {
      const tree = buildCustomizationTree(
        input({
          instructions: [
            instruction('main', { ws: 'ws1' }),
            instruction('extra', { ws: 'ws1' }),
            instruction('ui-own', { ws: 'ws1', folder: '/r/ui' }),
          ],
        }),
        multi,
      );
      expect(names(tree, 'instruction')).toEqual([
        'workspace.md',
        'main',
        'ui-marketplace',
        'core-services-folder',
        'global.md',
      ]);
    });

    it('labels the placeholder workspace row "workspace.md" when multi', () => {
      const tree = buildCustomizationTree(input(), multi);
      expect(names(tree, 'instruction')).toEqual([
        'workspace.md',
        'ui-marketplace',
        'core-services-folder',
        'global.md',
      ]);
    });

    it('falls back to the folder path when a folder has no alias', () => {
      const tree = buildCustomizationTree(input(), { ...multi, aliases: {} });
      expect(names(tree, 'instruction')).toEqual([
        'workspace.md',
        '/r/ui',
        '/r/core-services-folder',
        'global.md',
      ]);
    });

    it('finds the folder row by alias and the global row by "globais"', () => {
      const withSaved = input({
        instructions: [instruction('ui-own', { ws: 'ws1', folder: '/r/ui' })],
      });
      const byAlias = buildCustomizationTree(withSaved, { ...multi, query: 'ui-market' });
      expect(names(byAlias, 'instruction')).toEqual(['ui-marketplace']);
      const global = buildCustomizationTree(input({ personalInstruction: instruction('default') }), {
        ...WS,
        query: 'globais',
      });
      expect(names(global, 'instruction')).toEqual(['global.md']);
      const wide = buildCustomizationTree(
        input({ instructions: [instruction('main', { ws: 'ws1' })] }),
        { ...multi, query: 'workspace' },
      );
      expect(names(wide, 'instruction')).toEqual(['workspace.md']);
    });
  });

  it('grandTotal ignores query and filter', () => {
    const tree = buildCustomizationTree(
      input({ skills: [skill('a', { ws: 'ws1' }), skill('b', { ws: 'ws1' })], hooks: [hook('h')] }),
      { ...WS, query: 'a', filter: 'error' },
    );
    expect(tree.grandTotal).toBe(3);
  });
});

describe('rowBadge', () => {
  const item = (patch: Partial<TreeItem>): TreeItem => ({
    key: 'k',
    urn: 'urn:skill:x',
    name: 'x',
    origin: 'local',
    entity: { kind: 'skill', value: skill('x') },
    ...patch,
  });
  it('shows the status unless installed', () => {
    expect(rowBadge(item({ status: err('claude') }))).toBe('error');
    expect(rowBadge(item({ origin: 'global', status: detectedIn('cursor') }))).toBe('draft');
    // The Global section names the origin; its rows carry no tag of their own.
    expect(rowBadge(item({ origin: 'global' }))).toBeNull();
    expect(rowBadge(item({ status: ok }))).toBeNull();
    expect(rowBadge(item({}))).toBeNull();
  });

  it('channelsWith lists the channels with a status in registry order', () => {
    const status: ItemStatus = {
      status: 'error',
      channels: { cursor: { status: 'error' }, claude: { status: 'error' } },
    };
    expect(channelsWith(item({ status }), 'error')).toEqual(['claude', 'cursor']);
    expect(channelsWith(item({ status }), 'draft')).toEqual([]);
  });
});

const part = (name: string, level: PartLevel = { scope: 'workspace' }): Part => ({
  id: partId(level, name),
  level,
  name,
  content: '',
  absPath: `/x/${name}.md`,
  target: `.air-ide/instructions/${name}.md`,
  ownerUrn: null,
  order: null,
  usedByOthers: 0, type: 'part', owner: { kind: 'instruction' },
});

const partsUnder = (tree: Tree) =>
  tree.instructions.map((i) => [i.name, i.entity.kind === 'instruction' ? i.entity.parts.map((p) => p.name) : []]);

describe('buildCustomizationTree instruction parts', () => {
  const MULTI: TreeOptions = { ...WS, multi: true, folders: ['/r/api'], aliases: { '/r/api': 'api' } };
  const parts = [
    part('shared'),
    part('api-tests', { scope: 'workspace', folder: '/r/api' }),
    part('tone', { scope: 'personal' }),
  ];
  const all = input({
    instructions: [instruction('ws', { ws: 'ws1' })],
    personalInstruction: instruction('default'),
    parts,
  });

  it('nests parts under the instruction of their own level', () => {
    const tree = buildCustomizationTree(all, MULTI);
    expect(partsUnder(tree)).toEqual([
      ['workspace.md', ['shared']],
      ['api', ['api-tests']],
      ['global.md', ['tone']],
    ]);
  });

  it('lists a Global part even before Global has an instruction', () => {
    const tree = buildCustomizationTree(input({ parts: [part('tone', { scope: 'personal' })] }), WS);
    expect(partsUnder(tree).at(-1)).toEqual(['global.md', ['tone']]);
  });

  it('parts count in grandTotal and shown', () => {
    const tree = buildCustomizationTree(all, MULTI);
    // Two saved instructions plus three parts.
    expect(tree.grandTotal).toBe(5);
    expect(tree.shown).toBe(5);
    expect(tree.totals.all).toBe(5);
    expect(tree.totals.global).toBe(2);
  });

  it('search matches a part and keeps its instruction as context', () => {
    const tree = buildCustomizationTree(all, { ...MULTI, query: 'api-tests' });
    expect(partsUnder(tree)).toEqual([['api', ['api-tests']]]);
    expect(tree.shown).toBe(1);
    expect(tree.totals.all).toBe(1);
    expect(tree.matched).toBeGreaterThan(0);
  });

  it('a matching instruction brings all its parts', () => {
    const tree = buildCustomizationTree(all, { ...MULTI, query: 'default' });
    expect(partsUnder(tree)).toEqual([['global.md', ['tone']]]);
  });

  it('lists no part under a status filter', () => {
    const tree = buildCustomizationTree(
      { ...all, status: { 'urn:instruction:ws': err('claude') } },
      { ...MULTI, filter: 'error' },
    );
    expect(partsUnder(tree)).toEqual([['workspace.md', []]]);
    expect(tree.shown).toBe(1);
  });

  it('parts keep the order they arrive in, not the alphabet', () => {
    const tree = buildCustomizationTree(input({ parts: [part('zeta'), part('alpha')] }), WS);
    expect(partsUnder(tree)).toEqual([['workspace.md', ['zeta', 'alpha']], ['global.md', []]]);
  });
});

describe('buildCustomizationTree: the AIR plugin', () => {
  const app = { kind: 'plugin' as const, pluginId: 'air', provenance: 'app' as const };
  const airSkill = (name: string): Skill => ({ ...skill(name), urn: `urn:skill:air:${name}`, description: `${name} help`, source: app });
  const agentPlugin = {
    skills: [airSkill('commit'), airSkill('instructions')],
    mcps: [{ id: 'urn:mcp:air:ide', name: 'ide', def: {}, scope: 'plugin' as const, source: app, enabled: true }],
    hooks: [
      { id: 'urn:hook:air:review', event: 'PreToolUse', matcher: 'Write', handler: { type: 'command' as const, command: 'review', timeout: 1 }, source: { kind: 'plugin' as const, pluginId: 'air' } },
    ],
  };
  const air = (tree: Tree, id = 'skill') => pluginRows(tree, id).find((i) => i.name === 'AIR');
  const nested = (tree: Tree): TreeItem[] => ['skill', 'mcp', 'hook'].flatMap((id) => shipped(air(tree, id)));

  it.each([
    ['at Início', HOME],
    ['inside a workspace', WS],
  ] as const)('lists AIR under each type it ships, %s', (_where, options) => {
    const tree = buildCustomizationTree(input({ agentPlugin }), options);
    expect(nested(tree).map((i) => i.urn)).toEqual(['urn:skill:air:commit', 'urn:skill:air:instructions', 'urn:mcp:air:ide', 'urn:hook:air:review']);
    expect(air(tree, 'agent')).toBeUndefined();
  });

  it.each([
    ['at Início', HOME],
    ['inside a workspace', WS],
  ] as const)('leaves AIR out of the totals that name the user’s customizations, %s', (_where, options) => {
    const tree = buildCustomizationTree(input({ agentPlugin, skills: [skill('mine')] }), options);
    expect([tree.grandTotal, tree.shown, tree.totals.all, group(tree, 'skill')?.count]).toEqual([1, 1, 1, 1]);
  });

  it('keeps a user’s commit skill beside AIR’s, and neither shows the other’s state', () => {
    const tree = buildCustomizationTree(
      input({ agentPlugin, skills: [skill('commit')], status: { 'urn:skill:commit': err('claude'), 'urn:mcp:ide': err('claude') } }),
      HOME,
    );
    const own = items(tree, 'skill')[0]!;
    const theirs = nested(tree)[0]!;
    expect([own.urn, theirs.urn]).toEqual(['urn:skill:commit', 'urn:skill:air:commit']);
    expect(own.key).not.toBe(theirs.key);
    expect(nested(tree).map((i) => i.status)).toEqual([undefined, undefined, undefined, undefined]);
  });

  it('searching "commit" shows AIR with only its commit skill', () => {
    const tree = buildCustomizationTree(input({ agentPlugin }), { ...HOME, query: 'commit' });
    expect(nested(tree).map((i) => i.name)).toEqual(['commit']);
  });

  it('an installed plugin called air keeps its own row and items', () => {
    const tree = buildCustomizationTree(input({ agentPlugin, plugins: [plugin('air')], skills: [skill('deploy', { plugin: 'air' })] }), HOME);
    const installed = pluginRows(tree).find((i) => i.entity.kind === 'plugin')!;
    expect(installed.name).toBe('air');
    expect(shipped(installed).map((i) => i.name)).toEqual(['deploy']);
    expect(nested(tree)).toHaveLength(4);
  });

  it('blank is true with only AIR, false with one user skill', () => {
    expect(buildCustomizationTree(input({ agentPlugin }), HOME).blank).toBe(true);
    expect(buildCustomizationTree(input({ agentPlugin, skills: [skill('mine')] }), HOME).blank).toBe(false);
  });
});

describe('buildCustomizationTree guide', () => {
  const guideOf = (item: TreeItem | undefined): string | undefined => item?.guide?.id;
  const tdd = (level: PartLevel): Part => part('tdd', level);

  it('hangs the instruction part named after an item on the item', () => {
    const tree = buildCustomizationTree(input({ skills: [skill('tdd', { ws: 'ws1' }), skill('lint', { ws: 'ws1' })], parts: [tdd({ scope: 'workspace' })] }), WS);
    const [lint, tddRow] = items(tree, 'skill');
    expect([guideOf(tddRow), guideOf(lint)]).toEqual([tdd({ scope: 'workspace' }).id, undefined]);
  });

  it('reads the part under the slug of the name', () => {
    const tree = buildCustomizationTree(input({ agents: [agent('Revisor de Código', { ws: 'ws1' })], parts: [part('revisor-de-codigo')] }), WS);
    expect(guideOf(items(tree, 'agent')[0])).toBeDefined();
  });

  it('prefers the workspace level over Global', () => {
    const tree = buildCustomizationTree(input({ skills: [skill('tdd')], parts: [tdd({ scope: 'personal' }), tdd({ scope: 'workspace' })] }), WS);
    expect(guideOf(items(tree, 'skill')[0])).toBe(tdd({ scope: 'workspace' }).id);
    const home = buildCustomizationTree(input({ skills: [skill('tdd')], parts: [tdd({ scope: 'personal' })] }), HOME);
    expect(guideOf(items(home, 'skill')[0])).toBe(tdd({ scope: 'personal' }).id);
  });

  it('serves a plugin, and a skill it ships, the same way', () => {
    const tree = buildCustomizationTree(input({ plugins: [plugin('superpowers')], skills: [skill('tdd', { plugin: 'superpowers' })], parts: [part('superpowers'), tdd({ scope: 'personal' })] }), HOME);
    const row = pluginRows(tree).find((i) => i.entity.kind === 'plugin')!;
    expect(guideOf(row)).toBeDefined();
    expect(guideOf(shipped(row)[0])).toBeDefined();
  });

  it('gives no guide to a detected item', () => {
    const tree = buildCustomizationTree(input({ detected: [detected('tdd')], parts: [tdd({ scope: 'workspace' })] }), WS);
    const row = group(tree, 'skill')!.origins.find((o) => o.id === 'detected')!.items[0]!;
    expect(row.guide).toBeUndefined();
  });

  it('ignores a part of a skill that happens to share the name', () => {
    const owned: Part = { ...tdd({ scope: 'workspace' }), owner: { kind: 'skill', name: 'tdd' } };
    const tree = buildCustomizationTree(input({ skills: [skill('tdd', { ws: 'ws1' })], parts: [owned] }), WS);
    expect(guideOf(items(tree, 'skill')[0])).toBeUndefined();
  });
});
