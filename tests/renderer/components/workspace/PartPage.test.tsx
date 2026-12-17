import { act, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { EditorView } from '@codemirror/view';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { InstructionPartPage } from '../../../../src/renderer/components/workspace/InstructionPartPage.js';
import { emitPartRenamed } from '../../../../src/renderer/lib/instruction-links/index.js';
import type { InstructionPart } from '../../../../src/shared/instruction-parts.js';
import { mockApi, ok, renderWithShell, type CallSpy } from '../../test-utils.js';

const level = { scope: 'workspace' as const };
const part: InstructionPart = {
  id: 'workspace:tests',
  level,
  name: 'tests',
  content: 'See [style](.air-ide/instructions/style.md).\n',
  absPath: '/r/app/.air-ide/instructions/tests.md',
  target: '.air-ide/instructions/tests.md',
  ownerUrn: 'urn:instruction:app',
  order: 0,
  usedByOthers: 0,
};
const renamed = {
  oldId: 'workspace:style',
  part: { ...part, id: 'workspace:code-style', name: 'code-style', target: '.air-ide/instructions/code-style.md' },
  oldName: 'style',
  newName: 'code-style',
  oldTarget: '.air-ide/instructions/style.md',
  newTarget: '.air-ide/instructions/code-style.md',
  level,
};

let call: CallSpy;
beforeEach(() => {
  call = mockApi();
  call.mockImplementation(async (method: string, params?: unknown) =>
    method === 'instructionPart.save' ? ok({ ...part, content: (params as { content: string }).content }) : ok([]),
  );
});

const editor = (): EditorView =>
  EditorView.findFromDOM(screen.getByTestId('body-editor').querySelector('.cm-editor') as HTMLElement) as EditorView;
const type = (text: string): void => {
  act(() => {
    editor().dispatch({ changes: { from: editor().state.doc.length, insert: text } });
  });
};
const renderPage = (onDirtyChange = vi.fn(), onSaved = vi.fn()) =>
  renderWithShell(<InstructionPartPage part={part} onDirtyChange={onDirtyChange} onSaved={onSaved} />);

describe('InstructionPartPage', () => {
  it('editing marks it dirty and saving calls instructionPart.save', async () => {
    const user = userEvent.setup();
    const onDirtyChange = vi.fn();
    const onSaved = vi.fn();
    renderPage(onDirtyChange, onSaved);
    expect(screen.getByTestId('page-title')).toHaveTextContent('tests.md');
    expect(screen.getByRole('button', { name: 'Salvar' })).toBeDisabled();
    type('More.');
    expect(onDirtyChange).toHaveBeenLastCalledWith(true);
    await user.click(screen.getByRole('button', { name: 'Salvar' }));
    expect(call).toHaveBeenCalledWith('instructionPart.save', {
      level,
      name: 'tests',
      content: `${part.content}More.`,
      isCreate: false,
    });
    await waitFor(() => expect(onDirtyChange).toHaveBeenLastCalledWith(false));
    expect(onSaved).toHaveBeenCalled();
  });

  it('keeps unsaved edits and gets the new path when a part it links to is renamed', async () => {
    const onDirtyChange = vi.fn();
    renderPage(onDirtyChange);
    type('More.');
    act(() => emitPartRenamed({ ...renamed, updateLinks: true }));
    // The editor holds back outside changes for a moment after typing.
    await waitFor(() =>
      expect(editor().state.doc.toString()).toBe('See [code-style](.air-ide/instructions/code-style.md).\nMore.'),
    );
    expect(onDirtyChange).toHaveBeenLastCalledWith(true);
  });

  it('stays clean when the rewrite is the only change', () => {
    const onDirtyChange = vi.fn();
    renderPage(onDirtyChange);
    act(() => emitPartRenamed({ ...renamed, updateLinks: true }));
    expect(editor().state.doc.toString()).toContain('code-style.md');
    expect(onDirtyChange).toHaveBeenLastCalledWith(false);
  });

  it('does not rewrite the draft after "Só renomear"', () => {
    renderPage();
    act(() => emitPartRenamed({ ...renamed, updateLinks: false }));
    expect(editor().state.doc.toString()).toBe(part.content);
  });
});
