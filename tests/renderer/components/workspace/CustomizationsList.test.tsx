import { describe, it, expect, afterEach, beforeEach, vi } from 'vitest';
import { fireEvent, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { registerAppSkillStarter } from '../../../../src/renderer/lib/app-skill-starter.js';
import { CustomizationsList, type CustomizationsListProps } from '../../../../src/renderer/components/workspace/CustomizationsList.js';
import { mockApi, ok, renderWithShell, type CallSpy } from '../../test-utils.js';

const metadata = { version: '0.1.0', createdAt: '', updatedAt: '' };
const source = { kind: 'workspace' as const };
const localSkill = { urn: 'urn:skill:deploy', kind: 'skill', name: 'deploy', description: 'Ship it', scopes: ['workspace'], scopeId: 'w1', metadata, source, content: '' };
const globalSkill = { urn: 'urn:skill:lint', kind: 'skill', name: 'lint', description: 'Style rules', scopes: ['personal'], metadata, source, content: '' };
const localAgent = { urn: 'urn:agent:reviewer', kind: 'agent', name: 'reviewer', description: 'Reviews PRs', scopes: ['workspace'], scopeId: 'w1', metadata, source, systemPrompt: '' };
const hook = { id: 'h1', event: 'PreToolUse', handler: { type: 'command', command: 'echo hi' }, enabled: true, source };
const personalInstruction = { urn: 'urn:instruction:default', kind: 'instruction', name: 'default', description: 'House rules', scopes: ['personal'], metadata, source, content: '# rules' };
const server = (name: string, enabled = true) => ({ id: `${name}-id`, name, def: {}, scope: 'global', source, enabled });

/** Row test id: `tree-row-<origin>:<folder alias>:<identity>`. */
const row = (origin: 'local' | 'global' | 'detected', identity: string, alias = ''): string => `tree-row-${origin}:${alias}:${identity}`;

type Handler = (method: string, params?: unknown) => unknown;
let call: CallSpy;
const respond = (overrides: Record<string, unknown> = {}, fallback?: Handler): void => {
  call.mockImplementation(async (method: string, params?: unknown) => {
    if (method in overrides) return ok(overrides[method]);
    const fromFallback = fallback?.(method, params);
    if (fromFallback !== undefined) return ok(fromFallback);
    if (method === 'skill.list') return ok([localSkill, globalSkill]);
    if (method === 'agent.list') return ok([localAgent]);
    if (method === 'hook.list') return ok([hook]);
    if (method === 'instruction.get') return ok(personalInstruction);
    if (method === 'instruction.list') return ok([personalInstruction]);
    return ok([]);
  });
};
beforeEach(() => {
  window.localStorage.clear();
  call = mockApi();
  respond();
});

const workspaceProps = (): CustomizationsListProps => ({
  isHome: false,
  localScope: { scope: 'workspace', scopeId: 'w1' },
  onEditEntity: vi.fn(),
  onNewActionForEntity: vi.fn(),
  onOpenInstruction: vi.fn(), onOpenDetected: vi.fn(),
  onNewActionForInstruction: vi.fn(),
  onOpenPart: vi.fn(),
});
const homeProps = (): CustomizationsListProps => ({ ...workspaceProps(), isHome: true, localScope: undefined as never });
const follows = (a: Element, b: Element): boolean => (a.compareDocumentPosition(b) & Node.DOCUMENT_POSITION_FOLLOWING) !== 0;

describe('CustomizationsList', () => {
  it('groups each type by origin under its own sub-header, with no Global section', async () => {
    renderWithShell(<CustomizationsList {...workspaceProps()} />);
    const own = await screen.findByTestId(row('local', 'urn:skill:deploy'));
    const skills = screen.getByTestId('tree-group-skill');
    const workspaceHeader = screen.getByTestId('tree-origin-skill-workspace');
    const globalHeader = screen.getByTestId('tree-origin-skill-global');
    expect(workspaceHeader).toHaveTextContent('Workspace');
    expect(globalHeader).toHaveTextContent('Global');
    expect(follows(skills, workspaceHeader) && follows(workspaceHeader, own) && follows(own, globalHeader)).toBe(true);
    expect(follows(globalHeader, screen.getByTestId(row('global', 'urn:skill:lint')))).toBe(true);
    expect(screen.getByTestId('tree-group-hook')).toHaveTextContent('Hooks');
    expect(screen.getByTestId(row('global', 'urn:hook:h1'))).toBeVisible();
    expect(screen.queryByTestId('control-panel-section-global')).not.toBeInTheDocument();
    expect(screen.queryByText('Integrações')).not.toBeInTheDocument();
    expect(screen.getByTestId('control-panel-count')).toHaveTextContent('5');
  });

  it('puts the instruction rows above the types, the global one last', async () => {
    renderWithShell(<CustomizationsList {...workspaceProps()} seedWorkspaceInstruction={() => ({ ...personalInstruction, name: 'acme', scopes: ['workspace'], scopeId: 'w1' }) as never} />);
    const own = await screen.findByTestId('workspace-instruction-row');
    expect(own).toHaveTextContent(/^workspace\.md$/);
    const inherited = await screen.findByTestId('personal-instruction-row');
    expect(inherited).toHaveTextContent('global.md');
    expect(screen.queryByTestId('tree-group-instruction')).not.toBeInTheDocument();
    expect(follows(own, inherited) && follows(inherited, await screen.findByTestId('tree-group-skill'))).toBe(true);
  });

  it('keeps only the origins a search matches, and brings the others back when cleared', async () => {
    const user = userEvent.setup();
    renderWithShell(<CustomizationsList {...workspaceProps()} />);
    await screen.findByTestId('tree-origin-skill-global');
    await user.type(screen.getByTestId('control-panel-search'), 'deploy');
    await waitFor(() => expect(screen.queryByTestId('tree-origin-skill-global')).not.toBeInTheDocument());
    expect(screen.getByTestId('tree-origin-skill-workspace')).toBeInTheDocument();
    await user.click(screen.getByTestId('control-panel-search-clear'));
    expect(await screen.findByTestId('tree-origin-skill-global')).toBeInTheDocument();
  });

  it('at Início: the Instruções row, then the type groups in fixed order, items under Global', async () => {
    respond({ 'mcp.list': [server('ctx')], 'plugin.list': [{ id: 'kit', scope: 'personal', origin: 'imported', enabled: true }] });
    renderWithShell(<CustomizationsList {...homeProps()} />);
    await screen.findByTestId(row('local', 'mcp:ctx-id'));
    const ids = screen.getAllByTestId(/^tree-group-(instruction|skill|agent|mcp|hook)$/).map((el) => el.dataset['testid']);
    expect(ids).toEqual(['tree-group-skill', 'tree-group-agent', 'tree-group-mcp', 'tree-group-hook']);
    expect(screen.getByTestId('tree-origin-mcp-global')).toBeInTheDocument();
    expect(screen.getByTestId(row('local', 'urn:plugin:kit') + ':skill')).toBeInTheDocument();
    expect(follows(screen.getByTestId('personal-instruction-row'), screen.getByTestId('tree-group-skill'))).toBe(true);
  });

  it('opening a Global skill in a workspace edits it like a local one', async () => {
    const user = userEvent.setup();
    const props = workspaceProps();
    renderWithShell(<CustomizationsList {...props} />);
    await user.click(await screen.findByTestId(row('global', 'urn:skill:lint')));
    expect(props.onEditEntity).toHaveBeenCalledWith('skill', globalSkill, false);
    await user.click(screen.getByTestId(row('local', 'urn:skill:deploy')));
    expect(props.onEditEntity).toHaveBeenCalledWith('skill', localSkill, false);
  });

  it('lists a workspace plugin skill beside an own one of the same name', async () => {
    const theirs = { ...localSkill, source: { kind: 'plugin', pluginId: 'kit', provenance: 'workspace-managed' } };
    respond({}, (method, params) => {
      const scope = (params as { scope?: string } | undefined)?.scope;
      if (method === 'skill.list') return scope === 'project' ? [theirs] : [localSkill];
      if (method === 'plugin.list') return scope === 'project' ? [{ id: 'kit', scope: 'project', origin: 'imported', enabled: true }] : [];
      return undefined;
    });
    const user = userEvent.setup();
    renderWithShell(<CustomizationsList {...workspaceProps()} />);
    await user.click(await screen.findByTestId(row('local', 'urn:plugin:kit') + ':skill'));
    expect(screen.getByTestId(row('local', 'urn:skill:deploy'))).toBeInTheDocument();
    expect(screen.getByTestId(row('local', 'kit:urn:skill:deploy'))).toBeInTheDocument();
  });

  it('opens a plugin row by itself under a matching search', async () => {
    const user = userEvent.setup();
    respond({
      'skill.list': [localSkill, { ...localSkill, urn: 'urn:skill:scaffold', name: 'scaffold', source: { kind: 'plugin', pluginId: 'kit' } }],
      'plugin.list': [{ id: 'kit', scope: 'personal', origin: 'imported', enabled: true }],
    });
    renderWithShell(<CustomizationsList {...homeProps()} />);
    await screen.findByTestId(row('local', 'urn:plugin:kit') + ':skill');
    expect(screen.queryByTestId(row('local', 'kit:urn:skill:scaffold'))).not.toBeInTheDocument();
    await user.type(screen.getByTestId('control-panel-search'), 'scaff');
    expect(await screen.findByTestId(row('local', 'kit:urn:skill:scaffold'))).toBeInTheDocument();
    expect(screen.getByTestId('control-panel-shown')).toHaveTextContent('1 de 5');
  });

  it('searches name and description, and counts "n de N itens"', async () => {
    const user = userEvent.setup();
    renderWithShell(<CustomizationsList {...workspaceProps()} />);
    await screen.findByTestId(row('local', 'urn:skill:deploy'));
    await user.type(screen.getByTestId('control-panel-search'), 'style');
    expect(await screen.findByTestId(row('global', 'urn:skill:lint'))).toBeVisible();
    expect(screen.queryByTestId(row('local', 'urn:skill:deploy'))).not.toBeInTheDocument();
    expect(screen.getByTestId('control-panel-shown')).toHaveTextContent('1 de 5');
  });

  it('selecting a chip filters rows and shows "n de N itens"', async () => {
    const user = userEvent.setup();
    respond({
      'hook.list': [hook, { ...hook, id: 'h2' }],
      'customization.status': { generatedAt: '', items: { 'urn:hook:h1': { status: 'error', channels: { cursor: { status: 'error' } } } } },
    });
    renderWithShell(<CustomizationsList {...homeProps()} />);
    await screen.findByTestId('chip-error');
    expect(screen.getByTestId('chip-error')).toHaveTextContent('1 com erro');
    await user.click(screen.getByTestId('chip-error'));
    expect(screen.getByTestId('chip-error')).toHaveAttribute('aria-pressed', 'true');
    expect(screen.getByTestId(row('local', 'urn:hook:h1'))).toBeVisible();
    expect(screen.queryByTestId(row('local', 'urn:hook:h2'))).not.toBeInTheDocument();
    expect(screen.queryByTestId('tree-group-skill')).not.toBeInTheDocument();
    expect(screen.getByTestId('control-panel-shown')).toHaveTextContent(/^1 de \d+$/);
  });

  it('offers no chip while nothing needs attention', async () => {
    renderWithShell(<CustomizationsList {...workspaceProps()} />);
    await screen.findByTestId(row('local', 'urn:skill:deploy'));
    expect(screen.queryByTestId('chip-error')).not.toBeInTheDocument();
    expect(screen.queryByTestId('chip-draft')).not.toBeInTheDocument();
    expect(screen.getByTestId('control-panel-count')).toHaveTextContent('5');
  });

  it('chip stays selected when search empties it and Limpar filtros resets both', async () => {
    const user = userEvent.setup();
    respond({ 'customization.status': { generatedAt: '', items: { 'urn:hook:h1': { status: 'error', channels: { cursor: { status: 'error' } } } } } });
    renderWithShell(<CustomizationsList {...homeProps()} />);
    await user.click(await screen.findByTestId('chip-error'));
    await user.type(screen.getByTestId('control-panel-search'), 'deploy');
    expect(screen.getByTestId('chip-error')).toHaveAttribute('aria-pressed', 'true');
    expect(screen.getByTestId('control-panel-empty')).toHaveTextContent('deploy');
    expect(screen.getByTestId('control-panel-shown')).toHaveTextContent('0 de');

    await user.click(screen.getByTestId('control-panel-clear'));
    expect(screen.getByTestId('chip-error')).toHaveAttribute('aria-pressed', 'false');
    expect(screen.getByTestId('control-panel-search')).toHaveValue('');
    expect(screen.getByTestId(row('local', 'urn:skill:deploy'))).toBeInTheDocument();
    expect(screen.queryByTestId('control-panel-empty')).not.toBeInTheDocument();
  });

  it('a disabled hook row is named desativado', async () => {
    respond({ 'hook.list': [{ ...hook, enabled: false }] });
    renderWithShell(<CustomizationsList {...homeProps()} />);
    expect(await screen.findByTestId(row('local', 'urn:hook:h1'))).toHaveAccessibleName(/, desativado$/);
  });

  it('a disabled MCP row is named desativado', async () => {
    respond({ 'mcp.list': [server('off', false)] });
    renderWithShell(<CustomizationsList {...homeProps()} />);
    expect(await screen.findByTestId(row('local', 'mcp:off-id'))).toHaveAccessibleName('off, desativado');
  });

  it('shows each row its status from customization.status, counts errors once per item, and filters by channel', async () => {
    const user = userEvent.setup();
    const error = (...channels: string[]) => ({ status: 'error', channels: Object.fromEntries(channels.map((c) => [c, { status: 'error' }])) });
    respond({
      'hook.list': [hook, { ...hook, id: 'h2' }, { ...hook, id: 'h3' }, { ...hook, id: 'h4' }],
      'customization.status': {
        generatedAt: '',
        items: {
          'urn:hook:h1': error('claude', 'cursor'),
          'urn:hook:h2': error('cursor'),
          'urn:hook:h3': { status: 'installed', channels: { claude: { status: 'installed' } } },
          'urn:hook:h4': { status: 'draft', reason: 'detected', channels: { cursor: { status: 'draft', reason: 'detected' } } },
        },
      },
    });
    renderWithShell(<CustomizationsList {...homeProps()} />);
    const signal = (urn: string) => within(screen.getByTestId(row('local', urn))).queryByTestId('channel-warning');
    await waitFor(() => expect(signal('urn:hook:h1')).toHaveAccessibleName('Erro em 2 canais. Abrir diagnóstico'));
    expect(signal('urn:hook:h2')).toHaveAccessibleName('Erro no Cursor. Abrir diagnóstico');
    expect(signal('urn:hook:h3')).not.toBeInTheDocument();
    expect(signal('urn:hook:h4')).not.toBeInTheDocument();
    expect(within(screen.getByTestId('tree-group-hook')).getByTestId('problem-count')).toHaveTextContent('2');
    expect(screen.getByTestId('chip-error')).toHaveTextContent('2 com erro');
    expect(screen.queryByTestId('chip-draft')).not.toBeInTheDocument();
    expect(screen.queryByTestId('chip-channel-all')).not.toBeInTheDocument();

    await user.click(screen.getByTestId('chip-error'));
    expect(screen.getByTestId('chip-channel-claude')).toHaveTextContent('Claude 1');
    expect(screen.getByTestId('chip-channel-cursor')).toHaveTextContent('Cursor 2');
    await user.click(screen.getByTestId('chip-channel-claude'));
    expect(screen.getByTestId(row('local', 'urn:hook:h1'))).toBeInTheDocument();
    expect(screen.queryByTestId(row('local', 'urn:hook:h2'))).not.toBeInTheDocument();

    // Turning the chip off and on again starts on every channel.
    await user.click(screen.getByTestId('chip-error'));
    await user.click(screen.getByTestId('chip-error'));
    expect(screen.getByTestId('chip-channel-all')).toHaveAttribute('aria-pressed', 'true');
    expect(screen.getByTestId(row('local', 'urn:hook:h2'))).toBeInTheDocument();
  });

  it('lists a multi-folder item under its folder, with no tag on the row', async () => {
    const workspace = { id: 'w1', name: 'Acme', rootPath: '/r/api', extraFolders: ['/r/web'], createdAt: '' };
    respond({ 'workspace.getActive': workspace, 'skill.list': [{ ...localSkill, folder: '/r/web' }] });
    renderWithShell(<CustomizationsList {...workspaceProps()} />);
    const item = await screen.findByTestId(row('local', 'urn:skill:deploy', 'web'));
    expect(screen.getByTestId('tree-origin-skill-folder:/r/web')).toHaveTextContent('web');
    expect(item).toHaveTextContent(/^deploy/);
    expect(screen.queryByTestId('row-folder')).not.toBeInTheDocument();
  });

  it('lists a plugin once per type it ships, with that type’s items shown on click', async () => {
    const user = userEvent.setup();
    const plugin = { kind: 'plugin' as const, pluginId: 'dev-kit@market' };
    respond({
      'skill.list': [localSkill, { ...localSkill, urn: 'urn:skill:scaffold', name: 'scaffold', source: plugin }],
      'hook.list': [hook, { ...hook, id: 'h2', source: plugin }],
      'plugin.list': [{ id: 'dev-kit@market', scope: 'personal', origin: 'imported', enabled: true }],
      'instruction.list': [],
    });
    renderWithShell(<CustomizationsList {...homeProps()} />);
    const underSkills = await screen.findByTestId(row('local', 'urn:plugin:dev-kit@market') + ':skill');
    const underHooks = screen.getByTestId(row('local', 'urn:plugin:dev-kit@market') + ':hook');
    expect(screen.queryByTestId(row('local', 'dev-kit@market:urn:skill:scaffold'))).not.toBeInTheDocument();
    expect(screen.queryByTestId(row('local', 'urn:hook:h2'))).not.toBeInTheDocument();
    await user.click(underSkills);
    expect(await screen.findByTestId(row('local', 'dev-kit@market:urn:skill:scaffold'))).toBeInTheDocument();
    expect(screen.queryByTestId(row('local', 'urn:hook:h2'))).not.toBeInTheDocument();
    await user.click(underHooks);
    expect(screen.getByTestId(row('local', 'urn:hook:h2'))).toBeInTheDocument();
  });

  it('+ Novo lists the kinds in registry order', async () => {
    const user = userEvent.setup();
    renderWithShell(<CustomizationsList {...workspaceProps()} seedWorkspaceInstruction={() => personalInstruction as never} />);
    await user.click(await screen.findByTestId('control-panel-new'));
    const items = within(await screen.findByRole('menu')).getAllByRole('menuitem').map((m) => m.textContent);
    expect(items).toEqual(['Instruções', 'Skills', 'Agents', 'MCP', 'Hooks', 'Importar plugin']);
  });

  it('leaves out a type with nothing in it — "+" is where it starts', async () => {
    respond({ 'skill.list': [], 'agent.list': [] });
    renderWithShell(<CustomizationsList {...homeProps()} />);
    expect(await screen.findByTestId('tree-group-hook')).toBeInTheDocument();
    expect(screen.queryByTestId('tree-group-skill')).not.toBeInTheDocument();
    expect(screen.queryByTestId('tree-group-agent')).not.toBeInTheDocument();
  });

  it('a scope with no customization at all says how to start', async () => {
    respond({ 'skill.list': [], 'agent.list': [], 'hook.list': [], 'mcp.list': [], 'plugin.list': [], 'instruction.list': [], 'instruction.get': null });
    renderWithShell(<CustomizationsList {...homeProps()} />);
    expect(await screen.findByTestId('control-panel-blank')).toHaveTextContent('Use + para criar');
  });

  it('remembers a collapsed group per scope', async () => {
    const user = userEvent.setup();
    renderWithShell(<CustomizationsList {...workspaceProps()} />);
    await user.click(await screen.findByTestId('tree-group-skill'));
    await waitFor(() => expect(screen.queryByTestId(row('local', 'urn:skill:deploy'))).not.toBeInTheDocument());
    expect(window.localStorage.getItem('tree-group:w1:skill')).not.toBeNull();
  });

  it('"+" offers a Skill/Agent/Instruction/MCP/plugin menu', async () => {
    const user = userEvent.setup();
    const props = workspaceProps();
    props.seedWorkspaceInstruction = () => ({ ...personalInstruction, name: 'acme', scopes: ['workspace'], scopeId: 'w1' }) as never;
    renderWithShell(<CustomizationsList {...props} />);
    await screen.findByTestId(row('local', 'urn:skill:deploy'));
    await user.click(screen.getByTestId('control-panel-new'));
    expect(await screen.findByTestId('control-panel-new-skill')).toBeInTheDocument();
    expect(screen.getByTestId('control-panel-new-agent')).toBeInTheDocument();
    expect(screen.getByTestId('control-panel-new-mcp')).toBeInTheDocument();
    expect(screen.getByTestId('control-panel-new-plugin')).toBeInTheDocument();
    await user.click(screen.getByTestId('control-panel-new-instruction'));
    expect(props.onOpenInstruction).toHaveBeenCalledWith(expect.objectContaining({ name: 'acme' }), true);
  });

  it('at Início, does not offer a second personal instruction once one exists', async () => {
    const user = userEvent.setup();
    renderWithShell(<CustomizationsList {...homeProps()} />);
    await screen.findByTestId('personal-instruction-row');
    await user.click(screen.getByTestId('control-panel-new'));
    expect(await screen.findByTestId('control-panel-new-skill')).toBeInTheDocument();
    expect(screen.queryByTestId('control-panel-new-instruction')).not.toBeInTheDocument();
  });

  it('the Global personal instruction opens its editor in a workspace', async () => {
    const user = userEvent.setup();
    const props = workspaceProps();
    renderWithShell(<CustomizationsList {...props} />);
    await user.click(await screen.findByTestId('personal-instruction-row'));
    expect(props.onOpenInstruction).toHaveBeenCalledWith(personalInstruction, false);
  });
});

describe('CustomizationsList — undoable delete', () => {
  it('Excluir hides the row at once; Desfazer brings it back and nothing is deleted', async () => {
    const user = userEvent.setup();
    renderWithShell(<CustomizationsList {...workspaceProps()} />);
    const target = await screen.findByTestId(row('local', 'urn:skill:deploy'));
    target.dispatchEvent(new MouseEvent('contextmenu', { bubbles: true }));
    await user.click(await screen.findByTestId('row-context-menu-delete'));
    await waitFor(() => expect(screen.queryByTestId(row('local', 'urn:skill:deploy'))).not.toBeInTheDocument());
    expect(screen.getByText('"deploy" excluído')).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Desfazer' }));
    expect(await screen.findByTestId(row('local', 'urn:skill:deploy'))).toBeInTheDocument();
    expect(call).not.toHaveBeenCalledWith('skill.delete', expect.anything());
  });

  it('unmounting during the undo window still deletes', async () => {
    const user = userEvent.setup();
    const { unmount } = renderWithShell(<CustomizationsList {...workspaceProps()} />);
    const target = await screen.findByTestId(row('local', 'urn:skill:deploy'));
    target.dispatchEvent(new MouseEvent('contextmenu', { bubbles: true }));
    await user.click(await screen.findByTestId('row-context-menu-delete'));
    unmount();
    await waitFor(() => expect(call).toHaveBeenCalledWith('skill.delete', { id: 'deploy', removeSymlinks: true }));
  });
});

describe('CustomizationsList — AIR alone', () => {
  it('still says there is no customization yet', async () => {
    const app = { kind: 'plugin', pluginId: 'air', provenance: 'app' };
    respond({
      'skill.list': [],
      'agent.list': [],
      'hook.list': [],
      'instruction.get': null,
      'instruction.list': [],
      'agentPlugin.get': { skills: [{ ...localSkill, urn: 'urn:skill:air:commit', name: 'commit', scopes: ['personal'], source: app }], mcps: [], hooks: [] },
    });
    renderWithShell(<CustomizationsList {...homeProps()} />);
    expect(await screen.findByText('AIR')).toBeInTheDocument();
    expect(screen.getByTestId('control-panel-blank')).toBeInTheDocument();
  });
});

describe('CustomizationsList — ✦ on instruction rows', () => {
  const starter = vi.fn();
  beforeEach(() => {
    starter.mockReset();
    registerAppSkillStarter(starter);
  });
  afterEach(() => registerAppSkillStarter(null));

  const ask = (rowTestId: string): void => void fireEvent.click(screen.getByTestId(`row-ai-${rowTestId}`));

  it('passes each row its own level, Global included, from inside a workspace', async () => {
    const workspace = { id: 'w1', name: 'proj', rootPath: '/r/web', extraFolders: ['/r/api'], createdAt: '' };
    respond({ 'workspace.getActive': workspace, 'session.availableHarnesses': ['claude'] });
    renderWithShell(<CustomizationsList {...workspaceProps()} seedWorkspaceInstruction={() => personalInstruction as never} seedFolderInstruction={() => personalInstruction as never} />);
    await screen.findByTestId('personal-instruction-row');
    await screen.findByTestId('folder-instruction-row-api');

    ask('personal-instruction-row');
    ask('workspace-instruction-row');
    ask('folder-instruction-row-api');

    expect(starter.mock.calls.map(([request]) => request)).toEqual([
      { name: 'instructions', level: { scope: 'personal' } },
      { name: 'instructions', level: { scope: 'workspace' } },
      { name: 'instructions', level: { scope: 'workspace', folder: '/r/api' } },
    ]);
  });

  it('is hidden without Claude and Cursor', async () => {
    respond({ 'session.availableHarnesses': ['lmstudio'] });
    renderWithShell(<CustomizationsList {...homeProps()} />);
    await screen.findByTestId('personal-instruction-row');
    await waitFor(() => expect(screen.queryByTestId('row-ai-personal-instruction-row')).not.toBeInTheDocument());
  });
});

describe('CustomizationsList — Global rows in a workspace', () => {
  it('a Global skill offers the same menu as a local one', async () => {
    renderWithShell(<CustomizationsList {...workspaceProps()} />);
    const target = await screen.findByTestId(row('global', 'urn:skill:lint'));
    target.dispatchEvent(new MouseEvent('contextmenu', { bubbles: true }));
    const items = within(await screen.findByRole('menu')).getAllByRole('menuitem').map((m) => m.textContent);
    expect(items).toContain('Excluir');
    expect(items).not.toContain('Editar no Início');
  });
});

describe('CustomizationsList — workspace plugins', () => {
  it("lists a workspace plugin's skills under its row, not in Skills", async () => {
    const plugin = { kind: 'plugin' as const, pluginId: 'demo-plugin', provenance: 'workspace-managed' as const };
    const greet = { ...localSkill, urn: 'urn:skill:greet', name: 'greet', scopes: ['personal'], source: plugin };
    respond({ 'instruction.list': [] }, (method, params) => {
      const scope = (params as { scope?: string } | undefined)?.scope;
      if (method === 'skill.list') return scope === 'project' ? [greet] : [localSkill];
      if (method === 'plugin.list') return scope === 'project' ? [{ id: 'demo-plugin', scope: 'project', origin: 'imported', enabled: true }] : [];
      return undefined;
    });
    renderWithShell(<CustomizationsList {...workspaceProps()} />);
    const pluginRow = await screen.findByTestId(row('local', 'urn:plugin:demo-plugin') + ':skill');
    expect(screen.queryByTestId(row('local', 'demo-plugin:urn:skill:greet'))).not.toBeInTheDocument();
    const user = userEvent.setup();
    await user.click(pluginRow);
    expect(await screen.findByTestId(row('local', 'demo-plugin:urn:skill:greet'))).toBeInTheDocument();
  });
});

describe('CustomizationsList instruction parts', () => {
  const part = (name: string, extra: Record<string, unknown> = {}) => ({
    id: `personal:${name}`,
    level: { scope: 'personal' },
    name,
    content: '',
    absPath: `/x/${name}.md`,
    target: `~/.air-ide/instructions/${name}.md`,
    ownerUrn: 'urn:instruction:default',
    order: 0,
    usedByOthers: 0,
    type: 'part',
    owner: { kind: 'instruction' },
    ...extra,
  });
  const parts = [part('tone'), part('commits', { usedByOthers: 2 }), part('old', { order: null })];
  const chevron = (): HTMLElement => within(screen.getByTestId('personal-instruction-row')).getByRole('button', { name: /partes/i });

  it('an instruction without parts renders no chevron', async () => {
    renderWithShell(<CustomizationsList {...homeProps()} />);
    const instructionRow = await screen.findByTestId('personal-instruction-row');
    expect(within(instructionRow).queryByRole('button', { name: /partes/i })).not.toBeInTheDocument();
  });

  it('lists parts under the instruction and opens one', async () => {
    respond({ 'part.list': parts });
    const user = userEvent.setup();
    const props = homeProps();
    renderWithShell(<CustomizationsList {...props} />);
    await user.click(await screen.findByTestId('instruction-part-row-personal:tone'));
    expect(props.onOpenPart).toHaveBeenCalledWith(parts[0]);
  });

  it('the chevron collapses without opening; the name opens', async () => {
    respond({ 'part.list': parts });
    const user = userEvent.setup();
    const props = homeProps();
    renderWithShell(<CustomizationsList {...props} />);
    await screen.findByTestId('instruction-part-row-personal:tone');
    await user.click(chevron());
    await waitFor(() => expect(screen.queryByTestId('instruction-part-row-personal:tone')).not.toBeInTheDocument());
    expect(props.onOpenInstruction).not.toHaveBeenCalled();
    await user.click(screen.getByText('global.md'));
    expect(props.onOpenInstruction).toHaveBeenCalled();
  });

  it.each([
    [3, '3 partes'],
    [1, '1 parte'],
  ])('collapsed with %i, the row reads "%s"', async (count, text) => {
    respond({ 'part.list': parts.slice(0, count) });
    const user = userEvent.setup();
    renderWithShell(<CustomizationsList {...homeProps()} />);
    await screen.findByTestId('instruction-part-row-personal:tone');
    expect(screen.getByTestId('personal-instruction-row')).not.toHaveTextContent(text);
    await user.click(chevron());
    expect(screen.getByTestId('personal-instruction-row')).toHaveTextContent(text);
  });

  it('an unmentioned, unlinked part reads "sem uso"', async () => {
    respond({ 'part.list': parts });
    renderWithShell(<CustomizationsList {...homeProps()} />);
    expect(await screen.findByTestId('instruction-part-row-personal:old')).toHaveTextContent('sem uso');
    expect(screen.getByTestId('instruction-part-row-personal:tone')).not.toHaveTextContent('sem uso');
  });

  it('a linked part shows the count of other users', async () => {
    respond({ 'part.list': parts });
    renderWithShell(<CustomizationsList {...homeProps()} />);
    const linked = await screen.findByTestId('instruction-part-row-personal:commits');
    expect(within(linked).getByRole('img', { name: 'Usada em 2 outros textos' })).toHaveTextContent('2');
  });

  it('a broken reference shows "1 referência" on the instruction row', async () => {
    respond({
      'customization.status': {
        items: { 'urn:instruction:default': { status: 'error', channels: {}, brokenParts: ['gone'] } },
      },
    });
    renderWithShell(<CustomizationsList {...homeProps()} />);
    await waitFor(() => expect(screen.getByTestId('personal-instruction-row')).toHaveTextContent('1 referência'));
  });
});

describe('CustomizationsList part menu', () => {
  const tone = {
    id: 'personal:tone',
    level: { scope: 'personal' },
    name: 'tone',
    content: '',
    absPath: '/x/tone.md',
    target: '~/.air-ide/instructions/tone.md',
    ownerUrn: 'urn:instruction:default',
    order: 0,
    usedByOthers: 0,
    type: 'part',
    owner: { kind: 'instruction' },
  };
  const style = { ...tone, id: 'personal:style', name: 'style' };
  const voice = { ...tone, id: 'personal:voice', name: 'voice', target: '~/.air-ide/instructions/voice.md' };
  const users = [{ label: 'Instruções', place: 'Global' }];
  const renameCalls = () => call.mock.calls.filter(([method]) => method === 'part.rename').map(([, params]) => params);

  const startRename = async (user: ReturnType<typeof userEvent.setup>, typed: string): Promise<void> => {
    await user.click(await screen.findByTestId('row-actions-instruction-part-row-personal:tone-btn'));
    await user.click(screen.getByRole('menuitem', { name: 'Renomear' }));
    const field = await screen.findByRole('textbox', { name: 'Novo nome da parte' });
    await user.clear(field);
    await user.type(field, `${typed}{Enter}`);
  };
  const setup = (usage: { users: unknown[]; unreachable: string[] }): void =>
    respond({
      'part.list': [tone, style],
      'part.usage': usage,
      'part.rename': { part: voice, updated: usage.users.length * 2, unreachable: [] },
    });

  it('the row menu offers Editar, Renomear and Excluir', async () => {
    setup({ users: [], unreachable: [] });
    const user = userEvent.setup();
    const props = homeProps();
    renderWithShell(<CustomizationsList {...props} />);
    await user.click(await screen.findByTestId('row-actions-instruction-part-row-personal:tone-btn'));
    expect(screen.getAllByRole('menuitem').map((item) => item.textContent)).toEqual(['Editar', 'Renomear', 'Excluir']);
    await user.click(screen.getByRole('menuitem', { name: 'Editar' }));
    expect(props.onOpenPart).toHaveBeenCalledWith(tone);
  });

  it('renaming an unused part renames without a dialog, slugging what was typed', async () => {
    setup({ users: [], unreachable: [] });
    const user = userEvent.setup();
    renderWithShell(<CustomizationsList {...homeProps()} />);
    await startRename(user, 'Vóice');
    await waitFor(() =>
      expect(renameCalls()).toEqual([{ level: tone.level, owner: tone.owner, name: 'tone', newName: 'voice', updateLinks: true }]),
    );
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    expect(await screen.findByText('Parte renomeada')).toBeInTheDocument();
  });

  it.each([
    ['style', 'Já existe uma parte com esse nome'],
    ['***', 'Dê um nome à parte'],
  ])('a name of "%s" shows its error and renames nothing', async (typed, message) => {
    setup({ users: [], unreachable: [] });
    const user = userEvent.setup();
    renderWithShell(<CustomizationsList {...homeProps()} />);
    await startRename(user, typed);
    expect(screen.getByText(message)).toBeInTheDocument();
    expect(renameCalls()).toEqual([]);
  });

  it('renaming a used part lists its users and changes nothing until confirmed', async () => {
    setup({ users, unreachable: [] });
    const user = userEvent.setup();
    renderWithShell(<CustomizationsList {...homeProps()} />);
    await startRename(user, 'voice');
    expect(await screen.findByRole('dialog')).toHaveTextContent('1 texto aponta para tone.md.');
    expect(renameCalls()).toEqual([]);
    await user.click(screen.getByRole('button', { name: 'Renomear e atualizar links' }));
    await waitFor(() =>
      expect(renameCalls()).toEqual([{ level: tone.level, owner: tone.owner, name: 'tone', newName: 'voice', updateLinks: true }]),
    );
    expect(await screen.findByText('Parte renomeada, 2 links atualizados')).toBeInTheDocument();
  });

  it('"Só renomear" leaves the links and "Cancelar" calls nothing', async () => {
    setup({ users, unreachable: [] });
    const user = userEvent.setup();
    renderWithShell(<CustomizationsList {...homeProps()} />);
    await startRename(user, 'voice');
    await user.click(await screen.findByRole('button', { name: 'Cancelar' }));
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
    expect(renameCalls()).toEqual([]);
    await startRename(user, 'voice');
    await user.click(await screen.findByRole('button', { name: 'Só renomear' }));
    await waitFor(() => expect(renameCalls()).toEqual([expect.objectContaining({ updateLinks: false })]));
  });

  it('Excluir hides the row at once and Desfazer restores it', async () => {
    setup({ users: [], unreachable: [] });
    const user = userEvent.setup();
    renderWithShell(<CustomizationsList {...homeProps()} />);
    await user.click(await screen.findByTestId('row-actions-instruction-part-row-personal:tone-btn'));
    await user.click(screen.getByRole('menuitem', { name: 'Excluir' }));
    expect(screen.queryByTestId('instruction-part-row-personal:tone')).not.toBeInTheDocument();
    await user.click(await screen.findByRole('button', { name: 'Desfazer' }));
    expect(screen.getByTestId('instruction-part-row-personal:tone')).toBeInTheDocument();
    expect(call.mock.calls.some(([method]) => method === 'part.delete')).toBe(false);
  });
});
