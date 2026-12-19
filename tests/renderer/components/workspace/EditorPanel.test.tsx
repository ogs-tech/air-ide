import { describe, it, expect, vi, beforeEach } from 'vitest';
import { act, fireEvent, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { acceptCompletion, startCompletion } from '@codemirror/autocomplete';
import { EditorView } from '@codemirror/view';
import { undo } from '@codemirror/commands';
import { EditorPanel as BaseEditorPanel, type EditorPanelProps } from '../../../../src/renderer/components/workspace/EditorPanel.js';
import { mockApi, ok, fail, renderWithQuery, renderWithShell, type CallSpy } from '../../test-utils.js';
import type { Agent, Instruction, Skill } from '../../../../src/shared/entity.js';
import type { SpreadsheetCell, SpreadsheetSheet } from '../../../../src/shared/file-browser.js';
import { createAppTheme } from '../../../../src/renderer/theme.js';

function sheet(
  name: string,
  rows: SpreadsheetCell[][],
  overrides: Partial<SpreadsheetSheet> = {},
): SpreadsheetSheet {
  return {
    name,
    rows,
    merges: [],
    columnWidths: [],
    rowHeights: [],
    frozenRows: 0,
    frozenCols: 0,
    ...overrides,
  };
}

function skill(overrides: Partial<Skill> = {}): Skill {
  return {
    urn: 'urn:skill:acme',
    kind: 'skill', enabled: true,
    name: 'acme',
    description: '',
    scopes: ['personal'],
    metadata: { version: '0.1.0', createdAt: '', updatedAt: '' },
    source: { kind: 'workspace' },
    content: 'hello',
    ...overrides,
  };
}

function agent(overrides: Partial<Agent> = {}): Agent {
  return {
    urn: 'urn:agent:acme',
    kind: 'agent', enabled: true,
    name: 'acme',
    description: '',
    scopes: ['personal'],
    metadata: { version: '0.1.0', createdAt: '', updatedAt: '' },
    source: { kind: 'workspace' },
    systemPrompt: 'you are a helpful agent',
    ...overrides,
  };
}

function instruction(overrides: Partial<Instruction> = {}): Instruction {
  return {
    urn: 'urn:instruction:acme-proj',
    kind: 'instruction',
    name: 'acme-proj',
    description: '',
    scopes: ['workspace'],
    scopeId: 'w1',
    metadata: { version: '0.1.0', createdAt: '', updatedAt: '' },
    source: { kind: 'workspace' },
    content: 'instructions body',
    ...overrides,
  } as Instruction;
}

const cmContent = (container: HTMLElement): HTMLElement =>
  container.querySelector('[data-testid="body-editor"] .cm-content') as HTMLElement;

/** The save the panel registered with its owner — what the menu's Salvar and the unsaved-changes dialog call. */
let registeredSave: (() => Promise<boolean>) | null = null;

function EditorPanel(props: EditorPanelProps): React.ReactElement {
  return props.subject === 'preview' ? (
    <BaseEditorPanel {...props} />
  ) : (
    <BaseEditorPanel {...props} registerSave={(save) => { registeredSave = save; }} />
  );
}

/** Triggers the registered save, as the menu's Salvar does. */
const pressSave = async (_user?: ReturnType<typeof userEvent.setup>): Promise<void> => {
  await act(async () => {
    await registeredSave?.();
  });
};

let call: CallSpy;
beforeEach(() => {
  registeredSave = null;
  call = mockApi();
  call.mockImplementation(async (method: string) => {
    if (method === 'workspace.getActive')
      return ok({ id: 'w1', name: 'Acme', rootPath: '/repos/acme', createdAt: '' });
    return ok(undefined);
  });
});

const report = { generatedAt: '', worst: 'ok', counts: { ok: 0, warning: 0, error: 0 }, checks: [] };
const settings = { adapters: { claude: { enabled: true }, cursor: { enabled: false }, lmstudio: { enabled: false } } };

type EntityProps = Extract<EditorPanelProps, { subject: 'entity' }>;

/** Renders one entity page. `save` answers `<kind>.save`; by default it echoes the payload. */
function renderPage(
  initial: EntityProps['initial'],
  props: Partial<EntityProps> = {},
  save?: (params: Record<string, unknown>) => unknown,
): { onSaved: ReturnType<typeof vi.fn>; onDirtyChange: ReturnType<typeof vi.fn>; container: HTMLElement } {
  call.mockImplementation(async (method: string, params: unknown) => {
    if (method === 'health.getReport') return ok(report);
    if (method === 'settings.get') return ok(settings);
    if (method.endsWith('.save')) {
      return save ? save(params as Record<string, unknown>) : ok({ ...(params as object), syncReport: [] });
    }
    return ok(undefined);
  });
  const onSaved = vi.fn();
  const onDirtyChange = vi.fn();
  const { container } = renderWithShell(
    <EditorPanel subject="entity" initial={initial} isCreate={false} workspaceId="w1" onSaved={onSaved} onDirtyChange={onDirtyChange} {...props} />,
  );
  return { onSaved, onDirtyChange, container };
}

const editorView = (): EditorView =>
  EditorView.findFromDOM(screen.getByTestId('body-editor').querySelector('.cm-editor') as HTMLElement) as EditorView;
const editorText = (): string => editorView().state.doc.toString();
const setText = (text: string): void => {
  act(() => {
    const view = editorView();
    view.dispatch({ changes: { from: 0, to: view.state.doc.length, insert: text } });
  });
};
const file = (name: string, description = 'd'): string => `---\nname: ${name}\ndescription: ${description}\n---\n\nbody\n`;
const saveCalls = (): unknown[][] => call.mock.calls.filter(([method]) => String(method).endsWith('.save'));
const lastSaved = (key: string): Record<string, unknown> =>
  (saveCalls().at(-1)?.[1] as Record<string, Record<string, unknown>>)[key] as Record<string, unknown>;
const status = (): HTMLElement => screen.getByTestId('page-status');
const draft = (): Skill => skill({ urn: '', name: '', content: '', scopes: ['workspace'], scopeId: 'w1' });

describe('EditorPanel — save registration and failures', () => {
  it('registers its save with the owner and unregisters on unmount', () => {
    const { unmount } = renderWithShell(
      <EditorPanel subject="entity" initial={skill()} isCreate={false} workspaceId={null} onSaved={vi.fn()} onDirtyChange={vi.fn()} />,
    );
    expect(registeredSave).not.toBeNull();
    unmount();
    expect(registeredSave).toBeNull();
  });

  it('resolves the registered save to false and keeps a persistent toast with details when saving fails', async () => {
    renderPage(skill({ description: 'd' }), {}, () => fail('io', 'EACCES: permission denied, open /x/SKILL.md'));
    setText(file('acme', 'other'));
    let result: boolean | undefined;
    await act(async () => {
      result = await registeredSave?.();
    });
    expect(result).toBe(false);
    const toast = await screen.findByTestId('toast');
    expect(toast).toHaveTextContent('Não foi possível salvar');
    expect(toast).toHaveTextContent('Verifique a permissão da pasta');
    expect(screen.getByTestId('toast-action')).toHaveTextContent('Tentar de novo');
    fireEvent.click(screen.getByTestId('toast-details-toggle'));
    expect(screen.getByTestId('toast-details')).toHaveTextContent('EACCES');
  });

  it('Tentar de novo saves what is on screen now, not what failed', async () => {
    let attempts = 0;
    renderPage(skill({ description: 'd' }), {}, (params) =>
      ++attempts === 1 ? fail('io', 'EACCES: permission denied') : ok({ ...(params as object), syncReport: [] }),
    );
    setText(file('acme', 'first'));
    await pressSave();
    setText(file('acme', 'second'));
    fireEvent.click(await screen.findByTestId('toast-action'));
    await waitFor(() => expect(saveCalls()).toHaveLength(2));
    expect(lastSaved('skill')).toMatchObject({ description: 'second' });
  });

  it('registered save returns false while errors exist', async () => {
    renderPage(skill({ description: 'd' }));
    setText(file('Bad Name'));
    let result: boolean | undefined;
    await act(async () => {
      result = await registeredSave?.();
    });
    expect(result).toBe(false);
    expect(saveCalls()).toHaveLength(0);
  });

  it('registered save does nothing for an unchanged item', async () => {
    renderPage(skill({ description: 'd' }));
    await expect(registeredSave?.()).resolves.toBe(true);
    expect(saveCalls()).toHaveLength(0);
  });
});

describe('EditorPanel — entity page', () => {
  it('opens an existing skill as its file with the scope pill and path', () => {
    renderPage(skill({ name: 'review-pr', description: 'd', scopes: ['workspace'], scopeId: 'w1', urn: 'urn:skill:review-pr' }));
    expect(editorText()).toBe('---\nname: review-pr\ndescription: d\n---\n\nhello\n');
    expect(screen.getByText('Este workspace')).toBeInTheDocument();
    expect(screen.getByText('.air-ide/skills/review-pr/SKILL.md')).toBeInTheDocument();
    expect(status()).toHaveTextContent('Salvo');
    expect(screen.getByRole('button', { name: 'Salvar' })).toBeDisabled();
  });

  it('shows no Properties dialog on create and starts from the template', () => {
    renderPage(draft(), { isCreate: true });
    expect(screen.queryByTestId('properties-modal')).not.toBeInTheDocument();
    expect(editorText()).toBe('---\nname: \ndescription: \n---\n\n');
    expect(screen.getByTestId('page-title')).toHaveTextContent('Nova skill');
    // Cursor at the end of the `name:` line.
    expect(editorView().state.selection.main.head).toBe('---\nname: '.length);
  });

  it('keeps Criar skill disabled until name and description are valid', () => {
    renderPage(draft(), { isCreate: true });
    const button = screen.getByRole('button', { name: 'Criar skill' });
    expect(button).toBeDisabled();
    expect(status()).toHaveTextContent('Preencha name e description para criar');
    setText(file('Review PR'));
    expect(button).toBeDisabled();
    expect(status()).toHaveTextContent('1 problema · linha 2');
    setText(file('review-pr'));
    expect(button).toBeEnabled();
    expect(screen.getByTestId('page-title')).toHaveTextContent('review-pr');
  });

  it.each([
    ['Este workspace', { scopes: ['workspace'], scopeId: 'w1' }, '.air-ide/skills/x/SKILL.md'],
    ['Global', { scopes: ['personal'] }, '~/.air-ide/skills/x/SKILL.md'],
  ])('lets a draft choose %s when a workspace is open', async (choice, expected, path) => {
    const user = userEvent.setup();
    const { onSaved } = renderPage(draft(), { isCreate: true });
    await user.click(screen.getByRole('button', { name: choice }));
    setText(file('x'));
    expect(screen.getByText(path)).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Criar skill' }));
    await waitFor(() => expect(onSaved).toHaveBeenCalledTimes(1));
    expect(lastSaved('skill')).toMatchObject({ ...expected, urn: 'urn:skill:x', name: 'x', content: 'body\n' });
    if (choice === 'Global') expect(lastSaved('skill')).not.toHaveProperty('scopeId');
    expect(saveCalls().at(-1)?.[1]).toMatchObject({ isCreate: true });
  });

  it('offers only Global at Início', () => {
    renderPage(skill({ urn: '', name: '', content: '' }), { isCreate: true, workspaceId: null });
    expect(screen.getByText('Global')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Este workspace' })).not.toBeInTheDocument();
  });

  it('saves a renamed skill with the original urn', async () => {
    renderPage(skill({ description: 'd' }));
    setText(file('renamed'));
    await pressSave();
    expect(lastSaved('skill')).toMatchObject({ urn: 'urn:skill:acme', name: 'renamed' });
  });

  it('writes enabled false when Ativa is switched off and saved', async () => {
    const user = userEvent.setup();
    const { onDirtyChange } = renderPage(skill({ description: 'd' }));
    await user.click(screen.getByLabelText('Ativa'));
    expect(onDirtyChange).toHaveBeenLastCalledWith(true);
    expect(status()).toHaveTextContent('Alterações não salvas');
    await user.click(screen.getByRole('button', { name: 'Salvar' }));
    await waitFor(() => expect(onDirtyChange).toHaveBeenLastCalledWith(false));
    expect(lastSaved('skill')).toMatchObject({ enabled: false });
  });

  it('shows server validation errors on their line in pt-BR', async () => {
    renderPage(skill({ description: 'd' }), {}, () => ({
      ok: false,
      error: { kind: 'validation', message: 'invalid', details: { errors: [{ path: 'name', message: 'name must match' }] } },
    }));
    setText(file('acme-2'));
    await pressSave();
    expect(status()).toHaveTextContent('1 problema · linha 2');
    expect(screen.queryByText(/name must match/)).not.toBeInTheDocument();
    setText(file('acme-3'));
    expect(status()).toHaveTextContent('Alterações não salvas');
  });

  it('keeps what is typed while a save is in flight', async () => {
    let resolve: (value: unknown) => void = () => undefined;
    let sent: unknown;
    renderPage(skill({ description: 'd' }), {}, (params) => {
      sent = params;
      return new Promise((done) => {
        resolve = done;
      });
    });
    setText(file('acme', 'first'));
    let saving: Promise<boolean> | undefined;
    act(() => {
      saving = registeredSave?.();
    });
    setText(file('acme', 'second'));
    await act(async () => {
      resolve(ok({ ...(sent as object), syncReport: [] }));
      await saving;
    });
    expect(editorText()).toContain('description: second');
    expect(status()).toHaveTextContent('Alterações não salvas');
  });

  it('renders a plugin skill read-only without switch or button', async () => {
    renderPage(skill({ source: { kind: 'plugin', pluginId: 'acme-plugin', provenance: 'workspace-managed' } }));
    expect(screen.getByText('Somente leitura')).toBeInTheDocument();
    expect(editorView().state.readOnly).toBe(true);
    expect(screen.queryByLabelText('Ativa')).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Salvar' })).not.toBeInTheDocument();
    await pressSave();
    expect(saveCalls()).toHaveLength(0);
  });

  it('edits an agent body and its keys through agent.save', async () => {
    renderPage(agent({ description: 'd' }));
    expect(editorText()).toBe('---\nname: acme\ndescription: d\n---\n\nyou are a helpful agent\n');
    setText('---\nname: acme\ndescription: d\ntools: Read, Grep\n---\n\nprompt\n');
    await pressSave();
    expect(lastSaved('agent')).toMatchObject({ systemPrompt: 'prompt\n', tools: ['Read', 'Grep'] });
  });

  it('edits a workspace instruction name and description outside the file', async () => {
    const user = userEvent.setup();
    const { onSaved } = renderPage(instruction({ urn: '', name: '', content: '' }), { isCreate: true });
    expect(editorText()).toBe('');
    expect(screen.getByRole('button', { name: 'Criar instrução' })).toBeDisabled();
    expect(status()).toHaveTextContent('Preencha nome e descrição para criar');
    const name = screen.getByLabelText('Nome');
    expect(name).toHaveFocus();
    await user.type(name, 'Acme Web');
    expect(screen.getByText('Use minúsculas, números e hífen, como acme-web')).toBeInTheDocument();
    await user.clear(name);
    await user.type(name, 'acme-web');
    await user.type(screen.getByLabelText('Descrição'), 'Regras');
    await user.click(screen.getByRole('button', { name: 'Criar instrução' }));
    await waitFor(() => expect(onSaved).toHaveBeenCalledTimes(1));
    expect(lastSaved('instruction')).toMatchObject({ urn: 'urn:instruction:acme-web', name: 'acme-web', description: 'Regras' });
    expect(screen.queryByRole('button', { name: 'Global' })).not.toBeInTheDocument();
  });

  it('shows the personal instruction as its file only', () => {
    renderPage(instruction({ name: 'default', scopes: ['personal'], urn: 'urn:instruction:default' }));
    expect(editorText()).toBe('instructions body');
    expect(screen.getByText('~/.air-ide/instructions/instructions.md')).toBeInTheDocument();
    expect(screen.queryByLabelText('Descrição')).not.toBeInTheDocument();
    expect(screen.queryByLabelText('Nome')).not.toBeInTheDocument();
  });

  it('shows the body only in Visualizar', async () => {
    const user = userEvent.setup();
    renderPage(skill({ description: 'escondida', content: '# Titulo\n' }));
    await user.click(screen.getByRole('button', { name: 'Visualizar' }));
    expect(screen.getByTestId('markdown-preview')).toHaveTextContent('Titulo');
    expect(screen.getByTestId('markdown-preview')).not.toHaveTextContent('escondida');
  });
});

describe('EditorPanel — file subject', () => {
  it('loads content via workspace.readFile', async () => {
    call.mockImplementation(async (method: string) => {
      if (method === 'workspace.readFile')
        return ok({ previewable: true, kind: 'text', content: 'file body', truncated: false });
      return ok(undefined);
    });
    renderWithQuery(<EditorPanel subject="file" path="notes.md" onDirtyChange={vi.fn()} />);
    await waitFor(() =>
      expect(call).toHaveBeenCalledWith('workspace.readFile', { path: 'notes.md' }),
    );
    expect(await screen.findByTestId('editor-panel')).toBeInTheDocument();
  });

  it('saves edits via workspace.writeFile and clears the dirty flag on Ctrl/Cmd+S', async () => {
    const user = userEvent.setup();
    const onDirtyChange = vi.fn();
    call.mockImplementation(async (method: string) => {
      if (method === 'workspace.readFile')
        return ok({ previewable: true, kind: 'text', content: '', truncated: false });
      if (method === 'workspace.writeFile') return ok(undefined);
      return ok(undefined);
    });
    const { container } = renderWithQuery(
      <EditorPanel subject="file" path="notes.md" onDirtyChange={onDirtyChange} />,
    );
    const editor = await waitFor(() => {
      const el = cmContent(container);
      if (!el) throw new Error('editor not ready');
      return el;
    });
    editor.focus();
    // skipClick: user-event's default type() clicks first to resolve a caret
    // position, which needs real layout — jsdom has none.
    await user.type(editor, 'x', { skipClick: true });
    await waitFor(() => expect(onDirtyChange).toHaveBeenLastCalledWith(true));

    await pressSave(user);
    await waitFor(() =>
      expect(call).toHaveBeenCalledWith('workspace.writeFile', { path: 'notes.md', content: 'x' }),
    );
    await waitFor(() => expect(onDirtyChange).toHaveBeenLastCalledWith(false));
  });

  it('shows the image under a link in a note, and not in a file outside the notes dirs', async () => {
    call.mockImplementation(async (method: string) => {
      if (method === 'workspace.getActive') return ok(null);
      if (method === 'externalFile.read')
        return ok({ previewable: true, kind: 'text', content: '![](_assets/x.png)', truncated: false });
      if (method === 'notes.readAsset') return ok({ dataUrl: 'data:image/png;base64,AA==' });
      return ok(undefined);
    });
    const { unmount } = renderWithQuery(
      <EditorPanel subject="file" path="/home/u/.air-ide/notes/a.md" external onDirtyChange={vi.fn()} />,
    );
    expect(await screen.findByTestId('note-image')).toHaveAttribute('src', 'data:image/png;base64,AA==');
    unmount();
    renderWithQuery(<EditorPanel subject="file" path="/home/u/Documents/a.md" external onDirtyChange={vi.fn()} />);
    await screen.findByTestId('body-editor');
    expect(screen.queryByTestId('note-image')).toBeNull();
  });

  describe('"Desenhar aqui" in a note', () => {
    const NOTE = '/home/u/.air-ide/notes/Reunião (1).md';
    const setup = async (create: () => unknown) => {
      call.mockImplementation(async (method: string) => {
        if (method === 'workspace.getActive') return ok(null);
        if (method === 'externalFile.read') return ok({ previewable: true, kind: 'text', content: '', truncated: false });
        if (method === 'notes.list') return ok([]);
        if (method === 'notes.create') return create();
        return ok(undefined);
      });
      const onOpenDrawing = vi.fn();
      const { container } = renderWithQuery(
        <EditorPanel subject="file" path={NOTE} external onDirtyChange={vi.fn()} onOpenDrawing={onOpenDrawing} />,
      );
      await screen.findByTestId('body-editor');
      const view = EditorView.findFromDOM(container.querySelector('.cm-editor') as HTMLElement)!;
      view.dispatch({ changes: { from: 0, insert: '/' }, selection: { anchor: 1 }, userEvent: 'input.type' });
      startCompletion(view);
      await waitFor(() => expect(container.ownerDocument.querySelector('.cm-tooltip-autocomplete')).toHaveTextContent('Desenhar aqui'));
      // CodeMirror ignores an accept that comes right after the list opens (`interactionDelay`).
      await new Promise((r) => setTimeout(r, 120));
      acceptCompletion(view);
      return { view, onOpenDrawing };
    };

    it('creates the drawing beside the note, links it and opens it', async () => {
      const { view, onOpenDrawing } = await setup(() => ok(undefined));
      await waitFor(() => expect(onOpenDrawing).toHaveBeenCalledWith('Reunião (1)-1.excalidraw.svg'));
      expect(call).toHaveBeenCalledWith('notes.create', { path: 'Reunião (1)-1.excalidraw.svg', kind: 'drawing' });
      expect(view.state.doc.toString()).toBe('![](Reunião%20%281%29-1.excalidraw.svg)');
    });

    it('shows the failure and inserts nothing when the drawing cannot be created', async () => {
      const { view, onOpenDrawing } = await setup(() => fail('validation', 'Já existe um item com esse nome.'));
      expect(await screen.findByText(/Já existe um item com esse nome/)).toBeInTheDocument();
      expect(view.state.doc.toString()).toBe('');
      expect(onOpenDrawing).not.toHaveBeenCalled();
    });
  });

  it('never writes a truncated file — Ctrl/Cmd+S is a no-op while it stays read-only', async () => {
    const user = userEvent.setup();
    call.mockImplementation(async (method: string) => {
      if (method === 'workspace.readFile')
        return ok({ previewable: true, kind: 'text', content: 'partial…', truncated: true });
      return ok(undefined);
    });
    renderWithQuery(<EditorPanel subject="file" path="big.txt" onDirtyChange={vi.fn()} />);
    expect(await screen.findByTestId('file-preview-truncated-notice')).toBeInTheDocument();
    await pressSave(user);
    expect(call.mock.calls.some(([method]) => method === 'workspace.writeFile')).toBe(false);
  });

  it('renders a not-previewable (binary/oversized) file as an empty state with no editor', async () => {
    call.mockImplementation(async (method: string) => {
      if (method === 'workspace.readFile')
        return ok({ previewable: false, reason: 'File appears to be binary' });
      return ok(undefined);
    });
    renderWithQuery(<EditorPanel subject="file" path="image.bin" onDirtyChange={vi.fn()} />);
    expect(await screen.findByTestId('file-preview-not-previewable')).toBeInTheDocument();
    expect(screen.queryByTestId('body-editor')).not.toBeInTheDocument();
  });

  it('renders an error state when the read fails', async () => {
    call.mockImplementation(async (method: string) => {
      if (method === 'workspace.readFile') return fail('internal', 'boom');
      return ok(undefined);
    });
    renderWithQuery(<EditorPanel subject="file" path="notes.md" onDirtyChange={vi.fn()} />);
    expect(await screen.findByTestId('file-preview-error')).toBeInTheDocument();
  });

  it('renders a spreadsheet preview as a read-only table, with no CodeMirror editor and no write-back on save', async () => {
    const user = userEvent.setup();
    call.mockImplementation(async (method: string) => {
      if (method === 'workspace.readFile') {
        return ok({
          previewable: true,
          kind: 'spreadsheet',
          truncated: false,
          sheets: [
            sheet('Catalog', [
              ['Name', 'Price'],
              ['Widget', '9.99'],
            ]),
          ],
        });
      }
      return ok(undefined);
    });
    renderWithQuery(<EditorPanel subject="file" path="catalog.xlsx" onDirtyChange={vi.fn()} />);
    expect(await screen.findByTestId('spreadsheet-preview')).toBeInTheDocument();
    expect(screen.getByText('Widget')).toBeInTheDocument();
    expect(screen.queryByTestId('body-editor')).not.toBeInTheDocument();

    await pressSave(user);
    expect(call.mock.calls.some(([method]) => method === 'workspace.writeFile')).toBe(false);
  });

  it('renders one tab per sheet for a multi-sheet spreadsheet and switches the visible table on click', async () => {
    const user = userEvent.setup();
    call.mockImplementation(async (method: string) => {
      if (method === 'workspace.readFile') {
        return ok({
          previewable: true,
          kind: 'spreadsheet',
          truncated: false,
          sheets: [sheet('First', [['alpha']]), sheet('Second', [['beta']])],
        });
      }
      return ok(undefined);
    });
    renderWithQuery(<EditorPanel subject="file" path="catalog.xlsx" onDirtyChange={vi.fn()} />);
    // Scoped to the grid itself — A1 of the active sheet is also
    // auto-selected, so its text repeats in the formula bar above the grid.
    const table = await screen.findByRole('table');
    expect(within(table).getByText('alpha')).toBeInTheDocument();
    expect(within(table).queryByText('beta')).not.toBeInTheDocument();

    await user.click(screen.getByRole('tab', { name: 'Second' }));
    expect(await within(table).findByText('beta')).toBeInTheDocument();
    expect(within(table).queryByText('alpha')).not.toBeInTheDocument();
  });

  it('shows a truncation notice for a spreadsheet whose sheet was capped', async () => {
    call.mockImplementation(async (method: string) => {
      if (method === 'workspace.readFile') {
        return ok({
          previewable: true,
          kind: 'spreadsheet',
          truncated: true,
          sheets: [sheet('Catalog', [['a']])],
        });
      }
      return ok(undefined);
    });
    renderWithQuery(<EditorPanel subject="file" path="catalog.xlsx" onDirtyChange={vi.fn()} />);
    expect(await screen.findByTestId('spreadsheet-truncated-notice')).toBeInTheDocument();
  });

  it('renders the sheet tabs below the grid, not above it', async () => {
    call.mockImplementation(async (method: string) => {
      if (method === 'workspace.readFile') {
        return ok({
          previewable: true,
          kind: 'spreadsheet',
          truncated: false,
          sheets: [sheet('First', [['alpha']]), sheet('Second', [['beta']])],
        });
      }
      return ok(undefined);
    });
    renderWithQuery(<EditorPanel subject="file" path="catalog.xlsx" onDirtyChange={vi.fn()} />);
    await screen.findByRole('table');
    const preview = screen.getByTestId('spreadsheet-preview');
    const order = Array.from(preview.querySelectorAll('table, [role="tablist"]')).map((el) =>
      el.tagName === 'TABLE' ? 'table' : 'tabs',
    );
    expect(order).toEqual(['table', 'tabs']);
  });

  it('renders one cell spanning two columns for a merged range, with no separate cell for the column it covers', async () => {
    call.mockImplementation(async (method: string) => {
      if (method === 'workspace.readFile') {
        return ok({
          previewable: true,
          kind: 'spreadsheet',
          truncated: false,
          sheets: [
            sheet(
              'Catalog',
              [
                ['Title', ''],
                ['a', 'b'],
              ],
              { merges: [{ row: 0, col: 0, rowSpan: 1, colSpan: 2 }] },
            ),
          ],
        });
      }
      return ok(undefined);
    });
    renderWithQuery(<EditorPanel subject="file" path="catalog.xlsx" onDirtyChange={vi.fn()} />);
    // Title (A1) is also auto-selected, so it repeats in the formula bar — scope to the grid's <td>.
    const titleCell = (await screen.findAllByText('Title'))
      .map((el) => el.closest('td'))
      .find((el) => el !== null)!;
    expect(titleCell).toHaveAttribute('colspan', '2');
    // Row-number header cell is a <th>, not a <td> — so the merged data row
    // still reports exactly one <td>, the merged Title cell itself.
    expect(titleCell.closest('tr')?.querySelectorAll('td')).toHaveLength(1);
  });

  it("applies a cell's own font/fill style from the source file, taking it over the built-in first-column heuristic", async () => {
    call.mockImplementation(async (method: string) => {
      if (method === 'workspace.readFile') {
        return ok({
          previewable: true,
          kind: 'spreadsheet',
          truncated: false,
          sheets: [
            sheet('Catalog', [
              [{ value: 'Total', style: { bold: false, backgroundColor: '#ffe066' } }],
            ]),
          ],
        });
      }
      return ok(undefined);
    });
    renderWithQuery(<EditorPanel subject="file" path="catalog.xlsx" onDirtyChange={vi.fn()} />);
    // Total (A1) is also auto-selected, so it repeats in the formula bar — scope to the grid's <td>.
    const cell = (await screen.findAllByText('Total'))
      .map((el) => el.closest('td'))
      .find((el) => el !== null)!;
    expect(cell).toHaveStyle({ backgroundColor: '#ffe066', fontWeight: 400 });
  });

  it('renders an unresolved formula cell with the formula text muted/italic, instead of a blank cell or a normal-looking value', async () => {
    call.mockImplementation(async (method: string) => {
      if (method === 'workspace.readFile') {
        return ok({
          previewable: true,
          kind: 'spreadsheet',
          truncated: false,
          sheets: [
            sheet('Catalog', [
              [{ value: 'INDEX(A1,B1)', formula: 'INDEX(A1,B1)', formulaUnresolved: true }],
            ]),
          ],
        });
      }
      return ok(undefined);
    });
    renderWithQuery(<EditorPanel subject="file" path="catalog.xlsx" onDirtyChange={vi.fn()} />);
    // The cell (A1) is also auto-selected, so its text repeats in the formula bar — scope to the grid's <td>.
    const cell = (await screen.findAllByText('INDEX(A1,B1)'))
      .map((el) => el.closest('td'))
      .find((el) => el !== null)!;
    expect(cell).toHaveStyle({
      fontStyle: 'italic',
      color: createAppTheme('light').palette.text.disabled,
    });
  });

  it('renders column-letter and row-number headers around the data grid, like a real spreadsheet', async () => {
    call.mockImplementation(async (method: string) => {
      if (method === 'workspace.readFile') {
        return ok({
          previewable: true,
          kind: 'spreadsheet',
          truncated: false,
          sheets: [
            sheet('Catalog', [
              ['Widget', '9.99'],
              ['Gadget', '4.50'],
            ]),
          ],
        });
      }
      return ok(undefined);
    });
    renderWithQuery(<EditorPanel subject="file" path="catalog.xlsx" onDirtyChange={vi.fn()} />);
    const grid = await screen.findByTestId('spreadsheet-preview');

    expect(
      within(grid)
        .getAllByRole('columnheader')
        .map((el) => el.textContent),
    ).toEqual(['', 'A', 'B']);
    expect(
      within(grid)
        .getAllByRole('rowheader')
        .map((el) => el.textContent),
    ).toEqual(['1', '2']);
  });

  describe('formula bar', () => {
    function formulaBarRef(): HTMLElement {
      return screen.getByTestId('spreadsheet-formula-bar-ref');
    }
    function formulaBarContent(): HTMLElement {
      return screen.getByTestId('spreadsheet-formula-bar-content');
    }

    it('selects A1 by default and shows its value in the formula bar', async () => {
      call.mockImplementation(async (method: string) => {
        if (method === 'workspace.readFile') {
          return ok({
            previewable: true,
            kind: 'spreadsheet',
            truncated: false,
            sheets: [sheet('Catalog', [['Widget', '9.99']])],
          });
        }
        return ok(undefined);
      });
      renderWithQuery(<EditorPanel subject="file" path="catalog.xlsx" onDirtyChange={vi.fn()} />);
      await screen.findByTestId('spreadsheet-preview');

      expect(formulaBarRef()).toHaveTextContent('A1');
      expect(formulaBarContent()).toHaveTextContent('Widget');
    });

    it('shows the formula text (prefixed with "=") for a selected formula cell, not its cached value', async () => {
      const user = userEvent.setup();
      call.mockImplementation(async (method: string) => {
        if (method === 'workspace.readFile') {
          return ok({
            previewable: true,
            kind: 'spreadsheet',
            truncated: false,
            sheets: [
              sheet('Catalog', [
                ['2', '3'],
                ['', { value: '5', formula: 'A1+B1' }],
              ]),
            ],
          });
        }
        return ok(undefined);
      });
      renderWithQuery(<EditorPanel subject="file" path="catalog.xlsx" onDirtyChange={vi.fn()} />);
      await screen.findByTestId('spreadsheet-preview');

      await user.click(screen.getByText('5'));

      expect(formulaBarRef()).toHaveTextContent('B2');
      expect(formulaBarContent()).toHaveTextContent('=A1+B1');
    });

    it('resets the selection back to A1 of the newly active sheet when switching sheet tabs', async () => {
      const user = userEvent.setup();
      call.mockImplementation(async (method: string) => {
        if (method === 'workspace.readFile') {
          return ok({
            previewable: true,
            kind: 'spreadsheet',
            truncated: false,
            sheets: [sheet('First', [['alpha']]), sheet('Second', [['beta']])],
          });
        }
        return ok(undefined);
      });
      renderWithQuery(<EditorPanel subject="file" path="catalog.xlsx" onDirtyChange={vi.fn()} />);
      const table = await screen.findByRole('table');
      await within(table).findByText('alpha');

      await user.click(screen.getByRole('tab', { name: 'Second' }));
      await within(table).findByText('beta');

      expect(formulaBarRef()).toHaveTextContent('A1');
      expect(formulaBarContent()).toHaveTextContent('beta');
    });
  });

  it("highlights the selected cell's row-number and column-letter headers, reinforcing which row/column it's in", async () => {
    const user = userEvent.setup();
    call.mockImplementation(async (method: string) => {
      if (method === 'workspace.readFile') {
        return ok({
          previewable: true,
          kind: 'spreadsheet',
          truncated: false,
          sheets: [
            sheet('Catalog', [
              ['a', 'b'],
              ['c', 'd'],
            ]),
          ],
        });
      }
      return ok(undefined);
    });
    renderWithQuery(<EditorPanel subject="file" path="catalog.xlsx" onDirtyChange={vi.fn()} />);
    await screen.findByTestId('spreadsheet-preview');

    await user.click(screen.getByText('d')); // row 2, column B

    expect(screen.getByRole('rowheader', { name: '2' })).toHaveStyle({ fontWeight: '700' });
    expect(screen.getByRole('columnheader', { name: 'B' })).toHaveStyle({ fontWeight: '700' });
    expect(screen.getByRole('rowheader', { name: '1' })).toHaveStyle({ fontWeight: '600' });
    expect(screen.getByRole('columnheader', { name: 'A' })).toHaveStyle({ fontWeight: '600' });
  });

  it('gives every row (including the column-letter header) an explicit height, so sticky frozen-row/column offsets stay accurate without a real layout measurement', async () => {
    call.mockImplementation(async (method: string) => {
      if (method === 'workspace.readFile') {
        return ok({
          previewable: true,
          kind: 'spreadsheet',
          truncated: false,
          sheets: [sheet('Catalog', [['a'], ['b']])],
        });
      }
      return ok(undefined);
    });
    renderWithQuery(<EditorPanel subject="file" path="catalog.xlsx" onDirtyChange={vi.fn()} />);
    const table = await screen.findByRole('table');

    for (const row of within(table).getAllByRole('row')) {
      expect(row).toHaveStyle({ height: '33px' });
    }
  });

  it("lays the grid out at the file's own column widths instead of stretching them to fill the panel", async () => {
    call.mockImplementation(async (method: string) => {
      if (method === 'workspace.readFile') {
        return ok({
          previewable: true,
          kind: 'spreadsheet',
          truncated: false,
          // 10 and 20 Excel character-widths -> 75px and 145px.
          sheets: [sheet('Catalog', [['a', 'b']], { columnWidths: [10, 20] })],
        });
      }
      return ok(undefined);
    });
    renderWithQuery(<EditorPanel subject="file" path="catalog.xlsx" onDirtyChange={vi.fn()} />);
    const table = await screen.findByRole('table');

    // Under MUI's default `width: 100%` + `table-layout: auto`, a `<td>`
    // width is only a hint: the browser recomputes every column from
    // content and redistributes the slack, so one wide merged cell inflates
    // the whole sheet and the file's geometry is lost. Pinning the layout
    // to `fixed` at the summed width is what makes the declared widths
    // actually the rendered widths.
    expect(table).toHaveStyle({ tableLayout: 'fixed', width: '264px' }); // 44 row header + 75 + 145
  });

  it("sizes a column the file left unset from the sheet's own default width, falling back to Excel's 8.43-character default", async () => {
    call.mockImplementation(async (method: string, params: unknown) => {
      if (method === 'workspace.readFile') {
        const withSheetDefault = (params as { path: string }).path === 'with-default.xlsx';
        return ok({
          previewable: true,
          kind: 'spreadsheet',
          truncated: false,
          sheets: [
            sheet('Catalog', [['a', 'b']], {
              columnWidths: [10],
              ...(withSheetDefault ? { defaultColumnWidth: 20 } : {}),
            }),
          ],
        });
      }
      return ok(undefined);
    });

    const { unmount } = renderWithQuery(
      <EditorPanel subject="file" path="with-default.xlsx" onDirtyChange={vi.fn()} />,
    );
    // 44 row header + 75 (10 chars) + 145 (the sheet's own 20-char default).
    expect(await screen.findByRole('table')).toHaveStyle({ width: '264px' });
    unmount();

    renderWithQuery(<EditorPanel subject="file" path="plain.xlsx" onDirtyChange={vi.fn()} />);
    // 44 row header + 75 (10 chars) + 64 (Excel's own 8.43-char default).
    expect(await screen.findByRole('table')).toHaveStyle({ width: '183px' });
  });

  it('breaks a wrap-text cell across lines instead of clipping it to one ellipsized line', async () => {
    call.mockImplementation(async (method: string) => {
      if (method === 'workspace.readFile') {
        return ok({
          previewable: true,
          kind: 'spreadsheet',
          truncated: false,
          sheets: [
            sheet('Catalog', [
              [
                { value: 'wrapped', style: { wrapText: true } },
                { value: 'clipped', style: { bold: true } },
              ],
            ]),
          ],
        });
      }
      return ok(undefined);
    });
    renderWithQuery(<EditorPanel subject="file" path="catalog.xlsx" onDirtyChange={vi.fn()} />);
    await screen.findByTestId('spreadsheet-preview');

    expect(screen.getByRole('cell', { name: 'wrapped' })).toHaveStyle({
      whiteSpace: 'pre-wrap',
      textOverflow: 'clip',
    });
    // A cell the file did NOT mark as wrapping keeps the single-line
    // ellipsis, so one long free-text cell can't stretch its whole row.
    expect(screen.getByRole('cell', { name: 'clipped' })).toHaveStyle({
      whiteSpace: 'nowrap',
      textOverflow: 'ellipsis',
    });
  });

  it("anchors a cell's text to the vertical alignment the file gave it, so wrapped text in a tall row starts at the top", async () => {
    call.mockImplementation(async (method: string) => {
      if (method === 'workspace.readFile') {
        return ok({
          previewable: true,
          kind: 'spreadsheet',
          truncated: false,
          sheets: [
            sheet('Catalog', [
              [{ value: 'top', style: { verticalAlign: 'top' } }, { value: 'unset' }],
            ]),
          ],
        });
      }
      return ok(undefined);
    });
    renderWithQuery(<EditorPanel subject="file" path="catalog.xlsx" onDirtyChange={vi.fn()} />);
    await screen.findByTestId('spreadsheet-preview');

    expect(screen.getByRole('cell', { name: 'top' })).toHaveStyle({ verticalAlign: 'top' });
    expect(screen.getByRole('cell', { name: 'unset' })).toHaveStyle({ verticalAlign: 'middle' });
  });

  it("stacks frozen rows by their real heights, so a tall frozen row doesn't land on top of the one below it", async () => {
    call.mockImplementation(async (method: string) => {
      if (method === 'workspace.readFile') {
        return ok({
          previewable: true,
          kind: 'spreadsheet',
          truncated: false,
          sheets: [
            sheet('Catalog', [['a'], ['b'], ['c']], {
              frozenRows: 2,
              rowHeights: [60, undefined], // 60pt -> 80px; the second row has no explicit height
            }),
          ],
        });
      }
      return ok(undefined);
    });
    renderWithQuery(<EditorPanel subject="file" path="catalog.xlsx" onDirtyChange={vi.fn()} />);
    await screen.findByTestId('spreadsheet-preview');

    // formula bar (36) + column-letter header (33)
    expect(screen.getByRole('rowheader', { name: '1' })).toHaveStyle({ top: '69px' });
    // ...plus row 1's REAL 80px height, not the 33px fallback baseline.
    expect(screen.getByRole('rowheader', { name: '2' })).toHaveStyle({ top: '149px' });
  });

  it('keeps the table container from establishing its own scroll/sticky context, so its sticky offsets stay relative to the tab panel that actually scrolls', async () => {
    call.mockImplementation(async (method: string) => {
      if (method === 'workspace.readFile') {
        return ok({
          previewable: true,
          kind: 'spreadsheet',
          truncated: false,
          sheets: [sheet('Catalog', [['a']])],
        });
      }
      return ok(undefined);
    });
    renderWithQuery(<EditorPanel subject="file" path="catalog.xlsx" onDirtyChange={vi.fn()} />);
    const table = await screen.findByRole('table');

    // MUI's TableContainer defaults to overflow-x:auto, which (per the CSS
    // overflow spec) computes overflow-y to auto too — making it its OWN
    // nearest scrolling ancestor for any sticky descendant, independent of
    // the tab panel that actually scrolls. That silently breaks every
    // hand-computed sticky offset (formula bar height + header row height +
    // frozen-row stacking): a frozen row ends up stuck relative to the
    // TableContainer's own (usually unscrolled) top instead, landing right
    // on top of the row below it. Forcing `overflow: visible` here defers
    // scrolling to the outer panel, the single consistent sticky reference
    // frame every offset in this component assumes.
    expect(table.closest('.MuiTableContainer-root')).toHaveStyle({ overflow: 'visible' });
  });

  describe('resizing columns and rows', () => {
    it('grows a column by the pointer delta when dragging its header resize handle', async () => {
      call.mockImplementation(async (method: string) => {
        if (method === 'workspace.readFile') {
          return ok({
            previewable: true,
            kind: 'spreadsheet',
            truncated: false,
            // No file-provided width, so this column both renders at and
            // drags from Excel's own 8.43-character default (64px). Under
            // the grid's fixed layout there is no "content-driven" width
            // left for an unsized column to fall back to, so the rendered
            // width and the drag baseline are necessarily the same number.
            sheets: [sheet('Catalog', [['a', 'b']])],
          });
        }
        return ok(undefined);
      });
      renderWithQuery(<EditorPanel subject="file" path="catalog.xlsx" onDirtyChange={vi.fn()} />);
      await screen.findByTestId('spreadsheet-preview');

      const handle = screen.getByTestId('spreadsheet-col-resize-0');
      fireEvent.mouseDown(handle, { clientX: 100 });
      fireEvent.mouseMove(window, { clientX: 140 });
      fireEvent.mouseUp(window);

      expect(screen.getByRole('columnheader', { name: 'A' })).toHaveStyle({ width: '104px' });
    });

    it('grows a row by the pointer delta when dragging its row-number resize handle', async () => {
      call.mockImplementation(async (method: string) => {
        if (method === 'workspace.readFile') {
          return ok({
            previewable: true,
            kind: 'spreadsheet',
            truncated: false,
            sheets: [sheet('Catalog', [['a']], { rowHeights: [24] })], // 24pt -> 32px
          });
        }
        return ok(undefined);
      });
      renderWithQuery(<EditorPanel subject="file" path="catalog.xlsx" onDirtyChange={vi.fn()} />);
      await screen.findByTestId('spreadsheet-preview');

      const handle = screen.getByTestId('spreadsheet-row-resize-0');
      fireEvent.mouseDown(handle, { clientY: 100 });
      fireEvent.mouseMove(window, { clientY: 130 });
      fireEvent.mouseUp(window);

      expect(screen.getByRole('rowheader', { name: '1' }).closest('tr')).toHaveStyle({
        height: '62px',
      });
    });
  });
});

describe('EditorPanel — preview subject', () => {
  it("fetches and renders a file's content as read-only rendered Markdown", async () => {
    call.mockImplementation(async (method: string) => {
      if (method === 'workspace.readFile')
        return ok({ previewable: true, kind: 'text', content: '# File', truncated: false });
      return ok(undefined);
    });
    renderWithQuery(<EditorPanel subject="preview" source={{ kind: 'file', path: 'notes.md' }} />);
    expect(await screen.findByTestId('markdown-preview')).toBeInTheDocument();
    expect(screen.queryByTestId('body-editor')).not.toBeInTheDocument();
  });

  it('renders an empty state for a non-previewable file', async () => {
    call.mockImplementation(async (method: string) => {
      if (method === 'workspace.readFile')
        return ok({ previewable: false, reason: 'File appears to be binary' });
      return ok(undefined);
    });
    renderWithQuery(<EditorPanel subject="preview" source={{ kind: 'file', path: 'image.bin' }} />);
    expect(await screen.findByTestId('file-preview-not-previewable')).toBeInTheDocument();
  });

  it("renders a file's spreadsheet content as a read-only table", async () => {
    call.mockImplementation(async (method: string) => {
      if (method === 'workspace.readFile') {
        return ok({
          previewable: true,
          kind: 'spreadsheet',
          truncated: false,
          sheets: [sheet('Catalog', [['Widget']])],
        });
      }
      return ok(undefined);
    });
    renderWithQuery(
      <EditorPanel subject="preview" source={{ kind: 'file', path: 'catalog.xlsx' }} />,
    );
    expect(await screen.findByTestId('spreadsheet-preview')).toBeInTheDocument();
    expect(screen.queryByTestId('body-editor')).not.toBeInTheDocument();
  });
});

describe('EditorPanel — file subject, picking up work done outside the app', () => {
  /** Mocks `workspace.readFile` to serve whatever the returned box currently holds. */
  function serveFile(initial: string): { set: (content: string) => void } {
    const box = { content: initial };
    call.mockImplementation(async (method: string) => {
      if (method === 'workspace.readFile')
        return ok({ previewable: true, kind: 'text', content: box.content, truncated: false });
      return ok(undefined);
    });
    return { set: (content: string) => (box.content = content) };
  }

  const readFileCalls = (): number =>
    call.mock.calls.filter(([method]) => method === 'workspace.readFile').length;

  it('re-reads the file when its tab becomes the active one', async () => {
    serveFile('v1');
    const { rerender } = renderWithQuery(
      <EditorPanel subject="file" path="notes.md" active={false} onDirtyChange={vi.fn()} />,
    );
    await waitFor(() => expect(readFileCalls()).toBe(1));

    rerender(
      <EditorPanel subject="file" path="notes.md" active onDirtyChange={vi.fn()} />,
    );
    await waitFor(() => expect(readFileCalls()).toBe(2));
  });

  it('does not re-read on the activation that comes with the first render', async () => {
    serveFile('v1');
    renderWithQuery(
      <EditorPanel subject="file" path="notes.md" active onDirtyChange={vi.fn()} />,
    );
    await waitFor(() => expect(readFileCalls()).toBe(1));
    expect(readFileCalls()).toBe(1);
  });

  it('shows the new content when the file changed on disk', async () => {
    const file = serveFile('written by hand');
    const { container, rerender } = renderWithQuery(
      <EditorPanel subject="file" path="notes.md" active={false} onDirtyChange={vi.fn()} />,
    );
    await waitFor(() => expect(cmContent(container).textContent).toBe('written by hand'));

    file.set('rewritten by a claude session');
    rerender(<EditorPanel subject="file" path="notes.md" active onDirtyChange={vi.fn()} />);

    await waitFor(() =>
      expect(cmContent(container).textContent).toBe('rewritten by a claude session'),
    );
  });

  it('keeps an unsaved draft when a re-read returns identical content', async () => {
    const user = userEvent.setup();
    serveFile('base');
    const onDirtyChange = vi.fn();
    const { container, rerender } = renderWithQuery(
      <EditorPanel subject="file" path="notes.md" active onDirtyChange={onDirtyChange} />,
    );
    const editor = await waitFor(() => {
      const el = cmContent(container);
      if (!el) throw new Error('editor not ready');
      return el;
    });
    editor.focus();
    // skipClick, as elsewhere in this file: without real layout jsdom can't
    // resolve a caret position, so where the text lands is not meaningful —
    // only that it made the draft diverge from what's on disk.
    await user.type(editor, ' + mine', { skipClick: true });
    await waitFor(() => expect(onDirtyChange).toHaveBeenCalledWith(true));
    const edited = cmContent(container).textContent;
    expect(edited).not.toBe('base');

    // Deactivate and reactivate: a full re-read round trip that finds the file
    // byte-for-byte unchanged must leave the in-progress edit alone.
    rerender(
      <EditorPanel subject="file" path="notes.md" active={false} onDirtyChange={onDirtyChange} />,
    );
    rerender(
      <EditorPanel subject="file" path="notes.md" active onDirtyChange={onDirtyChange} />,
    );
    await waitFor(() => expect(readFileCalls()).toBe(2));
    expect(cmContent(container).textContent).toBe(edited);
  });
});

describe('EditorPanel extracting a part', () => {
  const body = '# App\n\n## Testes\nRun them all.\n';
  const saved: string[] = [];
  const view = (): EditorView =>
    EditorView.findFromDOM(screen.getByTestId('body-editor').querySelector('.cm-editor') as HTMLElement) as EditorView;
  const renderInstruction = (failPart = false): void => {
    saved.length = 0;
    const call = mockApi();
    call.mockImplementation(async (method: string, params?: unknown) => {
      if (method.endsWith('.save')) saved.push(method);
      if (method === 'part.save') return failPart ? fail('internal', 'disk full') : ok({ ...(params as object) });
      if (method === 'instruction.save') return ok({ instruction: (params as { instruction: unknown }).instruction, syncReport: [] });
      if (method === 'workspace.getActive') return ok(null);
      return ok([]);
    });
    renderPage(instruction({ content: body }));
  };
  const extract = (): void => {
    const from = body.indexOf('## Testes');
    act(() => view().dispatch({ selection: { anchor: from, head: body.length } }));
    act(() => view().dom.querySelector<HTMLButtonElement>('.cm-instruction-extract button')!.click());
  };
  const save = async (): Promise<void> => {
    await userEvent.setup().click(screen.getByRole('button', { name: 'Salvar' }));
  };

  it('writes nothing until saving, then the part before the instruction', async () => {
    renderInstruction();
    extract();
    expect(view().state.doc.toString()).toContain('Read [testes](.air-ide/instructions/testes.md)');
    expect(saved).toEqual([]);
    await save();
    await waitFor(() => expect(saved).toEqual(['part.save', 'instruction.save']));
  });

  it('drops the part when the extraction is undone before saving', async () => {
    renderInstruction();
    extract();
    act(() => void undo(view()));
    act(() => view().dispatch({ changes: { from: view().state.doc.length, insert: 'x' } }));
    await save();
    await waitFor(() => expect(saved).toEqual(['instruction.save']));
  });

  it('keeps the draft and leaves the instruction unsaved when a part cannot be written', async () => {
    renderInstruction(true);
    extract();
    await save();
    expect(await screen.findByText(/Não foi possível salvar/)).toBeInTheDocument();
    expect(saved).toEqual(['part.save']);
    expect(view().state.doc.toString()).toContain('Read [testes]');
    expect(screen.getByRole('button', { name: 'Salvar' })).toBeEnabled();
  });
});

describe('EditorPanel — links of a skill', () => {
  const content = '# Review\n\n## Checklist\nLook twice.\n';

  it('extracts a part into references/, written before the skill', async () => {
    const written: unknown[] = [];
    renderPage(skill({ description: 'd', content }));
    const base = call.getMockImplementation() as (method: string, params: unknown) => Promise<unknown>;
    call.mockImplementation(async (method: string, params: unknown) => {
      if (method === 'part.save' || method === 'skill.save') written.push([method, params]);
      if (method === 'part.list' || method === 'part.customizations') return ok([]);
      return base(method, params);
    });
    const view = editorView();
    const from = view.state.doc.toString().indexOf('## Checklist');
    act(() => view.dispatch({ selection: { anchor: from, head: view.state.doc.length } }));
    act(() => view.dom.querySelector<HTMLButtonElement>('.cm-instruction-extract button')!.click());
    expect(editorText()).toContain('Read [checklist](references/checklist.md)');
    await userEvent.setup().click(screen.getByRole('button', { name: 'Salvar' }));
    await waitFor(() => expect(written.map((w) => (w as unknown[])[0])).toEqual(['part.save', 'skill.save']));
    expect((written[0] as unknown[])[1]).toMatchObject({
      owner: { kind: 'skill', name: 'acme' },
      name: 'references/checklist',
      level: { scope: 'personal' },
    });
  });

  it('asks before updating the texts that point to a renamed skill', async () => {
    const relinked: unknown[] = [];
    renderPage(skill({ description: 'd' }));
    const base = call.getMockImplementation() as (method: string, params: unknown) => Promise<unknown>;
    call.mockImplementation(async (method: string, params: unknown) => {
      if (method === 'part.linkUsage') return ok({ users: [{ label: 'Instruções', place: 'Global' }], unreachable: [] });
      if (method === 'part.relink') {
        relinked.push(params);
        return ok({ updated: 1 });
      }
      if (method === 'skill.get') return ok(skill({ urn: 'urn:skill:renamed', name: 'renamed', description: 'd' }));
      return base(method, params);
    });
    setText(file('renamed'));
    await userEvent.setup().click(screen.getByRole('button', { name: 'Salvar' }));
    expect(await screen.findByRole('dialog')).toHaveTextContent('1 texto aponta para acme.');
    expect(relinked).toEqual([]);
    await userEvent.setup().click(screen.getByRole('button', { name: 'Renomear e atualizar links' }));
    await waitFor(() =>
      expect(relinked).toEqual([
        {
          from: { level: { scope: 'personal' }, kind: 'skill', name: 'acme' },
          to: { level: { scope: 'personal' }, kind: 'skill', name: 'renamed' },
          updateLinks: true,
        },
      ]),
    );
  });
});
