import { beforeEach, describe, expect, it, vi } from 'vitest';
import { screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { DetectedFilePage } from '../../../../src/renderer/components/workspace/DetectedFilePage.js';
import { mockApi, ok, renderWithShell, type CallSpy } from '../../test-utils.js';
import type { Instruction } from '../../../../src/shared/entity.js';
import type { DetectedEntity } from '../../../../src/shared/detected.js';

const item: DetectedEntity = {
  id: 'det-1', kind: 'instruction', name: 'default', description: 'AGENTS.md', harness: 'claude', scope: 'personal',
  path: '/home/me/AGENTS.md', importable: true, preview: { file: 'AGENTS.md', content: '# House rules\n' },
};
const imported = { urn: 'urn:instruction:default', kind: 'instruction', name: 'default' } as Instruction;

let call: CallSpy;
beforeEach(() => {
  call = mockApi();
  call.mockImplementation(async () => ok(undefined));
});

describe('DetectedFilePage', () => {
  it('shows the file read-only, with its path, and nothing to save', () => {
    renderWithShell(<DetectedFilePage item={item} onImported={vi.fn()} />);
    expect(screen.getByTestId('page-title')).toHaveTextContent('AGENTS.md');
    expect(screen.getByText('/home/me/AGENTS.md')).toBeInTheDocument();
    expect(screen.getByText('Somente leitura')).toBeInTheDocument();
    expect(screen.getByTestId('editor-panel')).toHaveTextContent('House rules');
    expect(screen.queryByRole('button', { name: 'Salvar' })).not.toBeInTheDocument();
  });

  it('Importar imports the file and hands the instruction on', async () => {
    call.mockImplementation(async (method: string) => ok(method === 'detected.import' ? { entity: imported, syncReport: [] } : undefined));
    const onImported = vi.fn();
    renderWithShell(<DetectedFilePage item={item} onImported={onImported} />);
    await userEvent.setup().click(screen.getByRole('button', { name: 'Importar' }));
    await waitFor(() => expect(onImported).toHaveBeenCalledExactlyOnceWith(imported));
    expect(call).toHaveBeenCalledWith('detected.import', { id: 'det-1' });
  });

  it('a failed import says so and opens nothing', async () => {
    call.mockImplementation(async () => ({ ok: false, error: { kind: 'validation', message: 'Não deu' } }));
    const onImported = vi.fn();
    renderWithShell(<DetectedFilePage item={item} onImported={onImported} />);
    await userEvent.setup().click(screen.getByRole('button', { name: 'Importar' }));
    expect(await screen.findByText('Não deu')).toBeInTheDocument();
    expect(onImported).not.toHaveBeenCalled();
  });

  it('offers no Importar for a file that cannot be imported', () => {
    renderWithShell(<DetectedFilePage item={{ ...item, importable: false, reason: 'symlink' }} onImported={vi.fn()} />);
    expect(screen.queryByRole('button', { name: 'Importar' })).not.toBeInTheDocument();
    expect(screen.getByTestId('page-status')).toHaveTextContent('symlink');
  });
});
