import { screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';
import { RenamePartDialog } from '../../../../src/renderer/components/workspace/RenamePartDialog.js';
import { renderWithShell } from '../../test-utils.js';

const users = [
  { label: 'Instruções', place: 'api' },
  { label: 'commits', place: 'Global' },
];
const renderDialog = (unreachable: string[] = []) => {
  const props = { onUpdate: vi.fn(), onRenameOnly: vi.fn(), onCancel: vi.fn() };
  renderWithShell(
    <RenamePartDialog name="padroes-de-commit" newName="commits" users={users} unreachable={unreachable} {...props} />,
  );
  return props;
};

describe('RenamePartDialog', () => {
  it('names the new file, the old one and who points to it', () => {
    renderDialog();
    expect(screen.getByRole('dialog', { name: 'Atualizar os links para commits.md?' })).toBeInTheDocument();
    expect(screen.getByRole('dialog')).toHaveTextContent('2 instruções apontam para padroes-de-commit.md.');
    expect(screen.getAllByRole('listitem').map((li) => li.textContent)).toEqual(['Instruções · api', 'commits · Global']);
  });

  it.each([
    ['Renomear e atualizar links', 'onUpdate'],
    ['Só renomear', 'onRenameOnly'],
    ['Cancelar', 'onCancel'],
  ] as const)('"%s" does its job', async (button, handler) => {
    const user = userEvent.setup();
    const props = renderDialog();
    await user.click(screen.getByRole('button', { name: button }));
    expect(props[handler]).toHaveBeenCalledOnce();
    for (const [key, fn] of Object.entries(props)) if (key !== handler) expect(fn).not.toHaveBeenCalled();
  });

  it('Escape cancels', async () => {
    const user = userEvent.setup();
    const props = renderDialog();
    await user.keyboard('{Escape}');
    expect(props.onCancel).toHaveBeenCalledOnce();
    expect(props.onUpdate).not.toHaveBeenCalled();
    expect(props.onRenameOnly).not.toHaveBeenCalled();
  });

  it('names unreachable folders', () => {
    renderDialog(['/r/gone']);
    expect(screen.getByRole('dialog')).toHaveTextContent('Não foi possível ler: /r/gone');
  });
});
