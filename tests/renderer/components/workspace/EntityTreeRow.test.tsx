import { describe, it, expect, vi, afterEach, beforeEach } from 'vitest';
import { screen, waitFor, within, fireEvent } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { EntityTreeRow, seedNewEntity, type EntityRowHandlers } from '../../../../src/renderer/components/workspace/EntityTreeRow.js';
import { registerAppSkillStarter } from '../../../../src/renderer/lib/app-skill-starter.js';
import { mockApi, ok, renderWithShell, type CallSpy } from '../../test-utils.js';
import { rowId, treeItem } from './tree-item-fixture.js';
import type { Skill } from '../../../../src/shared/entity.js';
import { UndoableDeleteContext } from '../../../../src/renderer/hooks/use-undoable-delete.js';

function skill(overrides: Partial<Skill>): Skill {
  return {
    urn: `urn:skill:${overrides.name}`, kind: 'skill', enabled: true, name: 'unnamed', description: '', scopes: ['personal'],
    metadata: { version: '0.1.0', createdAt: '', updatedAt: '' }, source: { kind: 'workspace' }, content: '', ...overrides,
  };
}
const own = skill({ name: 'personal-skill' });
const ownItem = treeItem({ kind: 'skill', value: own }, { urn: own.urn, name: own.name });
const globalItem = treeItem({ kind: 'skill', value: own }, { urn: own.urn, name: own.name, origin: 'global' });

const handlers = (): EntityRowHandlers => ({ onEdit: vi.fn(), onNewAction: vi.fn() });

let call: CallSpy;
beforeEach(() => {
  call = mockApi();
  call.mockImplementation(async () => ok(undefined));
});

describe('EntityTreeRow', () => {
  it('opens the editor tab for an own item on click', async () => {
    const h = handlers();
    renderWithShell(<EntityTreeRow item={ownItem} handlers={h} />);
    await userEvent.setup().click(screen.getByTestId(rowId(ownItem)));
    expect(h.onEdit).toHaveBeenCalledWith('skill', own, false);
  });

  it('a Global item seen from a workspace is editable: a click opens its editor, and it can be deleted', async () => {
    const h = handlers();
    renderWithShell(<EntityTreeRow item={globalItem} handlers={h} />);
    const row = screen.getByTestId(rowId(globalItem));
    await userEvent.setup().click(row);
    expect(h.onEdit).toHaveBeenCalledWith('skill', own, false);
    fireEvent.contextMenu(row);
    expect(await screen.findByTestId('row-context-menu-delete')).toBeInTheDocument();
    expect(screen.queryByTestId('row-context-menu-edit')).not.toBeInTheDocument();
  });

  it('▷ starts a new session with the skill, without opening it', async () => {
    const h = handlers();
    renderWithShell(<EntityTreeRow item={ownItem} handlers={h} />);
    await userEvent.setup().click(screen.getByRole('button', { name: 'Nova sessão com esta skill' }));
    expect(h.onNewAction).toHaveBeenCalledWith('skill', own);
    expect(h.onEdit).not.toHaveBeenCalled();
  });

  it('Excluir hands the delete to the undo window, with no confirm dialog', async () => {
    const user = userEvent.setup();
    const confirmSpy = vi.spyOn(window, 'confirm');
    const requestDelete = vi.fn();
    renderWithShell(
      <UndoableDeleteContext.Provider value={requestDelete}>
        <EntityTreeRow item={ownItem} handlers={handlers()} />
      </UndoableDeleteContext.Provider>,
    );
    fireEvent.contextMenu(screen.getByTestId(rowId(ownItem)));
    await user.click(await screen.findByTestId('row-context-menu-delete'));
    expect(confirmSpy).not.toHaveBeenCalled();
    expect(requestDelete).toHaveBeenCalledWith(expect.objectContaining({ key: `entity:personal:${ownItem.urn}`, message: '"personal-skill" excluído' }));
    // The skill's part tabs go with it: saving one afterwards would write the folder back.
    expect(requestDelete.mock.calls[0]![0].closes).toEqual([`entity:personal:${ownItem.urn}`, 'part:personal:skill/personal-skill:']);
    expect(call).not.toHaveBeenCalledWith('skill.delete', expect.anything());
    await requestDelete.mock.calls[0]![0].commit();
    expect(call).toHaveBeenCalledWith('skill.delete', { id: 'personal-skill', removeSymlinks: true });
    confirmSpy.mockRestore();
  });

  it('right-click → "Nova sessão" passes the row\'s kind and entity through', async () => {
    const h = handlers();
    renderWithShell(<EntityTreeRow item={ownItem} handlers={h} />);
    fireEvent.contextMenu(screen.getByTestId(rowId(ownItem)));
    fireEvent.click(await screen.findByTestId('row-context-menu-new-action'));
    expect(h.onNewAction).toHaveBeenCalledWith('skill', own);
  });

  it('marks a session asking about the entity with its channel, words in the accessible name', async () => {
    call.mockImplementation(async (method: string) =>
      method === 'session.list'
        ? ok([{ sessionId: 'entity:urn:skill:personal-skill', anchor: { kind: 'entity', urn: own.urn }, cwd: '/x', label: own.name, status: 'running', harness: 'claude', activity: 'needs-input' }])
        : ok(undefined),
    );
    renderWithShell(<EntityTreeRow item={ownItem} handlers={handlers()} />);
    const row = screen.getByTestId(rowId(ownItem));
    expect(await within(row).findByTestId('row-signal-session')).toHaveAccessibleName('Uma sessão do Claude está perguntando');
  });

  it('a problem shows the channel warning', () => {
    const failing = treeItem({ kind: 'skill', value: own }, { urn: own.urn, name: own.name, origin: 'global', problems: ['cursor'] });
    renderWithShell(<EntityTreeRow item={failing} handlers={handlers()} />);
    expect(within(screen.getByTestId(rowId(failing))).getByTestId('channel-warning')).toHaveAccessibleName('Erro no Cursor. Abrir diagnóstico');
  });

  it('seeds a new skill with the current localScope, and its folder when given', () => {
    expect(seedNewEntity('skill', { scope: 'workspace', scopeId: 'w1' })).toMatchObject({ scopes: ['workspace'], scopeId: 'w1' });
    expect(seedNewEntity('agent', { scope: 'workspace', scopeId: 'w1', folder: '/r/api' })).toMatchObject({ folder: '/r/api' });
    expect(seedNewEntity('skill', undefined).scopes).toEqual(['personal']);
  });
});

describe('EntityTreeRow — registry menu', () => {
  it('an own skill offers Nova sessão com esta skill, Desativar, then Excluir last', async () => {
    renderWithShell(<EntityTreeRow item={ownItem} handlers={handlers()} />);
    fireEvent.contextMenu(screen.getByTestId(rowId(ownItem)));
    const menu = await screen.findByRole('menu');
    expect(within(menu).getAllByRole('menuitem').map((m) => m.textContent)).toEqual(['Nova sessão com esta skill', 'Desativar', 'Excluir']);
  });

  it('Desativar turns the skill off in every channel', async () => {
    renderWithShell(<EntityTreeRow item={ownItem} handlers={handlers()} />);
    fireEvent.contextMenu(screen.getByTestId(rowId(ownItem)));
    fireEvent.click(await screen.findByTestId('row-context-menu-toggle'));
    await waitFor(() => expect(call).toHaveBeenCalledWith('entity.setEnabled', { urn: ownItem.urn, enabled: false }));
  });

  it("a plugin's skill opens its page and offers only Nova sessão", async () => {
    const h = handlers();
    const pluginSkill = { ...own, source: { kind: 'plugin' as const, pluginId: 'superpowers', provenance: 'workspace-managed' as const } };
    const item = { ...ownItem, entity: { kind: 'skill' as const, value: pluginSkill } };
    renderWithShell(<EntityTreeRow item={item} handlers={h} />);
    fireEvent.click(screen.getByTestId(rowId(item)));
    expect(h.onEdit).toHaveBeenCalledWith('skill', pluginSkill, false);
    fireEvent.contextMenu(screen.getByTestId(rowId(item)));
    const menu = await screen.findByRole('menu');
    expect(within(menu).getAllByRole('menuitem').map((m) => m.textContent)).toEqual(['Copiar para editar', 'Nova sessão com esta skill']);
  });

  it('Copiar para editar copies the plugin skill and opens the copy', async () => {
    const h = handlers();
    const pluginSkill = { ...own, source: { kind: 'plugin' as const, pluginId: 'superpowers', provenance: 'workspace-managed' as const } };
    const item = { ...ownItem, entity: { kind: 'skill' as const, value: pluginSkill } };
    call.mockImplementation(async (method: string) => ok(method === 'skill.copy' ? { skill: own, syncReport: [] } : undefined));
    renderWithShell(<EntityTreeRow item={item} handlers={h} />);
    fireEvent.contextMenu(screen.getByTestId(rowId(item)));
    fireEvent.click(await screen.findByTestId('row-context-menu-copy'));
    await waitFor(() => expect(h.onEdit).toHaveBeenCalledWith('skill', own, false));
    expect(call).toHaveBeenCalledWith('skill.copy', { pluginId: 'superpowers', name: 'personal-skill' });
  });
});

describe('EntityTreeRow: an AIR skill', () => {
  const commit = skill({ name: 'commit', urn: 'urn:skill:air:commit', source: { kind: 'plugin', pluginId: 'air', provenance: 'app' } });
  const item = treeItem({ kind: 'skill', value: commit }, { urn: commit.urn, name: commit.name });
  const starter = vi.fn();
  beforeEach(() => {
    starter.mockReset();
    registerAppSkillStarter(starter);
  });
  afterEach(() => registerAppSkillStarter(null));

  const menu = async (): Promise<string[]> => {
    fireEvent.contextMenu(screen.getByTestId(rowId(item)));
    return within(await screen.findByRole('menu')).getAllByRole('menuitem').map((m) => m.textContent ?? '');
  };

  it('a click opens its page', async () => {
    const h = handlers();
    renderWithShell(<EntityTreeRow item={item} handlers={h} />);
    await userEvent.setup().click(screen.getByTestId(rowId(item)));
    expect(h.onEdit).toHaveBeenCalledWith('skill', commit, false);
  });

  it('offers exactly Nova sessão, which runs the skill', async () => {
    const h = handlers();
    renderWithShell(<EntityTreeRow item={item} handlers={h} />);
    expect(await menu()).toEqual(['Nova sessão com esta skill']);
    await userEvent.setup().click(screen.getByTestId('row-context-menu-new-action'));
    expect(starter).toHaveBeenCalledExactlyOnceWith({ name: 'commit' });
    expect(h.onNewAction).not.toHaveBeenCalled();
  });

  it('has no menu without a channel to run it', async () => {
    call.mockImplementation(async (method: string) => ok(method === 'session.availableHarnesses' ? ['lmstudio'] : undefined));
    renderWithShell(<EntityTreeRow item={item} handlers={handlers()} />);
    await waitFor(() => expect(screen.queryByTestId(`row-actions-${rowId(item)}-btn`)).not.toBeInTheDocument());
  });
});

describe('EntityTreeRow instructions for the AI', () => {
  const guidePart = { id: 'personal:personal-skill', name: 'personal-skill' } as never;
  const openMenu = async (item: typeof ownItem): Promise<void> => {
    fireEvent.contextMenu(screen.getByTestId(rowId(item)));
    await screen.findAllByRole('menuitem');
  };

  it('Adicionar instruções is in the menu of an own skill, and hands the row to the flow', async () => {
    const h = { ...handlers(), onGuide: vi.fn() };
    renderWithShell(<EntityTreeRow item={ownItem} handlers={h} />);
    await openMenu(ownItem);
    await userEvent.setup().click(screen.getByTestId('row-context-menu-instructions'));
    expect(h.onGuide).toHaveBeenCalledExactlyOnceWith(ownItem);
    expect(screen.queryByText('Abrir instruções')).not.toBeInTheDocument();
  });

  it('is in the menu of a plugin\'s skill too', async () => {
    const shipped = skill({ name: 'tdd', source: { kind: 'plugin', pluginId: 'superpowers', provenance: 'workspace-managed' } });
    const item = treeItem({ kind: 'skill', value: shipped }, { urn: shipped.urn, name: shipped.name });
    renderWithShell(<EntityTreeRow item={item} handlers={{ ...handlers(), onGuide: vi.fn() }} />);
    await openMenu(item);
    expect(screen.getByTestId('row-context-menu-instructions')).toHaveTextContent('Adicionar instruções');
  });

  it('once written, the row says instruções and the menu says Abrir instruções; both open it', async () => {
    const h = { ...handlers(), onGuide: vi.fn() };
    const item = treeItem({ kind: 'skill', value: own }, { urn: own.urn, name: own.name, guide: guidePart });
    renderWithShell(<EntityTreeRow item={item} handlers={h} />);
    const user = userEvent.setup();
    await user.click(screen.getByRole('button', { name: 'instruções' }));
    expect(h.onGuide).toHaveBeenCalledExactlyOnceWith(item);
    expect(h.onEdit).not.toHaveBeenCalled();
    await openMenu(item);
    expect(screen.getByTestId('row-context-menu-instructions')).toHaveTextContent('Abrir instruções');
  });

  it('has no entry where the page has no flow to start', async () => {
    renderWithShell(<EntityTreeRow item={ownItem} handlers={handlers()} />);
    await openMenu(ownItem);
    expect(screen.queryByTestId('row-context-menu-instructions')).not.toBeInTheDocument();
  });
});
