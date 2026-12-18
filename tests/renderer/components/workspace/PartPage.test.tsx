import { act, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { EditorView } from '@codemirror/view';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { registerAppSkillStarter } from '../../../../src/renderer/lib/app-skill-starter.js';
import { PartPage } from '../../../../src/renderer/components/workspace/PartPage.js';
import { emitPartRenamed } from '../../../../src/renderer/lib/part-links/index.js';
import type { Instruction } from '../../../../src/shared/entity.js';
import type { Part } from '../../../../src/shared/parts.js';
import { mockApi, ok, renderWithShell, type CallSpy } from '../../test-utils.js';

const level = { scope: 'workspace' as const };
const part: Part = {
  id: 'workspace:tests',
  level,
  name: 'tests',
  content: 'See [style](.air-ide/instructions/style.md).\n',
  absPath: '/r/app/.air-ide/instructions/tests.md',
  target: '.air-ide/instructions/tests.md',
  ownerUrn: 'urn:instruction:app',
  order: 0,
  usedByOthers: 0, type: 'part', owner: { kind: 'instruction' },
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
    method === 'part.save' ? ok({ ...part, content: (params as { content: string }).content }) : ok([]),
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
  renderWithShell(<PartPage part={part} onDirtyChange={onDirtyChange} onSaved={onSaved} />);

describe('PartPage', () => {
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
    expect(call).toHaveBeenCalledWith('part.save', {
      level,
      owner: { kind: 'instruction' },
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

describe('PartPage follows the list', () => {
  const onDisk = { ...part, content: 'From disk.\n' };
  const page = (current: Part) => <PartPage part={part} current={current} onDirtyChange={vi.fn()} onSaved={vi.fn()} />;

  it('reloads a clean page', () => {
    const { rerender } = renderWithShell(page(part));
    rerender(page(onDisk));
    expect(editor().state.doc.toString()).toBe('From disk.\n');
  });

  it('asks before replacing unsaved text', async () => {
    const user = userEvent.setup();
    const { rerender } = renderWithShell(page(part));
    type('Mine.');
    rerender(page(onDisk));
    expect(screen.getByText('O arquivo mudou no disco')).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Manter o meu' }));
    expect(editor().state.doc.toString()).toContain('Mine.');
    expect(screen.getByRole('button', { name: 'Salvar' })).toBeEnabled();
  });
});

describe('PartPage as the draft of an item\'s instructions', () => {
  const seed = { urn: '', kind: 'instruction', name: 'app', scopes: ['workspace'], scopeId: 'w1', content: '' } as unknown as Instruction;
  const draftPart: Part = { ...part, id: 'workspace:tdd', name: 'tdd', content: '# Como usar tdd\n\n', target: '.air-ide/instructions/tdd.md' };
  const renderDraft = (onSaved = vi.fn()) =>
    renderWithShell(<PartPage part={draftPart} draft={{ label: 'tdd', seed }} onDirtyChange={vi.fn()} onSaved={onSaved} />);

  it('can be saved as it is, and saves through guidance.save with the seed — no part.save', async () => {
    const saved = { ...draftPart, ownerUrn: 'urn:instruction:app' };
    call.mockImplementation(async (method: string) => ok(method === 'guidance.save' ? saved : []));
    const onSaved = vi.fn();
    renderDraft(onSaved);
    expect(screen.getByTestId('page-status')).toHaveTextContent('Ainda não salvo');
    await userEvent.setup().click(screen.getByRole('button', { name: 'Salvar' }));
    await waitFor(() => expect(onSaved).toHaveBeenCalledExactlyOnceWith(saved));
    expect(call).toHaveBeenCalledWith('guidance.save', { level, name: 'tdd', content: '# Como usar tdd\n\n', seed });
    expect(call).not.toHaveBeenCalledWith('part.save', expect.anything());
  });

  it('a failed save says why and leaves the page a draft', async () => {
    call.mockImplementation(async (method: string) => (method === 'guidance.save' ? { ok: false, error: { kind: 'validation', message: 'Já existe uma parte com esse nome' } } : ok([])));
    const onSaved = vi.fn();
    renderDraft(onSaved);
    await userEvent.setup().click(screen.getByRole('button', { name: 'Salvar' }));
    expect(await screen.findByText(/Não foi possível salvar tdd.md/)).toBeInTheDocument();
    expect(onSaved).not.toHaveBeenCalled();
    expect(screen.getByRole('button', { name: 'Salvar' })).toBeEnabled();
  });
});

describe('PartPage: Editar com IA', () => {
  const starter = vi.fn();
  beforeEach(() => {
    starter.mockClear();
    registerAppSkillStarter(starter);
  });

  it('starts the skill on this part\'s own file and level', async () => {
    renderPage();
    await userEvent.setup().click(screen.getByRole('button', { name: 'Editar com IA' }));
    expect(starter).toHaveBeenCalledExactlyOnceWith({ name: 'instructions', level, file: part.absPath });
    expect(call).not.toHaveBeenCalledWith('part.save', expect.anything());
  });

  it('with unsaved text it saves first, and starts nothing if that fails', async () => {
    const user = userEvent.setup();
    renderPage();
    type('More.');
    await user.click(screen.getByRole('button', { name: 'Salvar e editar com IA' }));
    await waitFor(() => expect(starter).toHaveBeenCalledOnce());
    expect(call).toHaveBeenCalledWith('part.save', expect.objectContaining({ name: 'tests' }));
  });

  it('starts nothing when the save fails', async () => {
    call.mockImplementation(async (method: string) => (method === 'part.save' ? { ok: false, error: { kind: 'io', message: 'ENOSPC' } } : ok([])));
    renderPage();
    type('More.');
    await userEvent.setup().click(screen.getByRole('button', { name: 'Salvar e editar com IA' }));
    expect(await screen.findByText(/Não foi possível salvar/)).toBeInTheDocument();
    expect(starter).not.toHaveBeenCalled();
  });

  it('a skill\'s part, and a draft, have none: nothing is on disk for the instructions skill', () => {
    const { unmount } = renderWithShell(<PartPage part={{ ...part, owner: { kind: 'skill', name: 'tdd' } }} onDirtyChange={vi.fn()} onSaved={vi.fn()} />);
    expect(screen.queryByRole('button', { name: /Editar com IA/ })).not.toBeInTheDocument();
    unmount();
    const seed = { urn: '', kind: 'instruction', name: 'app', scopes: ['workspace'], content: '' } as unknown as Instruction;
    renderWithShell(<PartPage part={part} draft={{ label: 'x', seed }} onDirtyChange={vi.fn()} onSaved={vi.fn()} />);
    expect(screen.queryByRole('button', { name: /Editar com IA/ })).not.toBeInTheDocument();
  });
});
