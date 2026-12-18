import { describe, it, expect, vi, beforeEach } from 'vitest';
import { screen, fireEvent } from '@testing-library/react';
import { InstructionTreeRow } from '../../../../src/renderer/components/workspace/InstructionTreeRow.js';
import { mockApi, ok, renderWithShell, type CallSpy } from '../../test-utils.js';
import type { Instruction } from '../../../../src/shared/entity.js';
import type { DetectedEntity } from '../../../../src/shared/detected.js';
import { treeItem } from './tree-item-fixture.js';
import { UndoableDeleteContext } from '../../../../src/renderer/hooks/use-undoable-delete.js';

function instruction(overrides: Partial<Instruction> = {}): Instruction {
  return {
    urn: 'urn:instruction:default',
    kind: 'instruction', enabled: true,
    name: 'default',
    description: '',
    scopes: ['personal'],
    metadata: { version: '0.1.0', createdAt: '', updatedAt: '' },
    source: { kind: 'workspace' },
    content: '',
    ...overrides,
  };
}

let call: CallSpy;
beforeEach(() => {
  call = mockApi();
  call.mockImplementation(async () => ok(undefined));
});

const menuLabels = async (): Promise<string[]> => {
  const { within: inside } = await import('@testing-library/react');
  return inside(await screen.findByRole('menu')).getAllByRole('menuitem').map((m) => m.textContent ?? '');
};

describe('InstructionTreeRow session badge', () => {
  it('shows a running-session badge when this instruction has an active session', async () => {
    call.mockImplementation(async (method: string) =>
      method === 'session.list'
        ? ok([
            {
              sessionId: 'entity:urn:instruction:default',
              anchor: { kind: 'entity', urn: 'urn:instruction:default' },
              cwd: '/x',
              label: 'default',
              status: 'running',
            },
          ])
        : ok(undefined),
    );
    renderWithShell(
      <InstructionTreeRow kind="personal" instruction={instruction()} seed={() => instruction()} onOpen={vi.fn()} />,
    );
    expect(await screen.findByText('Ocioso')).toBeInTheDocument();
  });

  it('shows no badge when the instruction has never had a session', async () => {
    renderWithShell(
      <InstructionTreeRow kind="personal" instruction={instruction()} seed={() => instruction()} onOpen={vi.fn()} />,
    );
    await screen.findByTestId('personal-instruction-row');
    expect(screen.queryByText('Ocioso')).not.toBeInTheDocument();
  });

  it('shows no badge when there is no instruction yet (not saved)', () => {
    renderWithShell(
      <InstructionTreeRow kind="personal" instruction={null} seed={() => instruction()} onOpen={vi.fn()} />,
    );
    expect(screen.queryByText('Ocioso')).not.toBeInTheDocument();
  });
});

describe('InstructionTreeRow labels', () => {
  it('labels the personal row "global.md"', () => {
    renderWithShell(
      <InstructionTreeRow kind="personal" instruction={null} seed={() => instruction()} onOpen={vi.fn()} />,
    );
    expect(screen.getByTestId('personal-instruction-row')).toHaveTextContent('global.md');
  });

  it('labels the workspace row "workspace.md"', () => {
    renderWithShell(
      <InstructionTreeRow kind="workspace" instruction={null} seed={() => instruction()} onOpen={vi.fn()} />,
    );
    expect(screen.getByTestId('workspace-instruction-row')).toHaveTextContent('workspace.md');
  });

  it('overrides the default data-testid when a testId is supplied', () => {
    renderWithShell(
      <InstructionTreeRow
        kind="workspace"
        instruction={null}
        seed={() => instruction()}
        onOpen={vi.fn()}
        testId="tree-node-instructions-apps"
      />,
    );
    expect(screen.getByTestId('tree-node-instructions-apps')).toBeInTheDocument();
    expect(screen.queryByTestId('workspace-instruction-row')).not.toBeInTheDocument();
  });
});

describe('InstructionTreeRow context menu — Nova sessão', () => {
  it('offers "Nova sessão" for a configured personal instruction (the fixed fields do not exclude it)', async () => {
    const onNewAction = vi.fn();
    const target = instruction();
    renderWithShell(
      <InstructionTreeRow kind="personal" instruction={target} seed={() => target} onOpen={vi.fn()} onNewAction={onNewAction} />,
    );
    const row = await screen.findByTestId('personal-instruction-row');
    fireEvent.contextMenu(row);
    const item = await screen.findByTestId('row-context-menu-new-action');
    fireEvent.click(item);
    expect(onNewAction).toHaveBeenCalledWith(target);
  });

  it('offers "Nova sessão" for a configured workspace instruction', async () => {
    const onNewAction = vi.fn();
    const target = instruction({ urn: 'urn:instruction:acme', name: 'acme', scopes: ['workspace'], scopeId: 'w1' });
    renderWithShell(
      <InstructionTreeRow kind="workspace" instruction={target} seed={() => target} onOpen={vi.fn()} onNewAction={onNewAction} />,
    );
    const row = await screen.findByTestId('workspace-instruction-row');
    fireEvent.contextMenu(row);
    const item = await screen.findByTestId('row-context-menu-new-action');
    fireEvent.click(item);
    expect(onNewAction).toHaveBeenCalledWith(target);
  });

  it('offers no context menu at all while the instruction is not yet configured', () => {
    const onNewAction = vi.fn();
    renderWithShell(
      <InstructionTreeRow kind="personal" instruction={null} seed={() => instruction()} onOpen={vi.fn()} onNewAction={onNewAction} />,
    );
    const row = screen.getByTestId('personal-instruction-row');
    fireEvent.contextMenu(row);
    expect(screen.queryByTestId('row-context-menu-new-action')).not.toBeInTheDocument();
  });
});


const detectedFile: DetectedEntity = {
  id: 'det-1', kind: 'instruction', name: 'default', description: 'AGENTS.md', harness: 'claude',
  scope: 'personal', path: '/home/u/AGENTS.md', importable: true, preview: { file: 'AGENTS.md' },
};

describe('InstructionTreeRow status', () => {
  it('shows nothing but the dimmed name when there is neither an instruction nor a detected file', () => {
    renderWithShell(<InstructionTreeRow kind="folder" instruction={null} seed={() => instruction()} onOpen={vi.fn()} />);
    expect(screen.queryByTestId('sync-dot')).not.toBeInTheDocument();
    expect(screen.queryByTestId('detected-apply')).not.toBeInTheDocument();
  });

  it('offers the detected file: an Importar chip (file name in its title), importing it as the only menu item', async () => {
    renderWithShell(<InstructionTreeRow kind="personal" instruction={null} detected={detectedFile} seed={() => instruction()} onOpen={vi.fn()} />);
    const chip = screen.getByTestId('detected-file');
    expect(chip).toHaveTextContent('Importar');
    expect(chip).toHaveAttribute('title', 'AGENTS.md');
    expect(screen.getByTestId('personal-instruction-row')).not.toHaveTextContent('AGENTS.md');
    fireEvent.contextMenu(screen.getByTestId('personal-instruction-row'));
    expect(await menuLabels()).toEqual(['Importar AGENTS.md']);
  });

  it('Importar imports the file and opens the imported instruction for editing, without starting an empty one', async () => {
    const imported = instruction({ content: 'from file' });
    call.mockImplementation(async (method: string) => (method === 'detected.import' ? ok({ entity: imported, syncReport: [] }) : ok(undefined)));
    const onOpen = vi.fn();
    renderWithShell(<InstructionTreeRow kind="personal" instruction={null} detected={detectedFile} seed={() => instruction()} onOpen={onOpen} />);
    fireEvent.contextMenu(screen.getByTestId('personal-instruction-row'));
    fireEvent.click(await screen.findByTestId('row-context-menu-import'));
    await vi.waitFor(() => expect(onOpen).toHaveBeenCalledTimes(1));
    expect(call).toHaveBeenCalledWith('detected.import', { id: 'det-1' });
    expect(onOpen).toHaveBeenCalledWith(imported, false);
  });

  it('clicking a level with a detected file opens that file, not an empty instruction', () => {
    const onOpen = vi.fn();
    const onOpenDetected = vi.fn();
    renderWithShell(<InstructionTreeRow kind="personal" instruction={null} detected={detectedFile} seed={() => instruction()} onOpen={onOpen} onOpenDetected={onOpenDetected} />);
    fireEvent.click(screen.getByTestId('personal-instruction-row'));
    expect(onOpenDetected).toHaveBeenCalledExactlyOnceWith(detectedFile);
    expect(onOpen).not.toHaveBeenCalled();
  });

  it('Importar is a button that imports without opening the file first', async () => {
    const imported = instruction({ content: 'from file' });
    call.mockImplementation(async (method: string) => (method === 'detected.import' ? ok({ entity: imported, syncReport: [] }) : ok(undefined)));
    const onOpen = vi.fn();
    const onOpenDetected = vi.fn();
    renderWithShell(<InstructionTreeRow kind="personal" instruction={null} detected={detectedFile} seed={() => instruction()} onOpen={onOpen} onOpenDetected={onOpenDetected} />);
    fireEvent.click(screen.getByRole('button', { name: 'Importar' }));
    await vi.waitFor(() => expect(onOpen).toHaveBeenCalledExactlyOnceWith(imported, false));
    expect(onOpenDetected).not.toHaveBeenCalled();
  });

  it('with no detected file, a click on an empty level starts a blank instruction and saves nothing', () => {
    const onOpen = vi.fn();
    const seed = instruction({ content: 'seed' });
    renderWithShell(<InstructionTreeRow kind="personal" instruction={null} seed={() => seed} onOpen={onOpen} />);
    fireEvent.click(screen.getByTestId('personal-instruction-row'));
    expect(onOpen).toHaveBeenCalledWith(seed, true);
    expect(call).not.toHaveBeenCalledWith('instruction.save', expect.anything());
  });

  it('stays silent when the instruction is healthy: no mark, no tag', () => {
    const value = instruction();
    const item = treeItem({ kind: 'instruction', value, placement: 'personal', parts: [] }, { urn: value.urn, name: 'global.md' });
    renderWithShell(<InstructionTreeRow kind="personal" item={item} instruction={value} seed={() => value} onOpen={vi.fn()} />);
    expect(screen.getByTestId('personal-instruction-row')).toHaveTextContent('global.md');
    expect(screen.queryByTestId('channel-warning')).not.toBeInTheDocument();
    expect(screen.queryByTestId('sync-dot')).not.toBeInTheDocument();
  });

  it('flags only the channel that fails, with a warning and its name', () => {
    const value = instruction();
    const item = treeItem({ kind: 'instruction', value, placement: 'personal', parts: [] }, { urn: value.urn, name: 'Instruções', problems: ['cursor'] });
    renderWithShell(<InstructionTreeRow kind="personal" item={item} instruction={value} seed={() => value} onOpen={vi.fn()} />);
    expect(screen.getByTestId('channel-warning')).toHaveAttribute('aria-label', 'Erro no Cursor. Abrir diagnóstico');
  });

  it('shows only the alias on a folder row', () => {
    const value = instruction({ scopes: ['workspace'], scopeId: 'w1', folder: '/r/api' });
    const item = treeItem({ kind: 'instruction', value, placement: 'folder', parts: [], folder: '/r/api' }, { urn: value.urn, name: 'api', folderAlias: 'api' });
    renderWithShell(<InstructionTreeRow kind="folder" testId="folder-instruction-row-api" item={item} instruction={value} seed={() => value} onOpen={vi.fn()} />);
    const row = screen.getByTestId('folder-instruction-row-api');
    expect(row).toHaveTextContent(/^api/);
    expect(row).not.toHaveTextContent('Instruções');
    expect(screen.queryByTestId('row-folder')).not.toBeInTheDocument();
  });

  it('shows an Importar chip, not the file name, for a folder with no instruction but a detected file', () => {
    const item = treeItem({ kind: 'instruction', value: undefined, placement: 'folder', parts: [], folder: '/r/api' }, { urn: 'instruction-slot:folder:/r/api', name: 'api', folderAlias: 'api' });
    renderWithShell(<InstructionTreeRow kind="folder" testId="folder-instruction-row-api" item={item} instruction={null} detected={detectedFile} seed={() => instruction()} onOpen={vi.fn()} />);
    expect(screen.getByTestId('detected-file')).toHaveTextContent('Importar');
    expect(screen.getByTestId('folder-instruction-row-api')).not.toHaveTextContent('AGENTS.md');
  });

  it('shows no chip once the folder has an instruction', () => {
    const value = instruction({ scopes: ['workspace'], scopeId: 'w1', folder: '/r/api' });
    const item = treeItem({ kind: 'instruction', value, placement: 'folder', parts: [], folder: '/r/api' }, { urn: value.urn, name: 'api', folderAlias: 'api' });
    renderWithShell(<InstructionTreeRow kind="folder" testId="folder-instruction-row-api" item={item} instruction={value} detected={detectedFile} seed={() => value} onOpen={vi.fn()} />);
    expect(screen.queryByTestId('detected-file')).not.toBeInTheDocument();
  });
});

describe('InstructionTreeRow — delete', () => {
  it('Excluir on a workspace instruction hands the delete to the undo window, with no confirm dialog', async () => {
    const confirmSpy = vi.spyOn(window, 'confirm');
    const requestDelete = vi.fn();
    const target = instruction({ urn: 'urn:instruction:acme', name: 'acme', scopes: ['workspace'], scopeId: 'w1' });
    renderWithShell(
      <UndoableDeleteContext.Provider value={requestDelete}>
        <InstructionTreeRow kind="workspace" instruction={target} seed={() => target} onOpen={vi.fn()} />
      </UndoableDeleteContext.Provider>,
    );
    fireEvent.contextMenu(await screen.findByTestId('workspace-instruction-row'));
    fireEvent.click(await screen.findByTestId('row-context-menu-delete'));
    expect(confirmSpy).not.toHaveBeenCalled();
    expect(requestDelete).toHaveBeenCalledWith(expect.objectContaining({ key: 'entity:workspace:urn:instruction:acme', message: '"acme" excluído' }));
    await requestDelete.mock.calls[0]![0].commit();
    expect(call).toHaveBeenCalledWith('instruction.delete', { name: 'acme', removeSymlinks: true });
    confirmSpy.mockRestore();
  });
});

describe('InstructionTreeRow — registry menu', () => {

  it('the personal instruction: Nova sessão and Desativar, never Excluir', async () => {
    const target = instruction();
    renderWithShell(<InstructionTreeRow kind="personal" instruction={target} seed={() => target} onOpen={vi.fn()} onNewAction={vi.fn()} />);
    fireEvent.contextMenu(await screen.findByTestId('personal-instruction-row'));
    expect(await menuLabels()).toEqual(['Nova sessão', 'Desativar']);
  });

  it('a workspace instruction: Nova sessão, Desativar, Excluir; a click opens it and Desativar calls entity.setEnabled', async () => {
    const target = instruction({ urn: 'urn:instruction:acme', name: 'acme', scopes: ['workspace'], scopeId: 'w1' });
    const onOpen = vi.fn();
    renderWithShell(<InstructionTreeRow kind="workspace" instruction={target} seed={() => target} onOpen={onOpen} onNewAction={vi.fn()} />);
    fireEvent.click(await screen.findByTestId('workspace-instruction-row'));
    expect(onOpen).toHaveBeenCalledWith(target, false);
    fireEvent.contextMenu(screen.getByTestId('workspace-instruction-row'));
    expect(await menuLabels()).toEqual(['Nova sessão', 'Desativar', 'Excluir']);
    fireEvent.click(screen.getByTestId('row-context-menu-toggle'));
    await vi.waitFor(() => expect(call).toHaveBeenCalledWith('entity.setEnabled', { urn: 'urn:instruction:acme', enabled: false }));
  });
});

describe('InstructionTreeRow ✦', () => {
  const detected = { id: 'd1', kind: 'instruction', name: 'CLAUDE.md', description: '', scope: 'workspace', preview: { file: 'CLAUDE.md' } } as unknown as DetectedEntity;

  it.each([
    ['a saved row', instruction(), undefined],
    ['a placeholder', null, undefined],
    ['a row offering a detected file', null, detected],
  ])('shows on %s and asks without opening the row', (_what, saved, found) => {
    const onOpen = vi.fn();
    const onAskAi = vi.fn();
    renderWithShell(
      <InstructionTreeRow kind="personal" instruction={saved} detected={found} seed={() => instruction()} onOpen={onOpen} onAskAi={onAskAi} />,
    );

    const button = screen.getByTestId('row-ai-personal-instruction-row');
    expect(button).toHaveAccessibleName('Editar instruções com IA');
    fireEvent.click(button);

    expect(onAskAi).toHaveBeenCalledOnce();
    expect(onOpen).not.toHaveBeenCalled();
  });

  it('is absent without a channel to run it', () => {
    renderWithShell(<InstructionTreeRow kind="personal" instruction={instruction()} seed={() => instruction()} onOpen={vi.fn()} />);
    expect(screen.queryByTestId('row-ai-personal-instruction-row')).not.toBeInTheDocument();
  });
});
