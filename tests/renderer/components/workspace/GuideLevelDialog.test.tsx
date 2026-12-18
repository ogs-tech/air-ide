import { describe, it, expect, vi } from 'vitest';
import { screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { GuideImportDialog, GuideLevelDialog } from '../../../../src/renderer/components/workspace/GuideLevelDialog.js';
import { renderWithShell } from '../../test-utils.js';

describe('GuideLevelDialog', () => {
  it('asks where the instructions apply and answers with the level', async () => {
    const onPick = vi.fn();
    renderWithShell(<GuideLevelDialog name="tdd" onPick={onPick} onCancel={vi.fn()} />);
    expect(screen.getByRole('dialog', { name: /Onde vale/ })).toBeInTheDocument();
    const user = userEvent.setup();
    await user.click(screen.getByRole('button', { name: 'Neste workspace' }));
    expect(onPick).toHaveBeenLastCalledWith('workspace');
    await user.click(screen.getByRole('button', { name: 'Global' }));
    expect(onPick).toHaveBeenLastCalledWith('personal');
  });

  it('Cancelar answers nothing', async () => {
    const onPick = vi.fn();
    const onCancel = vi.fn();
    renderWithShell(<GuideLevelDialog name="tdd" onPick={onPick} onCancel={onCancel} />);
    await userEvent.setup().click(screen.getByRole('button', { name: 'Cancelar' }));
    expect(onCancel).toHaveBeenCalledOnce();
    expect(onPick).not.toHaveBeenCalled();
  });
});

describe('GuideImportDialog', () => {
  it('names the file that creating the instruction would replace, and asks to import it first', async () => {
    const onImport = vi.fn();
    renderWithShell(<GuideImportDialog file="AGENTS.md" onImport={onImport} onCancel={vi.fn()} />);
    expect(screen.getByRole('dialog')).toHaveTextContent('AGENTS.md');
    await userEvent.setup().click(screen.getByRole('button', { name: 'Importar e continuar' }));
    expect(onImport).toHaveBeenCalledOnce();
  });

  it('Cancelar imports nothing', async () => {
    const onImport = vi.fn();
    const onCancel = vi.fn();
    renderWithShell(<GuideImportDialog file="AGENTS.md" onImport={onImport} onCancel={onCancel} />);
    await userEvent.setup().click(screen.getByRole('button', { name: 'Cancelar' }));
    expect(onCancel).toHaveBeenCalledOnce();
    expect(onImport).not.toHaveBeenCalled();
  });
});
