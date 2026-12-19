import { describe, it, expect, vi, beforeEach, afterEach, type Mock } from 'vitest';
import { act, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { QueryClientProvider } from '@tanstack/react-query';
import { ThemeProvider } from '@mui/material';
import { queryClient } from '../../../../src/renderer/lib/query-client.js';
import * as ipc from '../../../../src/renderer/lib/ipc.js';
import { createAppTheme } from '../../../../src/renderer/theme.js';
import { NotesPanel } from '../../../../src/renderer/components/workspace/NotesPanel.js';
import { UNDO_DELETE_WINDOW_MS } from '../../../../src/renderer/hooks/use-undoable-delete.js';
import { isNotePath, notePathOf } from '../../../../src/renderer/lib/note-path.js';
import { externalFileTabId } from '../../../../src/renderer/components/workspace/workbench-tab.js';

type Entry = { name: string; kind: 'file' | 'dir' };

/** `notes.list` answers from `tree` by dir; `notes.open` echoes an absolute path under `/n`. */
function mockNotes(tree: Record<string, Entry[]>, active: { id: string } | null = null) {
  return vi.spyOn(ipc, 'callIpc').mockImplementation(async (method: string, params: unknown) => {
    const p = (params ?? {}) as Record<string, string>;
    if (method === 'workspace.getActive') return active;
    if (method === 'notes.list') return tree[p['dir'] ?? ''] ?? [];
    if (method === 'notes.open') return { absolutePath: `/n/${p['path']}` };
    if (method === 'notes.rename') return { path: p['newName'] };
    if (method === 'notes.trash') return { failed: [] };
    return undefined;
  });
}

const renderPanel = (onOpenNote = vi.fn(), handlers: { onOpenDrawing?: Mock; onRenamed?: Mock } = {}) => {
  render(
    <QueryClientProvider client={queryClient}>
      <ThemeProvider theme={createAppTheme('light')}>
        <NotesPanel onOpenNote={onOpenNote} onOpenDrawing={handlers.onOpenDrawing ?? vi.fn()} onRenamed={handlers.onRenamed ?? vi.fn()} />
      </ThemeProvider>
    </QueryClientProvider>,
  );
  return onOpenNote;
};

const callsTo = (spy: ReturnType<typeof mockNotes>, method: string) => spy.mock.calls.filter(([m]) => m === method);

beforeEach(() => {
  queryClient.clear();
  queryClient.setDefaultOptions({ queries: { retry: false } });
});
afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
});

describe('NotesPanel', () => {
  it('lists folders and notes from notes.list', async () => {
    mockNotes({ '': [{ name: 'ideas', kind: 'dir' }, { name: 'backlog.md', kind: 'file' }] });
    renderPanel();
    expect(await screen.findByText('ideas')).toBeInTheDocument();
    expect(screen.getByText('backlog.md')).toBeInTheDocument();
  });

  it('shows an empty state that offers "Nova nota"', async () => {
    mockNotes({ '': [] });
    renderPanel();
    expect(await screen.findByTestId('empty-state-notes')).toBeInTheDocument();
    expect(screen.getAllByRole('button', { name: 'Nova nota' }).length).toBeGreaterThan(0);
  });

  it('creates a note from the typed name and opens it', async () => {
    const spy = mockNotes({ '': [] });
    const user = userEvent.setup();
    const onOpenNote = renderPanel();
    await screen.findByTestId('empty-state-notes');
    await user.click(screen.getAllByRole('button', { name: 'Nova nota' })[0]!);
    await user.type(screen.getByRole('textbox', { name: 'Nome' }), 'backlog{Enter}');
    await waitFor(() => expect(onOpenNote).toHaveBeenCalledWith('/n/backlog.md'));
    expect(callsTo(spy, 'notes.create')[0]![1]).toEqual({ path: 'backlog.md', kind: 'file' });
  });

  it('creates a folder', async () => {
    const spy = mockNotes({ '': [] });
    const user = userEvent.setup();
    renderPanel();
    await screen.findByTestId('empty-state-notes');
    await user.click(screen.getByRole('button', { name: 'Nova pasta' }));
    await user.type(screen.getByRole('textbox', { name: 'Nome' }), 'ideas{Enter}');
    await waitFor(() => expect(callsTo(spy, 'notes.create')).toHaveLength(1));
    expect(callsTo(spy, 'notes.create')[0]![1]).toEqual({ path: 'ideas', kind: 'dir' });
  });

  it('renames a note keeping its extension when none is typed', async () => {
    const spy = mockNotes({ '': [{ name: 'old.md', kind: 'file' }] });
    const user = userEvent.setup();
    renderPanel();
    await screen.findByText('old.md');
    await user.click(screen.getByRole('button', { name: 'Renomear old.md' }));
    const input = screen.getByRole('textbox', { name: 'Nome' });
    await user.clear(input);
    await user.type(input, 'new{Enter}');
    await waitFor(() => expect(callsTo(spy, 'notes.rename')).toHaveLength(1));
    expect(callsTo(spy, 'notes.rename')[0]![1]).toEqual({ path: 'old.md', newName: 'new.md' });
  });

  it('opens a note on click', async () => {
    const spy = mockNotes({ '': [{ name: 'a.md', kind: 'file' }] });
    const user = userEvent.setup();
    const onOpenNote = renderPanel();
    await user.click(await screen.findByText('a.md'));
    await waitFor(() => expect(onOpenNote).toHaveBeenCalledWith('/n/a.md'));
    expect(callsTo(spy, 'notes.open')[0]![1]).toEqual({ path: 'a.md' });
  });

  it('expands a folder and lists its children with the full relative path', async () => {
    const spy = mockNotes({ '': [{ name: 'air', kind: 'dir' }], air: [{ name: 'index.md', kind: 'file' }] });
    const user = userEvent.setup();
    const onOpenNote = renderPanel();
    await user.click(await screen.findByText('air'));
    await user.click(await screen.findByText('index.md'));
    await waitFor(() => expect(onOpenNote).toHaveBeenCalledWith('/n/air/index.md'));
    expect(callsTo(spy, 'notes.list').map(([, p]) => p)).toContainEqual({ dir: 'air' });
  });

  it('keys the list by scope so a switch never shows the previous scope notes', async () => {
    mockNotes({ '': [{ name: 'general.md', kind: 'file' }] }, null);
    renderPanel();
    await screen.findByText('general.md');
    expect(queryClient.getQueryData(['notes', 'home', ''])).toBeDefined();
    expect(queryClient.getQueryData(['notes', 'ws-1', ''])).toBeUndefined();
  });
});

describe('NotesPanel drawings', () => {
  it('has Nova nota, Nova pasta and, third, Novo desenho', async () => {
    mockNotes({ '': [] });
    renderPanel();
    await screen.findByTestId('empty-state-notes');
    const header = screen.getByTestId('explorer-notes-header');
    const labels = within(header).getAllByRole('button').map((b) => b.getAttribute('aria-label'));
    expect(labels).toEqual(['Nova nota', 'Nova pasta', 'Novo desenho']);
    expect(screen.getByTestId('notes-new-drawing')).toBeInTheDocument();
  });

  it('creates a drawing from the typed name and opens it', async () => {
    const spy = mockNotes({ '': [] });
    const user = userEvent.setup();
    const onOpenDrawing = vi.fn();
    renderPanel(vi.fn(), { onOpenDrawing });
    await screen.findByTestId('empty-state-notes');
    await user.click(screen.getByTestId('notes-new-drawing'));
    await user.type(screen.getByRole('textbox', { name: 'Nome' }), 'ideia{Enter}');
    await waitFor(() => expect(onOpenDrawing).toHaveBeenCalledWith('ideia.excalidraw.svg'));
    expect(callsTo(spy, 'notes.create')[0]![1]).toEqual({ path: 'ideia.excalidraw.svg', kind: 'drawing' });
  });

  it('opens a drawing row through onOpenDrawing, never notes.open, with its own icon', async () => {
    const spy = mockNotes({ '': [{ name: 'a.excalidraw.svg', kind: 'file' }] });
    const user = userEvent.setup();
    const onOpenNote = vi.fn();
    const onOpenDrawing = vi.fn();
    renderPanel(onOpenNote, { onOpenDrawing });
    await user.click(await screen.findByText('a.excalidraw.svg'));
    expect(onOpenDrawing).toHaveBeenCalledWith('a.excalidraw.svg');
    expect(onOpenNote).not.toHaveBeenCalled();
    expect(callsTo(spy, 'notes.open')).toHaveLength(0);
    expect(screen.getByTestId('note-row-a.excalidraw.svg').querySelector('.lucide-pen-tool')).not.toBeNull();
  });

  it('renames a drawing selecting the name without its extension, and always keeps .excalidraw.svg', async () => {
    const spy = mockNotes({ '': [{ name: 'old.excalidraw.svg', kind: 'file' }] });
    const user = userEvent.setup();
    renderPanel();
    await screen.findByText('old.excalidraw.svg');
    for (const typed of ['plano', 'plano.svg', 'plano.excalidraw.svg']) {
      await user.click(screen.getByRole('button', { name: 'Renomear old.excalidraw.svg' }));
      const input = screen.getByRole('textbox', { name: 'Nome' }) as HTMLInputElement;
      if (typed === 'plano') expect([input.selectionStart, input.selectionEnd]).toEqual([0, 3]);
      await user.clear(input);
      await user.type(input, `${typed}{Enter}`);
      await waitFor(() => expect(callsTo(spy, 'notes.rename')).toHaveLength(1));
      expect(callsTo(spy, 'notes.rename')[0]![1]).toEqual({ path: 'old.excalidraw.svg', newName: 'plano.excalidraw.svg' });
      spy.mockClear();
    }
  });

  it('tells its owner about a drawing or folder that was renamed', async () => {
    mockNotes({ '': [{ name: 'daily', kind: 'dir' }] });
    const user = userEvent.setup();
    const onRenamed = vi.fn();
    renderPanel(vi.fn(), { onRenamed });
    await screen.findByText('daily');
    await user.click(screen.getByRole('button', { name: 'Renomear daily' }));
    const input = screen.getByRole('textbox', { name: 'Nome' });
    await user.clear(input);
    await user.type(input, 'diario{Enter}');
    await waitFor(() => expect(onRenamed).toHaveBeenCalledWith('daily', 'diario'));
  });
});

describe('NotesPanel delete with undo', () => {
  it('hides the row, offers "Desfazer" and trashes only after the window', async () => {
    const spy = mockNotes({ '': [{ name: 'a.md', kind: 'file' }] });
    renderPanel();
    await screen.findByText('a.md');
    vi.useFakeTimers({ shouldAdvanceTime: true });
    await act(async () => screen.getByRole('button', { name: 'Excluir a.md' }).click());
    expect(screen.queryByText('a.md')).not.toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Desfazer' })).toBeInTheDocument();
    expect(callsTo(spy, 'notes.trash')).toHaveLength(0);
    await act(async () => vi.advanceTimersByTimeAsync(UNDO_DELETE_WINDOW_MS + 50));
    expect(callsTo(spy, 'notes.trash')).toHaveLength(1);
    expect(callsTo(spy, 'notes.trash')[0]![1]).toEqual({ paths: ['a.md'] });
  });

  it('"Desfazer" restores the row and never trashes', async () => {
    const spy = mockNotes({ '': [{ name: 'a.md', kind: 'file' }] });
    renderPanel();
    await screen.findByText('a.md');
    vi.useFakeTimers({ shouldAdvanceTime: true });
    await act(async () => screen.getByRole('button', { name: 'Excluir a.md' }).click());
    await act(async () => screen.getByRole('button', { name: 'Desfazer' }).click());
    expect(screen.getByText('a.md')).toBeInTheDocument();
    await act(async () => vi.advanceTimersByTimeAsync(UNDO_DELETE_WINDOW_MS + 50));
    expect(callsTo(spy, 'notes.trash')).toHaveLength(0);
  });
});

describe('note tabs', () => {
  it('a note and a project file with the same relative path get distinct tab ids', () => {
    expect(externalFileTabId('/home/u/.air-ide/notes/a.md')).not.toBe('file:a.md');
  });

  it('recognizes general and workspace notes by path, and nothing else', () => {
    expect(isNotePath('/home/u/.air-ide/notes/a.md')).toBe(true);
    expect(isNotePath('/home/u/.air-ide/workspaces/w1/notes/x/b.md')).toBe(true);
    expect(isNotePath('/home/u/Documents/notes/a.md')).toBe(false);
    expect(isNotePath('/home/u/.air-ide/skills/notes.md')).toBe(false);
  });

  it('turns an absolute note path into its notes-root-relative one', () => {
    expect(notePathOf('/home/u/.air-ide/notes/a.md')).toBe('a.md');
    expect(notePathOf('/home/u/.air-ide/workspaces/w1/notes/x/b.md')).toBe('x/b.md');
    expect(notePathOf('/home/u/Documents/notes/a.md')).toBeNull();
  });
});
